'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const sb = { performance }; sb.window = sb; vm.createContext(sb);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/mission45p-areacull.js'), 'utf8'), sb);
const P = sb.LC45P;
let seed = 12345; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
function rect(cx, cz, r) { return { minX: cx - r, maxX: cx + r, minZ: cz - r, maxZ: cz + r, cx, cz, r }; }
function ring(x, z, w, h) { return [[x, z], [x + w, z], [x + w, z + h], [x, z + h]]; }
function fixture() {
  const f = [];
  for (let i = 0; i < 4000; i++) f.push({ kind: 'area', id: 'p' + i, p: ring((rnd() - .5) * 20000, (rnd() - .5) * 20000, 5 + rnd() * 120, 5 + rnd() * 120) });
  for (let i = 0; i < 30; i++) f.push({ kind: 'area', id: 'thin' + i, p: ring((rnd() - .5) * 20000, (rnd() - .5) * 20000, 3, 3000) });       // 細長い
  f.push({ kind: 'area', id: 'huge', p: ring(-9000, -9000, 18000, 18000), h: [ring(0, 0, 10, 10)] });                                           // 巨大水面(穴付き)
  f.push({ kind: 'area', id: 'river', p: ring(-10000, 100, 20000, 40) });
  return f;
}
test('227A: grid selectUnits は全走査版と key 集合・順序が完全一致(パン/ズーム/反転/極端rect)', () => {
  const idx = P.buildIndex(fixture(), {});
  const rects = [];
  for (let t = 0; t < 400; t++) rects.push(rect(-3000 + t * 15, 500 - t * 7, 200 + (t % 40) * 60));   // パン+ズーム
  for (let t = 400; t > 0; t -= 4) rects.push(rect(-3000 + t * 15, 500 - t * 7, 300));                  // 方向反転
  rects.push(rect(0, 0, 1e6), rect(0, 0, 0.5), rect(1e5, 1e5, 100), rect(-9000, -9000, 1), rect(5, 5, 1));
  for (const r of rects) {
    const a = P.selectUnitsLinear(idx, r).map((w) => w.unit.key), b = P.selectUnits(idx, r).map((w) => w.unit.key);
    assert.strictEqual(b.join('|'), a.join('|'));
  }
  assert.ok(idx._grid, 'grid が有効');
  assert.ok(idx._grid.wide.length >= 1, '巨大 unit は wide 扱い');
});
test('227A: 小規模 index・不正rectは全走査へフォールバック', () => {
  const idx = P.buildIndex([{ kind: 'area', id: 'a', p: ring(0, 0, 10, 10) }], {});
  assert.strictEqual(P.selectUnits(idx, rect(0, 0, 50)).length, 1);
  assert.strictEqual(idx._grid, null);
  const big = P.buildIndex(fixture(), {});
  assert.ok(P.selectUnits(big, { minX: NaN, maxX: 1, minZ: 0, maxZ: 1, cx: 0, cz: 0 }) !== undefined);
});
test('227A: makeResidency.sync でパン→停止後 drain、clear で GPU 0、細長い面が視野に入れば必ず出る', () => {
  const idx = P.buildIndex(fixture(), {});
  let live = 0; const res = P.makeResidency(idx, () => { live++; return {}; }, () => { live--; }, {});
  for (let t = 0; t < 50; t++) res.sync(rect(-2000 + t * 80, 0, 600), false);
  let guard = 0; while (res.sync(rect(1000, 0, 600), true, { vertices: 1500 }).pending && guard++ < 500);
  const want = new Set(P.selectUnitsLinear(idx, rect(1000, 0, 600)).map((w) => w.unit.key));
  for (const k of want) assert.ok(res.has(k), k);
  assert.strictEqual(live, res.size());
  res.clear(); assert.strictEqual(live, 0); assert.strictEqual(res.stats.residentVertices, 0);
});
test('227A bench(情報): 全走査 vs grid 1フレーム選択時間', () => {
  const idx = P.buildIndex(fixture(), {}); P.selectUnits(idx, rect(0, 0, 500));
  const rs = []; for (let t = 0; t < 500; t++) rs.push(rect(-3000 + t * 12, 300, 700));
  const T = (fn) => { const s = process.hrtime.bigint(); for (const r of rs) fn(idx, r); return Number(process.hrtime.bigint() - s) / 1e6 / rs.length; };
  const lin = T(P.selectUnitsLinear), grid = T(P.selectUnits);
  console.log(`# 45P select bench: units=${idx.units.length} linear=${lin.toFixed(4)}ms grid=${grid.toFixed(4)}ms`);
  assert.ok(grid < lin * 3);
});
