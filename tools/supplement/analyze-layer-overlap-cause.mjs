#!/usr/bin/env node
// Issue #77: 補完輪郭の道路面/水面 >5% 重なり保留の原因を、既存建物(2025 jsonl)と【同一指標】(輪郭内2m格子点が面に入る率>5%の輪郭割合)で比較する。
//   node tools/supplement/analyze-layer-overlap-cause.mjs --overlay-dir <d> --layers-dir <d> --existing-jsonl <fukushima.jsonl> --out <新規.json>
// 出力は集計のみ(ID/座標/形状なし)。補正・移動なし。重心in道路率(別指標)と補完の面積率は直接比較しない。
import fs from 'node:fs';
import path from 'node:path';
const a = process.argv.slice(2), opt = (k) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : undefined; };
const ov = opt('overlay-dir'), ly = opt('layers-dir'), ex = opt('existing-jsonl'), out = opt('out');
if (!ov || !ly || !ex || !out) { console.error('usage'); process.exit(2); }
if (fs.existsSync(out)) { console.error('out exists'); process.exit(2); }
const rd = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const CELL = 50;
const polysOf = (f) => (rd(path.join(ly, f)).features || []).filter((x) => x.kind === 'area' && Array.isArray(x.p) && x.p.length >= 3).map((x) => x.p);
const inPoly = (x, z, p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [xi, zi] = p[i], [xj, zj] = p[j]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c; } return c; };
function index(polys) { const g = new Map(); polys.forEach((p, i) => { let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const [x, z] of p) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) { const k = cx + ',' + cz; (g.get(k) || g.set(k, []).get(k)).push(i); } }); return { g, polys }; }
const hit = (ix, x, z) => { for (const i of ix.g.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL)) || []) if (inPoly(x, z, ix.polys[i])) return true; return false; };
const R = index(polysOf('roads.json')), W = index(polysOf('waterways.json'));
const bbox = (r) => { let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const [x, z] of r) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } return [x0, z0, x1, z1]; };
function stat(r, ix) { const [x0, z0, x1, z1] = bbox(r); let n = 0, h = 0; for (let x = x0; x <= x1; x += 2) for (let z = z0; z <= z1; z += 2) if (inPoly(x, z, r)) { n++; if (hit(ix, x, z)) h++; } if (!n) { const cx = r.reduce((u, p) => u + p[0], 0) / r.length, cz = r.reduce((u, p) => u + p[1], 0) / r.length; n = 1; h = hit(ix, cx, cz) ? 1 : 0; } const area = n * 4; return { frac: h / n, area }; }
const ovRings = []; for (const f of fs.readdirSync(ov)) { if (!/^tile_/.test(f)) continue; for (const b of rd(path.join(ov, f)).buildings || []) { const r = b.polys?.[0]?.[0] || b.fp; if (r && r.length >= 3) ovRings.push(r); } }
const bb = ovRings.map(bbox); const M = 200; const ox0 = Math.min(...bb.map((b) => b[0])) - M, oz0 = Math.min(...bb.map((b) => b[1])) - M, ox1 = Math.max(...bb.map((b) => b[2])) + M, oz1 = Math.max(...bb.map((b) => b[3])) + M;
const exRings = []; for (const l of fs.readFileSync(ex, 'utf8').split('\n')) { if (!l) continue; const o = JSON.parse(l); const r = o.fp; if (!r || r.length < 3) continue; const b = bbox(r); if (b[0] < ox0 || b[2] > ox1 || b[1] < oz0 || b[3] > oz1) continue; exRings.push(r); }
const bins = (arr) => ({ '0': arr.filter((f) => f === 0).length, '0-5%': arr.filter((f) => f > 0 && f <= 0.05).length, '5-20%': arr.filter((f) => f > 0.05 && f <= 0.2).length, '20-50%': arr.filter((f) => f > 0.2 && f <= 0.5).length, '>50%': arr.filter((f) => f > 0.5).length });
const med = (v) => { const s = [...v].sort((p, q) => p - q); return s.length ? s[Math.floor(s.length / 2)] : null; };
function summarize(rings, name) { const rs = rings.map((r) => ({ r, ...{ road: stat(r, R), water: stat(r, W) } })); const gt = (k) => rs.filter((x) => x[k].frac > 0.05);
  const small = rs.filter((x) => x.road.area < 40);
  return { set: name, count: rs.length, roadGt5pct: gt('road').length, roadGt5pctRate: +(gt('road').length / rs.length).toFixed(4), waterGt5pct: gt('water').length, waterGt5pctRate: +(gt('water').length / rs.length).toFixed(4),
    roadFracBins: bins(rs.map((x) => x.road.frac)), medianAreaM2_all: med(rs.map((x) => x.road.area)), medianAreaM2_roadGt5: med(gt('road').map((x) => x.road.area)), roadGt5_wholeWithin50pct_or_more: gt('road').filter((x) => x.road.frac > 0.5).length, smallUnder40m2Count: small.length, smallUnder40m2RoadGt5: small.filter((x) => x.road.frac > 0.05).length }; }
const j = { schema: 'livecity.layer-overlap-cause/1', provenance: 'measured-in-ci', coordinateConvention: 'znorth-neg-v1', metric: '輪郭内2m格子点が面に入る率>5%の輪郭数(補完・既存で同一指標)', existingWindow: 'overlay bbox+200m', overlay: summarize(ovRings, 'supplement-overlay'), existing: summarize(exRings, 'existing-2025'),
  note: '同一指標の比較のみ。重心in道路率(別指標)とは直接比較しない。補正・移動なし。保留は昇格・削除しない。' };
fs.writeFileSync(out, JSON.stringify(j, null, 1) + '\n'); console.log(JSON.stringify(j));
