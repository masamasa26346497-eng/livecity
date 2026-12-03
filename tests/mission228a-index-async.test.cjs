'use strict';
const test = require('node:test'); const assert = require('node:assert/strict');
const fs0 = require('node:fs'), path0 = require('node:path'), vm = require('node:vm');
const sb = { performance, setTimeout }; sb.window = sb; vm.createContext(sb);
vm.runInContext(fs0.readFileSync(path0.join(__dirname, '../public/mission45k-viewcull.js'), 'utf8'), sb);
const K = sb.LC45K;
function rng(seed) { let s = seed; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; }
function mk(nf, np, seed) { const r = rng(seed), fs = []; for (let i = 0; i < nf; i++) { let x = r() * 6000, z = r() * 6000; const p = [[x, z]]; for (let j = 0; j < np; j++) { x += (r() - 0.5) * 120; z += (r() - 0.5) * 120; p.push([x, z]); } fs.push({ id: 'f' + i, p }); } return fs; }
const styleOf = (f) => (f.id === 'f3' ? null : { width: 2 });
const norm = (idx) => JSON.stringify({ s: { ...idx.stats, yields: 0, maxSliceMs: 0 }, c: [...idx.cells.entries()].map(([k, c]) => [k, c.vertices, c.cx, c.cz, c.runs.map((r) => [r.f.id, r.pts]), c.chunks.map((h) => [h.vertices, h.runs.length])]) });
const fake = () => { let t = 0; return { now: () => t, tickBy: (d) => { t += d; } }; };

test('async index is deep-equal to sync (many features + one huge feature)', async () => {
  const fs = mk(300, 40, 1).concat([{ id: 'huge', p: mk(1, 12000, 9)[0].p }]);
  const a = K.buildIndex(fs, styleOf, 400), b = await K.buildIndexAsync(fs, styleOf, 400, { budgetMs: 0.0001, checkEvery: 50, yieldFn: () => Promise.resolve() });
  assert.equal(norm(a), norm(b)); assert.ok(b.stats.yields > 10);
  assert.ok(a.stats.chunks > a.cells.size - 1);
});
test('yields inside a single long feature (slice bounded by checkEvery)', async () => {
  const f = [{ id: 'one', p: mk(1, 20000, 5)[0].p }]; let y = 0;
  const c = fake(); const idx = await K.buildIndexAsync(f, null, 400, { budgetMs: 1, checkEvery: 100, now: () => { c.tickBy(0.05); return c.now(); }, yieldFn: async () => { y++; } });
  assert.ok(y >= 5, 'yielded ' + y); assert.equal(idx.stats.yields, y); assert.equal(idx.stats.segments, 20000);
});
test('stale aborts after a yield and returns null', async () => {
  let stale = false, y = 0;
  const r = await K.buildIndexAsync(mk(200, 40, 3), styleOf, 400, { budgetMs: 0.0001, checkEvery: 10, yieldFn: async () => { if (++y === 3) stale = true; }, isStale: () => stale });
  assert.equal(r, null); assert.equal(y, 3);
  assert.equal(await K.buildIndexAsync([], null, 400, { isStale: () => true }), null);
});
test('empty/invalid input matches sync; retry after abort works', async () => {
  const bad = [{ id: 'a', p: [[0, 0]] }, { id: 'b' }];
  assert.equal(norm(K.buildIndex(bad, null, 400)), norm(await K.buildIndexAsync(bad, null, 400, {})));
  const fs = mk(50, 30, 4); let stale = true;
  await K.buildIndexAsync(fs, null, 400, { budgetMs: 0.0001, checkEvery: 5, isStale: () => stale }); stale = false;
  assert.equal(norm(K.buildIndex(fs, null, 400)), norm(await K.buildIndexAsync(fs, null, 400, {})));
});
test('bench (info): sync vs cooperative on 30k segments', async () => {
  const fs = mk(600, 50, 7).concat([{ id: 'huge', p: mk(1, 12000, 8)[0].p }]);
  let t = performance.now(); K.buildIndex(fs, null, 400); const sync = performance.now() - t;
  t = performance.now(); const r = await K.buildIndexAsync(fs, null, 400, { budgetMs: 6 }); const as = performance.now() - t;
  console.log('228A bench segments=' + r.stats.segments + ' syncTotalMs=' + sync.toFixed(1) + ' asyncTotalMs=' + as.toFixed(1) + ' yields=' + r.stats.yields + ' maxSliceMs=' + r.stats.maxSliceMs);
  assert.ok(r.stats.maxSliceMs < 50);
});
test('HTML wiring: wardgroups-only async index with stale guard', () => {
  const h = require('fs').readFileSync(require('path').join(__dirname, '../public/mission37g-osaka-24ward-mvp.html'), 'utf8');
  assert.match(h, /WG_ON && LC45K\.buildIndexAsync/); assert.match(h, /else idx = LC45K\.buildIndex\(/);
});
