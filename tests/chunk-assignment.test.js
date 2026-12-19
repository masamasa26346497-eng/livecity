import test from 'node:test';
import assert from 'node:assert/strict';
import { assignCandidatesToChunks } from '../tools/lib/chunk-assignment.js';
import { aggregateBatches } from '../tools/lib/click-batches.js';
const toLL = (x, z) => ({ lon: x, lat: z });
const chunks = { A: { evalBbox: [0, 0, 10, 10] }, B: { evalBbox: [5, 0, 20, 10] }, C: { evalBbox: null } };
test('先に一致したチャンクが所有し、重なり部は重複計上しない', () => {
  const c = [{ x: 1, z: 1 }, { x: 7, z: 1 }, { x: 15, z: 1 }, { x: 50, z: 1 }];
  const r = assignCandidatesToChunks(c, chunks, toLL);
  assert.deepEqual([r.perChunk.A.length, r.perChunk.B.length, r.assigned, r.unassigned, r.overlapMulti], [2, 1, 3, 1, 1]);
});
test('未実行チャンクの候補も母数に入り、未割当に化けない', () => {
  const agg = aggregateBatches([], { population: 5, chunkIds: ['A', 'B'], chunkCandidates: { A: 2, B: 3 }, assignedTotal: 5 });
  assert.equal(agg.unassignedToChunks, 0); assert.equal(agg.chunksNotRun, 2); assert.equal(agg.chunksFullyChecked, 0);
  assert.equal(agg.perChunk.every((r) => r.full === false), true);
  assert.equal(agg.perChunk.reduce((s, r) => s + r.candidates, 0), 5);
});
test('従来の呼び出し(割当情報なし)は後方互換', () => {
  const agg = aggregateBatches([], { population: 5, chunkIds: ['A'] });
  assert.equal(agg.candidatesAssignedToChunks, 0); assert.equal(agg.unassignedToChunks, 5);
});
test('ハーネス配線: 共有の割当・pick一過性分類・既存密集位置', async () => {
  const fs = await import('node:fs');
  const h = fs.readFileSync(new URL('../tools/supplement/verify-ward-same-scene.mjs', import.meta.url), 'utf8');
  assert.match(h, /assignCandidatesToChunks\(cands, cs\.chunks, toLL\)/);
  assert.match(h, /pick-transient\(click-ok,repick-self\)/);
  assert.match(h, /--existing-dense/);
  assert.doesNotMatch(h, /!sample\.includes\(k\)/);
  const r = fs.readFileSync(new URL('../tools/supplement/run-click-batches.mjs', import.meta.url), 'utf8');
  assert.match(r, /assignedTotal: asg\.assigned/);
});
