import test from 'node:test';
import assert from 'node:assert/strict';
import { areaCentroid, classifyUnrendered } from '../tools/supplement/trace-unrendered-inward.mjs';

test('凹形状では面積重心と頂点平均が異なり、区境界で分類が食い違いうる', () => {
  const L = [[0, 0], [10, 0], [10, 2], [2, 2], [2, 10], [0, 10]];
  const vm = [L.reduce((s, p) => s + p[0], 0) / 6, L.reduce((s, p) => s + p[1], 0) / 6];
  const ac = areaCentroid(L);
  assert.ok(Math.hypot(vm[0] - ac[0], vm[1] - ac[1]) > 0.1);
});
test('分類経路: 未描画は理由集計に入り、描画済みは入らない(配線確認のみ)', () => {
  const ring = [[0, 0], [5, 0], [5, 5], [0, 5]]; // 区
  const fp = [[4, 4], [4.9, 4], [4.9, 4.5], [20, 4.5], [20, 5], [4, 5]]; // 頂点平均は区内寄り/面積重心は区外へ寄る形状ではないが分類経路を確認
  const r = classifyUnrendered({ rows: [{ id: 'a', fp }], renderedIds: new Set(), n03Rings: [ring], clsWard: { polygons: [{ outer: ring }] }, overlapsRoad: () => true });
  assert.equal(typeof r.inN03UnrenderedRoadOverlap, 'number');
  const r2 = classifyUnrendered({ rows: [{ id: 'a', fp }], renderedIds: new Set(['a']), n03Rings: [ring], clsWard: null, overlapsRoad: () => true });
  assert.equal(r2.inN03UnrenderedRoadOverlap, 0);
});
