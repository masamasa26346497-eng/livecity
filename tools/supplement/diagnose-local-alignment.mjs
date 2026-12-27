#!/usr/bin/env node
// Issue #77 P0(実機位置ずれ): 建物タイル(PC の 2024由来 or 2025再生成 or 旧タイル)と 45I/OSM 道路・河川・鉄道の相対位置を、読み取り専用で自動診断する。
//   node tools/supplement/diagnose-local-alignment.mjs --ward-dir <区dir(attrs/ と tileset.json) | 旧タイルdir(tile_*.json)> --layers-dir <layers dir> [--ward <id>] [--out <新規json>]
// 診断(すべて集計のみ。ID/座標/形状/絶対パスは出さない。補正はしない。外部送信なし):
//   frame   : 座標規約ラベル(znorth-neg-v1 か)、建物重心bboxとレイヤーbboxの重なり、軸反転/入替の仮説との比較(別world frame の検出)
//   offset  : 建物重心が道路(中心線±6m)に入る数を、道路を±range m 動かして走査(最小が (0,0) なら相対ずれ無し)。河川・鉄道は距離分布
//   height  : tileset の region 上端(sentinel 29997 等による膨張=カメラ見かけずれの原因)と、道路/建物の高さ基準の差の有無
// 読む対象: attrs/*.json か tile_*.json、tileset.json、layers/{roads,waterways,railways}.json。他は開かない。
import fs from 'node:fs';
import path from 'node:path';
import { isMainModule } from '../lib/paths.js';

const EXPECT = 'znorth-neg-v1';
const rj = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const r1 = (v) => Math.round(v * 10) / 10;
const q = (arr, p) => { if (!arr.length) return null; const s = [...arr].sort((a, b) => a - b); return r1(s[Math.min(s.length - 1, Math.floor(p * s.length))]); };

/** 建物の代表点 [x,z] と、sentinel 高さ件数を集める。attrs(byId:[..,x,z]) と旧タイル(repX/repZ) の両方に対応。 */
export function loadBuildingPoints(dir) {
  const pts = []; let sentinel = 0, heights = 0, maxH = 0, files = 0;
  let list = []; try { list = fs.readdirSync(path.join(dir, 'attrs')).map((f) => path.join(dir, 'attrs', f)); } catch { /* none */ }
  for (const f of list) {
    if (!/t_-?\d+_-?\d+\.json$/.test(f)) continue; const j = rj(f); if (!j) continue; files++;
    for (const v of Object.values(j.byId || {})) if (Array.isArray(v) && Number.isFinite(v[2]) && Number.isFinite(v[3])) { pts.push([v[2], v[3]]); if (Number.isFinite(v[0])) { heights++; if (v[0] >= 29997) sentinel++; maxH = Math.max(maxH, v[0] >= 29997 ? 0 : v[0]); } }
  }
  if (!pts.length) {
    let tl = []; try { tl = fs.readdirSync(dir).filter((f) => /^tile_-?\d+_-?\d+\.json$/.test(f)); } catch { /* none */ }
    for (const f of tl) {
      const j = rj(path.join(dir, f)); if (!j || !Array.isArray(j.buildings)) continue; files++;
      for (const b of j.buildings) {
        const x = Number.isFinite(b.repX) ? b.repX : b.fp && b.fp[0] && b.fp[0][0], z = Number.isFinite(b.repZ) ? b.repZ : b.fp && b.fp[0] && b.fp[0][1];
        if (Number.isFinite(x) && Number.isFinite(z)) pts.push([x, z]);
        if (Number.isFinite(b.h)) { heights++; if (b.h >= 29997) sentinel++; else maxH = Math.max(maxH, b.h); }
      }
    }
  }
  return { pts, files, heights, sentinel, maxH };
}

/** tileset の root region 上端。sentinel(29997〜30000) で膨らむと本体が高度数十kmへカメラを飛ばす(Issue77 東淀川で再現済み)。 */
export function tilesetRegionTop(dir) {
  const ts = rj(path.join(dir, 'tileset.json')); if (!ts) return { present: false };
  const reg = ts.root && ts.root.boundingVolume && ts.root.boundingVolume.region;
  if (!Array.isArray(reg) || reg.length < 6) return { present: true, region: false };
  return { present: true, region: true, minH: r1(reg[4]), maxH: r1(reg[5]), inflated: reg[5] > 1000 };
}

/** 線分群の空間グリッド。最寄り距離(上限 R)を返す。 */
export function makeLineIndex(features, cell = 50) {
  const grid = new Map(), segs = [];
  const put = (i, a, b) => { const x0 = Math.floor(Math.min(a[0], b[0]) / cell), x1 = Math.floor(Math.max(a[0], b[0]) / cell), z0 = Math.floor(Math.min(a[1], b[1]) / cell), z1 = Math.floor(Math.max(a[1], b[1]) / cell); for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) { const k = x + '_' + z; (grid.get(k) || grid.set(k, []).get(k)).push(i); } };
  let minX = 1e18, maxX = -1e18, minZ = 1e18, maxZ = -1e18, verts = 0;
  for (const f of features || []) {
    const p = f.p; if (!Array.isArray(p) || p.length < 2) continue;
    for (const v of p) { verts++; minX = Math.min(minX, v[0]); maxX = Math.max(maxX, v[0]); minZ = Math.min(minZ, v[1]); maxZ = Math.max(maxZ, v[1]); }
    const closed = f.kind === 'area'; const n = closed ? p.length : p.length - 1;
    for (let i = 0; i < n; i++) { const a = p[i], b = p[(i + 1) % p.length]; segs.push([a[0], a[1], b[0], b[1]]); put(segs.length - 1, a, b); }
  }
  const dist = (x, z, R = 60) => {
    let best = R + 1; const c = Math.ceil(R / cell), cx = Math.floor(x / cell), cz = Math.floor(z / cell); const seen = new Set();
    for (let i = cx - c; i <= cx + c; i++) for (let j = cz - c; j <= cz + c; j++) for (const si of grid.get(i + '_' + j) || []) {
      if (seen.has(si)) continue; seen.add(si); const [x1, z1, x2, z2] = segs[si]; const dx = x2 - x1, dz = z2 - z1, l = dx * dx + dz * dz; let t = l ? ((x - x1) * dx + (z - z1) * dz) / l : 0; t = Math.max(0, Math.min(1, t));
      const d = Math.hypot(x - (x1 + t * dx), z - (z1 + t * dz)); if (d < best) best = d;
    }
    return best > R ? null : best;
  };
  return { dist, segs: segs.length, verts, bbox: verts ? [minX, minZ, maxX, maxZ] : null };
}

const sub = (pts, n) => { if (pts.length <= n) return pts; const k = pts.length / n, o = []; for (let i = 0; i < n; i++) o.push(pts[Math.floor(i * k)]); return o; };
const inBox = (p, b, pad = 0) => p[0] >= b[0] - pad && p[0] <= b[2] + pad && p[1] >= b[1] - pad && p[1] <= b[3] + pad;

/** frame: 仮説(恒等/x反転/z反転/x,z入替/両反転)ごとの「建物重心がレイヤーbbox(+200m)に入る率」。恒等が最大なら同一 world frame。 */
export function frameCheck(points, layerBBox) {
  if (!layerBBox || !points.length) return { measured: false };
  const H = { identity: ([x, z]) => [x, z], flipX: ([x, z]) => [-x, z], flipZ: ([x, z]) => [x, -z], swapXZ: ([x, z]) => [z, x], flipXZ: ([x, z]) => [-x, -z] };
  const res = {}; for (const [k, f] of Object.entries(H)) res[k] = Math.round(points.filter((p) => inBox(f(p), layerBBox, 200)).length / points.length * 1000) / 10;
  const best = Object.entries(res).sort((a, b) => b[1] - a[1])[0];
  // レイヤーが区の一部(9tile等)しか覆わない場合 bbox 率は低くなるため、sameFrame は「恒等が最大かつ2位の1.3倍以上」で判定する(絶対値では判定しない)
  const second = Object.entries(res).sort((a, b) => b[1] - a[1])[1];
  return { measured: true, inLayerBBoxPct: res, bestHypothesis: best[0], sameFrame: best[0] === 'identity' && best[1] >= 1.3 * second[1] };
}

/** roadFrame: 仮説ごとに「建物重心が道路20m以内に入る率」。道路は建物の近傍を走るので、正しい frame で最大になる(extent に依存しない)。 */
export function roadFrameCheck(points, roadIdx, maxPts = 1500) {
  const P = sub(points, maxPts), H = { identity: ([x, z]) => [x, z], flipX: ([x, z]) => [-x, z], flipZ: ([x, z]) => [x, -z], swapXZ: ([x, z]) => [z, x], flipXZ: ([x, z]) => [-x, -z] };
  const res = {}; for (const [k, f] of Object.entries(H)) { let n = 0; for (const p of P) { const [x, z] = f(p); const d = roadIdx.dist(x, z, 20); if (d !== null) n++; } res[k] = Math.round(n / P.length * 1000) / 10; }
  const o = Object.entries(res).sort((a, b) => b[1] - a[1]);
  return { within20mPct: res, bestHypothesis: o[0][0], sameFrame: o[0][0] === 'identity' && o[0][1] >= 1.3 * o[1][1] };
}

/** offset: 道路を (dx,dz) 動かしたとき「重心が中心線±halfW m 以内」に入る数。最小が (0,0) 付近なら相対ずれ無し。 */
export function offsetScan(points, roadIdx, { range = 40, step = 4, halfW = 6, maxPts = 3000 } = {}) {
  const P = sub(points, maxPts), res = [];
  for (let dx = -range; dx <= range; dx += step) for (let dz = -range; dz <= range; dz += step) {
    let hit = 0; for (const [x, z] of P) { const d = roadIdx.dist(x - dx, z - dz, halfW + 1); if (d !== null && d <= halfW) hit++; }
    res.push({ dx, dz, hit });
  }
  const at0 = res.find((r) => r.dx === 0 && r.dz === 0), best = res.reduce((m, r) => (r.hit < m.hit ? r : m), res[0]), n = Math.max(1, P.length), pc = (h) => Math.round(h / n * 1000) / 10;
  return { sampled: P.length, range, step, halfW, atZeroPct: pc(at0.hit), best: { dx: best.dx, dz: best.dz, pct: pc(best.hit), distM: r1(Math.hypot(best.dx, best.dz)) }, bestOnEdge: Math.abs(best.dx) >= range - step || Math.abs(best.dz) >= range - step, zeroIsMinimum: at0.hit <= best.hit, zeroWithin10PctOfMin: at0.hit <= best.hit * 1.1 + 2 };
}

export function distStats(points, idx, maxPts = 4000, R = 150) {
  const P = sub(points, maxPts), ds = []; let none = 0;
  for (const [x, z] of P) { const d = idx.dist(x, z, R); d === null ? none++ : ds.push(d); }
  return { sampled: P.length, withinR: ds.length, beyondR: none, R, p50: q(ds, 0.5), p90: q(ds, 0.9), within3m: ds.filter((d) => d <= 3).length, within20m: ds.filter((d) => d <= 20).length };
}

export function diagnose({ wardDir, layersDir, ward = null }) {
  const out = { schema: 'livecity.local-alignment-diagnosis/1', readOnly: true, ward, expectedConvention: EXPECT, provenance: null, notes: [] };
  const T0 = Date.now(); const b = loadBuildingPoints(wardDir); const loadMs = Date.now() - T0;
  out.buildings = { points: b.pts.length, tileFiles: b.files, heightsSeen: b.heights, sentinelHeights: b.sentinel, maxRealHeightM: r1(b.maxH) };
  out.tilesetRegion = tilesetRegionTop(wardDir);
  if (out.tilesetRegion.inflated) out.notes.push('tileset region 上端が1000m超: sentinel 高さによる膨張の疑い(本体が高高度へカメラを飛ばす原因になる)');
  if (!b.pts.length) { out.status = 'no-buildings'; return out; }
  const layers = {}; const conv = {};
  for (const l of ['roads', 'waterways', 'railways']) {
    const j = rj(path.join(layersDir || '', l + '.json')); if (!j || !Array.isArray(j.features)) { layers[l] = { present: false }; continue; }
    conv[l] = j.coordinateConvention || null; const idx = makeLineIndex(j.features);
    layers[l] = { present: true, convention: conv[l], conventionOk: conv[l] === EXPECT, features: j.features.length, vertices: idx.verts, bbox: idx.bbox, _idx: idx };
  }
  const bb = (() => { let a = 1e18, c = 1e18, d = -1e18, e = -1e18; for (const [x, z] of b.pts) { a = Math.min(a, x); d = Math.max(d, x); c = Math.min(c, z); e = Math.max(e, z); } return [a, c, d, e]; })();
  out.frame = {};
  for (const l of Object.keys(layers)) if (layers[l].present) out.frame[l] = { conventionOk: layers[l].conventionOk, ...frameCheck(b.pts, layers[l].bbox) };
  if (layers.roads.present) { out.roadFrame = roadFrameCheck(b.pts, layers.roads._idx); out.offsetRoads = offsetScan(b.pts, layers.roads._idx); out.distRoads = distStats(b.pts, layers.roads._idx); }
  for (const l of ['waterways', 'railways']) if (layers[l].present) out['dist' + l[0].toUpperCase() + l.slice(1)] = distStats(b.pts, layers[l]._idx);
  out.layers = Object.fromEntries(Object.entries(layers).map(([k, v]) => { const { _idx, bbox, ...rest } = v; return [k, rest]; }));
  out.buildingsBBoxSpanM = [r1(bb[2] - bb[0]), r1(bb[3] - bb[1])];
  // 判定: 機械的な結論のみ。「原因確定」ではない(元データ自体の差と座標ずれは分けられない)
  const f = Object.values(out.frame).filter((x) => x.measured);
  const frameOk = !!out.roadFrame ? out.roadFrame.sameFrame && Object.values(layers).filter((x) => x.present).every((x) => x.conventionOk) : (f.length > 0 && f.every((x) => x.sameFrame && x.conventionOk));
  const offOk = !out.offsetRoads || out.offsetRoads.zeroWithin10PctOfMin;
  out.timingMs = { loadBuildings: loadMs, analyze: Date.now() - T0 - loadMs };
  out.verdict = { frameConsistent: f.length ? frameOk : 'unmeasured', roadOffsetNone: out.offsetRoads ? (offOk ? true : (out.offsetRoads.bestOnEdge ? 'inconclusive-edge' : false)) : 'unmeasured', // 最良が探索端(浅い単調低下)はずれの証拠にしない。fit-local-transform で広域・ゾーン別に再測定
     regionInflated: !!out.tilesetRegion.inflated,
    riverMeasured: !!(layers.waterways.present && layers.waterways.features > 0), note: '平面の相対ずれ・frame不一致・region膨張の機械判定。高さ(道路 ellipsoid 高 vs 建物)・描画投影・wardgroups 切替は本体ブラウザ側(ward5-main-e2e)で別途測定。' };
  return out;
}

if (isMainModule(import.meta.url)) {
  const a = process.argv.slice(2), opt = (k, d = null) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
  const wd = opt('ward-dir'), ld = opt('layers-dir');
  if (!wd || !ld) { console.error('usage: --ward-dir <dir> --layers-dir <dir> [--ward <id>] [--out <新規json>]'); process.exit(2); }
  const r = diagnose({ wardDir: wd, layersDir: ld, ward: opt('ward') });
  r.provenance = opt('provenance', 'measured');
  const o = opt('out'); if (o) { fs.mkdirSync(path.dirname(path.resolve(o)), { recursive: true }); fs.writeFileSync(o, JSON.stringify(r, null, 1) + '\n', { flag: 'wx' }); }
  console.log(JSON.stringify(r));
}
