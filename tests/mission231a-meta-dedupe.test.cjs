'use strict';
const test = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '../public/mission37g-osaka-24ward-mvp.html'), 'utf8');
const m = html.match(/  const metaClaimed = new Set\(\);[\s\S]*?\n  function wgOnMetaArrived\(code\) \{[\s\S]*?\n  \}\n/);
test('231A block extractable', () => assert.ok(m));
function mk() {
  const E = { extraMeta: [], metaTasks: new Map(), stats: {}, allowed: new Set(['A', 'B']), token: 1, selected: true, posts: 0, sched: [], allMode: true };
  const ctx = { E, performance: { now: () => 100 }, wgSelectedAt: 0 };
  const code = m[0].replace(/\bextraMeta\b/g, 'E.extraMeta').replace(/\bmetaTasks\b/g, 'E.metaTasks').replace(/\bstats\b/g, 'E.stats')
    .replace(/\bpostExtraMeta\(\)/g, 'E.posts++').replace(/\ballMode\b/g, 'E.allMode').replace(/\bscheduleAll\(/g, 'E.sched.push(').replace(/\bWGS\b/g, 'E.WGS');
  E.WGS = { get token() { return E.token; }, get selected() { return E.selected; }, allows: (c) => E.allowed.has(c) };
  E.stats.wg = { firstMetaMs: null };
  vm.runInNewContext(code + '\nE.plan = wgPlanMetaQueue; E.arrived = wgOnMetaArrived; E.claimed = metaClaimed; E.diag = metaDiag;', ctx);
  return E;
}
const d = (id) => ({ id });
test('re-entrant plan (every allTick) does not re-queue claimed defs', () => {
  const E = mk(); const defs = [d('a'), d('b'), d('c')];
  const p1 = E.plan(defs); assert.equal(p1.queue.length, 3);
  for (let i = 0; i < 5; i++) { const p = E.plan(defs); assert.equal(p.queue.length, 0); assert.equal(p.joined.length, 3); }
  assert.equal(E.diag.joinHits, 15);
});
test('arrival post-processing once per def; only first valid meta per token is fast', () => {
  const E = mk();
  E.arrived('A'); E.arrived('B'); assert.deepEqual(Array.from(E.sched), [true, false]); assert.equal(E.diag.processOnce, 2); assert.equal(E.stats.wg.firstMetaMs, 100);
  E.token = 2; E.arrived('A'); assert.deepEqual(Array.from(E.sched), [true, false, true]);   // new selection: fast again
  E.arrived('Z'); assert.equal(E.sched[3], false);   // not allowed in current group: never fast
});
test('released claim / success / failure semantics', () => {
  const E = mk(); const defs = [d('a'), d('b')];
  E.plan(defs); E.claimed.delete('a'); E.extraMeta.push({ id: 'a' }); E.claimed.delete('b');
  const f = Promise.resolve(false); f.__failed = true; E.metaTasks.set('b', f);
  assert.equal(E.plan(defs).queue.length, 0);   // a loaded, b failed (no retry storm)
  E.metaTasks.delete('b');   // wgRetryMeta
  assert.deepEqual(Array.from(E.plan(defs).queue, (x) => x.id), ['b']);   // retry works, fetched once
});
test('wiring: claim released in finally; diag exposed; non-allowed arrival is not fast', () => {
  assert.match(html, /finally \{ metaClaimed\.delete\(d\.id\); \}/);
  for (const k of ['metaDiag', 'allTickCalls', 'allMountStartMs', 'workerStarts', 'joinHits', 'processOnce']) assert.ok(html.includes(k), k);
});
