'use strict';
const test = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const sb = { performance, setTimeout }; sb.window = sb; vm.createContext(sb);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/mission45k-viewcull.js'), 'utf8'), sb);
const K = sb.LC45K;
function rng(seed) { let s = seed; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; }
function mk(nf, np, seed) { const r = rng(seed), o = []; for (let i = 0; i < nf; i++) { let x = r() * 6000, z = r() * 6000; const p = [[x, z]]; for (let j = 0; j < np; j++) { x += (r() - 0.5) * 120; z += (r() - 0.5) * 120; p.push([x, z]); } o.push({ id: 'f' + i, p }); } return o; }
const norm = (i) => JSON.stringify({ s: { ...i.stats, yields: 0, maxSliceMs: 0 }, c: [...i.cells.entries()].map(([k, c]) => [k, c.vertices, c.runs.map((r) => [r.f.id, r.pts]), c.chunks.map((h) => h.vertices)]) });
const html = fs.readFileSync(path.join(__dirname, '../public/mission37g-osaka-24ward-mvp.html'), 'utf8');

test('budgetMs as function: deep-equal to sync, evaluated per slice', async () => {
  const f = mk(300, 40, 1).concat([{ id: 'huge', p: mk(1, 12000, 9)[0].p }]);
  let calls = 0;
  const r = await K.buildIndexAsync(f, null, 400, { budgetMs: () => { calls++; return 0.0001; }, checkEvery: 50, yieldFn: () => Promise.resolve() });
  assert.equal(norm(r), norm(K.buildIndex(f, null, 400))); assert.ok(calls > 10 && r.stats.yields > 10);
});
test('idle budget builds with far fewer yields than moving budget (same result)', async () => {
  const f = mk(600, 50, 7).concat([{ id: 'huge', p: mk(1, 12000, 8)[0].p }]);
  let t = performance.now(); K.buildIndex(f, null, 400); const sync = performance.now() - t;
  t = performance.now(); const mv = await K.buildIndexAsync(f, null, 400, { budgetMs: () => 6, checkEvery: 512 }); const tm = performance.now() - t;
  t = performance.now(); const id = await K.buildIndexAsync(f, null, 400, { budgetMs: () => 24, checkEvery: 512 }); const ti = performance.now() - t;
  console.log('229A bench(CPU only, no network) segments=' + id.stats.segments + ' sync=' + sync.toFixed(1) + 'ms moving(6ms)=' + tm.toFixed(1) + 'ms yields=' + mv.stats.yields + ' maxSlice=' + mv.stats.maxSliceMs + ' | idle(24ms)=' + ti.toFixed(1) + 'ms yields=' + id.stats.yields + ' maxSlice=' + id.stats.maxSliceMs);
  assert.equal(norm(mv), norm(id)); assert.ok(id.stats.yields <= mv.stats.yields);
});
test('HTML: isolated select starts immediately, rapid reselect keeps 250ms; adaptive budget wired', () => {
  assert.match(html, /prevSel && wgSelectedAt - prevSel < 1200\) \? 250 : 0/);
  assert.match(html, /budgetMs: \(\) => \(isMoving\(\) \? 6 : 24\)/);
});
