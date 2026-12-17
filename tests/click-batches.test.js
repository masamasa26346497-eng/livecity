import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { aggregateBatches } from '../tools/lib/click-batches.js';
const row = (id, cand, s, c, p, m) => ({ chunkId: id, candidates: cand, sampled: s, clicked: c, pickedAsSupplement: p, idMatch: m, panelLabelOk: c });
test('同一chunkIdは最新のみ・重複計上しない', () => {
  const g = aggregateBatches([{ perChunk: [row('A', 5, 2, 2, 2, 2)] }, { perChunk: [row('A', 5, 5, 5, 5, 5)] }], { population: 10, chunkIds: ['A', 'B'] });
  assert.equal(g.sampled, 5); assert.equal(g.chunksFullyChecked, 1); assert.deepEqual(g.chunksPending, ['B']); assert.equal(g.untestedCandidates, 5); assert.equal(g.allCandidatesChecked, false);
});
test('失敗を明示し、失敗があれば全件合格にしない', () => {
  const g = aggregateBatches([{ perChunk: [row('A', 3, 3, 3, 2, 2)] }], { population: 3, chunkIds: ['A'] });
  assert.equal(g.failed.pickMiss, 1); assert.equal(g.failed.idMismatch, 1); assert.equal(g.allCandidatesChecked, false);
});
test('fatalバッチは採用せず pending のまま', () => {
  const g = aggregateBatches([{ fatal: 'x' }], { population: 3, chunkIds: ['A'] }); assert.deepEqual(g.chunksPending, ['A']);
});
test('全件成功かつ未検査0のときだけ allCandidatesChecked', () => {
  const g = aggregateBatches([{ perChunk: [row('A', 3, 3, 3, 3, 3)] }], { population: 3, chunkIds: ['A'] }); assert.equal(g.allCandidatesChecked, true);
});
test('母数に対し未割当候補があれば全件扱いしない', () => {
  const g = aggregateBatches([{ perChunk: [row('A', 3, 3, 3, 3, 3)] }], { population: 5, chunkIds: ['A'] }); assert.equal(g.unassignedToChunks, 2); assert.equal(g.allCandidatesChecked, false);
});
test('ランナーとハーネスの配線(静的)', () => {
  const r = fs.readFileSync('tools/supplement/run-click-batches.mjs', 'utf8'), h = fs.readFileSync('tools/supplement/verify-ward-same-scene.mjs', 'utf8');
  assert.match(r, /--only-chunk-ids/); assert.match(r, /--supplement-only/); assert.match(h, /supplement-only/); assert.doesNotMatch(r, /featureId|fetch\(/);
});
test('only-chunk-ids 外のチャンク行は無視する(他チャンクを検査済みにしない)', () => {
  const g = aggregateBatches([{ batch: { onlyChunkIds: ['A'] }, perChunk: [row('A', 3, 3, 3, 3, 3), row('B', 4, 4, 0, 0, 0)] }], { population: 7, chunkIds: ['A', 'B'] });
  assert.deepEqual(g.chunksPending, ['B']); assert.equal(g.sampled, 3);
});
