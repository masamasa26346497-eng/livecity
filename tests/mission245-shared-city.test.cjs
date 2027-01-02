'use strict';
// Mission 245: 従来 Cesium 本体への #75 遠景ビン層 / #77 補完ローダー統合アダプタ。純関数は実行、配線は文字列確認。実ブラウザは tools/cloud/e2e-shared-city.mjs。
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const pub = path.resolve(__dirname, '../public');
const rd = (f) => fs.readFileSync(path.join(pub, f), 'utf8');
function load() { const ctx = { URLSearchParams, globalThis: null }; ctx.globalThis = ctx; vm.createContext(ctx); vm.runInContext(rd('mission245-shared-city.js'), ctx); return ctx.LC245; }
test('flags: 既定は何も有効にならない。sharedcity/supp は明示 opt-in', () => {
  const L = load();
  assert.deepEqual({ ...L.flags('') }, { shared: true, auto: true, supp: false, atlas: false, local: false, allowSynth: false, bin: './osaka24.bin' });
  assert.equal(L.flags('?sharedcity=1').shared, true); assert.equal(L.flags('?supp=1').supp, true); assert.equal(L.flags('?fast=1').shared, true); assert.equal(L.flags('?sharedcity=0').shared, false); assert.equal(L.flags('?sharedcity=1').auto, false);
});
test('checkOrigin: 本体 PROJ と一致する bin だけ受理し、原点/規約不一致は拒否(一律オフセットで誤魔化さない)', () => {
  const L = load(), ok = { coordinateConvention: 'znorth-neg-v1', origin: { centerLat: 34.604208, centerLon: 135.52502, metersPerDegree: 111320 } };
  assert.equal(L.checkOrigin(ok), null);
  assert.match(L.checkOrigin({ ...ok, origin: { ...ok.origin, centerLon: 135.6 } }), /原点/);
  assert.match(L.checkOrigin({ ...ok, coordinateConvention: 'other' }), /規約/);
  assert.ok(L.checkOrigin({}));
});
test('本体HTML: opt-in のときだけアダプタを読み込み、同一 viewer と PROJ を渡す。選択区の公式3D表示中は遠景を隠す', () => {
  const h = rd('mission37g-osaka-24ward-mvp.html');
  assert.match(h, /if \(q\.get\('sharedcity'\) !== '0' \|\| q\.get\('supp'\) === '1'\)/);
  assert.match(h, /LC245\.init\(\{ Cesium, viewer, PROJ, search: location\.search, suppress: \(\) => allSets\.size > 0,/);
  assert.equal((h.match(/LC254\.createViewer\(/g) || []).length, 1, '独立 Viewer を増やさない');
});
test('osaka24-fast.js: suppress フックで遠景/atlas を隠す(未指定なら従来動作)。fetch は bin のみ', () => {
  const f = rd('osaka24-fast.js');
  assert.match(f, /o\.suppress && o\.suppress\(\)/); assert.match(f, /!hd\(\) && !far && !sup/); assert.match(f, /refresh:/);
  assert.equal((f.match(/fetch\(/g) || []).length, 1);
});
test('補完ローダー: FileReader のみ・送信/保存なし・publishable=false/znorth-neg-v1 以外を拒否', () => {
  const s = rd('osaka24-local-overlay.js');
  assert.doesNotMatch(s.replace(/\/\*[\s\S]*?\*\//, ''), /\bfetch\(|XMLHttpRequest|sendBeacon|localStorage|indexedDB/);
  assert.match(s, /znorth-neg-v1 ではありません/); assert.match(s, /publishable=false のデータのみ/);
});
test('E2E スクリプトが存在し主要シナリオ(既定/遠景/未接続/補完/両方)を含む', () => {
  const e = fs.readFileSync(path.resolve(__dirname, '../tools/cloud/e2e-shared-city.mjs'), 'utf8');
  for (const k of ['A_noFlag_noAdapter', 'B_selectHidesOwnWardOnly', 'B_roundTrip4', 'C_badOrigin', 'E_rejectsCountMismatch', 'F_bothOn_selectWorks']) assert.ok(e.includes(k), k);
});
test('248: 統合経路(o.core無し)は近景でも遠景を隠さない・区単位抑止は opt-in(o24hide=ward)・診断を公開', () => {
  const f = rd('osaka24-fast.js'), h = rd('mission37g-osaka-24ward-mvp.html'), s = rd('mission245-shared-city.js');
  assert.match(f, /HIDE_IN_DETAIL = !!o\.core/); assert.match(f, /const hd = \(\) => detail && HIDE_IN_DETAIL/);
  assert.match(h, /q\.get\('o24hide'\) !== 'ward'\) return out/); assert.match(h, /r\.entries\.every\(/);
  assert.match(s, /api\.diagnose = function/); assert.match(s, /livecity\.shared\.diagnose\/1/);
});
