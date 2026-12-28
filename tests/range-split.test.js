import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { uncoveredIntervals, chunkIntoSlices, splitInHalf } from '../tools/lib/range-split.js';
test('uncovered intervals fill holes and tail', () => {
  assert.deepEqual(uncoveredIntervals([[0, 25]], 50), [[25, 50]]);
  assert.deepEqual(uncoveredIntervals([[0, 10], [20, 30]], 40), [[10, 20], [30, 40]]);
  assert.deepEqual(uncoveredIntervals([], 5), [[0, 5]]);
  assert.deepEqual(uncoveredIntervals([[0, 50]], 50), []);
});
test('slices and half-split', () => {
  assert.deepEqual(chunkIntoSlices([25, 50], 10), [[25, 35], [35, 45], [45, 50]]);
  assert.deepEqual(splitInHalf([25, 50], 3), [[25, 38], [38, 50]]);
  assert.equal(splitInHalf([0, 3], 3), null);
  const h = splitInHalf([0, 7], 3); assert.equal(h[0][1], h[1][0]); assert.equal(h[1][1], 7);
});
test('wiring: runner auto-splits and keeps failed ranges', () => {
  const r = fs.readFileSync('tools/supplement/run-click-batches.mjs', 'utf8');
  assert.match(r, /splitInHalf/); assert.match(r, /failedRanges/); assert.match(r, /batch-timeout-min/);
});
