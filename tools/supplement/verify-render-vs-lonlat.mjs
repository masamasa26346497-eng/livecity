#!/usr/bin/env node
// Issue #77: 本体 Cesium が「実際に描画した」建物/道路の位置を、元GMLの経緯度から独立に求めた正解位置と比較する。
//   node tools/supplement/verify-render-vs-lonlat.mjs --ward fukushima --bldg-dir <bldg GML dir> --jsonl <ward.jsonl> --tran <tran dir>
//        --local-root <d> --layers-root <d> --out <新規json> [--bldg-n 12 --road-n 8 --overlay-dir <merged> --sup-n 6 --budget-min 20]
// 正解: 建物=元 bldg GML の lod0FootPrint(緯度 経度 高さ)、道路=元 tran GML の lod1MultiSurface 外周。いずれも本体の PROJ(znorth-neg-v1)を通さず
//       Cesium.Cartesian3.fromDegrees → ローカル ENU で比較する。補完は overlay 局所座標の逆変換(builder 式の逆。生 Overture ではない=独立度は低い)と明記。
// 描画: 真上(250m) / 斜め45°(北向き・南向き) で、予測位置周辺の画素を pick→pickPosition し、対象(建物 canonicalId / 道路 layer)と判定した点の
//       ENU 位置を集める。点群を正解輪郭へ当てて ①輪郭内率 ②外側距離 ③平行移動の最尤(±8m,0.5m刻み、同率なら(0,0)優先) ④高さ差 を出す。
// 区の選択を解除→再選択した後(区切替後)にも先頭標本で再測定する。出力は集計のみ(ID/座標/形状/画像なし。行は序数)。補正・移動なし。headless SwiftShader=実GPUではない。
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { tallyBad } from '../lib/url-class.js';
import { createMainServer } from '../shared-city/serve-main.mjs';
import { launchBrowser } from '../lib/cdp-browser.js';
import { discoverLocalWards, toServerWards } from '../shared-city/local-wards.mjs';
import { loadRegistry, CITY_PROJECTION } from '../shared-city/ward24.mjs';
import { listGml } from './build-ward-road-layer.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- 純粋関数(テスト対象) ----
export const parsePosListLatLon = (txt) => { const n = txt.trim().split(/\s+/).map(Number); const o = []; for (let i = 0; i + 2 < n.length; i += 3) o.push({ lat: n[i], lon: n[i + 1], h: n[i + 2] }); return o; };
const pipE = (x, y, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [p, q] = r[i], [e, f] = r[j]; if ((q > y) !== (f > y) && x < (e - p) * (y - q) / (f - q) + p) c = !c; } return c; };
const distSeg = (x, y, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy; let t = l ? ((x - a[0]) * dx + (y - a[1]) * dy) / l : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy); };
/** 点が輪郭の外にあるときの距離(内側は0)。 */
export function outsideDist(x, y, ring) { if (pipE(x, y, ring)) return 0; let d = Infinity; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) d = Math.min(d, distSeg(x, y, ring[j], ring[i])); return d; }
const q = (s, p) => s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : null;
const r2 = (v) => v === null || !Number.isFinite(v) ? null : Math.round(v * 100) / 100;
/** 描画点群(ENU [e,n,u])を正解輪郭(ENU)へ当てる。tol(m)は縁のにじみ許容。 */
export function fitCloud(points, ring, opts = {}) {
  const tol = opts.tol ?? 0.6, range = opts.range ?? 8, step = opts.step ?? 0.5;
  if (!points.length) return { n: 0 };
  const inFrac = (dx, dy) => { let k = 0; for (const p of points) if (outsideDist(p[0] - dx, p[1] - dy, ring) <= tol) k++; return k / points.length; };
  const at0 = inFrac(0, 0); let best = { dx: 0, dy: 0, f: at0 };
  for (let dx = -range; dx <= range + 1e-9; dx += step) for (let dy = -range; dy <= range + 1e-9; dy += step) { const f = inFrac(dx, dy); if (f > best.f + 1e-9 || (Math.abs(f - best.f) <= 1e-9 && Math.hypot(dx, dy) < Math.hypot(best.dx, best.dy))) best = { dx, dy, f }; }
  const od = points.map((p) => outsideDist(p[0], p[1], ring)).sort((a, b) => a - b), us = points.map((p) => p[2]).sort((a, b) => a - b);
  return { n: points.length, insideFracAt0: r2(at0), outsideP50: r2(q(od, .5)), outsideP90: r2(q(od, .9)), outsideMax: r2(od[od.length - 1]), bestShift: { dE: best.dx, dN: best.dy, frac: r2(best.f) }, shiftM: r2(Math.hypot(best.dx, best.dy)), gainOverZero: r2(best.f - at0), uMedian: r2(q(us, .5)) };
}
/** 判定: 0 からの最尤シフトが小さい(<=1m)か、改善が僅か(<0.05)なら「整合」。範囲端なら inconclusive。 */
export function judgeFit(f, range = 8, minN = 30) {
  if (!f || !f.n) return 'no-points';
  if (f.n < minN) return 'few-points';
  const edge = Math.abs(f.bestShift.dE) >= range - 1e-9 || Math.abs(f.bestShift.dN) >= range - 1e-9;
  if (f.shiftM <= 1 || f.gainOverZero < 0.05) return 'aligned';
  return edge ? 'inconclusive-edge' : 'shift-detected';
}
/** 点群(ENU [e,n,u])を足元帯(u<=z0+footTop)と屋根帯(u>=roofU-roofBand)に分ける。壁の中間高さは除外。屋根高さ不明(roofU=null)は点群最大uから roofBand 内を屋根とする。 */
export function splitBands(points, z0 = 0, roofU = null, opts = {}) {
  const footTop = opts.footTop ?? 1.0, roofBand = opts.roofBand ?? 1.2;
  const foot = points.filter((p) => p[2] <= z0 + footTop);
  const top = roofU !== null && Number.isFinite(roofU) ? roofU : (points.length ? Math.max(...points.map((p) => p[2])) : 0);
  const roof = points.filter((p) => p[2] >= top - roofBand && p[2] > z0 + footTop);
  return { foot, roof };
}

/** 画面空間: 対象ID最前面画素(M)と、元輪郭の投影ハル(H)の比較。点は [x,y] px。hull は凸包(px)。 */
export function convexHull(pts) { const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]); if (p.length < 3) return p; const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); const lo = []; for (const x of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], x) <= 0) lo.pop(); lo.push(x); } const up = []; for (let i = p.length - 1; i >= 0; i--) { const x = p[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], x) <= 0) up.pop(); up.push(x); } return lo.slice(0, -1).concat(up.slice(0, -1)); }
export function fitScreen(matched, hull, ppm, rangeM = 8, stepM = 0.5) {
  if (!matched.length || hull.length < 3) return { n: matched.length };
  const inF = (dx, dy) => { let k = 0; for (const m of matched) if (pipE(m[0] - dx, m[1] - dy, hull)) k++; return k / matched.length; };
  const f0 = inF(0, 0); let best = { dx: 0, dy: 0, f: f0 };
  for (let a = -rangeM; a <= rangeM + 1e-9; a += stepM) for (let b = -rangeM; b <= rangeM + 1e-9; b += stepM) { const f = inF(a * ppm, b * ppm); if (f > best.f + 1e-9 || (Math.abs(f - best.f) <= 1e-9 && Math.hypot(a, b) < Math.hypot(best.dx, best.dy) / ppm)) best = { dx: a * ppm, dy: b * ppm, f }; }
  const outD = matched.map((m) => outsideDist(m[0], m[1], hull) / ppm).sort((x, y) => x - y);
  return { n: matched.length, insideFracAt0: r2(f0), outsideM: { p50: r2(q(outD, .5)), max: r2(outD[outD.length - 1]) }, bestShiftM: { x: r2(best.dx / ppm), y: r2(best.dy / ppm) }, shiftM: r2(Math.hypot(best.dx, best.dy) / ppm), gain: r2(best.f - f0) };
}
/** 判定(画面空間)。matched が少なければ遮蔽/欠測を区別。 */
export function judgeScreen(o) {
  if (!o || o.cause) return o ? o.cause : 'no-data';
  if (o.matched < 12) { if (o.hullPixels && o.occludedBy / o.hullPixels >= 0.5) return 'occluded'; if (o.hullPixels && o.absent / o.hullPixels >= 0.5) return 'absent-or-missing'; return 'few-matched'; }
  const f = o.fit; if (f.shiftM <= 1 || f.gain < 0.05) return 'aligned'; return 'shift-detected';
}
const ringArea = (r) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]); return Math.abs(a / 2); };
/** 建物 gml の lod0FootPrint から最大面積外周(lat/lon/h)を返す。 */
export function footprintFromGml(xml, id) {
  const i = xml.indexOf(`gml:id="${id}"`); if (i < 0) return null;
  const j = xml.indexOf('</bldg:Building>', i), el = xml.slice(i, j < 0 ? undefined : j);
  const fp = el.match(/<bldg:lod0FootPrint>[\s\S]*?<\/bldg:lod0FootPrint>/); if (!fp) return null;
  let best = null, ba = -1;
  for (const m of fp[0].matchAll(/<gml:posList[^>]*>([\s\S]*?)<\/gml:posList>/g)) { const pts = parsePosListLatLon(m[1]); if (pts.length < 4) continue; const a = ringArea(pts.map((p) => [p.lon * 91000, p.lat * 111000])); if (a > ba) { ba = a; best = pts; } }
  return best;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();

async function main() {
  const a = process.argv.slice(2), opt = (k, d = null) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
  const wardId = opt('ward'), out = opt('out');
  for (const k of ['bldg-dir', 'jsonl', 'tran', 'local-root']) if (!opt(k)) { console.error('missing --' + k); process.exit(2); }
  if (!wardId || !out) { console.error('usage: --ward --out ...'); process.exit(2); }
  if (wardId === 'sumiyoshi') { console.error('住吉は対象外'); process.exit(2); }
  if (fs.existsSync(out)) { console.error('refusing to overwrite ' + out); process.exit(2); }
  const VIEWS = (opt('views', 'nadir,oblique-N,oblique-S')).split(','), BN = +opt('bldg-n', 12), RN = +opt('road-n', 8), SN = opt('overlay-dir') ? +opt('sup-n', 6) : 0, BUDGET = +opt('budget-min', 20) * 60000, ROAD_DIV = +opt('road-div', 11), ROAD_TRANS = opt('road-translucent', '1') === '1', ROAD_ONLY = opt('road-only', '0') === '1', IDMATCH = opt('idmatch', '0') === '1', PX = +opt('px-step', 4);
  const P = CITY_PROJECTION, cos = Math.cos(P.clat * Math.PI / 180);
  const toLL = (x, z) => ({ lon: P.clon + x / (cos * P.metersPerDegree), lat: P.clat - z / P.metersPerDegree });
  const pickEven = (arr, n) => { if (arr.length <= n) return arr; const o = []; for (let i = 0; i < n; i++) o.push(arr[Math.floor((i + 0.5) * arr.length / n)]); return o; };
  // --- 標本: 既存建物(元GML) ---
  const R0 = {}; const bld = []; for (const l of fs.readFileSync(path.resolve(opt('jsonl')), 'utf8').split('\n')) { if (!l) continue; const r = JSON.parse(l); if (r.footprintSource !== 'lod0FootPrint' || !r.fp || r.fp.length < 4 || r.fp.length > 12) continue; const ar = ringArea(r.fp); if (ar < 60 || ar > 600) continue; bld.push(r); }
  bld.sort((p, q2) => (p.sourceMesh + '').localeCompare(q2.sourceMesh + '') || p.fp[0][0] - q2.fp[0][0]);
  // jsonl は GML メッシュ全体(他区の建物を含む)。区 tileset の葉 region(rad)に重心が入る建物だけを標本にする(区外は描画されない)。
  const leafR = []; const walk = (n) => { if (n.content && n.extras && n.extras.tx !== undefined && n.boundingVolume && n.boundingVolume.region) leafR.push(n.boundingVolume.region); (n.children || []).forEach(walk); };
  walk(JSON.parse(fs.readFileSync(path.join(path.resolve(opt('local-root')), 'pc23', wardId + '-a1', 'tileset.json'), 'utf8')).root);
  const inTs = (r) => { const c = r.fp.reduce((o, p) => [o[0] + p[0] / r.fp.length, o[1] + p[1] / r.fp.length], [0, 0]); const l = toLL(c[0], c[1]), lo = l.lon * Math.PI / 180, la = l.lat * Math.PI / 180; return leafR.some((g) => lo > g[0] && lo < g[2] && la > g[1] && la < g[3]); };
  const bldIn = bld.filter(inTs); R0.bldInTileset = [bldIn.length, bld.length];
  const gmlCache = new Map(), bsample = [];
  for (const r of pickEven(bldIn, BN * 3)) { if (bsample.length >= BN) break; const f = path.join(path.resolve(opt('bldg-dir')), r.sourceFile); if (!fs.existsSync(f)) continue; if (!gmlCache.has(f)) gmlCache.set(f, fs.readFileSync(f, 'utf8')); const pts = footprintFromGml(gmlCache.get(f), r.id); if (pts) bsample.push({ kind: 'building', id: r.id, ring: pts, z0: r.z0 || 0, h: r.h }); }
  // --- 標本: 道路(元 tran GML、小さい面のみ) ---
  const roads = []; const toM = (p) => [(p.lon - P.clon) * cos * P.metersPerDegree, (p.lat - P.clat) * P.metersPerDegree];
  for (const f of listGml(path.resolve(opt('tran')))) { const xml = fs.readFileSync(f, 'utf8'); for (const rm of xml.matchAll(/<tran:Road\b[^>]*gml:id="([^"]+)"[\s\S]*?<\/tran:Road>/g)) { const lm = rm[0].match(/<tran:lod1MultiSurface>[\s\S]*?<\/tran:lod1MultiSurface>/); if (!lm) continue; const ex = lm[0].match(/<gml:exterior>[\s\S]*?<gml:posList[^>]*>([\s\S]*?)<\/gml:posList>/g); if (!ex || ex.length !== 1) continue; const pm = ex[0].match(/<gml:posList[^>]*>([\s\S]*?)<\/gml:posList>/); const pts = parsePosListLatLon(pm[1]); if (pts.length < 4 || lm[0].includes('<gml:interior>')) continue; const mm = pts.map(toM), xs = mm.map((p) => p[0]), ys = mm.map((p) => p[1]), w = Math.max(...xs) - Math.min(...xs), hh = Math.max(...ys) - Math.min(...ys); if (Math.max(w, hh) < 10 || Math.max(w, hh) > 40 || Math.min(w, hh) < 3) continue; if (ringArea(mm) < 40) continue; roads.push({ kind: 'road', id: 'tran:' + rm[1], ring: pts }); } if (roads.length > RN * 80) break; }
  // 描画された道路層(layers/roads.json)に無い標本(bbox 外・地下等)は pick 不能が当然なので、--layers-root があれば層内 id のみを標本にする(2026-12-28: 旧標本の約95%が層外だった)。
  let roadsInLayer = roads; if (opt('layers-root')) { const lf = [path.join(path.resolve(opt('layers-root')), wardId, 'layers', 'roads.json'), path.join(path.resolve(opt('layers-root')), 'osaka-' + wardId, 'layers', 'roads.json')].find((f) => fs.existsSync(f)); if (lf) { const ids = new Set(JSON.parse(fs.readFileSync(lf, 'utf8')).features.map((f) => f.id)); roadsInLayer = roads.filter((r) => ids.has(r.id)); R0.roadCandidates = [roadsInLayer.length, roads.length]; } }
  const rsampleAll = pickEven(roadsInLayer, RN); const KEEP = opt('road-keep'); const rsample = KEEP ? KEEP.split(',').map(Number).filter((i) => i >= 0 && i < rsampleAll.length).map((i) => rsampleAll[i]) : rsampleAll; // --road-keep: 同じ RN で選んだ標本のうち指定index(0始まり)のみ再測定(few-matched 再測定用)
  // --- 標本: 補完(overlay 局所座標の逆変換。独立度は低い) ---
  let ssample = []; if (SN) { const ovDir = path.resolve(opt('overlay-dir')), man = JSON.parse(fs.readFileSync(path.join(ovDir, 'manifest.json'), 'utf8')), cs = []; for (const t of man.tiles) { const j = JSON.parse(fs.readFileSync(path.join(ovDir, t.file), 'utf8')); for (const b of j.buildings) { const ring = Array.isArray(b.polys) ? b.polys[0][0] : b.fp; if (ring && ring.length >= 4 && ring.length <= 12 && ringArea(ring) >= 40) cs.push({ kind: 'supplement', id: b.id, ring: ring.map(([x, z]) => ({ ...toLL(x, z), h: 0 })), z0: b.z0 || 0, h: typeof b.h === 'number' && b.h > 0 ? b.h : 0, nParts: Array.isArray(b.polys) ? b.polys.length : 1, nHoles: Array.isArray(b.polys) ? b.polys.reduce((a2, pl) => a2 + pl.length - 1, 0) : 0 }); } } ssample = pickEven(cs, SN); }
  const samples = ROAD_ONLY ? [...rsample] : [...bsample, ...ssample, ...rsample];
  const R = { schema: 'livecity.render-vs-lonlat/1', ward: wardId, env: 'headless Chromium + SwiftShader(実GPUではない)・loopback・本体HTML ?ext45=1' + (SN ? '&supplement=1' : ''), coordinateConvention: 'znorth-neg-v1',
    truth: { building: '元 bldg GML lod0FootPrint(緯度 経度、PROJ 非経由)', road: '元 tran GML lod1MultiSurface 外周(PROJ 非経由)', supplement: 'overlay 局所座標の逆変換(builder 式の逆。生 Overture ではなく独立度は低い)' },
    params: { roadDiv: ROAD_DIV, roadTranslucentDepth: ROAD_TRANS, roadOnly: ROAD_ONLY, idMatch: IDMATCH, pxStep: PX }, populationFilter: R0, sampleSizes: { building: bsample.length, road: rsample.length, supplement: ssample.length }, rows: [], summary: {}, afterSwitch: null, jsErrors: 0, bad: {}, noCorrectionApplied: true, publishable: false };
  const T0 = Date.now(), lg = (m) => console.error(`[${Math.round((Date.now() - T0) / 1000)}s] ${m}`), save = () => fs.writeFileSync(out, JSON.stringify(R, null, 1));
  const reg = loadRegistry(ROOT), w = reg.wards.find((x) => x.id === wardId); if (!w) { console.error('unknown ward'); process.exit(2); }
  const d = discoverLocalWards({ tilesRoot: path.resolve(opt('local-root')), layersRoot: opt('layers-root') ? path.resolve(opt('layers-root')) : null, registry: reg }), lwards = toServerWards(d);
  let overlay = null; if (SN) { const ovDir = path.resolve(opt('overlay-dir')), man = JSON.parse(fs.readFileSync(path.join(ovDir, 'manifest.json'), 'utf8')), tiles = {}; for (const t of man.tiles) tiles[t.file] = JSON.parse(fs.readFileSync(path.join(ovDir, t.file), 'utf8')); overlay = { manifest: man, tiles }; }
  const { srv } = createMainServer({ log: [], capture: true, localWards: lwards, ...(overlay ? { overlay } : {}) });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const b = await launchBrowser({ width: 1280, height: 800 }), page = b.page, ev = (js) => page.evaluate(js).catch((e) => ({ __err: String(e.message).slice(0, 160) }));
  page.on('Runtime.exceptionThrown', () => { R.jsErrors++; }); await page.send('Network.enable');
  page.on('Network.responseReceived', (p) => { if (p.response.status >= 400) tallyBad(R.bad, p.response.status, p.response.url); });
  const until = async (e, ms = 90000) => { const s = Date.now(); while (Date.now() - s < ms) { if ((await ev(e)) === true) return Date.now() - s; await sleep(500); } return null; };
  const cam = (s, view) => { const c = s.ring.reduce((o, p) => ({ lon: o.lon + p.lon / s.ring.length, lat: o.lat + p.lat / s.ring.length }), { lon: 0, lat: 0 });
    const js = view === 'nadir' ? `v.camera.setView({destination:C.Cartesian3.fromDegrees(${c.lon},${c.lat},250),orientation:{heading:0,pitch:-Math.PI/2,roll:0}});`
      : `v.camera.lookAt(C.Cartesian3.fromDegrees(${c.lon},${c.lat},0),new C.HeadingPitchRange(${view === 'oblique-N' ? 0 : Math.PI},-Math.PI/4,260));v.camera.lookAtTransform(C.Matrix4.IDENTITY);`;
    return { c, js: `(()=>{const v=window.__lcViewer,C=Cesium;v.camera.cancelFlight&&v.camera.cancelFlight();v.camera.lookAtTransform(C.Matrix4.IDENTITY);${js}v.scene.requestRender();})()` }; };
  const calm = async () => { let ok = 0; for (let k = 0; k < 12 && ok < 3; k++) { await sleep(1000); const f = await ev('(window.__lcSup&&window.__lcSup.layer.stats&&window.__lcSup.layer.stats.inflight)||0'); ok = f === 0 ? ok + 1 : 0; } const t0 = Date.now(); while (Date.now() - t0 < 8000) { const tl = await ev(`(()=>{const ps=window.__lcViewer.scene.primitives;let n=0,ok=0;for(let i=0;i<ps.length;i++){const p=ps.get(i);if(p&&p.tilesLoaded!==undefined){n++;if(p.tilesLoaded)ok++}}return n>0&&n===ok})()`); if (tl === true) break; await sleep(1000); } await sleep(1500); };
  // ページ内スキャン: 正解中心(ENU原点)周辺の画素を pick/pickPosition。対象判定: 建物=canonicalId一致、道路=road系layer、補完=layer supplement かつ featureId 一致。
  const scan = (s) => { const ring = s.ring.map((p) => [p.lon, p.lat]); return ev(`(()=>{const v=window.__lcViewer,C=Cesium,sc=v.scene,cv=sc.canvas,rc=cv.getBoundingClientRect();sc.pickTranslucentDepth=${s.kind === 'road' && ROAD_TRANS};const R=${JSON.stringify(ring)},id=${JSON.stringify(s.id)},kind=${JSON.stringify(s.kind)};
 const cl=R.reduce((o,p)=>[o[0]+p[0]/R.length,o[1]+p[1]/R.length],[0,0]);const cen=C.Cartesian3.fromDegrees(cl[0],cl[1],0);const fr=C.Transforms.eastNorthUpToFixedFrame(cen),inv=C.Matrix4.inverseTransformation(fr,new C.Matrix4());
 const enu=(c)=>{const p=C.Matrix4.multiplyByPoint(inv,c,new C.Cartesian3());return [p.x,p.y,p.z]};const ringE=R.map((p)=>enu(C.Cartesian3.fromDegrees(p[0],p[1],0)));
 const xs=ringE.map((p)=>p[0]),ys=ringE.map((p)=>p[1]);const hw=Math.max(...xs)-Math.min(...xs),hh=Math.max(...ys)-Math.min(...ys),ext=Math.max(hw,hh)/2+4;
 const toW=(c)=>(C.SceneTransforms.worldToWindowCoordinates||C.SceneTransforms.wgs84ToWindowCoordinates)(sc,c);
 const hz=${s.kind === 'road' ? 1.2 : (s.z0 || 0) + (s.h || 0) / 2};const mid=toW(C.Cartesian3.fromDegrees(cl[0],cl[1],hz));if(!mid)return {proj:false};
 const e1=toW(C.Cartesian3.fromDegrees(cl[0],cl[1],hz)),ppm=(()=>{const a=toW(C.Matrix4.multiplyByPoint(fr,new C.Cartesian3(10,0,hz),new C.Cartesian3())),b2=toW(C.Matrix4.multiplyByPoint(fr,new C.Cartesian3(-10,0,hz),new C.Cartesian3()));return a&&b2?Math.hypot(a.x-b2.x,a.y-b2.y)/20:null})();
 if(!ppm)return {proj:false};const half=Math.min(110,Math.ceil(ext*ppm*1.6)+6);if(!(mid.x-half>=0&&mid.y-half>=0&&mid.x+half<rc.width&&mid.y+half<rc.height))return {proj:true,inView:false};
 const step=Math.max(1,Math.ceil(half/${s.kind === 'road' ? ROAD_DIV : 18})),pts=[],tally={};let tot=0;const kinds={};
 const zlo=${s.kind === 'road' ? -0.5 : -1},zhi=${s.kind === 'road' ? 2.6 : (s.z0 || 0) + (s.h || 6) + 1.5};const bx0=Math.min(...xs)-3,bx1=Math.max(...xs)+3,by0=Math.min(...ys)-3,by1=Math.max(...ys)+3;
 const cf=sc.pick(new C.Cartesian2(mid.x,mid.y));const centerKind=!cf?'none':(typeof cf.getProperty==='function'?('bld:'+(cf.getProperty('canonicalId')===id?'self':'other')):((cf.id&&cf.id.layer)||'other')+(cf.id&&cf.id.featureId===id?':self':''));
 for(let dx=-half;dx<=half;dx+=step)for(let dy=-half;dy<=half;dy+=step){const wp=new C.Cartesian2(mid.x+dx,mid.y+dy);const pp=sc.pickPosition(wp);tot++;if(!pp){kinds.none=(kinds.none||0)+1;continue}const e=enu(pp);
  if(e[0]<bx0||e[0]>bx1||e[1]<by0||e[1]>by1||e[2]<zlo||e[2]>zhi){kinds.filtered=(kinds.filtered||0)+1;continue}pts.push([e[0],e[1],e[2]])}
 const dbg=(()=>{const o=[];const ps=sc.primitives;for(let i=0;i<ps.length;i++){const q=ps.get(i);if(q&&q.tilesLoaded!==undefined)o.push({show:q.show,sel:(q._selectedTiles||[]).length,loaded:q.tilesLoaded,sse:q.maximumScreenSpaceError,n:q._statistics&&q._statistics.numberOfTilesWithContentReady})}return o.slice(0,6)})();return {dbg,proj:true,inView:true,ppm:Math.round(ppm*100)/100,half,step,scanned:tot,kinds,centerKind,ring:ringE,pts}})()`); };
  // ID一致方式: 画面格子ごとに scene.pick の最前面が対象IDの画素だけを集め、元輪郭(PROJ非経由の経緯度)を同一カメラで投影した凸包と画面空間で比較。
  // 地表深度(pickPosition)は使わない。ハル内で最前面が対象外の画素は drillPick で「背後に対象あり=遮蔽」「対象なし=欠測」に区別する。
  const scanId = (s) => { const ring = s.ring.map((p) => [p.lon, p.lat]); return ev(`(()=>{const v=window.__lcViewer,C=Cesium,sc=v.scene,rc=sc.canvas.getBoundingClientRect();sc.pickTranslucentDepth=false;
 const R=${JSON.stringify(ring)},id=${JSON.stringify(s.id)},kind=${JSON.stringify(s.kind)},STEP=${PX};
 const toW=(c)=>(C.SceneTransforms.worldToWindowCoordinates||C.SceneTransforms.wgs84ToWindowCoordinates)(sc,c);
 const z0=${s.z0 || 0},hh=${s.kind === 'road' ? 0 : (s.h || 0)};const zs=kind==='road'?[1.4]:(hh>0?[z0,z0+hh]:[z0,z0+2.2]);
 const hp=[];const ringsPx={};let bad=false;for(const z of zs){ringsPx[z]=[];for(const p of R){const w=toW(C.Cartesian3.fromDegrees(p[0],p[1],z));if(!w){bad=true;break}hp.push([w.x,w.y]);ringsPx[z].push([w.x,w.y])}}
 if(bad)return {cause:'not-projected'};
 const cl=R.reduce((o,p)=>[o[0]+p[0]/R.length,o[1]+p[1]/R.length],[0,0]);const fr=C.Transforms.eastNorthUpToFixedFrame(C.Cartesian3.fromDegrees(cl[0],cl[1],zs[0]));
 const wa=toW(C.Matrix4.multiplyByPoint(fr,new C.Cartesian3(10,0,0),new C.Cartesian3())),wb=toW(C.Matrix4.multiplyByPoint(fr,new C.Cartesian3(-10,0,0),new C.Cartesian3()));if(!wa||!wb)return {cause:'not-projected'};const ppm=Math.hypot(wa.x-wb.x,wa.y-wb.y)/20;
 const xs=hp.map(p=>p[0]),ys=hp.map(p=>p[1]);const pad=Math.ceil(9*ppm);const x0=Math.min(...xs)-pad,x1=Math.max(...xs)+pad,y0=Math.min(...ys)-pad,y1=Math.max(...ys)+pad;
 if(!(x0>=0&&y0>=0&&x1<rc.width&&y1<rc.height))return {cause:'offscreen'};
 const isT=(o)=>{if(!o)return false;if(kind==='building')return typeof o.getProperty==='function'&&o.getProperty('canonicalId')===id;const i=o.id;return !!(i&&i.featureId===id&&(kind==='supplement'?i.layer==='supplement':true))};
 const matched=[];let grid=0;const other={};const T=(k)=>{other[k]=(other[k]||0)+1};
 for(let x=x0;x<=x1;x+=STEP)for(let y=y0;y<=y1;y+=STEP){grid++;const o=sc.pick(new C.Cartesian2(x,y));if(isT(o)){const ap=o.primitive&&o.primitive.appearance&&o.primitive.appearance.constructor&&o.primitive.appearance.constructor.name;matched.push([x,y,/Polyline/.test(ap||'')?'L':(ap?'F':'?')]);}}
 return {ppm:Math.round(ppm*100)/100,grid,matched,hp,ringsPx,zs,idKindsDone:true,x0,x1,y0,y1}})()`); };
  const evalId = async (s, r) => { // ハル内の未一致画素を drillPick で遮蔽/欠測に分類(上限あり)
    const hull = convexHull(r.hp); const inside = []; for (let x = r.x0; x <= r.x1; x += PX) for (let y = r.y0; y <= r.y1; y += PX) if (pipE(x, y, hull)) inside.push([x, y]);
    const mset = new Set(r.matched.map((m) => m[0] + ',' + m[1])); const miss = inside.filter((p) => !mset.has(p[0] + ',' + p[1])); const lim = pickEven(miss, 60);
    const cls = await ev(`(()=>{const C=Cesium,sc=window.__lcViewer.scene,id=${JSON.stringify(s.id)},kind=${JSON.stringify(s.kind)};const isT=(o)=>{if(!o)return false;if(kind==='building')return typeof o.getProperty==='function'&&o.getProperty('canonicalId')===id;const i=o.id;return !!(i&&i.featureId===id&&(kind==='supplement'?i.layer==='supplement':true))};let occ=0,abs=0;const top={};for(const p of ${JSON.stringify(lim)}){const pos=new C.Cartesian2(p[0],p[1]);const d=sc.drillPick(pos,6);const t=d[0];const k=!t?'none':(typeof t.getProperty==='function'?'bld':((t.id&&t.id.layer)||'other'));top[k]=(top[k]||0)+1;if(d.some(isT))occ++;else abs++}return {occ,abs,top}})()`);
    const sc = lim.length ? miss.length / lim.length : 0; const occ = cls && cls.occ ? Math.round(cls.occ * sc) : 0, abs = cls && cls.abs ? Math.round(cls.abs * sc) : 0;
    const mIn = r.matched.filter((m) => pipE(m[0], m[1], hull)), fit = fitScreen(r.matched, hull, r.ppm);
    const o = { ppm: r.ppm, grid: r.grid, hullPixels: inside.length, matched: r.matched.length, matchedInHull: mIn.length, recall: inside.length ? r2(mIn.length / inside.length) : null, precision: r.matched.length ? r2(mIn.length / r.matched.length) : null, occludedBy: occ, absent: abs, topAmongMissing: cls && cls.top, drillSampled: lim.length, fit };
    if (s.kind === 'supplement' && r.ringsPx) { // 補完の precision 低下の切分け: 線(Polyline)/面(fill)別、凸包 vs 実ポリゴン(非凸)、複数分棟
      const zk = Object.keys(r.ringsPx), zLine = zk[0], zFill = zk[zk.length - 1];
      const brk = (tag, zr) => { const ms = r.matched.filter((m) => m[2] === tag); const poly = r.ringsPx[zr]; const outP = ms.map((m) => outsideDist(m[0], m[1], poly)).sort((a, b) => a - b); const inH = ms.filter((m) => pipE(m[0], m[1], hull)).length, inP = ms.filter((m) => pipE(m[0], m[1], poly)).length; return { n: ms.length, inConvexHull: inH, inTruePolygon: inP, inRingAtOtherHeight: ms.filter((m) => pipE(m[0], m[1], r.ringsPx[zk[zk.length - 1] === zr ? zk[0] : zk[zk.length - 1]])).length, inEitherHeightRing: ms.filter((m) => pipE(m[0], m[1], r.ringsPx[zk[0]]) || pipE(m[0], m[1], r.ringsPx[zk[zk.length - 1]])).length, outsidePolyPx: { p50: r2(q(outP, .5)), max: ms.length ? r2(outP[outP.length - 1]) : null } }; };
      const area = (rg) => { let t = 0; for (let i = 0, j = rg.length - 1; i < rg.length; j = i++) t += (rg[j][0] + rg[i][0]) * (rg[j][1] - rg[i][1]); return Math.abs(t / 2); }; const perim = (rg) => { let t = 0; for (let i = 0, j = rg.length - 1; i < rg.length; j = i++) t += Math.hypot(rg[i][0] - rg[j][0], rg[i][1] - rg[j][1]); return t; };
      const fm = r.matched.filter((m) => m[2] === 'F'), polyF = r.ringsPx[zFill], dd = fm.map((m) => outsideDist(m[0], m[1], polyF)), hist = { in: 0, le1: 0, le2: 0, le4: 0, le8: 0, gt8: 0 }; for (const d of dd) { if (d === 0) hist.in++; else if (d <= 1) hist.le1++; else if (d <= 2) hist.le2++; else if (d <= 4) hist.le4++; else if (d <= 8) hist.le8++; else hist.gt8++; }
      const ex = r.x1 - r.x0, ey = r.y1 - r.y0; const geo = { polyAreaPx2: Math.round(area(polyF)), polyPerimPx: Math.round(perim(polyF)), convexHullAreaPx2: Math.round(area(hull)), distinctMatched: new Set(r.matched.map((m) => m[0] + ',' + m[1])).size, scanBoxPx: [Math.round(ex), Math.round(ey)], outsideFillHistPx: hist, nRingVerts: polyF.length };
      o.supBreakdown = { geo, line: brk('L', zLine), fill: brk('F', zFill), unknownAppearance: r.matched.filter((m) => m[2] === '?').length, nParts: s.nParts, nHoles: s.nHoles, heightKnown: !!s.h, lineWidthPx: 2, gridStepPx: PX }; }
    o.verdict = judgeScreen(o); return o; };
  const measure = async (s, view) => { const t1 = Date.now(); await ev(cam(s, view).js); await sleep(2500); await calm(); for (let k = 0; k < 6; k++) { await ev('window.__lcViewer.scene.render()'); await sleep(700); } const t2 = Date.now(); if (IDMATCH) { let r2x = await scanId(s), tr = 1; while (r2x && !r2x.cause && !r2x.__err && r2x.matched.length < 12 && tr < 3) { for (let k = 0; k < 6; k++) { await ev('window.__lcViewer.scene.render()'); await sleep(900); } r2x = await scanId(s); tr++; } lg(`  ${s.kind}/${view}: idmatch settle ${t2 - t1}ms scan ${Date.now() - t2}ms`); if (!r2x || r2x.__err) return { cause: 'error:' + (r2x && r2x.__err), verdict: 'error' }; if (r2x.cause) return { cause: r2x.cause, verdict: r2x.cause }; const e = await evalId(s, r2x); return { cause: 'measured-id', tries: tr, ...e, shiftM: e.fit && e.fit.shiftM, insideFracAt0: e.precision }; }
    let r = await scan(s), tries = 1; const good = (x) => x && x.inView && ((s.kind === 'road') ? x.pts.length >= 30 && x.pts.filter((p) => p[2] > 0.3).length >= 15 : /self/.test(x.centerKind || '')); while (!good(r) && r && r.inView && tries < 4) { for (let k = 0; k < 6; k++) { await ev('window.__lcViewer.scene.render()'); await sleep(900); } r = await scan(s); tries++; } lg(`  ${s.kind}/${view}: settle ${t2 - t1}ms scan ${Date.now() - t2}ms`); if (!r || r.__err) return { cause: 'error:' + (r && r.__err) }; if (!r.proj) return { cause: 'not-projected' }; if (!r.inView) return { cause: 'offscreen' };
    const ringE = r.ring.map((p) => [p[0], p[1]]), fit = fitCloud(r.pts, ringE), j = judgeFit(fit);
    const expU = s.kind === 'building' || s.kind === 'supplement' ? (s.z0 || 0) + (s.h || 0) : null;
    let bands = null; if (s.kind !== 'road') { const sp = splitBands(r.pts, s.z0 || 0, s.h ? expU : null), ff = fitCloud(sp.foot, ringE), rf = fitCloud(sp.roof, ringE); bands = { foot: { ...ff, verdict: judgeFit(ff, 8, 12) }, roof: { ...rf, verdict: judgeFit(rf, 8, 12) }, wallOrOther: r.pts.length - sp.foot.length - sp.roof.length }; }
    return { bands,  tries, centerOk: !!good(r), cause: r.pts.length ? 'measured' : 'no-target-pixels', ppm: r.ppm, pickKinds: r.kinds, dbg: r.dbg, centerKind: r.centerKind, scanned: r.scanned, ...fit, verdict: j, expectedRoofU: expU, dHeight: expU !== null && fit.uMedian !== null && s.h ? r2(fit.uMedian - expU) : null }; };
  try {
    await page.send('Page.navigate', { url: `http://127.0.0.1:${srv.address().port}/mission37g-osaka-24ward-mvp.html?ext45=1${SN ? '&supplement=1' : ''}` });
    R.viewerReadyMs = await until('!!window.__lcViewer && !!window.__mission37g', 90000);
    R.optionReadyMs = await until(`!!document.querySelector('#sel-bldg-ward option[value="${w.code}"]')`, 90000);
    const selectWard = async (v) => { await ev(`(()=>{const s=document.getElementById('sel-bldg-ward');s.value='${v}';s.dispatchEvent(new Event('change'));})()`); };
    await selectWard(w.code);
    R.buildingReadyMs = await until('window.__mission37g.buildingState==="ready"', 120000);
    await until('["ready","no-layers"].includes(window.__mission37g.wardVec&&window.__mission37g.wardVec.state)', 60000);
    if (SN) R.supReadyMs = await until('(()=>{const s=window.__lcSup;return !!s&&s.layer.state==="ready"})()', 90000);
    await until('window.__mission37g.wardVec&&window.__mission37g.wardVec.state==="ready"', 90000);
    R.scene = await ev('JSON.stringify({buildingState:window.__mission37g.buildingState,wardVec:window.__mission37g.wardVec&&{state:window.__mission37g.wardVec.state,layers:window.__mission37g.wardVec.layers}})').then((x) => { try { return JSON.parse(x); } catch { return null; } });
    lg(`scene ${JSON.stringify(R.scene)}`);
    let n = 0; for (const s of samples) { if (Date.now() - T0 > BUDGET) { R.budgetStopped = true; break; } n++; const row = { n, kind: s.kind, heightKnown: !!s.h, views: {} };
      for (const vn of VIEWS) row.views[vn] = await measure(s, vn); R.rows.push(row); save(); lg(`row ${n} ${s.kind}: ${vn3(row)}`); }
    function vn3(row) { return Object.entries(row.views).map(([k, v]) => `${k}=${v.verdict || v.cause}`).join(' '); }
    // 区切替(解除→再選択)後に先頭の建物・道路標本を再測定
    if (!R.budgetStopped) { await selectWard(''); await sleep(4000); await selectWard(w.code); R.afterSwitch = { buildingReadyMs: await until('window.__mission37g.buildingState==="ready"', 120000), rows: [] };
      await until('["ready","no-layers"].includes(window.__mission37g.wardVec&&window.__mission37g.wardVec.state)', 60000);
      for (const s of [bsample[0], rsample[0]].filter(Boolean)) { const row = { kind: s.kind, views: {} }; for (const vn of ['nadir', 'oblique-N']) row.views[vn] = await measure(s, vn); R.afterSwitch.rows.push(row); save(); } }
    const tally = (o, k) => { o[k] = (o[k] || 0) + 1; };
    for (const kind of ['building', 'road', 'supplement']) { const rs = R.rows.filter((r) => r.kind === kind); if (!rs.length) continue; const S = R.summary[kind] = { n: rs.length, byHeightKnown: undefined };
      for (const vn of VIEWS) { const vs = rs.map((r) => r.views[vn]), m = vs.filter((v) => v.cause === 'measured' || v.cause === 'measured-id'); const verd = {}; vs.forEach((v) => tally(verd, v.verdict || v.cause)); const sh = m.map((v) => v.shiftM).filter(Number.isFinite).sort((p, q2) => p - q2), dh = m.map((v) => v.dHeight).filter(Number.isFinite).sort((p, q2) => p - q2), inF = m.map((v) => v.insideFracAt0).filter(Number.isFinite).sort((p, q2) => p - q2);
        const bs = (bn) => { const bb = m.map((v) => v.bands && v.bands[bn]).filter((x) => x && x.n >= 12); const v2 = {}; bb.forEach((x) => tally(v2, x.verdict)); const sh2 = bb.map((x) => x.shiftM).filter(Number.isFinite).sort((p, q2) => p - q2); return { rowsWithBand: bb.length, verdicts: v2, shiftM: { p50: q(sh2, .5), max: sh2.length ? sh2[sh2.length - 1] : null } }; };
        S[vn] = { footBand: kind === 'road' ? undefined : bs('foot'), roofBand: kind === 'road' ? undefined : bs('roof'), measured: m.length, verdicts: verd, shiftM: { p50: q(sh, .5), max: sh.length ? sh[sh.length - 1] : null }, insideFracAt0: { p50: q(inF, .5), min: inF[0] ?? null }, dHeightP50: q(dh, .5) }; } delete S.byHeightKnown; }
    R.ok = R.jsErrors === 0;
  } catch (e) { R.fatal = String(e.message).slice(0, 200); }
  save(); try { await b.close(); } catch {} srv.close(); console.log(JSON.stringify({ out, sampleSizes: R.sampleSizes, scene: R.scene, summary: R.summary, afterSwitch: R.afterSwitch && R.afterSwitch.rows.length, jsErrors: R.jsErrors, fatal: R.fatal || null }, null, 1)); process.exit(0);
}
