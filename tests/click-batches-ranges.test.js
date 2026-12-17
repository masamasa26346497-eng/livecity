import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { aggregateBatches } from '../tools/lib/click-batches.js';
const b = (range, n, ok = n) => ({ perChunk: [{ chunkId: 'c1', candidates: 10, sampled: n, clicked: n, pickedAsSupplement: ok, idMatch: ok, panelLabelOk: n, range }] });
test('range batches are unioned; complete only when covering all candidates', () => {
  let a = aggregateBatches([b([0, 4], 4), b([4, 8], 4)], { population: 10, chunkIds: ['c1'] });
  assert.equal(a.chunksFullyChecked, 0); assert.equal(a.sampled, 8); assert.deepEqual(a.chunksPending, ['c1']);
  a = aggregateBatches([b([0, 4], 4), b([4, 8], 4), b([8, 10], 2, 1)], { population: 10, chunkIds: ['c1'] });
  assert.equal(a.chunksFullyChecked, 1); assert.equal(a.sampled, 10); assert.equal(a.idMatch, 9); assert.equal(a.allCandidatesChecked, false);
});
test('a gap in ranges keeps the chunk pending (no silent pass)', () => {
  const a = aggregateBatches([b([0, 4], 4), b([6, 10], 4)], { population: 10, chunkIds: ['c1'] });
  assert.equal(a.chunksFullyChecked, 0);
});
test('re-run of the same range is not double counted; fatal batches ignored', () => {
  const a = aggregateBatches([b([0, 5], 5), b([0, 5], 5), { fatal: 'batch-failed', chunks: ['c1'] }, b([5, 10], 5)], { population: 10, chunkIds: ['c1'] });
  assert.equal(a.sampled, 10); assert.equal(a.chunksFullyChecked, 1);
});
test('wiring: verify + runner expose slice options', () => {
  assert.match(fs.readFileSync('tools/supplement/verify-ward-same-scene.mjs', 'utf8'), /candidate-offset/);
  const r = fs.readFileSync('tools/supplement/run-click-batches.mjs', 'utf8'); assert.match(r, /--slice/); assert.match(r, /同一チャンクを繰り返さない/);
});
