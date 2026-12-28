import test from 'node:test'; import assert from 'node:assert/strict';
import { summarize, hullArea, maxDiam } from '../tools/supplement/analyze-large-footprint-tiles.mjs';
test('summarize: 巨大凹形状とタイル対応を匿名集計する', () => {
  const sq = [[0, 0], [10, 0], [10, 10], [0, 10]], L = [[0, 0], [300, 0], [300, 5], [5, 5], [5, 300], [0, 300]];
  assert.equal(hullArea(sq), 100); assert.ok(maxDiam(L) > 400);
  const m = new Map([['a', ['t1']], ['b', ['t1', 't2']]]);
  const s = summarize([{ id: 'a', fp: L, h: 3 }, { id: 'b', fp: L }, { id: 'c', fp: sq }], m, 200);
  assert.equal(s.large, 2); assert.equal(s.tileMembership.inTileset, 2); assert.equal(s.tileMembership.notInTileset, 0); assert.equal(s.concavity.lt0_2, 2); assert.equal(s.heightKnown, 1);
  assert.ok(!JSON.stringify(s).includes('"a"'));
});
