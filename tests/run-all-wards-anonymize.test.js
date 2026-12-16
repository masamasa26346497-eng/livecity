import test from 'node:test';
import assert from 'node:assert/strict';
import { anonymize, isWardComplete } from '../tools/supplement/run-all-wards.mjs';

const summary = { ward: 'X', boundary: { source: 'N03', referenceDate: '2026-01-01', kind: 'official-n03', path: '/abs/secret' }, wardBbox: [135.1, 34.1, 135.2, 34.2], chunksTotal: 3, chunksDone: 3, chunksNotRun: 0,
  mergedOverlay: { buildings: 5, outsideWard: 2, duplicates: 1, publishable: false, dir: '/abs/temp' }, inWardTotals: { provisionalNew: 5 } };
test('anonymize: bbox/絶対パス/入れ子overlayを出さず件数のみ', () => {
  const o = anonymize('27119', summary, { chunks: { 51357309: { status: 'done' } } });
  const j = JSON.stringify(o);
  assert.ok(!('wardBbox' in o) && !('mergedOverlay' in o));
  assert.ok(!j.includes('135.1') && !j.includes('/abs/'));
  assert.deepEqual(o.mergedOverlayCounts, { buildings: 5, outsideWardCentroid: 2, duplicateIds: 1 });
  assert.equal(o.publishable, false);
});
test('isWardComplete: 失敗/予算スキップ/未実行は完了扱いにしない', () => {
  const ok = { chunksTotal: 3, chunksDone: 3, chunksNotJudgeable: 0, chunksFailed: 0, chunksSkippedBudget: 0, chunksNotRun: 0, chunkStatus: { done: 3 } };
  assert.equal(isWardComplete(ok), true);
  // 判定不能(lock外)・converter-skip停止は完了ではない
  assert.equal(isWardComplete({ ...ok, chunksDone: 2, chunksNotJudgeable: 1, chunkStatus: { done: 2, 'not-judgeable': 1 } }), false);
  assert.equal(isWardComplete({ ...ok, chunksDone: 2, chunksBlockedConverterSkip: 1, chunkStatus: { done: 2, 'blocked-converter-skip': 1 } }), false);
  assert.equal(isWardComplete({ ...ok, chunksTotal: 0, chunksDone: 0 }), false);
  assert.equal(isWardComplete({ ...ok, chunksFailed: 1, chunksDone: 1 }), false);
  assert.equal(isWardComplete({ ...ok, chunksSkippedBudget: 1, chunksDone: 1 }), false);
  assert.equal(isWardComplete({ ...ok, chunksNotRun: 1 }), false);
  assert.equal(isWardComplete(null), false);
});
