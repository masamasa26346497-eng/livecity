import test from 'node:test';
import assert from 'node:assert/strict';
import { indexFaces } from '../tools/supplement/classify-road-overlap-cause.mjs';
import { traceOne, traceSet } from '../tools/supplement/trace-road-deep-cause.mjs';
const sq = (x, z, s) => [[x, z], [x + s, z], [x + s, z + s], [x, z + s]];
const face = (p, o = {}) => { const xs = p.map((q) => q[0]), zs = p.map((q) => q[1]); return { p, holes: [], h: 5, structure: 'ground', adminClass: 'unknown', bb: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)], ...o }; };
test('LOD3 が無ければ lod3-not-available(未測定)で、座標・IDを出さない', () => {
  const ix = indexFaces([face(sq(0, 0, 100))]);
  const row = traceOne(sq(40, 40, 8), ix, null, 0.5, 5);
  assert.equal(row.category, 'deep-inside-single-ground-face');
  assert.equal(row.lod3, 'lod3-not-available');
  assert.equal(row.outlineVerts, 4); assert.equal(row.outlineAreaM2, 64); assert.equal(row.domFaceAreaM2, 10000);
  assert.ok(!JSON.stringify(row).match(/\[\d/));
});
test('LOD3 が近傍にあれば同一指標で lod3Frac を測り、遠ければ no-lod3-coverage-near', () => {
  const ix = indexFaces([face(sq(0, 0, 100))]);
  const near = traceOne(sq(40, 40, 8), ix, indexFaces([face(sq(30, 30, 10))]), 0.5, 5);
  assert.equal(near.lod3, 'lod3-near'); assert.equal(near.lod3Frac, 0);
  const far = traceOne(sq(40, 40, 8), ix, indexFaces([face(sq(900, 900, 10))]), 0.5, 5);
  assert.equal(far.lod3, 'no-lod3-coverage-near');
});
test('traceSet は面奥のみ集計し、閾値以下は対象外', () => {
  const ix = indexFaces([face(sq(0, 0, 100))]);
  const s = traceSet([sq(40, 40, 8), sq(500, 500, 8)], ix, null, 0.5, () => 5);
  assert.equal(s.rows, 1); assert.deepEqual(s.lod3, { 'lod3-not-available': 1 });
});
