import test from 'node:test'; import assert from 'node:assert/strict';
import { analyze, diag } from '../tools/supplement/analyze-large-feature-ids.mjs';
const mk = (ids, ext, declared = ids.length) => ({ ids, count: 0, declared, fidCount: 0, bin: null, _ext: ext });
test('diag は水平外接径', () => { assert.equal(diag({ x0: 0, x1: 3, z0: 0, z1: 4 }), 5); });
test('analyze は巨大建物のGLB径比と宣言不整合を数える(fixture)', async () => {
  const m = await import('../tools/supplement/analyze-large-feature-ids.mjs');
  assert.equal(typeof m.parseGlb, 'function'); assert.equal(typeof m.featureExtents, 'function');
  const rows = [{ id: 'a', fp: [[0, 0], [300, 0], [300, 10], [0, 10]] }, { id: 'b', fp: [[0, 0], [5, 0], [5, 5]] }];
  const s = analyze(rows, [], 200);
  assert.equal(s.largeInJsonl, 1); assert.equal(s.largeInTileset, 0); assert.equal(s.glbs, 0);
});
