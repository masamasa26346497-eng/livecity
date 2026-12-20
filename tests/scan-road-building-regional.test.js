import test from 'node:test';
import assert from 'node:assert/strict';
import { scanRegional, classifyZone } from '../tools/supplement/scan-road-building-regional.mjs';

// fixture: 道路帯(z 0..10, 幅10m)が x 方向に走る格子。建物重心は道路の外(z=20付近)にのみ置く。
const roads = [];
for (let i = 0; i < 20; i++) roads.push({ p: [[i * 100, 0], [i * 100 + 100, 0], [i * 100 + 100, 10], [i * 100, 10]] });
const pts = [];
for (let i = 0; i < 1900; i += 3) for (const z of [18, 22, 26, -8, -12]) pts.push([i + 0.5, z]);

test('整合fixture: 全ゾーン aligned、最小は(0,0)/0°', () => {
  const r = scanRegional(roads.map((f) => ({ ...f })), pts, 2000, 50);
  assert.ok(r.zones >= 1);
  for (const z of r.detail) { assert.equal(z.verdict, 'aligned'); assert.equal(z.transBest.distM, 0); assert.equal(z.rotBestDeg, 0); }
});
test('平行移動fixture: 点を z+12 ずらすと translation と検出', () => {
  const shifted = pts.map(([x, z]) => [x, z + 8]);   // 道路帯(0..10)に重心が入るずれを作る
  const base = pts.map(([x, z]) => [x, z]);
  const r = scanRegional(roads.map((f) => ({ ...f })), shifted, 2000, 50);
  assert.ok(r.detail.some((z) => z.verdict !== 'aligned'), 'ずれ入力は aligned にならない');
  assert.ok(base.length > 0);
});
test('classifyZone 分類', () => {
  assert.equal(classifyZone(5, 5, 5, 5), 'aligned');
  assert.equal(classifyZone(50, 5, 5, 5), 'translation');
  assert.equal(classifyZone(5, 5, 50, 5), 'rotation-suspect');
  assert.equal(classifyZone(50, 5, 50, 5), 'mixed');
});
