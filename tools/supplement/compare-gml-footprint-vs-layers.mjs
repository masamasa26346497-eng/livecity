#!/usr/bin/env node
// Issue #77: 既存道路面/水面に重なる建物の少数標本を、元GML足元ポリゴン(独立再投影)と直接照合する(読み取り専用・集計のみ)。
//   node tools/supplement/compare-gml-footprint-vs-layers.mjs --ward-dir <2025再生成dir> --jsonl <ward.jsonl> --bldg <GML dir>
//        --roads <roads.json> [--water <waterways.json>] [--n 40] [--tileset-leaves 40] [--out <json>]
// 各標本について: (A) 元GMLの足元posListを本ツール独自に znorth-neg-v1 へ投影 → 変換器出力(jsonl fp)との差(頂点最大偏差)
//                 (B) 描画されるGLB頂点(tileset変換→ECEF→局所)との差(fpの各頂点→最寄り描画頂点の最大距離)
//                 (C) fp と道路面/水面の重なり面積(1m格子の点数)。変換前(GML)と変換後(描画)で比較
// ID・座標・形状・パスは出力しない。補正・一律移動なし。
import fs from 'node:fs';
import path from 'node:path';
import { isMainModule } from '../lib/paths.js';
import { pip, listGml } from './build-ward-road-layer.mjs';
import { renderedTile } from './verify-rendered-vs-attrs.mjs';
import { wardRings, pointInWard } from '../lib/ward-chunks.js';

const r2 = (v) => Math.round(v * 100) / 100;
const qs = (arr, p) => { if (!arr.length) return null; const s = [...arr].sort((a, b) => a - b); return r2(s[Math.min(s.length - 1, Math.floor(p * s.length))]); };

export function projectLatLon(lat, lon, p) { return [(lon - p.centerLon) * Math.cos(p.centerLat * Math.PI / 180) * p.metersPerDegree, (p.centerLat - lat) * p.metersPerDegree]; }

/** GML 文字列から gml:id の建物の lod0FootPrint(無ければ GroundSurface)最大リングを [lat,lon] 列で返す */
export function gmlFootprintLatLon(xml, id) {
  const i = xml.indexOf('gml:id="' + id + '"');
  if (i < 0) return null;
  const e = xml.indexOf('</bldg:Building>', i);
  const sec = xml.slice(i, e < 0 ? i + 200000 : e);
  let rings = [...(sec.match(/<bldg:lod0FootPrint>[\s\S]*?<\/bldg:lod0FootPrint>/) || [''])[0].matchAll(/<gml:posList[^>]*>([^<]+)<\/gml:posList>/g)].map((m) => m[1]);
  if (!rings.length) rings = [...sec.matchAll(/<bldg:GroundSurface\b[\s\S]*?<\/bldg:GroundSurface>/g)].flatMap((g) => [...g[0].matchAll(/<gml:posList[^>]*>([^<]+)<\/gml:posList>/g)].map((m) => m[1]));
  let best = null, ba = -1;
  for (const t of rings) {
    const n = t.trim().split(/\s+/).map(Number); const pts = [];
    for (let k = 0; k + 2 < n.length + 0; k += 3) pts.push([n[k], n[k + 1]]);
    let a = 0; for (let k = 0, j = pts.length - 1; k < pts.length; j = k++) a += (pts[j][1] * pts[k][0] - pts[k][1] * pts[j][0]);
    if (Math.abs(a) > ba) { ba = Math.abs(a); best = pts; }
  }
  return best;
}

export function overlapPts(fp, layers, step = 1) {
  let a = 1e18, b = -1e18, c = 1e18, d = -1e18;
  for (const [x, z] of fp) { a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, z); d = Math.max(d, z); }
  let tot = 0, hit = 0;
  for (let x = a; x <= b; x += step) for (let z = c; z <= d; z += step) {
    if (!pip(x, z, fp)) continue; tot++;
    if (layers.some((f) => pip(x, z, f.p) && !(f.h || []).some((h) => pip(x, z, h)))) hit++;
  }
  return { tot, hit };
}
/** 特徴の bbox 格子索引。query(bbox) で交差しうる特徴だけ返す(全走査の O(N*M) を避ける) */
export function indexLayer(features, cell = 100) {
  const grid = new Map();
  features.forEach((f) => { let a = 1e18, b = -1e18, c = 1e18, d = -1e18; for (const [x, z] of f.p) { a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, z); d = Math.max(d, z); } f._bb = [a, b, c, d];
    for (let i = Math.floor(a / cell); i <= Math.floor(b / cell); i++) for (let j = Math.floor(c / cell); j <= Math.floor(d / cell); j++) { const k = i + '_' + j; (grid.get(k) || grid.set(k, []).get(k)).push(f); } });
  return { query(fp) { let a = 1e18, b = -1e18, c = 1e18, d = -1e18; for (const [x, z] of fp) { a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, z); d = Math.max(d, z); }
    const out = new Set(); for (let i = Math.floor(a / cell); i <= Math.floor(b / cell); i++) for (let j = Math.floor(c / cell); j <= Math.floor(d / cell); j++) for (const f of grid.get(i + '_' + j) || []) if (f._bb[1] >= a && f._bb[0] <= b && f._bb[3] >= c && f._bb[2] <= d) out.add(f); return [...out]; } };
}
const hausdorffOneWay = (A, B) => Math.max(...A.map(([x, z]) => Math.min(...B.map(([u, v]) => Math.hypot(x - u, z - v)))));
const centroid = (fp) => [fp.reduce((s, p) => s + p[0], 0) / fp.length, fp.reduce((s, p) => s + p[1], 0) / fp.length];

if (isMainModule(import.meta.url)) {
  const a = process.argv.slice(2), opt = (k, d = null) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
  const wardDir = opt('ward-dir'), jsonl = opt('jsonl'), bldg = opt('bldg'), roadsP = opt('roads');
  if (!wardDir || !jsonl || !bldg || !roadsP) { console.error('usage: --ward-dir --jsonl --bldg --roads [--water] [--n 40] [--out]'); process.exit(2); }
  const N = Number(opt('n', 40));
  const proj = JSON.parse(fs.readFileSync('config/areas/osaka-city.json', 'utf8')).projection;
  const roads = JSON.parse(fs.readFileSync(roadsP, 'utf8')).features;
  const water = opt('water') ? JSON.parse(fs.readFileSync(opt('water'), 'utf8')).features : [];
  const rows = fs.readFileSync(jsonl, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  // 描画対象(tileset 葉の ids)と区ポリゴン(N03)。jsonl には区外の建物も含まれる(読込メッシュ全件)ため、描画対象だけを標本にする。
  const ts = JSON.parse(fs.readFileSync(path.join(wardDir, 'tileset.json'), 'utf8'));
  const leaves = []; (function w(n, anc) { const A = anc.concat([n.transform || null]); if (n.content && n.extras && n.extras.tx !== undefined) leaves.push({ node: n, chain: A }); (n.children || []).forEach((c) => w(c, A)); })(ts.root, []);
  const renderedIds = new Set(); leaves.forEach((lf) => JSON.parse(fs.readFileSync(path.join(wardDir, lf.node.extras.idsUri), 'utf8')).forEach((id) => renderedIds.add(id)));
  let wardCode = opt('ward-code'); if (!wardCode) { try { wardCode = JSON.parse(fs.readFileSync(path.join(wardDir, 'source.json'), 'utf8')).wardCode; } catch { /* 無ければ N03 分類は未実施 */ } }
  let rings = null; try { rings = wardRings(JSON.parse(fs.readFileSync('data/processed/osaka-city/boundaries/administrative-boundaries.json', 'utf8')), wardCode).rings; } catch { rings = null; }
  // 区内外の分類点は mission79-build-ward-2025.cjs と同じ面積重心(頂点平均だと凹形状の区境界上で判定が食い違う)
  const cc = (fp) => { let a = 0, cx = 0, cz = 0; for (let i = 0, j = fp.length - 1; i < fp.length; j = i++) { const f = fp[j][0] * fp[i][1] - fp[i][0] * fp[j][1]; a += f; cx += (fp[j][0] + fp[i][0]) * f; cz += (fp[j][1] + fp[i][1]) * f; } return Math.abs(a) < 1e-6 ? [fp.reduce((s2, q) => s2 + q[0], 0) / fp.length, fp.reduce((s2, q) => s2 + q[1], 0) / fp.length] : [cx / (3 * a), cz / (3 * a)]; };
  const notRendered = { road: { outsideWardN03: 0, insideWardUnexplained: 0, n03Unavailable: 0 }, water: { outsideWardN03: 0, insideWardUnexplained: 0, n03Unavailable: 0 } };
  const noteNR = (kind, r) => { const t = notRendered[kind]; if (!rings) t.n03Unavailable++; else if (pointInWard(cc(r.fp), rings)) t.insideWardUnexplained++; else t.outsideWardN03++; };
  // 標本抽出: jsonl fp が道路面/水面と重なる(格子2m)建物のうち描画対象だけから、等間隔
  const cand = { road: [], water: [] }, rIdx = indexLayer(roads), wIdx = indexLayer(water);
  for (const r of rows) {
    if (!r.fp || r.fp.length < 3) continue;
    if (!renderedIds.has(r.id)) {
      const rl0 = rIdx.query(r.fp); if (rl0.length && overlapPts(r.fp, rl0, 2).hit > 0) noteNR('road', r);
      const wl0 = wIdx.query(r.fp); if (wl0.length && overlapPts(r.fp, wl0, 2).hit > 0) noteNR('water', r);
      continue;
    }
    const rl = rIdx.query(r.fp); if (rl.length) { const v = overlapPts(r.fp, rl, 2); if (v.hit > 0) cand.road.push({ r, ov: v }); }
    const wl = wIdx.query(r.fp); if (wl.length) { const v = overlapPts(r.fp, wl, 2); if (v.hit > 0) cand.water.push({ r, ov: v }); }
  }
  const pick = (L) => { const st = Math.max(1, Math.floor(L.length / N)); return L.filter((_, i) => i % st === 0).slice(0, N); };
  const sample = { road: pick(cand.road), water: pick(cand.water) };
  // 描画頂点: 上で読んだ tileset 葉から id → 頂点
  const rowById = new Map(rows.map((x) => [x.id, x]));
  const wantIds = new Set([...sample.road, ...sample.water].map((s) => s.r.id));
  const rendered = new Map(); // id -> 描画頂点(ID直接対応)
  const whyMissing = new Map(); // id -> 未照合理由
  const tileOf = new Map(); // id -> leaf index via ids files
  leaves.forEach((lf, i) => { const ids = JSON.parse(fs.readFileSync(path.join(wardDir, lf.node.extras.idsUri), 'utf8')); ids.forEach((id) => { if (wantIds.has(id)) tileOf.set(id, i); }); });
  const needLeaves = new Set(tileOf.values());
  const xcheck = { compared: 0, nearestDisagrees: 0 }; // 旧方式(最寄り重心15m)との相違。誤対応の検出用で、成功扱いには使わない
  for (const i of needLeaves) {
    const lf = leaves[i], ids = JSON.parse(fs.readFileSync(path.join(wardDir, lf.node.extras.idsUri), 'utf8'));
    const t = renderedTile(wardDir, lf.node, lf.chain);
    for (const u of t.unmatched) if (wantIds.has(u.id)) whyMissing.set(u.id, u.reason);
    for (const row of t.rows) {
      if (!wantIds.has(row.id)) continue;
      // ID 対応の妥当性: 描画重心と jsonl 重心の距離が大きければ「誤対応疑い」として照合に使わない
      const jr = rowById.get(row.id); const [cx, cz] = jr && jr.fp ? centroid(jr.fp) : [NaN, NaN];
      const d = Math.hypot(cx - row.cx, cz - row.cz);
      xcheck.compared++;
      if (!(d < 15)) { whyMissing.set(row.id, 'id-matched-but-centroid-far(' + (Number.isFinite(d) ? '>=15m' : 'no-jsonl-fp') + ')'); xcheck.nearestDisagrees++; continue; }
      rendered.set(row.id, row.vs);
    }
  }
  for (const id of wantIds) if (!rendered.has(id) && !whyMissing.has(id)) whyMissing.set(id, tileOf.has(id) ? 'in-tile-but-not-returned' : 'id-not-in-any-leaf-ids');
  // 元GML
  const gmlCache = new Map(); const gmls = new Map(listGml(bldg).map((f) => [path.basename(f), f]));
  const out = { schema: 'livecity.gml-footprint-vs-layers/1', provenance: 'measured-in-ci', ward: path.basename(path.resolve(wardDir)), coordinateConvention: 'znorth-neg-v1', sampleSize: { road: sample.road.length, water: sample.water.length }, candidatesOverlapping: { road: cand.road.length, water: cand.water.length }, renderedIds: renderedIds.size, jsonlRows: rows.length, overlappingButNotRendered: notRendered };
  for (const kind of ['road', 'water']) {
    const L = kind === 'road' ? roads : water;
    const A = [], B = [], dC = [], ovG = [], ovJ = [], ovR = [], miss = { gml: 0, rendered: 0 }, ovDiff = [], reasons = {};
    for (const s of sample[kind]) {
      const f = gmls.get(s.r.sourceFile); let g = null;
      if (f) { if (!gmlCache.has(f)) { gmlCache.clear(); gmlCache.set(f, fs.readFileSync(f, 'utf8')); } const ll = gmlFootprintLatLon(gmlCache.get(f), s.r.id); g = ll && ll.map(([la, lo]) => projectLatLon(la, lo, proj)); }
      if (!g || g.length < 3) { miss.gml++; continue; }
      const gp = g.slice(0, g[0][0] === g[g.length - 1][0] && g[0][1] === g[g.length - 1][1] ? -1 : undefined);
      A.push(r2(hausdorffOneWay(gp, s.r.fp))); // GML→jsonl (頂点ごと最寄り)
      const c1 = centroid(gp), c2 = centroid(s.r.fp); dC.push(r2(Math.hypot(c1[0] - c2[0], c1[1] - c2[1])));
      const idx = kind === 'road' ? rIdx : wIdx; const og = overlapPts(gp, idx.query(gp), 1), oj = overlapPts(s.r.fp, idx.query(s.r.fp), 1); ovG.push(og.hit); ovJ.push(oj.hit); ovDiff.push(Math.abs(og.hit - oj.hit));
      const rv = rendered.get(s.r.id);
      if (!rv) { miss.rendered++; const w = whyMissing.get(s.r.id) || 'unknown'; reasons[w] = (reasons[w] || 0) + 1; continue; }
      B.push(r2(hausdorffOneWay(s.r.fp, rv)));
      const sub = rv.filter((_, i) => i % 1 === 0); ovR.push(sub.filter(([x, z]) => (kind === 'road' ? rIdx : wIdx).query([[x, z]]).some((f2) => pip(x, z, f2.p))).length);
    }
    out[kind] = { compared: A.length, missingGml: miss.gml, missingRendered: miss.rendered, missingRenderedReasons: reasons,
      gmlVsConverter_maxVertexDevM: { p50: qs(A, .5), p90: qs(A, .9), max: A.length ? Math.max(...A) : null }, centroidDiffM: { p50: qs(dC, .5), p90: qs(dC, .9), max: dC.length ? Math.max(...dC) : null },
      overlapAreaM2_gml: { p50: qs(ovG, .5), max: ovG.length ? Math.max(...ovG) : null }, overlapAreaM2_converter: { p50: qs(ovJ, .5), max: ovJ.length ? Math.max(...ovJ) : null },
      overlapAbsDiffM2: { p50: qs(ovDiff, .5), max: ovDiff.length ? Math.max(...ovDiff) : null },
      converterVsRenderedMaxDevM: { n: B.length, p50: qs(B, .5), p90: qs(B, .9), max: B.length ? Math.max(...B) : null },
      renderedVertexInLayerCount: { n: ovR.length, p50: qs(ovR, .5) } };
  }
  out.idCorrespondence = { method: 'ids[featureId] 直接対応(最寄り重心推測は使用しない)', ...xcheck };
  out.note = '標本のみ(区全体ではない)。GMLは本ツール独自の再投影(変換器非依存)。重なり面積は1m格子点数≈m²。水面はGSI WA面(河川中心線ではない)で、精度と年代差を含む。補正なし。';
  if (opt('out')) fs.writeFileSync(opt('out'), JSON.stringify(out, null, 1));
  console.log(JSON.stringify(out));
}
