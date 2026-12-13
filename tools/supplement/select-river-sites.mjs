#!/usr/bin/env node
// 本体が読む河川線(waterways.json の line)から --within m 以内にある補完候補を数え、評価bbox案(local m)を出力する。集計のみ。ID・個別座標は出さない。
//   node tools/supplement/select-river-sites.mjs --overlay-dir <dir> --layers-dir <dir> [--within 50] [--out <新規json>]
import fs from 'node:fs'; import path from 'node:path';
const a = process.argv.slice(2); const opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const ov = opt('overlay-dir'), ly = opt('layers-dir'), W = +opt('within', 50), out = opt('out');
if (!ov || !ly) { console.error('usage: --overlay-dir --layers-dir [--within 50] [--out new.json]'); process.exit(2); }
const rd = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const water = rd(path.join(ly, 'waterways.json')).features.filter((f) => f.kind === 'line' && Array.isArray(f.p));
const seg = (px, pz, [x1, z1], [x2, z2]) => { const dx = x2 - x1, dz = z2 - z1, l = dx * dx + dz * dz; let t = l ? ((px - x1) * dx + (pz - z1) * dz) / l : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(px - x1 - t * dx, pz - z1 - t * dz); };
const dist = (x, z) => { let d = Infinity; for (const f of water) for (let i = 0; i + 1 < f.p.length; i++) d = Math.min(d, seg(x, z, f.p[i], f.p[i + 1])); return d; };
const man = rd(path.join(ov, 'manifest.json')); const near = []; let total = 0;
for (const t of man.tiles) for (const b of rd(path.join(ov, t.file)).buildings) {
  const r = Array.isArray(b.polys) ? b.polys[0][0] : b.fp; if (!r || r.length < 3) continue; total++;
  let x = 0, z = 0; for (const p of r) { x += p[0]; z += p[1]; } x /= r.length; z /= r.length; const d = dist(x, z); if (d <= W) near.push({ x, z, d });
}
// 近接候補を 200m 格子に集約し、候補数の多い格子を評価bbox案とする（格子±100m）
const cells = new Map(); for (const n of near) { const k = Math.floor(n.x / 200) + ',' + Math.floor(n.z / 200); cells.set(k, (cells.get(k) || 0) + 1); }
const top = [...cells].sort((p, q) => q[1] - p[1]).slice(0, 5).map(([k, c]) => { const [i, j] = k.split(',').map(Number); return { candidatesWithin: c, bboxLocalM: [i * 200 - 100, j * 200 - 100, i * 200 + 300, j * 200 + 300] }; });
const q = (arr, f) => { const s = [...arr].sort((x, y) => x - y); return s.length ? +s[Math.min(s.length - 1, Math.floor(f * s.length))].toFixed(1) : null; };
const R = { totalCandidates: total, waterLines: water.length, withinM: W, candidatesWithin: near.length, distP50: q(near.map((n) => n.d), 0.5), topSites: top };
if (out) fs.writeFileSync(out, JSON.stringify(R, null, 1), { flag: 'wx' }); console.log(JSON.stringify(R, null, 1));
