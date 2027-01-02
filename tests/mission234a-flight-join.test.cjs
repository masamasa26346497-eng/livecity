'use strict';
// 234A: 進行中 fromUrl の join。HTML から実コード(233A TSLOT + 234A tsFlightFetch + allMount)を切り出し、fake clock と fake fromUrl で実行する。
const test = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '../public/mission37g-osaka-24ward-mvp.html'), 'utf8');
const slotSrc = (html.match(/\/\/ 233A-BEGIN[\s\S]*?\/\/ 233A-END/) || [])[0];
const flightSrc = (html.match(/\/\/ 234A-BEGIN[\s\S]*?\/\/ 234A-END/) || [])[0];
const mountSrc = (html.match(/async function allMount\(code, level, gen\) \{[\s\S]*?\n  \}\n/) || [])[0];
test('extractable', () => { assert.ok(slotSrc && flightSrc && mountSrc); });
function mkClock() {
  let now = 0, id = 0; const timers = [];
  return { now: () => now, delay: (ms) => new Promise((r) => timers.push({ at: now + ms, r, k: ++id })),
    async run(until) { for (let n = 0; n < 2000; n++) { await new Promise((r) => setImmediate(r)); if (!timers.length) { await new Promise((r) => setImmediate(r)); if (!timers.length) return; } timers.sort((a, b) => a.at - b.at || a.k - b.k); if (until != null && timers[0].at > until) { now = until; await new Promise((r) => setImmediate(r)); return; } const t = timers.shift(); now = Math.max(now, t.at); t.r(); } } };
}
function world(clock, delays, opts) {
  const w = { urls: [], starts: {}, cur: 0, max: 0, adds: [], destroyed: [], fail: new Set() };
  const ctx = { Promise, Array, Math, Object, Set, Map, JSON, Number, String, performance: { now: () => clock.now() }, console };
  Object.assign(ctx, { stats: { wg: {}, allMode: { mountsTotal: 0 } }, WG_ON: true, extraSets: [], allSets: new Map(), allMode: true, lvlSse: () => 16,
    scene: { primitives: { add: (t) => w.adds.push(t), remove() {} }, requestRender() {} }, extraMeta: ['W1', 'W2'].map((c) => ({ id: c, base: c + '/', external: true, source: { wardCode: c }, report: {} })) });
  ctx.fromUrl = async (base, o) => { const c = base.replace('/', ''); w.urls.push(c); w.starts[c] = clock.now(); w.cur++; w.max = Math.max(w.max, w.cur);
    await clock.delay(delays[c]); w.cur--; if (w.fail.has(c)) throw new Error('404');
    return { code: c, o, n: w.urls.length, destroyed: false, isDestroyed() { return this.destroyed; }, destroy() { if (this.destroyed) throw new Error('double destroy'); this.destroyed = true; w.destroyed.push(this.n); }, allTilesLoaded: { addEventListener() {} } }; };
  ctx.out = {};
  vm.runInNewContext(`let bldgGen = 0;
  ${slotSrc}
  ${flightSrc}
  async function mountTileset(base, gen, sse) {
    const fuOpt = { maximumScreenSpaceError: sse || 16 };
    const ts = await tsFlightFetch(base + 'tileset.json|' + JSON.stringify(fuOpt), gen, () => fromUrl(base, fuOpt), {});
    if (!ts) return null;
    if (gen !== bldgGen) { ts.destroy(); return null; }
    scene.primitives.add(ts); return ts;
  }
  ${mountSrc}
  out.api = { allMount, mountTileset, TSLOT, TSHARE, TFLIGHT, setGen: (v) => { bldgGen = v; } };`, ctx);
  w.api = ctx.out.api; w.ctx = ctx; return w;
}
test('都心→他→都心: 進行中 fromUrl を再取得せず join、1 instance を新世代へ 1 度だけ add、destroy なし', async () => {
  const clock = mkClock(), w = world(clock, { W1: 300, W2: 700 }), a = w.api;
  a.setGen(1); const p1 = [a.allMount('W1', 'detail', 1), a.allMount('W2', 'detail', 1)];
  await clock.run(20); a.setGen(2); w.ctx.allSets.clear();            // 他地域へ
  await clock.run(40); a.setGen(3); w.ctx.allSets.clear();            // 都心へ戻る
  const p3 = [a.allMount('W1', 'detail', 3), a.allMount('W2', 'detail', 3)];
  await clock.run(); await Promise.all([...p1, ...p3]);
  assert.deepEqual(w.urls.slice().sort(), ['W1', 'W2'], 'fromUrl は各 1 件(重複 0)');
  assert.ok(w.max <= 2); assert.equal(w.adds.length, 2); assert.equal(new Set(w.adds).size, 2);
  assert.equal(w.destroyed.length, 0); assert.equal(a.TSHARE.joins, 2); assert.equal(a.TSHARE.saves, 2);
  assert.equal(a.TFLIGHT.size, 0); assert.equal(a.TSLOT.active, 0);
  assert.equal(w.ctx.allSets.get('W1').entries.length, 1);
  console.log('234A fixture: fromUrl=' + w.urls.length + ' (旧実装は 4) maxSlots=' + w.max + ' W1 add@' + clock.now() + 'ms(模擬時刻)');
});
test('戻らない場合: 解決した孤児 tileset は即 destroy、flight Map は空', async () => {
  const clock = mkClock(), w = world(clock, { W1: 300, W2: 700 }), a = w.api;
  a.setGen(1); const p = [a.allMount('W1', 'detail', 1), a.allMount('W2', 'detail', 1)];
  await clock.run(20); a.setGen(2); w.ctx.allSets.clear();
  await clock.run(); await Promise.all(p);
  assert.equal(w.adds.length, 0); assert.equal(w.destroyed.length, 2); assert.equal(a.TSHARE.orphanDestroyed, 2);
  assert.equal(a.TFLIGHT.size, 0); assert.equal(a.TSLOT.active, 0); assert.equal(w.ctx.stats.allMode.lastError, undefined);
});
test('option が異なれば join しない(各々 fromUrl)', async () => {
  const clock = mkClock(), w = world(clock, { W1: 50, W2: 50 }), a = w.api;
  a.setGen(1); const p = [a.mountTileset('W1/', 1, 16), a.mountTileset('W1/', 1, 24)];
  await clock.run(); const r = await Promise.all(p);
  assert.equal(w.urls.length, 2); assert.ok(r[0] && r[1]); assert.equal(a.TSHARE.joins, 0); assert.ok(w.max <= 2);
});
test('reject(404): 全 waiter が reject され flight/枠は解放、再試行で再取得できる', async () => {
  const clock = mkClock(), w = world(clock, { W1: 50, W2: 50 }), a = w.api;
  w.fail.add('W1'); a.setGen(1);
  const p1 = a.mountTileset('W1/', 1, 16).catch((e) => 'rej'); await clock.run(10);
  const p2 = a.mountTileset('W1/', 1, 16).catch((e) => 'rej');   // join
  await clock.run(); assert.deepEqual([await p1, await p2], ['rej', 'rej']);
  assert.equal(a.TFLIGHT.size, 0); assert.equal(a.TSLOT.active, 0);
  w.fail.clear(); const p3 = a.mountTileset('W1/', 1, 16); await clock.run(); assert.ok(await p3); assert.equal(w.urls.length, 2);
});
test('同一世代で同一 key の 2 件同時要求: instance は 1 件にだけ渡り二重 add/destroy なし', async () => {
  const clock = mkClock(), w = world(clock, { W1: 50, W2: 50 }), a = w.api;
  a.setGen(1); const p = [a.mountTileset('W1/', 1, 16), a.mountTileset('W1/', 1, 16)];
  await clock.run(); const r = await Promise.all(p);
  assert.equal(w.urls.length, 1); assert.equal(r.filter(Boolean).length, 1); assert.equal(w.adds.length, 1); assert.equal(w.destroyed.length, 0);
});
test('join は新規枠を取らない: 2 枠占有中でも同一 URL への join は即成立し、未開始の旧世代 job は fromUrl しない', async () => {
  const clock = mkClock(), w = world(clock, { W1: 300, W2: 300, X: 10 }), a = w.api;
  w.ctx.fromUrl = ((o) => async (b, op) => { return o(b, op); })(w.ctx.fromUrl);
  a.setGen(1); a.mountTileset('W1/', 1, 16); a.mountTileset('W2/', 1, 16); const q = a.mountTileset('X/', 1, 16);
  await clock.run(5); a.setGen(2);
  const j = a.mountTileset('W1/', 2, 16); await clock.run();
  assert.equal(await q, null); assert.ok(await j); assert.equal(w.urls.includes('X'), false); assert.equal(w.urls.filter((u) => u === 'W1').length, 1); assert.ok(w.max <= 2);
});
test('HTML wiring', () => {
  assert.match(html, /TFLIGHT/); assert.match(html, /orphanDestroyed/); assert.match(html, /JSON\.stringify\(fuOpt\)/);
});
