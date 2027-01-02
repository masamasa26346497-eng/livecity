'use strict';
// Mission 255: 検収レポートの判定ロジック(合成入力。実データ/実GPU/実ブラウザではない)。
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), path = require('node:path');
const vm = require('node:vm'); const cx = { console, URLSearchParams }; cx.globalThis = cx; vm.createContext(cx); vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/mission255-qa.js'), 'utf8'), cx);
const Q = cx.LC255, V = require('../tools/qa/quality-report.cjs');
const E = Q.EXPECT;
const realBin = { http: 200, bytes: 7389159, state: 'verified', sha256: E.sha256, synthetic: false, count: E.count, tiles: E.tiles, wards: 24, north: E.north, central: E.central };
const hw = { webgl2: true, renderer: 'NVIDIA', software: false };
const scen = Q.SCENARIOS.map((s) => ({ id: s.id, label: s.label, prims: 10, visiblePrims: 5, headerCount: E.count }));
const good = () => ({ bin: realBin, gpu: hw, scenarios: scen, perf: { initialUsefulMs: 2000, fps: 45, p95: 25 }, candidates: { loaded: 0, adopted: 0 }, detail: [] });
const wrap = (ev, gpu) => Object.assign({ schema: Q.SCHEMA, dataClass: ev.dataClass, environmentClass: gpu, overall: ev.overall, gates: ev.gates });
const st = (ev, id) => ev.gates.find((g) => g.id === id).status;

test('全て実データ+実GPUで合格 → overall pass', () => { const ev = Q.evaluate(good()); assert.equal(ev.overall, 'pass'); assert.deepEqual(V.verify(wrap(ev, 'gpu-webgl2')), []); });
test('WebGL不可(クラウドChrome相当): データゲートは pass、描画/性能は blocked、overall は pass にならない', () => {
  const i = good(); i.gpu = { webgl2: false }; i.scenarios = []; i.perf = null; const ev = Q.evaluate(i);
  assert.equal(st(ev, 'data.bin.realFingerprint'), 'pass'); assert.equal(st(ev, 'gpu.webgl2'), 'blocked'); assert.equal(st(ev, 'perf.fps'), 'blocked'); assert.equal(st(ev, 'scenario.all'), 'blocked');
  assert.equal(ev.overall, 'blocked'); assert.deepEqual(V.verify(wrap(ev, 'no-webgl')), []);
});
test('SwiftShader: 描画は測れても perf は blocked で、全体 pass にしない', () => {
  const i = good(); i.gpu = { webgl2: true, renderer: 'SwiftShader', software: true }; const ev = Q.evaluate(i);
  assert.equal(st(ev, 'perf.p95'), 'blocked'); assert.notEqual(ev.overall, 'pass');
});
test('合成bin/指紋不一致は pass にならない(合成合格で完成扱い禁止)', () => {
  const i = good(); i.bin = Object.assign({}, realBin, { synthetic: true, sha256: 'x'.repeat(64), count: 3000 }); const ev = Q.evaluate(i);
  assert.equal(st(ev, 'data.bin.realFingerprint'), 'fail'); assert.equal(ev.overall, 'fail'); assert.equal(ev.dataClass, 'synthetic');
});
test('未計測の性能は未合格(pass にならない)', () => { const i = good(); i.perf = null; const ev = Q.evaluate(i); assert.equal(st(ev, 'perf.fps'), 'not_tested'); assert.equal(ev.overall, 'incomplete'); });
test('性能目標未達は fail / 実描画0は fail / 候補が採用されたら fail', () => {
  let i = good(); i.perf = { initialUsefulMs: 5000, fps: 20, p95: 80 }; assert.equal(Q.evaluate(i).overall, 'fail');
  i = good(); i.scenarios = scen.map((s) => Object.assign({}, s, { visiblePrims: 0 })); assert.equal(st(Q.evaluate(i), 'scenario.kita'), 'fail');
  i = good(); i.candidates = { loaded: 16073, adopted: 5 }; assert.equal(st(Q.evaluate(i), 'data.candidates.notAdopted'), 'fail');
});
test('bin 404 は fail(偽の成功にしない)。CLI は不整合な pass を検出', () => {
  const i = good(); i.bin = { http: 404, state: 'absent', error: 'HTTP 404' }; assert.equal(st(Q.evaluate(i), 'data.bin.fetch'), 'fail');
  const ev = Q.evaluate(Object.assign(good(), { perf: null })); const bad = wrap(ev, 'gpu-webgl2'); bad.overall = 'pass'; assert.ok(V.verify(bad).length > 0);
});
test('配線: ?qa=1 のときだけ読み込む・外部送信/自動再読込なし', () => {
  const h = fs.readFileSync(path.join(__dirname, '../public/mission37g-osaka-24ward-mvp.html'), 'utf8'), s = fs.readFileSync(path.join(__dirname, '../public/mission255-qa.js'), 'utf8');
  assert.ok(/get\('qa'\) === '1'[\s\S]{0,200}mission255-qa\.js/.test(h));
  assert.ok(!/location\.reload|sendBeacon|XMLHttpRequest|geolocation/.test(s)); assert.ok(/running/.test(s));
});
