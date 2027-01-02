'use strict';
// Mission 239A: LOD2 ナビは既定で閉じ、閉じている間はポーリングしない。実コードの開閉ブロックを切り出して偽 DOM/偽タイマーで実行する。
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '../tools/lod2/lod2-overlay.js'), 'utf8');
const a = src.indexOf('let tLive = null'), b = src.indexOf('setOpen(new URLSearchParams'), e = src.indexOf('\n', b);
assert.ok(a > 0 && b > a);
const block = src.slice(a, e);
function run(search) {
  const timers = new Map(); let id = 0, live = 0, wards = 0; const listeners = {};
  const attrs = {}; const panel = { hidden: true, querySelector: () => ({ focus() { panel.focused = true; } }) };
  const toggle = { setAttribute: (k, v) => { attrs[k] = v; }, focus() {}, onclick: null };
  const win = { __lc152: {} }; const state = {};
  const setInterval = (fn, ms) => { timers.set(++id, { fn, ms }); return id; }, clearInterval = (i) => timers.delete(i);
  const refreshLive = () => { live++; }, refreshWards = () => { wards++; };
  const document = { addEventListener: (t, f) => { listeners[t] = f; } };
  const fn = new Function('panel', 'toggle', 'state', 'window', 'setInterval', 'clearInterval', 'refreshLive', 'refreshWards', 'document', 'location', 'URLSearchParams', block + '\n return toggle;');
  fn(panel, toggle, state, win, setInterval, clearInterval, refreshLive, refreshWards, document, { search }, URLSearchParams);
  return { panel, toggle, attrs, timers, win, listeners, counts: () => ({ live, wards }) };
}
test('既定は閉じ、ポーリングなし', () => {
  const r = run('?lod2=1&wgdebug=1&perf=1');
  assert.strictEqual(r.panel.hidden, true); assert.strictEqual(r.attrs['aria-expanded'], 'false');
  assert.strictEqual(r.timers.size, 0); assert.deepStrictEqual(r.counts(), { live: 0, wards: 0 });
});
test('開く→更新1回+interval、閉じる→interval解除、Escで閉じる', () => {
  const r = run('?lod2=1'); r.toggle.onclick();
  assert.strictEqual(r.panel.hidden, false); assert.strictEqual(r.attrs['aria-expanded'], 'true'); assert.strictEqual(r.timers.size, 2);
  assert.deepStrictEqual(r.counts(), { live: 1, wards: 1 }); assert.ok(r.panel.focused);
  r.listeners.keydown({ key: 'Escape' }); assert.strictEqual(r.panel.hidden, true); assert.strictEqual(r.timers.size, 0);
  r.toggle.onclick(); r.toggle.onclick(); assert.strictEqual(r.timers.size, 0);
});
test('lod2panel=1 で初期表示', () => { const r = run('?lod2=1&lod2panel=1'); assert.strictEqual(r.panel.hidden, false); assert.strictEqual(r.timers.size, 2); });
test('配線: 常時 setInterval 無し・出典は常時表示・トグルは button+aria', () => {
  assert.ok(!/^\s*setInterval\(refresh/m.test(src));
  assert.match(src, /<summary[^>]*>出典: 国土交通省 PLATEAU/);
  assert.match(src, /aria-controls', 'lc152-panel'/); assert.match(src, /max-width:calc\(100vw - 16px\)/);
  assert.match(src, /wardgroups=1/);
});
