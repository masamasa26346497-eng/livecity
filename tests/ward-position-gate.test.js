// Issue #77: 位置ゲートの bbox×区ポリゴン交差判定(境界タイルの扱い)。fixture のみ。
import test from 'node:test'; import assert from 'node:assert/strict';
import { bboxIntersectsRing, bboxDistanceToRing, positionGate } from '../tools/shared-city/ward5-main-e2e.mjs';
const sq = [[0, 0], [1000, 0], [1000, 1000], [0, 1000]];
const leaf = (minX, minZ, maxX, maxZ) => ({ bbox: { minX, minZ, maxX, maxZ } });
test('境界タイル: 中心は区外でも bbox が区に掛かれば交差', () => {
  const bb = { minX: 900, maxX: 1385, minZ: 100, maxZ: 473 }; // 中心(1142,286)は区外
  assert.equal(bboxIntersectsRing(bb, sq), true);
});
test('区を完全に含む大きな bbox / 区内の小 bbox も交差', () => {
  assert.equal(bboxIntersectsRing({ minX: -500, maxX: 1500, minZ: -500, maxZ: 1500 }, sq), true);
  assert.equal(bboxIntersectsRing({ minX: 10, maxX: 20, minZ: 10, maxZ: 20 }, sq), true);
});
test('辺だけが交差する十字配置も交差(頂点も角も相手の内側に無い)', () => {
  assert.equal(bboxIntersectsRing({ minX: 400, maxX: 600, minZ: -300, maxZ: 1300 }, sq), true);
});
test('離れた bbox は交差せず距離を返す(ズレ検知は緩めない)', () => {
  const bb = { minX: 1200, maxX: 1300, minZ: 0, maxZ: 100 };
  assert.equal(bboxIntersectsRing(bb, sq), false);
  assert.equal(bboxDistanceToRing(bb, sq), 200);
});
test('positionGate: 全葉交差なら pass、1枚でも離れていれば fail', () => {
  const ok = positionGate({ leafRegions: [leaf(900, 100, 1385, 473), leaf(10, 10, 20, 20)] }, [{ outer: sq }]);
  assert.equal(ok.pass, true); assert.equal(ok.centerInside, 1); assert.equal(ok.bboxIntersect, 2);
  const bad = positionGate({ leafRegions: [leaf(10, 10, 20, 20), leaf(1500, 0, 1600, 100)] }, [{ outer: sq }]);
  assert.equal(bad.pass, false); assert.equal(bad.disjointLeaves, 1); assert.equal(bad.maxDisjointM, 500);
});
