import test from 'node:test'; import assert from 'node:assert/strict';
import { polyArea, polyExtent, distToPoly, classifyFar } from '../tools/supplement/diagnose-lowconf-pick.mjs';
const sq = [[0, 0], [10, 0], [10, 10], [0, 10]];
test('polyArea/polyExtent', () => { assert.equal(polyArea(sq), 100); assert.ok(Math.abs(polyExtent(sq) - Math.hypot(10, 10)) < 1e-9); });
test('distToPoly: inside=0, outside=nearest edge', () => { assert.equal(distToPoly(sq, 5, 5), 0); assert.equal(distToPoly(sq, 13, 5), 3); });
test('classifyFar', () => {
  assert.equal(classifyFar({ pickedFp: false }), 'picked-footprint-unknown');
  assert.match(classifyFar({ pickedFp: true, hitToPickedM: 0.5, pickedMaxDiamM: 500, distRepM: 271 }), /large-footprint/);
  assert.match(classifyFar({ pickedFp: true, hitToPickedM: 137, pickedMaxDiamM: 524, distRepM: 271 }), /outside-picked-footprint/);
});
