import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { overlapHeldIds, OVERLAP_HOLD_THRESHOLD } from '../tools/supplement/overlap-exclude.mjs';
const sq = (x, z, s) => [[x, z], [x + s, z], [x + s, z + s], [x, z + s], [x, z]];
const bb = (r) => [Math.min(...r.map((p) => p[0])), Math.min(...r.map((p) => p[1])), Math.max(...r.map((p) => p[0])), Math.max(...r.map((p) => p[1]))];
const ex = (r) => ({ r, bb: bb(r) });
test('既存輪郭と >5% 重なる候補だけが除外対象。離れた候補・僅かな接触は対象外(fixture)', () => {
  const existing = [ex(sq(0, 0, 10))];
  const cands = [
    { sourceId: 'overlap', r: sq(5, 0, 10) },      // 約50%重なる
    { sourceId: 'far', r: sq(100, 100, 10) },      // 離れている
    { sourceId: 'adjacent', r: sq(10.01, 0, 10) }, // 隣接のみ(重なり0)
  ];
  const held = overlapHeldIds(cands, existing);
  assert.deepEqual([...held].sort(), ['overlap']);
  assert.equal(OVERLAP_HOLD_THRESHOLD, 0.05);
});
test('run-ward-chunks が統合前に除外を配線し、件数だけを集計へ出す', () => {
  const src = fs.readFileSync(new URL('../tools/supplement/run-ward-chunks.mjs', import.meta.url), 'utf8');
  assert.match(src, /overlapHeldIdsForChunk/); assert.match(src, /excl\.add\(x\)/); assert.match(src, /heldByExistingOverlapGt5SourceIds: overlapHeld\.size/);
  const all = fs.readFileSync(new URL('../tools/supplement/run-all-wards.mjs', import.meta.url), 'utf8');
  assert.match(all, /heldByExistingOverlapGt5SourceIds/);
});
