'use strict';
// Mission 249: 北区27127/中央区27128 の診断(bin既知件数≠描画棟数・フラグ欠落・official状態)。実データなし・配線+診断関数の実行。
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const pub = path.resolve(__dirname, '../public');
test('diagnose の a249 が区別件数・カメラ・フラグを返す', () => {
  const ctx = { URLSearchParams, globalThis: null, location: { search: '?lod2=1' } }; ctx.globalThis = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(pub, 'mission245-shared-city.js'), 'utf8'), ctx);
  const api = ctx.LC245.init({ viewer: { camera: { positionCartographic: { longitude: 2.36, latitude: 0.6, height: 3000 }, pitch: -1 } }, search: '?lod2=1&sharedcity=0', officialState: () => ({ 27127: { entries: 1, loaded: 0 } }) });
  api.fast = { state: { hiddenWards: ['27128'] }, prims: [{ show: true }], roofPrims: [], data: { header: { count: 3, wardBBox: { 27127: { n: 2 }, 27128: { n: 1 } } } } };
  const d = api.diagnose().a249;
  assert.equal(d.flags.lod2, true); assert.equal(d.flags.lod2ov, false); assert.equal(d.camera.h, 3000);
  const k = d.focus.find((x) => x.code === '27127'), c = d.focus.find((x) => x.code === '27128');
  assert.equal(k.binHeaderCount, 2); assert.equal(k.official.loaded, 0); assert.equal(c.hiddenInFar, true); assert.equal(d.binHeaderTotal, 3);
});
test('253: 区別に bin/detail/候補を分け、欠損回避(binは既定で残る)を示す', () => {
  const ctx = { URLSearchParams, globalThis: null, location: { search: '' } }; ctx.globalThis = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(pub, 'mission245-shared-city.js'), 'utf8'), ctx);
  const api = ctx.LC245.init({ viewer: { camera: { positionCartographic: { longitude: 2.36, latitude: 0.6, height: 3000 }, pitch: -1 } }, search: '?sharedcity=0', officialState: () => ({ 27127: { entries: 2, loaded: 0 }, 27128: { entries: 1, loaded: 1 } }) });
  api.fast = { state: { hiddenWards: [] }, prims: [], roofPrims: [], data: { header: { count: 3, wardBBox: { 27127: { n: 2 }, 27128: { n: 1 } } } } };
  const a = api.diagnose().a249, w = a.wards.find((x) => x.code === '27127');
  assert.equal(w.bin, 2); assert.equal(w.detail.loaded, 0); assert.equal(w.binDisplayed, true); assert.equal(w.candidatesAdopted, 0);
  assert.equal(a.wards.length, 2); assert.equal(a.candidates.adopted, 0); assert.equal(a.detailSource.externalPublicUrlInCode, false);
});
