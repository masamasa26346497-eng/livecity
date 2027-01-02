'use strict';
// Mission 254: WebGL 初期化失敗時の診断と WebGL 非依存の bin 診断。偽環境で実行(実ブラウザ/実GPU/実データではない)。
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const pub = path.resolve(__dirname, '../public'), rd = (f) => fs.readFileSync(path.join(pub, f), 'utf8');
function ctx() { const c = { URLSearchParams, TextDecoder, console, location: { search: '', reload() { c.reloaded = true; } } }; c.globalThis = c; c.window = c; vm.createContext(c);
  vm.runInContext(rd('mission245-shared-city.js'), c); vm.runInContext(rd('osaka24-fast.js'), c); vm.runInContext(rd('mission254-webgl-guard.js'), c); return c; }
function fakeDoc(webgl) {
  const els = {}; const mk = (tag) => ({ tag, style: {}, classList: { add() {} }, querySelector: () => null, appendChild() {}, set innerHTML(v) { this._h = v; }, getContext: (t) => (webgl[t] ? { getExtension: () => null } : null) });
  const d = { getElementById: (id) => els[id] || null, createElement: mk, body: mk('body'), head: mk('head') };
  els['lc-loading'] = mk('div'); els['lc-loading-msg'] = mk('div'); els['lc254-bin'] = mk('div'); els['lc254-retry'] = mk('button'); return { d, els };
}
function binBuf(o) {
  const wb = {}; for (let i = 0; i < 22; i++) wb[String(27100 + i)] = { n: 1 }; wb['27127'] = { n: 19602 }; wb['27128'] = { n: 18655 };
  const count = Object.values(wb).reduce((a, b) => a + b.n, 0);
  const h = Object.assign({ magic: 'O24B', version: 1, synthetic: false, count, record: { bytes: 12 }, coordinateConvention: 'znorth-neg-v1',
    origin: { centerLat: 34.604208, centerLon: 135.52502, metersPerDegree: 111320 }, wardBBox: wb, tiles: [[0, 0, count]] }, o || {});
  const hb = Buffer.from(JSON.stringify(h)), buf = Buffer.alloc(4 + hb.length + h.count * 12); buf.writeUInt32LE(hb.length, 0); hb.copy(buf, 4);
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length);
}
const okFetch = (buf, status = 200) => async () => ({ ok: status === 200, status, arrayBuffer: async () => buf });

test('正常: Viewer が作れればそのまま返し、診断も bin 取得もしない', () => {
  const c = ctx(), v = { viewer: 1 }; let n = 0; const Cesium = { Viewer: function () { n++; return v; } };
  assert.strictEqual(c.LC254.createViewer(Cesium, 'x', {}, { document: fakeDoc({}).d }), v); assert.equal(n, 1); assert.equal(c.__lc254, undefined);
});
test('WebGL 初期化失敗: 待機表示を止めエラー+再試行を出し、再 throw。WebGL1 へ降格しない', () => {
  const c = ctx(), { d, els } = fakeDoc({ webgl2: false, webgl: true }); let calls = 0;
  const Cesium = { Viewer: function () { calls++; throw new Error('The browser supports WebGL, but initialization failed.'); } };
  c.fetch = async () => { throw new Error('offline'); };
  assert.throws(() => c.LC254.createViewer(Cesium, 'x', {}, { document: d }), /initialization failed/);
  assert.equal(calls, 1, '再生成(降格リトライ)しない');
  assert.match(els['lc-loading-msg']._h, /WebGL の初期化に失敗/); assert.match(els['lc-loading-msg']._h, /WebGL1 への降格はしません/); assert.match(els['lc-loading-msg']._h, /再試行/);
  assert.equal(c.__lc254.webglFailed, true); assert.equal(c.__lc254.rendered, false);
});
test('分類: WebGL 全滅/ソフトウェア/診断不能を区別', () => {
  const c = ctx(); assert.match(c.LC254.classify({ webgl2: false, webgl: false }), /作れません/);
  assert.match(c.LC254.classify({ webgl2: true, webgl: true, 'webgl2-noCaveat': true, 'webgl2-failIfCaveat': false }), /ソフトウェア/);
});
test('bin 診断(WebGL非依存): 正常は24区・北19602/中央18655を報告し rendered=false', async () => {
  const c = ctx(), r = await c.LC254.probeBin({ fetch: okFetch(binBuf()) });
  assert.equal(r.state, 'verified', JSON.stringify(r)); assert.equal(r.wards, 24); assert.equal(r.focus['27127'].count, 19602); assert.equal(r.focus['27128'].count, 18655); assert.equal(r.rendered, false);
});
test('bin 診断: 401/404/合成/原点違い/壊れ/23区 を拒否', async () => {
  const c = ctx();
  assert.equal((await c.LC254.probeBin({ fetch: okFetch(null, 401) })).state, 'auth'); assert.equal((await c.LC254.probeBin({ fetch: okFetch(null, 404) })).state, 'absent');
  assert.equal((await c.LC254.probeBin({ fetch: okFetch(binBuf({ synthetic: true })) })).state, 'rejected');
  assert.equal((await c.LC254.probeBin({ fetch: okFetch(binBuf({ origin: { centerLat: 35, centerLon: 135.52502, metersPerDegree: 111320 } })) })).state, 'rejected');
  assert.equal((await c.LC254.probeBin({ fetch: okFetch(new ArrayBuffer(16)) })).state, 'rejected');
  const b = binBuf(); const wb = {}; for (let i = 0; i < 23; i++) wb[String(27100 + i)] = { n: 1 };
  assert.equal((await c.LC254.probeBin({ fetch: okFetch(binBuf({ wardBBox: wb, count: 23, tiles: [[0, 0, 23]] })) })).state, 'rejected'); assert.ok(b);
});
test('配線: HTML は createViewer 経由・ガード読込順・診断は失敗時のみ', () => {
  const h = rd('mission37g-osaka-24ward-mvp.html'); assert.match(h, /window\.LC254\.createViewer\(Cesium, 'cesiumContainer'/); assert.doesNotMatch(h, /new Cesium\.Viewer\(/);
  assert.ok(h.indexOf('mission254-webgl-guard.js') > 0 && h.indexOf('mission254-webgl-guard.js') < h.indexOf('mission219b-ward-groups.js'));
  const g = rd('mission254-webgl-guard.js'); assert.doesNotMatch(g, /requestWebgl1|failIfMajorPerformanceCaveat:\s*true\s*\}\s*\)\s*;?\s*$/m); assert.match(g, /throw e;/);
});
