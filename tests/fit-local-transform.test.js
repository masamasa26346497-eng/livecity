import test from 'node:test';
import assert from 'node:assert/strict';
import { hitGrid, classifyGrid, scanZones, fitSimilarity, boundaryInsideShift } from '../tools/supplement/fit-local-transform.mjs';
import { makeLineIndex } from '../tools/supplement/diagnose-local-alignment.mjs';

// 合成都市(fixture): 道路格子(80m間隔)と、道路から4m以上離れた建物。注入した変換で建物を動かす。
function city(xf = (x, z) => [x, z]) {
  const feats = []; for (let g = -3040; g <= 3040; g += 80) { feats.push({ p: [[g, -3000], [g, 3000]] }); feats.push({ p: [[-3000, g], [3000, g]] }); }
  const pts = []; let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 6000; i++) { const gx = Math.floor((rnd() * 6000 - 3000) / 80) * 80, gz = Math.floor((rnd() * 6000 - 3000) / 80) * 80; const x = gx + 8 + rnd() * 64, z = gz + 8 + rnd() * 64; pts.push(xf(x, z)); }
  return { idx: makeLineIndex(feats), pts };
}
const opt = { range: 60, step: 4, halfW: 2.5 };

test('整合している合成都市: aligned', () => {
  const { idx, pts } = city();
  assert.equal(classifyGrid(hitGrid(pts, idx, opt), opt).verdict, 'aligned');
});
test('平行移動20mを注入: 内部の谷として検出(補正は適用しない)', () => {
  const { idx, pts } = city((x, z) => [x + 20, z - 16]);
  const c = classifyGrid(hitGrid(pts, idx, opt), opt);
  assert.equal(c.verdict, 'translation-detected');
  assert.ok(!c.bestOnEdge);
});
test('平坦な応答(道路と無相関)で最良が探索端: ずれ検出にしない(実機の 36→31% 型)', () => {
  const cells = []; for (let dx = -60; dx <= 60; dx += 4) for (let dz = -60; dz <= 60; dz += 4) cells.push({ dx, dz, hit: 1080 - Math.round(Math.hypot(dx, dz) * 1.75) });
  const c = classifyGrid(cells, opt); assert.equal(c.verdict, 'inconclusive-edge'); assert.ok(c.bestOnEdge);
});
test('縮尺誤差(原点から離れるほど大きいずれ)をゾーン別に検出し相似変換へ当てはめ', () => {
  const k = 0.006; // 0.6% = 極端に大きい値(検出器の感度確認用。道路格子80m周期の折返しを避けるため最大ずれ<40m)
  const { idx, pts } = city((x, z) => [x * (1 + k), z * (1 + k)]);
  const zones = scanZones(pts, idx, { zoneSize: 1500, minPts: 100, range: 60, step: 4, halfW: 2.5 });
  const fit = fitSimilarity(zones);
  assert.ok(zones.some((z) => z.verdict === 'translation-detected'));
  assert.ok(fit.fitted, 'fit: ' + JSON.stringify(fit));
  assert.ok(fit.scalePpm > 0 && Math.abs(fit.scalePpm - k * 1e6) < k * 1e6 * 0.5, 'scale: ' + fit.scalePpm);
});
test('当てはめは検出ゾーン不足なら fitted=false', () => assert.equal(fitSimilarity([]).fitted, false));
test('境界基準: 区ポリゴン内に収まる点は (0,0) が最大', () => {
  const ring = [[-500, -500], [500, -500], [500, 500], [-500, 500]];
  const pts = []; for (let x = -480; x < 480; x += 12) for (let z = -480; z < 480; z += 12) pts.push([x, z]);
  assert.equal(boundaryInsideShift(pts, [ring], { range: 40, step: 10 }).zeroIsMax, true);
});
