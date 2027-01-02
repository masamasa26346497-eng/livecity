'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '../public/mission256-official-lod1.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '../public/mission37g-osaka-24ward-mvp.html'), 'utf8');
function load() { const w = {}; new Function('window', 'fetch', src)(w, () => Promise.resolve({ ok: false })); return w.LC256; }
test('24区・URL は PLATEAU 公式配信 lod1 のみ', () => {
  const L = load(); assert.equal(L.wards.length, 24);
  assert.equal(new Set(L.wards.map((w) => w.code)).size, 24);
  for (const w of L.wards) assert.match(w.url, /^https:\/\/assets\.cms\.plateau\.reearth\.io\/assets\/[0-9a-f]{2}\/[0-9a-f-]+\/27100_osaka-shi_city_2025_citygml_1_op_bldg_3dtiles_\d{5}_[a-z-]+_lod1\/tileset\.json$/);
  for (const w of L.wards) assert.ok(w.url.includes('_' + w.code + '_'));
});
test('ext に区があれば無効・?official=0 で無効', async () => {
  const w = {}; new Function('window', 'fetch', src)(w, () => Promise.resolve({ ok: true, json: () => ({ wards: ['27102','27103','27104','27106','27107','27108','27109','27111','27113','27114','27115','27116','27117','27118','27119','27120','27121','27122','27123','27124','27125','27126','27127','27128'].map((code) => ({ code })) }) }));
  w.LC256.init({ Cesium: {}, viewer: {}, search: '' }); await new Promise((r) => setTimeout(r, 20));
  assert.equal(w.LC256.state().enabled, false);
  const w2 = load(); w2.init({ Cesium: {}, viewer: {}, search: '?official=0' }); assert.match(w2.state().reason, /disabled/);
});
test('ext 無し→有効化・fromUrl 失敗でも BIN を消さず failed を記録、近い区だけ show', async () => {
  const w = {}; new Function('window', 'fetch', 'setInterval', src)(w, () => Promise.resolve({ ok: false }), () => 0);
  const added = [], calls = [];
  const Cesium = { Cartesian3: { distance: (a, b) => Math.abs(a - b) }, Cesium3DTileStyle: function () {},
    Cesium3DTileset: { fromUrl: (url) => { calls.push(url); if (url.includes('27106')) return Promise.reject(new Error('404'));
      const c = url.includes('27127') ? 0 : 1e6; const ev = { addEventListener() {} };
      return Promise.resolve({ boundingSphere: { center: c, radius: 1000 }, show: true, isDestroyed: () => false, allTilesLoaded: ev, tileFailed: ev, loadProgress: ev }); } } };
  const viewer = { camera: { positionCartographic: { height: 1500 }, positionWC: 0, moveEnd: { addEventListener() {} }, changed: { addEventListener() {} } },
    scene: { primitives: { add: (t) => added.push(t) }, requestRender() {} } };
  w.LC256.init({ Cesium, viewer, search: '' }); await new Promise((r) => setTimeout(r, 300));
  const s = w.LC256.state(); assert.equal(s.enabled, true);
  assert.ok(calls.length >= 3);
  assert.equal(s.wards['27106'].state, 'failed');
  assert.equal(s.wards['27127'].state, 'ready');
});
test('HTML 配線: 既定で読込・?official=0 で除外・o24hide へ合流', () => {
  assert.ok(html.includes("mission256-official-lod1.js") && html.includes("q.get('official') !== '0'"));
  assert.ok(html.includes('window.LC256.loadedWards()'));
});

test('257: ext が一部の区だけ提供 → その区は ext 優先、残りだけ公式で補う', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '../public/mission256-official-lod1.js'), 'utf8');
  assert.ok(/ext-priority/.test(src) && /run\(Cesium, viewer, rest\)/.test(src));
  assert.ok(!/return !!\(j && Array\.isArray\(j\.wards\) && j\.wards\.length\)/.test(src));
});
