import test from 'node:test'; import assert from 'node:assert/strict';
import { occluderClass, frontOccluder } from '../tools/supplement/classify-pick-occluder.mjs';
test('遮蔽物の分類', () => {
  assert.equal(occluderClass('other:xr:poi:'), 'poi-marker');
  assert.equal(occluderClass('existing'), 'existing-building');
  assert.equal(occluderClass('sup:supp:x'), 'supplement');
  assert.equal(occluderClass('other:Foo:bar:'), 'other-primitive');
  assert.equal(occluderClass(undefined), 'none');
});
test('最前面は drill の先頭', () => {
  assert.equal(frontOccluder(['other:xr:poi:', 'sup:supp:x']), 'poi-marker');
  assert.equal(frontOccluder(['sup:supp:x']), 'supplement');
  assert.equal(frontOccluder([]), 'none');
});
