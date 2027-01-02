'use strict';
// Mission 247: 端末内ファイル選択(sharedlocal=1)。回収済み実データは持たない。ヘッダのメタ情報(形状データなし)だけで本体PROJ・検証規則との一致を確認する。
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const pub = path.resolve(__dirname, '../public'), rd = (f) => fs.readFileSync(path.join(pub, f), 'utf8');
function load() { const ctx = { URLSearchParams, globalThis: null }; ctx.globalThis = ctx; vm.createContext(ctx); vm.runInContext(rd('mission245-shared-city.js'), ctx); return ctx.LC245; }
// 回収済み実binのヘッダ要約(615,231棟・24区・285タイル・原点 34.604208/135.52502/111320)。形状なし。
const wb = {}; for (let i = 0; i < 24; i++) wb['w' + i] = { n: 25635 }; wb.w0.n += 615231 - 24 * 25635;
const REAL = { magic: 'O24B', version: 1, synthetic: false, count: 615231, coordinateConvention: 'znorth-neg-v1',
  origin: { centerLat: 34.604208, centerLon: 135.52502, metersPerDegree: 111320 }, wardBBox: wb, tiles: new Array(285).fill([0, 0, 1]) };
test('回収データのメタ情報は本体PROJ・厳格検査を通る', () => {
  const L = load(); assert.equal(L.checkOrigin(REAL), null); assert.equal(L.checkHeaderStrict(REAL), null);
  const P = { clat: 34.604208, clon: 135.52502, mpd: 111320 }; assert.deepEqual({ ...L.PROJ }, P);
  const h = fs.readFileSync(path.join(pub, 'mission37g-osaka-24ward-mvp.html'), 'utf8'); assert.match(h, /34\.604208/);
});
test('厳格検査: 合成・23区・件数不一致・空は拒否。allowSynthetic は試験時のみ', () => {
  const L = load(), c = (o) => ({ ...REAL, ...o });
  assert.match(L.checkHeaderStrict(c({ synthetic: true })), /合成/); assert.equal(L.checkHeaderStrict(c({ synthetic: true }), { allowSynthetic: true }), null);
  const w23 = { ...wb }; delete w23.w5; assert.match(L.checkHeaderStrict(c({ wardBBox: w23 })), /24区/);
  assert.match(L.checkHeaderStrict(c({ count: 1 })), /件数/); assert.match(L.checkHeaderStrict(c({ tiles: [] })), /タイル/);
});
test('flags: sharedlocal/allowsynth は明示 opt-in。ローカルモードは fetch しない配線', () => {
  const L = load(); assert.equal(L.flags('?sharedcity=1').local, false); assert.equal(L.flags('?sharedcity=1&sharedlocal=1').local, true); assert.equal(L.flags('?allowsynth=1').allowSynth, true);
  const s = rd('mission245-shared-city.js'); assert.match(s, /if \(f\.local\) \{ mountLocalPicker\(\); return; \}/);
  assert.match(s, /readAsArrayBuffer/); assert.doesNotMatch(s.slice(s.indexOf('function mountLocalPicker'), s.indexOf('if (f.shared) {')), /fetch\(|sendBeacon|XMLHttpRequest|localStorage|indexedDB/);
});
