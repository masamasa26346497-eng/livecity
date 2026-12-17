#!/usr/bin/env node
// 隣接2区の旧タイル(2024由来)で、区境界をまたぐ二重建物（同一ID／フットプリント重なり）を数える。集計のみ（ID・座標は出さない）。
//   node tools/supplement/check-ward-boundary-dup.mjs --a <tilesDirA> --b <tilesDirB> [--out new.json]
import fs from 'node:fs';
import path from 'node:path';
const a = process.argv.slice(2); const opt = (k) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : undefined; };
const A = opt('a'), B = opt('b'), out = opt('out');
if (!A || !B) { console.error('usage: --a dir --b dir [--out new.json]'); process.exit(2); }
const load = (d) => { const r = []; for (const f of fs.readdirSync(d)) if (/^tile_.*\.json$/.test(f)) for (const b of JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')).buildings || []) r.push(b); return r; };
const bb = (fp) => { let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const p of fp) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); } return [x0, z0, x1, z1]; };
const bA = load(A), bB = load(B);
const idsA = new Set(bA.map((b) => b.id)); const sameId = bB.filter((b) => idsA.has(b.id)).length;
// 40m格子で近傍比較（bbox 重なり率 = 交差面積 / 小さい方の面積）
const CELL = 40, grid = new Map();
const rec = bA.map((b) => ({ b: bb(b.fp) })); 
rec.forEach((r, i) => { for (let x = Math.floor(r.b[0] / CELL); x <= Math.floor(r.b[2] / CELL); x++) for (let z = Math.floor(r.b[1] / CELL); z <= Math.floor(r.b[3] / CELL); z++) { const k = x + ',' + z; (grid.get(k) || grid.set(k, []).get(k)).push(i); } });
let gt50 = 0, gt5 = 0, checked = 0;
for (const bo of bB) {
  const r = bb(bo.fp); const seen = new Set(); let best = 0;
  for (let x = Math.floor(r[0] / CELL); x <= Math.floor(r[2] / CELL); x++) for (let z = Math.floor(r[1] / CELL); z <= Math.floor(r[3] / CELL); z++) for (const i of grid.get(x + ',' + z) || []) {
    if (seen.has(i)) continue; seen.add(i); const q = rec[i].b;
    const w = Math.min(r[2], q[2]) - Math.max(r[0], q[0]), h = Math.min(r[3], q[3]) - Math.max(r[1], q[1]); if (w <= 0 || h <= 0) continue;
    const ar = Math.min((r[2] - r[0]) * (r[3] - r[1]), (q[2] - q[0]) * (q[3] - q[1])); if (ar > 0) best = Math.max(best, w * h / ar);
  }
  checked++; if (best > 0.5) gt50++; if (best > 0.05) gt5++;
}
const res = { schema: 'livecity.ward-boundary-dup/1', source: 'legacy-2024-tiles (repo ward-poc)', buildingsA: bA.length, buildingsB: bB.length, sameIdAcrossWards: sameId, bboxOverlapGt50pct: gt50, bboxOverlapGt5pct: gt5, checkedB: checked, note: 'bbox近似。ID・座標は出力しない' };
console.log(JSON.stringify(res, null, 1));
if (out) { if (fs.existsSync(out)) { console.error('refuse overwrite'); process.exit(3); } fs.writeFileSync(out, JSON.stringify(res, null, 1)); }
