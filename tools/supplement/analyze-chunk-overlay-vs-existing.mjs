#!/usr/bin/env node
// 1チャンクの補完候補(overlay)を、同チャンクの元GML由来 existing-2025.jsonl(PLATEAU2025・znorth-neg-v1)と照合し、
// 「既存建物に遮蔽される(重心/内部点が既存輪郭内)」候補を高さ・面積・隔離矩形との関係で分類する。集計と理由コードのみ出力(ID・座標・形状なし)。昇格・削除はしない(recommend-holdのみ)。
//   node tools/supplement/analyze-chunk-overlay-vs-existing.mjs --chunk-dir <ward-run/ward-XXXXX/chunk-MESH> --out <新規json>
import fs from 'node:fs';
import path from 'node:path';
import { pip, ringDist, area, covered } from './analyze-overlap-candidates.mjs';
const bbox = (r) => r.reduce((m, p) => [Math.min(m[0], p[0]), Math.min(m[1], p[1]), Math.max(m[2], p[0]), Math.max(m[3], p[1])], [1e9, 1e9, -1e9, -1e9]);
const ring = (b) => (Array.isArray(b.polys) ? b.polys[0][0] : b.fp);
const centroid = (r) => { const n = r.length - (r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? 1 : 0); let x = 0, z = 0; for (let i = 0; i < n; i++) { x += r[i][0]; z += r[i][1]; } return [x / n, z / n]; };
/** 理由コード。確かでなければ hold */
export function classifyOcclusion({ centroidInside, cov, nCover, areaRatio, existingH, inQuarantine }) {
  if (inQuarantine) return 'near-quarantined-self-intersection-hold';
  if (cov >= 0.5) return 'duplicate-of-existing-2025';
  if (nCover >= 2) return 'split-or-merge-suspect-hold';
  if (centroidInside && cov < 0.5) return 'partial-overlap-existing-covers-centroid-hold';
  if (cov > 0.05) return 'partial-overlap-shape-approximation-hold';
  return 'no-overlap';
}
export function analyze({ cands, existing, quarantineBoxes = [], near = 1 }) {
  const R = { candidates: cands.length, existing2025: existing.length, codes: {}, centroidInsideExisting: 0, cov: { gt50: 0, gt5: 0, gt0: 0, zero: 0 }, nearZero: 0, existingHeightKnownOfCovering: { known: 0, unknown: 0 }, areaRatioBuckets: { lt0_5: 0, '0_5to2': 0, gt2: 0 }, decision: 'recommend-hold(no promotion, no deletion)' };
  for (const c of cands) {
    const bb = bbox(c.r), M = 30;
    const nb = existing.filter((e) => e.bb[0] < bb[2] + M && e.bb[2] > bb[0] - M && e.bb[1] < bb[3] + M && e.bb[3] > bb[1] - M);
    const cov = covered(c.r, nb), [cx, cz] = centroid(c.r);
    const covering = nb.filter((e) => covered(e.r, [{ r: c.r }], 30) > 0.05 || covered(c.r, [e], 30) > 0.05);
    const centroidInside = nb.some((e) => pip(e.r, cx, cz));
    const d = Math.min(1e9, ...nb.map((e) => ringDist(c.r, e.r)));
    const inQ = quarantineBoxes.some((q) => bb[0] < q[2] + 20 && bb[2] > q[0] - 20 && bb[1] < q[3] + 20 && bb[3] > q[1] - 20);
    const code = classifyOcclusion({ centroidInside, cov, nCover: covering.length, inQuarantine: inQ });
    R.codes[code] = (R.codes[code] || 0) + 1;
    if (centroidInside) R.centroidInsideExisting++;
    if (cov > 0.5) R.cov.gt50++; if (cov > 0.05) R.cov.gt5++; if (cov > 0) R.cov.gt0++; else R.cov.zero++;
    if (d < near) R.nearZero++;
    for (const e of covering) { if (Number.isFinite(e.h) && e.h > 0) R.existingHeightKnownOfCovering.known++; else R.existingHeightKnownOfCovering.unknown++; }
    if (covering.length) { const r = area(c.r) / Math.max(1e-6, area(covering[0].r)); if (r < 0.5) R.areaRatioBuckets.lt0_5++; else if (r > 2) R.areaRatioBuckets.gt2++; else R.areaRatioBuckets['0_5to2']++; }
  }
  return R;
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv.slice(2); const opt = (k) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : undefined; };
  const dir = opt('chunk-dir'), out = opt('out');
  if (!dir || !out) { console.error('usage: --chunk-dir <dir> --out <new.json>'); process.exit(2); }
  if (fs.existsSync(out)) { console.error('refusing to overwrite'); process.exit(2); }
  const ovDir = path.join(dir, 'overlay'); const man = JSON.parse(fs.readFileSync(path.join(ovDir, 'manifest.json'), 'utf8'));
  const cands = []; for (const t of man.tiles) for (const b of JSON.parse(fs.readFileSync(path.join(ovDir, t.file), 'utf8')).buildings) { const r = ring(b); if (r && r.length > 2) cands.push({ r }); }
  const existing = []; for (const l of fs.readFileSync(path.join(dir, 'existing-2025.jsonl'), 'utf8').split('\n')) { if (!l) continue; const o = JSON.parse(l); if (o.fp && o.fp.length > 2) existing.push({ r: o.fp, bb: bbox(o.fp), h: o.h }); }
  const qp = path.join(dir, 'existing-2025.quarantine.json'); let qb = [];
  if (fs.existsSync(qp)) { const q = JSON.parse(fs.readFileSync(qp, 'utf8')); qb = (q.boxes || q.rects || []).map((b) => (Array.isArray(b) ? b : b.bbox || [b.minX, b.minZ, b.maxX, b.maxZ])).filter((b) => b && b.length === 4 && b.every(Number.isFinite)); }
  const R = { measured: true, note: '集計と理由コードのみ。ID・座標・形状なし。昇格・削除なし(保留維持)', quarantineBoxes: qb.length, ...analyze({ cands, existing, quarantineBoxes: qb }) };
  fs.writeFileSync(out, JSON.stringify(R, null, 1), { flag: 'wx' }); console.log(JSON.stringify(R, null, 1));
}
