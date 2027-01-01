import test from 'node:test';
import assert from 'node:assert/strict';
import { centroid, overlapStats, vecStats, nearestBoundaryDist } from '../tools/supplement/analyze-offset-suspects.mjs';
const sq = (x, z, s = 10) => [[x, z], [x + s, z], [x + s, z + s], [x, z + s]];
test('重心とIoU(同一形状を重心合わせで1)', () => {
  const a = sq(0, 0), b = sq(20, 5); const ca = centroid(a), cb = centroid(b);
  assert.equal(overlapStats(a, b, 0, 0, 1).iou, 0);
  assert.ok(overlapStats(a, b, ca.x - cb.x, ca.z - cb.z, 0.5).iou > 0.99);
});
test('境界距離と北=-zの符号', () => {
  assert.equal(nearestBoundaryDist(sq(0, 0), sq(12, 0)), 2);
  const s = vecStats([{ dx: 1, dz: -2 }, { dx: 1, dz: -2 }]);
  assert.equal(s.north.mean, 2); assert.equal(s.east.mean, 1); assert.ok(s.directionConcentrationR > 0.99);
});
test('方向がばらけると集中度が低い', () => {
  const s = vecStats([{ dx: 5, dz: 0 }, { dx: -5, dz: 0 }, { dx: 0, dz: 5 }, { dx: 0, dz: -5 }]);
  assert.ok(s.directionConcentrationR < 0.01);
});
