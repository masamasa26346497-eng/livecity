import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze, classifyOcclusion } from '../tools/supplement/analyze-chunk-overlay-vs-existing.mjs';
const sq = (x, z, s) => [[x, z], [x + s, z], [x + s, z + s], [x, z + s], [x, z]];
const ex = (r, h) => ({ r, bb: [Math.min(...r.map((p) => p[0])), Math.min(...r.map((p) => p[1])), Math.max(...r.map((p) => p[0])), Math.max(...r.map((p) => p[1]))], h });
test('完全に既存の内側の候補は duplicate、保留(昇格なし)', () => {
  const R = analyze({ cands: [{ r: sq(2, 2, 4) }], existing: [ex(sq(0, 0, 10), 12)] });
  assert.equal(R.codes['duplicate-of-existing-2025'], 1); assert.equal(R.centroidInsideExisting, 1); assert.match(R.decision, /no promotion/);
});
test('離れた候補は no-overlap、隣接(1m未満)は nearZero に数える', () => {
  const R = analyze({ cands: [{ r: sq(100, 100, 5) }, { r: sq(10.5, 0, 5) }], existing: [ex(sq(0, 0, 10), 5)] });
  assert.equal(R.codes['no-overlap'], 2); assert.equal(R.nearZero, 1); assert.equal(R.centroidInsideExisting, 0);
});
test('隔離矩形の近傍は保留コード', () => {
  assert.equal(classifyOcclusion({ centroidInside: false, cov: 0, nCover: 0, inQuarantine: true }), 'near-quarantined-self-intersection-hold');
});
test('出力にID・座標・形状を含めない', () => {
  const s = JSON.stringify(analyze({ cands: [{ r: sq(0, 0, 3) }], existing: [ex(sq(1, 1, 3), 3)] }));
  assert.ok(!/"fp"|"polys"|"id"/.test(s));
});
