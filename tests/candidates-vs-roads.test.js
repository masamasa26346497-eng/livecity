import test from 'node:test';
import assert from 'node:assert/strict';
import { makeGrid, inRoad, roadFraction, distToRings } from '../tools/supplement/analyze-candidates-vs-roads.mjs';

const sq = (x, z, s) => [[x, z], [x + s, z], [x + s, z + s], [x, z + s]];
test('roadFraction: 完全内/半分/外', () => {
  const g = makeGrid([{ ring: sq(0, 0, 100) }]);
  assert.ok(roadFraction(g, sq(10, 10, 20)) > 0.99);
  const half = roadFraction(g, sq(90, 10, 20));
  assert.ok(half > 0.4 && half < 0.6);
  assert.equal(roadFraction(g, sq(200, 200, 10)), 0);
});
test('inRoad は格子境界をまたぐ面でも判定できる', () => {
  const g = makeGrid([{ ring: sq(40, 40, 30) }]);
  assert.ok(inRoad(g, 45, 65)); assert.ok(!inRoad(g, 80, 80));
});
test('distToRings は区境リングまでの最短距離', () => {
  assert.ok(Math.abs(distToRings(5, 50, [sq(0, 0, 100)]) - 5) < 1e-9);
});
