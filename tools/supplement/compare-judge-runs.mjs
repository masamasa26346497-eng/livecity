#!/usr/bin/env node
// 判定ロジック版の前後で、同一固定入力(同じキャッシュGML)の2つの ward-run ディレクトリを比べる。
// 「後だけに現れた暫定新規」が既存2025輪郭と重なっていないか(誤採用の疑い)を集計する。出力は件数と理由コードのみ(ID・座標・形状なし)。昇格・削除なし。
//   node tools/supplement/compare-judge-runs.mjs --before <ward-run dir> --after <ward-run dir> --out <新規.json>
// 各 ward-run dir は chunk-*/overlay と chunk-*/existing-2025.jsonl を持つこと(--keep-cache 相当)。
import fs from 'node:fs';
import path from 'node:path';
import { classifyOcclusion } from './analyze-chunk-overlay-vs-existing.mjs';
import { pip, covered } from './analyze-overlap-candidates.mjs';

const bbox = (r) => r.reduce((m, p) => [Math.min(m[0], p[0]), Math.min(m[1], p[1]), Math.max(m[2], p[0]), Math.max(m[3], p[1])], [1e9, 1e9, -1e9, -1e9]);
const ring = (b) => (Array.isArray(b.polys) ? b.polys[0][0] : b.fp);
const centroid = (r) => { const n = r.length - (r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? 1 : 0); let x = 0, z = 0; for (let i = 0; i < n; i++) { x += r[i][0]; z += r[i][1]; } return [x / n, z / n]; };

/** ward-run dir → Map(sourceId → {r, chunk}) と チャンクごとの既存輪郭 */
export function loadRun(dir) {
  const cands = new Map(), existing = {};
  for (const ch of fs.readdirSync(dir).filter((n) => n.startsWith('chunk-'))) {
    const cd = path.join(dir, ch), ovDir = path.join(cd, 'overlay'), mp = path.join(ovDir, 'manifest.json');
    if (!fs.existsSync(mp)) continue;
    const man = JSON.parse(fs.readFileSync(mp, 'utf8'));
    for (const t of man.tiles || []) for (const b of JSON.parse(fs.readFileSync(path.join(ovDir, t.file), 'utf8')).buildings || []) {
      const r = ring(b); if (!r || r.length < 3 || !b.sourceId) continue;
      if (!cands.has(b.sourceId)) cands.set(b.sourceId, { r, chunk: ch });
    }
    const ep = path.join(cd, 'existing-2025.jsonl');
    if (fs.existsSync(ep)) { const ex = []; for (const l of fs.readFileSync(ep, 'utf8').split('\n')) { if (!l) continue; const o = JSON.parse(l); if (o.fp && o.fp.length > 2) ex.push({ r: o.fp, bb: bbox(o.fp) }); } existing[ch] = ex; }
  }
  return { cands, existing };
}
export function compare(before, after) {
  const onlyAfter = [], onlyBefore = []; let both = 0;
  for (const [id, c] of after.cands) { if (before.cands.has(id)) both++; else onlyAfter.push(c); }
  for (const id of before.cands.keys()) if (!after.cands.has(id)) onlyBefore.push(id);
  const R = { before: before.cands.size, after: after.cands.size, both, onlyAfter: onlyAfter.length, onlyBefore: onlyBefore.length, onlyAfterCodes: {}, onlyAfterCov: { gt50: 0, gt5: 0, gt0: 0, zero: 0 }, onlyAfterCentroidInsideExisting: 0, onlyAfterWithoutExistingData: 0 };
  for (const c of onlyAfter) {
    const ex = after.existing[c.chunk]; if (!ex) { R.onlyAfterWithoutExistingData++; continue; }
    const bb = bbox(c.r), M = 30, nb = ex.filter((e) => e.bb[0] < bb[2] + M && e.bb[2] > bb[0] - M && e.bb[1] < bb[3] + M && e.bb[3] > bb[1] - M);
    const cov = covered(c.r, nb), [cx, cz] = centroid(c.r), centroidInside = nb.some((e) => pip(e.r, cx, cz));
    const covering = nb.filter((e) => covered(e.r, [{ r: c.r }], 30) > 0.05 || covered(c.r, [e], 30) > 0.05);
    const code = classifyOcclusion({ centroidInside, cov, nCover: covering.length, inQuarantine: false });
    R.onlyAfterCodes[code] = (R.onlyAfterCodes[code] || 0) + 1;
    if (centroidInside) R.onlyAfterCentroidInsideExisting++;
    if (cov > 0.5) R.onlyAfterCov.gt50++; if (cov > 0.05) R.onlyAfterCov.gt5++; if (cov > 0) R.onlyAfterCov.gt0++; else R.onlyAfterCov.zero++;
  }
  return R;
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv.slice(2), opt = (k) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : undefined; };
  const [b, f, out] = [opt('before'), opt('after'), opt('out')];
  if (!b || !f || !out) { console.error('usage: --before <dir> --after <dir> --out <new.json>'); process.exit(2); }
  if (fs.existsSync(out)) { console.error('refusing to overwrite'); process.exit(2); }
  const R = { measured: true, note: '集計と理由コードのみ。ID・座標・形状なし。昇格・削除なし', ...compare(loadRun(b), loadRun(f)) };
  fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, JSON.stringify(R, null, 1), { flag: 'wx' }); console.log(JSON.stringify(R, null, 1));
}
