import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRows, toMarkdown } from '../tools/supplement/ward24-acceptance.mjs';
test('未測定は0にせず、ブラウザ未検証の区は完了にしない', () => {
  const man = { wards: [{ code: '1', name: 'A', repoTiles: { present: false } }, { code: '2', name: 'B', repoTiles: { present: true, buildings: 7 } }] };
  const agg = { 2: { chunksDone: 3, chunksTotal: 3, inWardTotals: { overtureInWard: 9, matchedExisting: 5, hold: 3, provisionalNew: 1 }, mergedOverlayCounts: { buildings: 1 } } };
  const r = buildRows(man, agg, {});
  assert.equal(r[0].provisionalNew, '未測定'); assert.equal(r[0].complete, false);
  assert.equal(r[1].complete, false); assert.equal(r[1].browser, '未検証');
  assert.equal(buildRows(man, agg, { 2: { ok: true, clicked: 3, attempted: 3 } })[1].complete, true);
  assert.match(toMarkdown(r), /\*\*未達\*\*/);
});
