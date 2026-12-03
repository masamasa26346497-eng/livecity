'use strict';
const test = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '../public/mission37g-osaka-24ward-mvp.html'), 'utf8');
const m = html.match(/let allFastT = 0;\n  function scheduleAll\(fast\) \{[\s\S]*?\n  \}\n/);
test('scheduleAll block extractable', () => assert.ok(m));
// fake timer clock
function mkEnv() {
  let now = 0, id = 0; const timers = new Map(), ticks = [];
  const env = { allMode: true, allT: 0, ticks, now: () => now,
    setTimeout: (f, d) => { const k = ++id; timers.set(k, { f, at: now + d }); return k; },
    clearTimeout: (k) => timers.delete(k),
    allTick: () => ticks.push(now) };
  env.advance = (ms) => { const end = now + ms; for (;;) { let b = null; for (const [k, t] of timers) if (t.at <= end && (!b || t.at < b[1].at)) b = [k, t]; if (!b) break; timers.delete(b[0]); now = Math.max(now, b[1].at); b[1].f(); } now = end; };
  const code = m[0].replace(/\ballMode\b/g, 'E.allMode').replace(/\ballT\b/g, 'E.allT').replace(/\ballTick\b/g, 'E.allTick').replace(/\bsetTimeout\b/g, 'E.setTimeout').replace(/\bclearTimeout\b/g, 'E.clearTimeout');
  vm.runInNewContext(code + '\nE.scheduleAll = scheduleAll;', { E: env });
  return env;
}
test('first meta (fast) starts allTick at once; old behavior needs 200ms', () => {
  const e = mkEnv(); e.scheduleAll(true); e.advance(1); assert.deepEqual(e.ticks, [0].map(() => e.ticks[0])); assert.equal(e.ticks.length, 1); assert.ok(e.ticks[0] <= 1);
  const o = mkEnv(); o.scheduleAll(); o.advance(199); assert.equal(o.ticks.length, 0); o.advance(2); assert.equal(o.ticks.length, 1);
});
test('subsequent metas coalesce and never delay the pending fast tick', () => {
  const e = mkEnv(); e.scheduleAll(true); e.scheduleAll(); e.scheduleAll(); e.advance(1);
  assert.equal(e.ticks.length, 1);   // fast tick ran; later normal requests were absorbed while fast was pending
  e.scheduleAll(); e.advance(100); e.scheduleAll(); e.advance(150); assert.equal(e.ticks.length, 1);   // debounce extends as before
  e.advance(100); assert.equal(e.ticks.length, 2);
});
test('allMode off schedules nothing', () => { const e = mkEnv(); e.allMode = false; e.scheduleAll(true); e.scheduleAll(); e.advance(500); assert.equal(e.ticks.length, 0); });
test('HTML wiring: only first non-stale meta is fast; timing fields reset per select and exposed', () => {
  assert.match(html, /wgFirstTickTok !== cur/);   // 231A: 世代 token ごとに最初の有効メタのみ即 replan
  assert.match(html, /scheduleAll\(fast\)/);
  for (const k of ['firstTilesetRequestMs', 'firstTilesetReadyMs', 'firstTileVisibleMs', 'firstBuildingRenderMs', 'firstBuildingMsLegacy']) assert.ok(html.includes(k), k);
  assert.match(html, /wgAt === wgSelectedAt && gen === bldgGen && WGS\.selected/);
});
