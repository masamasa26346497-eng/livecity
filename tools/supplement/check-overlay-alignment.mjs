#!/usr/bin/env node
// 補完候補 overlay と、本体が実際に読む道路/河川(public/mission37c-layers/<set>/{roads,waterways}.json)・既存PLATEAU建物との位置整合を数値で集計する。
//   node tools/supplement/check-overlay-alignment.mjs --overlay-dir <dir> --layers-dir <dir> --buildings-dir <dir> --eval-bbox lon0,lat0,lon1,lat1 [--out <新規json>]
// 全て meters-local (znorth-neg-v1)。座標変換は変更せず、候補と「同じ評価bbox内の既存PLATEAU建物」を同一指標で比較する（一律平行移動の補正はしない）。
// 指標: 各建物の(a)外周頂点が道路帯(中心線±半幅)に入る割合 (b)重心から最寄り道路中心線までの距離 (c)最寄り河川線までの距離 (d)外周が道路帯/河川線と交差するか。
// 出力は集計のみ（件数・割合・分位）。ID・座標・形状は出さない。道路/河川データが評価範囲を覆わなければ coverage を false にし、未検証と明記する。
import fs from 'node:fs';
import path from 'node:path';
import { makeProjection } from '../../public/supplement-layer/projection.js';
const a = process.argv.slice(2); const opt = (k) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : undefined; };
const ovDir = opt('overlay-dir'), lyDir = opt('layers-dir'), bDir = opt('buildings-dir'), outFile = opt('out');
const bboxLL = (opt('eval-bbox') || '').split(',').map(Number);
if (!ovDir || !lyDir || !bDir || bboxLL.length !== 4 || bboxLL.some(Number.isNaN)) { console.error('usage: --overlay-dir --layers-dir --buildings-dir --eval-bbox lon0,lat0,lon1,lat1 [--out new.json]'); process.exit(2); }
const rd = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const { toLocal } = makeProjection();
const c1 = toLocal(bboxLL[0], bboxLL[1]), c2 = toLocal(bboxLL[2], bboxLL[3]);
const BB = [Math.min(c1.x, c2.x), Math.min(c1.z, c2.z), Math.max(c1.x, c2.x), Math.max(c1.z, c2.z)];
const PAD = 60;
const ring = (b) => (Array.isArray(b.polys) ? b.polys[0][0] : b.fp);
const cen = (r) => { let x = 0, z = 0; for (const p of r) { x += p[0]; z += p[1]; } return [x / r.length, z / r.length]; };
const inBB = (p, pad = 0) => p[0] >= BB[0] - pad && p[0] <= BB[2] + pad && p[1] >= BB[1] - pad && p[1] <= BB[3] + pad;
function segDist(px, pz, [x1, z1], [x2, z2]) { const dx = x2 - x1, dz = z2 - z1, l = dx * dx + dz * dz; let t = l ? ((px - x1) * dx + (pz - z1) * dz) / l : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(px - (x1 + t * dx), pz - (z1 + t * dz)); }
const HALF = { major: 3.75, mid: 2.5, local: 1.5 }; // 本体の道路線幅(px固定)の公称m換算の半幅。判定は公称であり描画幅ではない
// 道路/河川（評価bbox±PAD に頂点を持つ線のみ）
const roadsF = rd(path.join(lyDir, 'roads.json')), waterF = rd(path.join(lyDir, 'waterways.json'));
const lb = roadsF.bboxLocal;
const coverage = !!lb && BB[0] >= lb.minX && BB[2] <= lb.maxX && BB[1] >= lb.minZ && BB[3] <= lb.maxZ;
const lines = (f, halfOf) => (f.features || []).filter((x) => x.kind === 'line' && Array.isArray(x.p) && x.p.some((p) => inBB(p, PAD))).map((x) => ({ p: x.p, half: halfOf(x) }));
const roads = lines(roadsF, (x) => HALF[x.tier] ?? 1.5), water = lines(waterF, () => 1);
const nearest = (pt, ls) => { let d = Infinity, hw = 0; for (const l of ls) for (let i = 0; i + 1 < l.p.length; i++) { const s = segDist(pt[0], pt[1], l.p[i], l.p[i + 1]); if (s < d) { d = s; hw = l.half; } } return { d, hw }; };
function measure(rings) {
  const rows = rings.map((r) => {
    const c = cen(r), nr = nearest(c, roads), nw = nearest(c, water);
    let vin = 0, cross = false, wcross = false;
    for (const p of r) { const q = nearest(p, roads); if (q.d <= q.hw) vin++; const w = nearest(p, water); if (w.d <= 1) wcross = true; if (q.d <= q.hw) cross = true; }
    return { roadD: nr.d, waterD: nw.d, vertexInRoadRatio: vin / r.length, touchesRoadBand: cross, touchesWater: wcross };
  });
  const q = (arr, f) => { const s = [...arr].sort((x, y) => x - y); return s.length ? +s[Math.min(s.length - 1, Math.floor(f * s.length))].toFixed(1) : null; };
  const rd1 = rows.map((x) => x.roadD), wd1 = rows.map((x) => x.waterD);
  return { buildings: rows.length, touchRoadBand: rows.filter((x) => x.touchesRoadBand).length, touchRoadBandRatio: rows.length ? +(rows.filter((x) => x.touchesRoadBand).length / rows.length).toFixed(3) : null,
    meanVertexInRoadRatio: rows.length ? +(rows.reduce((s, x) => s + x.vertexInRoadRatio, 0) / rows.length).toFixed(3) : null,
    centroidToRoadM: { p10: q(rd1, 0.1), p50: q(rd1, 0.5), p90: q(rd1, 0.9), max: q(rd1, 1) }, centroidToWaterM: { p50: q(wd1, 0.5), min: q(wd1, 0) }, within50mWater: wd1.filter((v) => v <= 50).length, within20mWater: wd1.filter((v) => v <= 20).length, touchWater: rows.filter((x) => x.touchesWater).length };
}
const cand = []; const man = rd(path.join(ovDir, 'manifest.json'));
for (const t of man.tiles) for (const b of rd(path.join(ovDir, t.file)).buildings) { const r = ring(b); if (r && r.length > 2 && inBB(cen(r))) cand.push(r); }
const base = [];
for (const f of fs.readdirSync(bDir)) if (/^tile_-?\d+_-?\d+\.json$/.test(f)) for (const b of rd(path.join(bDir, f)).buildings || []) { const r = ring(b); if (r && r.length > 2 && inBB(cen(r))) base.push(r); }
const R = { measured: true, evalBboxLocalM: BB.map((v) => Math.round(v)), roadDataCoversEvalBbox: coverage, roadLinesUsed: roads.length, waterLinesUsed: water.length,
  candidates: measure(cand), existingPlateauSameBbox: measure(base),
  note: '集計のみ。候補と既存PLATEAUを同一指標で比較（同一変換 znorth-neg-v1、補正なし）。道路帯は公称半幅、描画幅ではない。道路/河川=本体が読む mission37c 9tile セット。最寄り距離は重心基準。未検証: 画面投影上の地表クランプ高さ、LOD切替、wardgroups。' };
if (outFile) fs.writeFileSync(outFile, JSON.stringify(R, null, 1), { flag: 'wx' });
console.log(JSON.stringify(R, null, 1));
