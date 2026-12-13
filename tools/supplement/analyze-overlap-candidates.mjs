#!/usr/bin/env node
// 旧PLATEAU2024住吉タイルとの重なり>5%の補完候補、および最近傍が近い候補を、PLATEAU2025の元GML由来 existing-2025.jsonl と同一座標系(znorth-neg-v1)で再比較し、
// 「重複/分棟合棟/図形近似/保留」の疑いを分類する。出力は集計＋候補ごとの分類理由コードのみ（ID・座標・形状は出さない）。判断が確かでなければ hold。昇格はしない。
//   node tools/supplement/analyze-overlap-candidates.mjs --overlay-dir <merged> --old-dir <2024 tiles> --chunks-dir <ward-run/sumiyoshi> --out <新規json> [--near-m 1]
import fs from 'node:fs';
import path from 'node:path';
const a = process.argv.slice(2); const opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const rd = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const ring = (b) => (Array.isArray(b.polys) ? b.polys[0][0] : b.fp);
const bbox = (r) => r.reduce((m, p) => [Math.min(m[0], p[0]), Math.min(m[1], p[1]), Math.max(m[2], p[0]), Math.max(m[3], p[1])], [1e9, 1e9, -1e9, -1e9]);
export function pip(r, x, z) { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, zi] = r[i], [xj, zj] = r[j]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c; } return c; }
function segDist(px, pz, [x1, z1], [x2, z2]) { const dx = x2 - x1, dz = z2 - z1, l = dx * dx + dz * dz; let t = l ? ((px - x1) * dx + (pz - z1) * dz) / l : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(px - (x1 + t * dx), pz - (z1 + t * dz)); }
export function ringDist(r, q) { let d = 1e9; for (const p of r.slice(0, -1)) for (let i = 0; i < q.length; i++) d = Math.min(d, segDist(p[0], p[1], q[i], q[(i + 1) % q.length])); return d; }
export function area(r) { let s = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += r[j][0] * r[i][1] - r[i][0] * r[j][1]; return Math.abs(s) / 2; }
/** 格子サンプルで候補面積のうち e に覆われる割合 */
export function covered(c, es, N = 60) { const bb = bbox(c); let n = 0, k = 0; for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { const x = bb[0] + ((i + 0.5) / N) * (bb[2] - bb[0]), z = bb[1] + ((j + 0.5) / N) * (bb[3] - bb[1]); if (!pip(c, x, z)) continue; n++; if (es.some((e) => pip(e.r, x, z))) k++; } return n ? k / n : 0; }
/** 理由コード。確かでなければ hold-unclear */
export function classify({ cov24, cov25, n25, areaRatio, near25 }) {
  if (cov25 >= 0.5) return 'duplicate-of-2025-existing';
  if (n25 >= 2 && cov25 > 0.05) return 'split-or-merge-suspect';
  if (cov25 > 0.05 && cov25 < 0.5) return 'partial-overlap-shape-approximation-suspect';
  if (cov24 > 0.05 && cov25 <= 0.05) return 'overlaps-2024-only-possible-rebuild-or-2024-artifact';
  if (near25 < 1) return 'adjacent-touching-hold';
  return 'hold-unclear';
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const ovDir = opt('overlay-dir'), oldDir = opt('old-dir'), chunks = opt('chunks-dir'), outFile = opt('out'), NEAR = Number(opt('near-m', 1));
  if (!ovDir || !oldDir || !chunks || !outFile) { console.error('usage: --overlay-dir --old-dir --chunks-dir --out <new.json>'); process.exit(2); }
  if (fs.existsSync(outFile)) { console.error('refusing to overwrite'); process.exit(2); }
  const cands = []; const man = rd(path.join(ovDir, 'manifest.json'));
  for (const t of man.tiles) for (const b of rd(path.join(ovDir, t.file)).buildings) cands.push({ r: ring(b) });
  const old = []; for (const f of fs.readdirSync(oldDir)) if (/^tile_-?\d+_-?\d+\.json$/.test(f)) for (const b of rd(path.join(oldDir, f)).buildings || []) { const r = ring(b); if (r && r.length > 2) old.push({ r, bb: bbox(r) }); }
  const new25 = new Map(); for (const d of fs.readdirSync(chunks)) { const p = path.join(chunks, d, 'existing-2025.jsonl'); if (!/^chunk-/.test(d) || !fs.existsSync(p)) continue; for (const l of fs.readFileSync(p, 'utf8').split('\n')) { if (!l) continue; const o = JSON.parse(l); if (o.fp && o.fp.length > 2 && !new25.has(o.id)) new25.set(o.id, { r: o.fp, bb: bbox(o.fp) }); } }
  const e25 = [...new25.values()];
  const near = (arr, bb, m) => arr.filter((e) => e.bb[0] < bb[2] + m && e.bb[2] > bb[0] - m && e.bb[1] < bb[3] + m && e.bb[3] > bb[1] - m);
  const R = { measured: true, candidates: cands.length, old2024Buildings: old.length, plateau2025Buildings: e25.length, note: '集計と理由コードのみ。ID・座標・形状なし。昇格・採用はしない', flagged: [], codes: {}, nearZero: { thresholdM: NEAR, vs2024: 0, vs2025: 0 }, overlapBuckets: { gt50pct2024: 0, gt5pct2024: 0, gt5pct2025: 0, gt50pct2025: 0 } };
  for (const c of cands) {
    const bb = bbox(c.r); const n24 = near(old, bb, 30), n25 = near(e25, bb, 30);
    const cov24 = covered(c.r, n24), cov25 = covered(c.r, n25);
    const d24 = Math.min(1e9, ...n24.map((e) => ringDist(c.r, e.r))), d25 = Math.min(1e9, ...n25.map((e) => ringDist(c.r, e.r)));
    if (cov24 > 0.5) R.overlapBuckets.gt50pct2024++; if (cov24 > 0.05) R.overlapBuckets.gt5pct2024++; if (cov25 > 0.05) R.overlapBuckets.gt5pct2025++; if (cov25 > 0.5) R.overlapBuckets.gt50pct2025++;
    if (d24 < NEAR) R.nearZero.vs2024++; if (d25 < NEAR) R.nearZero.vs2025++;
    if (cov24 > 0.05 || cov25 > 0.05 || d25 < NEAR) {
      const ov = n25.filter((e) => covered(e.r, [{ r: c.r }], 30) > 0.05);
      const code = classify({ cov24, cov25, n25: ov.length, areaRatio: ov.length ? area(c.r) / area(ov[0].r) : null, near25: d25 });
      R.codes[code] = (R.codes[code] || 0) + 1;
      R.flagged.push({ code, overlap2024Pct: Math.round(cov24 * 100), overlap2025Pct: Math.round(cov25 * 100), overlapping2025Count: ov.length, nearest2025M: Math.round(d25 * 10) / 10, nearest2024M: Math.round(d24 * 10) / 10, decision: 'recommend-hold' });
    }
  }
  fs.writeFileSync(outFile, JSON.stringify(R, null, 1), { flag: 'wx' }); console.log(JSON.stringify(R, null, 1));
}
