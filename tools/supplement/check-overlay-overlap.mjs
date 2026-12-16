#!/usr/bin/env node
// 補完候補 overlay と、本体地図が読む既存建物フットプリント(public/map-data/osaka-city/buildings/<ward>/tile_*.json)の重なりを集計する。
//   node tools/supplement/check-overlay-overlap.mjs --overlay-dir <dir> --buildings-dir <dir> | --existing-jsonl <regen 2025 jsonl(fp)> [--out <新規json>]
// 方式: 候補bbox内の格子点(最大40x40)が既存建物ポリゴン内に入る割合(=面積比の近似)と、最近傍の既存建物までの距離(m)。
// 出力は集計のみ（件数・割合・距離の分布）。ID・座標・形状は出力しない。座標系は両者とも meters-local(znorth-neg-v1)。
import fs from 'node:fs';
import path from 'node:path';
const a = process.argv.slice(2); const opt = (k) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : undefined; };
const ovDir = opt('overlay-dir'), bDir = opt('buildings-dir'), jsonl = opt('existing-jsonl'), outFile = opt('out');
if (!ovDir || (!bDir && !jsonl)) { console.error('usage: --overlay-dir <dir> --buildings-dir <dir> | --existing-jsonl <regen 2025 jsonl(fp)> [--out <new.json>]'); process.exit(2); }
const rd = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const ring = (b) => (Array.isArray(b.polys) ? b.polys[0][0] : b.fp);
const bbox = (r) => r.reduce((m, p) => [Math.min(m[0], p[0]), Math.min(m[1], p[1]), Math.max(m[2], p[0]), Math.max(m[3], p[1])], [Infinity, Infinity, -Infinity, -Infinity]);
export function pip(r, x, z) { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, zi] = r[i], [xj, zj] = r[j]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c; } return c; }
function segDist(px, pz, [x1, z1], [x2, z2]) { const dx = x2 - x1, dz = z2 - z1, l = dx * dx + dz * dz; let t = l ? ((px - x1) * dx + (pz - z1) * dz) / l : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(px - (x1 + t * dx), pz - (z1 + t * dz)); }
const cands = []; const man = rd(path.join(ovDir, 'manifest.json'));
for (const t of man.tiles) for (const b of rd(path.join(ovDir, t.file)).buildings) cands.push({ r: ring(b) });
const existing = [];
if (jsonl) for (const ln of fs.readFileSync(jsonl, 'utf8').split('\n')) { if (!ln) continue; const r = JSON.parse(ln).fp; if (r && r.length > 2) existing.push({ r, bb: bbox(r) }); }
if (bDir) for (const f of fs.readdirSync(bDir)) if (/^tile_-?\d+_-?\d+\.json$/.test(f)) for (const b of rd(path.join(bDir, f)).buildings || []) { const r = ring(b); if (r && r.length > 2) existing.push({ r, bb: bbox(r) }); }
const rows = cands.map((c) => {
  const bb = bbox(c.r); let inside = 0, n = 0, nearest = Infinity;
  const near = existing.filter((e) => e.bb[0] < bb[2] + 30 && e.bb[2] > bb[0] - 30 && e.bb[1] < bb[3] + 30 && e.bb[3] > bb[1] - 30);
  for (let i = 0; i < 40; i++) for (let j = 0; j < 40; j++) {
    const x = bb[0] + ((i + 0.5) / 40) * (bb[2] - bb[0]), z = bb[1] + ((j + 0.5) / 40) * (bb[3] - bb[1]);
    if (!pip(c.r, x, z)) continue; n++; if (near.some((e) => pip(e.r, x, z))) inside++;
  }
  for (const e of near) for (let k = 0; k < e.r.length; k++) for (const p of c.r) nearest = Math.min(nearest, segDist(p[0], p[1], e.r[k], e.r[(k + 1) % e.r.length]));
  return { overlapRatio: n ? inside / n : null, nearestExistingM: Number.isFinite(nearest) ? nearest : null, nearbyExisting: near.length };
});
const R = { measured: true, candidates: cands.length, existingBuildingsLoaded: existing.length, overlapGt50pct: rows.filter((r) => r.overlapRatio > 0.5).length, overlapGt5pct: rows.filter((r) => r.overlapRatio > 0.05).length, nearestUnder1m: rows.filter((r) => r.nearestExistingM !== null && r.nearestExistingM < 1).length, noExistingNearby: rows.filter((r) => r.nearbyExisting === 0).length,
  zeroOverlap: rows.filter((r) => r.overlapRatio === 0).length, nearestExistingM: { min: Math.min(...rows.map((r) => r.nearestExistingM ?? Infinity)), max: Math.max(...rows.map((r) => r.nearestExistingM ?? -Infinity)) },
  note: '近似(40x40格子)。existing=--buildings-dir(旧住吉タイル=PLATEAU2024由来)または --existing-jsonl(2025再生成の既存建物フットプリント)。ID・座標は出力しない' };
if (outFile) fs.writeFileSync(outFile, JSON.stringify(R, null, 1), { flag: 'wx' });
console.log(JSON.stringify(R, null, 1));
