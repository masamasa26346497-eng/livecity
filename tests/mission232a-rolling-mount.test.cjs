'use strict';
const test = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '../public/mission37g-osaka-24ward-mvp.html'), 'utf8');
const m = html.match(/async function rollingMount\(list, mountFn, o\) \{[\s\S]*?\n  \}\n/);
test('rollingMount extractable', () => assert.ok(m));
// fake clock + promises
function mkClock() {
  let now = 0, id = 0; const timers = [];
  return { now: () => now, delay: (ms) => new Promise((r) => timers.push({ at: now + ms, r, k: ++id })),
    async run() { for (let n = 0; n < 1000; n++) { await new Promise((r) => setImmediate(r)); if (!timers.length) { await new Promise((r) => setImmediate(r)); if (!timers.length) return; } timers.sort((a, b) => a.at - b.at || a.k - b.k); const t = timers.shift(); now = Math.max(now, t.at); t.r(); } } };
}
const load = () => { const c = {}; vm.runInNewContext(m[0] + '\nout.rollingMount = rollingMount;', { out: c, Promise, Array, Math }); return c.rollingMount; };
const DELAYS = { A: 20, B: 500, C: 20, D: 20 };
function scenario(clock, kind, extra) {
  const starts = {}, ends = {}; let cur = 0, max = 0, fetches = 0;
  const mountFn = async (item) => { const k = item[0]; fetches++; starts[k] = clock.now(); cur++; max = Math.max(max, cur); await clock.delay(DELAYS[k]); cur--; ends[k] = clock.now(); };
  const list = ['A', 'B', 'C', 'D'].map((k) => [k, 'detail']);
  const run = kind === 'rolling' ? load()(list, mountFn, Object.assign({ limit: 2, shouldStop: () => false }, extra))
    : (async () => { for (let i = 0; i < list.length; i += 2) await Promise.all(list.slice(i, i + 2).map(mountFn)); })();
  return { starts, ends, run, stat: () => ({ max, fetches }) };
}
test('A20/B500/C20/D20: rolling starts C at 20ms (old batch waits until 500ms); max parallel 2; all complete earlier', async () => {
  const c1 = mkClock(), old = scenario(c1, 'batch'); const p1 = old.run; await c1.run(); await p1;
  const c2 = mkClock(), nw = scenario(c2, 'rolling'); const p2 = nw.run; await c2.run(); await p2;
  assert.equal(old.starts.C, 500); assert.equal(nw.starts.C, 20); assert.equal(nw.starts.D, 40);
  assert.equal(old.stat().max, 2); assert.equal(nw.stat().max, 2); assert.equal(nw.stat().fetches, 4);
  assert.equal(nw.starts.A, 0); assert.equal(nw.starts.B, 0);   // A,B(優先上位 2 件)は従来どおり同時開始
  const endOld = Math.max(...Object.values(old.ends)), endNew = Math.max(...Object.values(nw.ends));
  assert.equal(endOld, 520); assert.equal(endNew, 500);
  console.log('fixture(fake clock): batch start C=' + old.starts.C + 'ms,all done=' + endOld + 'ms / rolling start C=' + nw.starts.C + 'ms,all done=' + endNew + 'ms');
});
test('priority order preserved; diag records inflightMax and completion order', async () => {
  const c = mkClock(), diag = { inflightMax: 0 }, s = scenario(c, 'rolling', { diag, gen: 7 }); await c.run(); await s.run;
  assert.equal(diag.inflightMax, 2); assert.equal(diag.gen, 7); assert.deepEqual(Array.from(diag.order), ['A', 'C', 'D', 'B']);
  assert.ok(s.starts.A <= s.starts.B && s.starts.B <= s.starts.C && s.starts.C <= s.starts.D);
});
test('shouldStop (stale gen / allDirty) halts new starts, started ones finish; allSets-like leak 0', async () => {
  const c = mkClock(); let stop = false; const done = [];
  const f = load();
  const mountFn = async (it) => { await c.delay(it[0] === 'B' ? 500 : 20); done.push(it[0]); if (it[0] === 'A') stop = true; };
  const p = f([['A'], ['B'], ['C'], ['D']], mountFn, { limit: 2, shouldStop: () => stop }); await c.run(); await p;
  assert.deepEqual(done.sort(), ['A', 'B']);   // A 完了で stale → C/D は開始しない
});
test('rejecting mount does not block the others; onEach per completion; allDirty only stops after first start', async () => {
  const c = mkClock(); const each = [];
  const p = load()([['A'], ['B'], ['C']], async (it) => { await c.delay(10); if (it[0] === 'A') throw new Error('404'); }, { limit: 2, shouldStop: (n) => n > 0 && true === false, onEach: (it) => each.push(it[0]) });
  await c.run(); await p; assert.deepEqual(each.sort(), ['A', 'B', 'C']);
  const q = []; await load()([['X'], ['Y']], async (it) => { q.push(it[0]); }, { limit: 2, shouldStop: (n) => n > 0 });
  assert.deepEqual(q, ['X']);   // 最初の 1 件は必ず開始(allDirty でも進捗ゼロにならない)
});
test('HTML wiring: WG uses rolling with limit 2; legacy mode keeps fixed batch', () => {
  assert.match(html, /if \(WG_ON\) \{[^\n]*\n\s*await rollingMount\(adds,[^\n]*limit: 2/);
  assert.match(html, /const BATCH = 2;\n\s*for \(let i = 0; i < adds\.length; i \+= BATCH\)/);
  assert.match(html, /mountSched/);
});
