'use strict';
// 233A: 全世代共通 2 枠(TSLOT) + 旧世代 tick の引き継ぎ。HTML から実コード(TSLOT/rollingMount/allMount/allTick)を切り出して fake clock で実行する。
const test = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '../public/mission37g-osaka-24ward-mvp.html'), 'utf8');
const slotSrc = (html.match(/\/\/ 233A-BEGIN[\s\S]*?\/\/ 233A-END/) || [])[0];
const rollSrc = (html.match(/async function rollingMount\(list, mountFn, o\) \{[\s\S]*?\n  \}\n/) || [])[0];
const mountSrc = (html.match(/async function allMount\(code, level, gen\) \{[\s\S]*?\n  \}\n/) || [])[0];
const tickSrc = (html.match(/async function allTick\(\) \{[\s\S]*?\n  \}\n/) || [])[0];
test('extractable', () => { assert.ok(slotSrc && rollSrc && mountSrc && tickSrc); });
function mkClock() {
  let now = 0, id = 0; const timers = [];
  return { now: () => now, delay: (ms) => new Promise((r) => timers.push({ at: now + ms, r, k: ++id })),
    async run(until) { for (let n = 0; n < 2000; n++) { await new Promise((r) => setImmediate(r)); if (!timers.length) { await new Promise((r) => setImmediate(r)); if (!timers.length) return; } timers.sort((a, b) => a.at - b.at || a.k - b.k); if (until != null && timers[0].at > until) { now = until; await new Promise((r) => setImmediate(r)); return; } const t = timers.shift(); now = Math.max(now, t.at); t.r(); } } };
}
// 世界: 区 W1(old slow 500) W2(old fast 20) / 新世代 W3(20) W4(20)。mountTileset は本物と同じく tsAcquire→fromUrl→tsRelease→stale 破棄。
function world(clock, delays, tickOverride) {
  const w = { gen: 0, urls: [], starts: {}, cur: 0, max: 0, prims: new Set(), destroyed: [], allowed: new Set(), plan: {}, wards: [] };
  const ctx = { Promise, Array, Math, Object, Set, Map, Number, String, performance: { now: () => clock.now() }, setTimeout, clearTimeout, console };
  Object.assign(ctx, {
    stats: { wg: {}, allMode: { mountsTotal: 0, dropsTotal: 0, ticks: 0, mounted: {} }, metaDiag: { allTickCalls: 0 } }, WG_ON: true, extraSets: [], extraMeta: [], allSets: new Map(),
    wgSelectedAt: 0, EXT45: false, q: { get: () => null }, SSE0: 16, TONE: {}, $: () => ({ textContent: '', value: '' }),
    scene: { primitives: { add: (t) => w.prims.add(t), remove: (t) => w.prims.delete(t) }, requestRender() {}, globe: { ellipsoid: {} } },
    fmt: String, fail() {}, clearBuildingPick() {}, lvlSse: () => 16, isMoving: () => false, vecViewSync() {}, vecTick() {}, wgPrune() {}, wgAfterTick() {}, lod0Sync() {},
    ensureExtraMeta: async () => {}, WardUI: { load: async () => ({ wards: w.wards }) }, WGS: { allows: (c) => w.allowed.has(c) },
    viewer: { camera: { pickEllipsoid: () => null, positionWC: {}, heading: 0, pitch: 0, frustum: {} }, canvas: { clientWidth: 1, clientHeight: 1 } },
    Cesium: { Cartesian2: function () {} }, cartToLocal: () => ({ x: 0, z: 0, h: 100 }), LC45F: { plan: () => ({ want: w.plan, drop: [], culled: [] }) },
    allDrop(c) { ctx.allSets.delete(c); }, allSetLevel() {}, allSync() {},
  });
  ctx.bldgGen = 0;
  const wrapped = `let bldgGen = 0; const getGen = () => bldgGen; const setGen = (v) => { bldgGen = v; };
  let allMode = true, allBusy = false, allDirty = false, allT = 0, allOwner = 0, allBusyGen = -1;
  ${slotSrc}
  async function mountTileset(base, gen) {
    let slot = false; if (WG_ON) { slot = await tsAcquire(gen); if (!slot) return null; }
    let ts; try { ts = await fromUrl(base); } finally { if (slot) tsRelease(); }
    if (gen !== bldgGen) { ts.destroy(); return null; }
    scene.primitives.add(ts); return ts;
  }
  ${rollSrc}
  ${mountSrc}
  ${tickOverride || tickSrc}
  out.api = { allTick, TSLOT, getGen, setGen, getBusy: () => allBusy };`;
  ctx.fromUrl = async (base) => { const code = base.replace('/', ''); w.urls.push(code); w.starts[code] = clock.now(); w.cur++; w.max = Math.max(w.max, w.cur); await clock.delay(delays[code]); w.cur--; const t = { code, destroyed: false, isDestroyed() { return this.destroyed; }, destroy() { this.destroyed = true; w.destroyed.push(code); }, allTilesLoaded: { addEventListener() {} }, report: null }; return t; };
  ctx.out = {}; ctx.extraMeta = ['W1', 'W2', 'W3', 'W4'].map((c) => ({ id: c, base: c + '/', external: true, source: { wardCode: c }, report: { totals: { buildings: 1 }, selectedTiles: 1 } }));
  vm.runInNewContext(wrapped, ctx);
  w.api = ctx.out.api; w.ctx = ctx; w.setWards = (codes) => { w.wards = codes.map((c) => ({ wardCode: c, bbox: { minX: 0, maxX: 0, minZ: 0, maxZ: 0 } })); };
  return w;
}
test('A(old slow 500)/B(old fast 20)/new C,D: global active<=2, C starts when B frees slot (not after A), old tick no longer blocks new tick', async () => {
  const clock = mkClock(), w = world(clock, { W1: 500, W2: 20, W3: 20, W4: 20 });
  w.allowed = new Set(['W1', 'W2']); w.plan = { W1: 'detail', W2: 'detail' }; w.setWards(['W1', 'W2', 'W3', 'W4']);
  const api = w.api; api.setGen(1);
  const p1 = api.allTick();   // 旧世代: W1(500) W2(20)
  await clock.run(19);
  // t=19 切替: 新世代(W3,W4 を許可)。旧 W2 は t=20 完了
  api.setGen(2); w.allowed = new Set(['W3', 'W4']); w.plan = { W3: 'detail', W4: 'detail' }; w.ctx.allSets.clear();
  const p2 = api.allTick();   // allBusy だが旧世代なので引き継ぐ
  await clock.run(); await p1; await p2;
  assert.equal(w.starts.W1, 0); assert.equal(w.starts.W2, 0);
  assert.equal(w.starts.W3, 20, 'W3 は W2 が空けた枠で即開始(W1 の 500ms を待たない)');
  assert.equal(w.starts.W4, 40);
  assert.ok(w.max <= 2, 'fromUrl 同時数=' + w.max); assert.ok(api.TSLOT.max <= 2);
  assert.deepEqual(Array.from(w.urls).sort(), ['W1', 'W2', 'W3', 'W4']);   // 各 URL 1 回(重複 0)
  assert.equal(api.TSLOT.active, 0); assert.equal(api.TSLOT.q.length, 0); assert.equal(api.getBusy(), false);
  // 旧 W1 は完了後に安全に destroy され、scene には新世代のみ
  assert.ok(w.destroyed.includes('W1')); assert.ok(w.destroyed.includes('W2'));
  assert.deepEqual(Array.from(w.prims).map((t) => t.code).sort(), ['W3', 'W4']);
  console.log('233A fixture: C start=' + w.starts.W3 + 'ms D start=' + w.starts.W4 + 'ms maxInflight=' + w.max + ' (旧方式は A の 500ms 完了後 tick が走るため C は 500ms 以降)');
});
test('pre-233A behaviour (takeover disabled) reproduces the block: new-gen C starts only after the old 500ms job', async () => {
  const clock = mkClock();
  const old = tickSrc.replace('if (allBusy && !(WG_ON && allBusyGen !== bldgGen)) {', 'if (allBusy) {');
  assert.notEqual(old, tickSrc);
  const w = world(clock, { W1: 500, W2: 20, W3: 20, W4: 20 }, old);
  w.allowed = new Set(['W1', 'W2']); w.plan = { W1: 'detail', W2: 'detail' }; w.setWards(['W1', 'W2', 'W3', 'W4']);
  const api = w.api; api.setGen(1); const p1 = api.allTick(); await clock.run(19);
  api.setGen(2); w.allowed = new Set(['W3', 'W4']); w.plan = { W3: 'detail', W4: 'detail' }; w.ctx.allSets.clear();
  const p2 = api.allTick();   // 旧実装: dirty のみ
  await clock.run(); await p1; await p2;
  assert.equal(w.starts.W3 == null || w.starts.W3 >= 500, true, 'old: W3 start=' + w.starts.W3);
});
test('queued old-gen jobs are purged at switch (network 0), in-flight old jobs keep their slot until done', async () => {
  const clock = mkClock(), w = world(clock, { W1: 500, W2: 500, W3: 20, W4: 20 });
  const api = w.api; api.setGen(1);
  w.allowed = new Set(['W1', 'W2']); w.plan = { W1: 'detail', W2: 'detail' }; w.setWards(['W1', 'W2', 'W3', 'W4']);
  const p1 = api.allTick(); await clock.run(10);   // W1,W2 開始済み(2 枠とも旧)
  api.setGen(2); w.allowed = new Set(['W3', 'W4']); w.plan = { W3: 'detail', W4: 'detail' }; w.ctx.allSets.clear();
  const p2 = api.allTick(); await clock.run(100);
  assert.equal(api.TSLOT.active, 2, '2 枠とも旧 job が占有: 新世代は即表示できない(上限を破らない)'); assert.equal(w.starts.W3, undefined);
  assert.equal(api.TSLOT.q.length, 2);
  api.setGen(3); w.allowed = new Set(['W3']); w.plan = { W3: 'detail' }; w.ctx.allSets.clear(); w.ctx.tsPurge && 0;
  const p3 = api.allTick();   // 第 2 世代の未開始 W3,W4 は破棄、第 3 世代の W3 のみ
  await clock.run(); await p1; await p2; await p3;
  assert.equal(api.TSLOT.staleDropped >= 2, true);
  assert.deepEqual(w.urls.filter((u) => u === 'W4'), []);   // 未開始の旧 job は fromUrl(=network) を発行しない
  assert.equal(w.urls.filter((u) => u === 'W3').length, 1);
  assert.ok(w.max <= 2); assert.equal(api.TSLOT.active, 0); assert.equal(api.TSLOT.q.length, 0);
  assert.deepEqual(Array.from(w.prims).map((t) => t.code), ['W3']);
});
test('rejection releases the slot (no orphan active)', async () => {
  const clock = mkClock(), w = world(clock, { W1: 10, W2: 10, W3: 10, W4: 10 });
  const orig = w.ctx.fromUrl; w.ctx.fromUrl = async (b) => { if (b.startsWith('W1')) { await clock.delay(5); throw new Error('404'); } return orig(b); };
  w.allowed = new Set(['W1', 'W2', 'W3']); w.plan = { W1: 'detail', W2: 'detail', W3: 'detail' }; w.setWards(['W1', 'W2', 'W3']);
  w.api.setGen(1); const p = w.api.allTick(); await clock.run(); await p;
  assert.equal(w.api.TSLOT.active, 0); assert.ok(w.starts.W3 != null);
});
test('HTML wiring: real mountTileset uses tsAcquire/tsRelease; wgSelect purges; wgGoT delegates to allTick', () => {
  assert.match(html, /ts = await tsFlightFetch\(/);   // 234A: 枠(tsAcquire/tsRelease)は tsFlightFetch 内で取得・解放
  assert.match(html, /return tsAcquire\(gen\)\.then\(/);
  assert.match(html, /finally \{ TFLIGHT\.delete\(key\); tsRelease\(\); \}/);
  assert.match(html, /tsPurge\(\);\s+\/\/ 233A/);
  assert.match(html, /pendingRetry = false; allTick\(\); \}, goDelay\)/);
  assert.match(html, /globalMount/);
});
