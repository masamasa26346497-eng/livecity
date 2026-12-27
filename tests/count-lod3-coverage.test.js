// Issue #77: LOD3 被覆内カウントの純関数(fixture)
import test from 'node:test'; import assert from 'node:assert/strict';
import { countNear } from '../tools/supplement/count-lod3-coverage.mjs';
test('20m 以内の LOD3 面だけを被覆内とみなす', () => {
  const f3 = [{ bb: [0, 0, 10, 10] }], ring = (x) => [[x, 0], [x + 2, 0], [x + 2, 2], [x, 2]];
  assert.deepEqual(countNear([ring(5), ring(25), ring(40)], f3), [true, true, false]);
  assert.deepEqual(countNear([ring(5)], []), [false]);
});
