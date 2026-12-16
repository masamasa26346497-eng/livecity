import test from 'node:test';
import assert from 'node:assert/strict';
import { scanOffsets } from '../tools/supplement/scan-road-building-offset.mjs';
import { comparePositions } from '../tools/supplement/compare-2024-2025-positions.mjs';

// fixture: 幅10mの東西道路(z=-5..5, x=0..1000)。建物重心は道路の外(z=±20..)に格子状に置く。
const road = (dz) => [{ p: [[0, -5 + dz], [1000, -5 + dz], [1000, 5 + dz], [0, 5 + dz], [0, -5 + dz]] }];
const pts = []; for (let x = 20; x < 1000; x += 20) for (const z of [-20, -14, 14, 20]) pts.push([x, z]);

test('道路が建物に対し無ずれなら (0,0) が最小', () => {
  const r = scanOffsets(road(0), pts, 20, 2);
  assert.equal(r.atZero.hit, 0); assert.equal(r.zeroIsMinimum, true);   // 東西道路は x 方向に不変なので dx は識別できない(同率可)
});
test('道路を南へ14m動かすと最小は(0,14)側に出て、(0,0)は最小でなくなる(検出力の確認)', () => {
  const r = scanOffsets(road(14), pts, 24, 2);
  assert.equal(r.zeroIsMinimum, false);
  assert.ok(r.atZero.hit > 0); assert.equal(r.best.hit, 0); assert.ok(r.best.dz < 0);   // 道路が+14ずれているので、道路を-14動かす位置(dz<0)で最小になる
});
test('2024/2025 同一IDの位置差: 同一なら中央値0・最大0、平行移動は中央値に出る', () => {
  const o = new Map([['a', [0, 0]], ['b', [10, 10]], ['c', [5, 5]]]);
  const same = comparePositions(o, new Map(o));
  assert.equal(same.matched, 3); assert.equal(same.distMax, 0);
  const sh = comparePositions(o, new Map([...o].map(([k, v]) => [k, [v[0] - 5, v[1] - 15]])));
  assert.equal(sh.medianDx, -5); assert.equal(sh.medianDz, -15);
});
