import { test } from 'node:test';
import assert from 'node:assert/strict';
import { measureWater, nearestWaterDistances } from '../tools/supplement/measure-ward-water-alignment.mjs';
const sq = (x, z, s) => ({ p: [[x, z], [x + s, z], [x + s, z + s], [x, z + s]] });
test('水面内重心と最寄り距離を数える', () => {
  const f = [sq(0, 0, 100)];
  const m = measureWater(f, [[50, 50], [130, 50], [400, 400]]);
  assert.equal(m.centroidInWater, 1); assert.equal(m.within50m, 2); assert.equal(m.within150m, 2);
});
test('穴の中は水面外', () => {
  const f = [{ ...sq(0, 0, 100), h: [[[40, 40], [60, 40], [60, 60], [40, 60]]] }];
  assert.equal(measureWater(f, [[50, 50]]).centroidInWater, 0);
  assert.ok(Math.abs(nearestWaterDistances(f, [[50, 50]])[0] - 10) < 1e-6);
});
