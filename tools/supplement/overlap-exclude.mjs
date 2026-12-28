// 暫定表示(統合overlay)から、同一チャンクの元GML由来 既存2025輪郭と >5% 重なる候補の sourceId を求める(保守側の除外。昇格・削除ではなく「表示しない」だけ)。
// 旭(27117)で、重なり>5% の1棟が `partial-overlap-shape-approximation-hold` と推奨されたのに統合overlay(606棟)へ残っていたため追加(Issue #77)。
// 出力は sourceId の Set(メモリ内のみ)。呼び出し側は件数だけを集計へ出す。
import fs from 'node:fs';
import path from 'node:path';
import { covered } from './analyze-overlap-candidates.mjs';
export const OVERLAP_HOLD_THRESHOLD = 0.05;
const bbox = (r) => r.reduce((m, p) => [Math.min(m[0], p[0]), Math.min(m[1], p[1]), Math.max(m[2], p[0]), Math.max(m[3], p[1])], [1e9, 1e9, -1e9, -1e9]);
const ringOf = (b) => (Array.isArray(b.polys) ? b.polys[0][0] : b.fp);
/** cands: [{sourceId, r}]、existing: [{r, bb}] → >閾値で重なる sourceId */
export function overlapHeldIds(cands, existing, thr = OVERLAP_HOLD_THRESHOLD) {
  const out = new Set(), M = 30;
  for (const c of cands) {
    if (!c.r || c.r.length < 3) continue;
    const bb = bbox(c.r);
    const nb = existing.filter((e) => e.bb[0] < bb[2] + M && e.bb[2] > bb[0] - M && e.bb[1] < bb[3] + M && e.bb[3] > bb[1] - M);
    if (nb.length && covered(c.r, nb) > thr) out.add(String(c.sourceId));
  }
  return out;
}
/** 1チャンクのディレクトリ(overlay/ と existing-2025.jsonl)から。既存輪郭が無いチャンクは何も除外しない(=判定不能を黙って通すのではなく、件数 missingExisting で返す)。 */
export function overlapHeldIdsForChunk(chunkDir, thr) {
  const mp = path.join(chunkDir, 'overlay', 'manifest.json'), ep = path.join(chunkDir, 'existing-2025.jsonl');
  if (!fs.existsSync(mp)) return { ids: new Set(), missingExisting: 0 };
  if (!fs.existsSync(ep)) return { ids: new Set(), missingExisting: 1 };
  const cands = [];
  for (const t of JSON.parse(fs.readFileSync(mp, 'utf8')).tiles || []) for (const b of JSON.parse(fs.readFileSync(path.join(chunkDir, 'overlay', t.file), 'utf8')).buildings || []) cands.push({ sourceId: b.sourceId, r: ringOf(b) });
  const existing = []; for (const l of fs.readFileSync(ep, 'utf8').split('\n')) { if (!l) continue; const o = JSON.parse(l); if (o.fp && o.fp.length > 2) existing.push({ r: o.fp, bb: bbox(o.fp) }); }
  return { ids: overlapHeldIds(cands, existing, thr), missingExisting: 0 };
}
