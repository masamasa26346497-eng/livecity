'use strict';
const test = require('node:test'); const assert = require('node:assert');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const sb = { performance }; sb.window = sb; vm.createContext(sb);
for (const f of ['mission45k-viewcull.js', 'mission45p-areacull.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '../public', f), 'utf8'), sb);
const K = sb.LC45K, P = sb.LC45P;
const line = (n, x0 = 10, z = 10, step = 0.01) => Array.from({ length: n }, (_, i) => [x0 + i * step, z]);
const st = () => ({ width: 3 });

test('225A K: 10,000頂点の単一 run は複数チャンクに分かれ、端点を共有して連続する', () => {
  const f = { id: 'r1', p: line(10000) };
  const idx = K.buildIndex([f], st, 400);
  const cell = [...idx.cells.values()][0];
  assert.ok(cell.chunks.length >= 8);
  let prev = null, total = 0;
  for (const ch of cell.chunks) {
    assert.ok(ch.vertices <= 1200);
    for (const r of ch.runs) { assert.strictEqual(r.f, f); if (prev) assert.deepStrictEqual(r.pts[0], prev); prev = r.pts[r.pts.length - 1]; total += r.pts.length; }
  }
  assert.deepStrictEqual(prev, f.p[f.p.length - 1]);
  assert.strictEqual(total - (cell.chunks.length - 1), 10000);   // 共有点以外の重複なし
});

test('225A K: 巨大セルは 1 sync で全部 build されず、フレームをまたいで完成。GPU 数/差分頂点が一致', () => {
  const idx = K.buildIndex([{ id: 'a', p: line(10000) }], st, 400);
  const live = new Set(); let n = 0;
  const res = K.makeResidency(idx, (k, c) => { const h = ++n; live.add(h); return h; }, (h) => live.delete(h), {});
  const rect = K.viewRect(10, 10, 100);
  let ticks = 0, r;
  do { r = res.sync(rect, true, K.makeBudget(1500, 0)); ticks++; assert.ok(r.built <= 2); } while (r.pending > 0 && ticks < 50);
  assert.ok(ticks > 5);
  assert.strictEqual(live.size, res.size());
  const sum = [...idx.cells.values()][0].chunks.reduce((s, c) => s + c.vertices, 0);
  assert.strictEqual(res.stats.residentVertices, sum);
  res.clear();
  assert.strictEqual(live.size, 0); assert.strictEqual(res.stats.residentVertices, 0);
});

test('225A K: 視野外へ出ると子チャンク全破棄、往復で二重にならない', () => {
  const idx = K.buildIndex([{ id: 'a', p: line(5000) }], st, 400);
  const live = new Set(); let n = 0;
  const res = K.makeResidency(idx, () => { live.add(++n); return n; }, (h) => live.delete(h), { maxBuildVertices: 1e9 });
  res.sync(K.viewRect(10, 10, 100), true); const cnt = live.size; assert.ok(cnt > 1);
  res.sync(K.viewRect(10, 10, 100), true); assert.strictEqual(live.size, cnt);   // 再入しても重複なし
  res.sync(K.viewRect(50000, 50000, 100), true);
  assert.strictEqual(live.size, 0); assert.strictEqual(res.stats.residentVertices, 0);
});

test('225A P: 多数の独立面は feature 境界で分割、重複なし。単一巨大穴付き面は未分割', () => {
  const sq = (x, z, n) => ({ kind: 'area', id: x + ',' + z, p: Array.from({ length: n }, (_, i) => [x + i * 0.001, z + (i % 2)]), h: [[[x, z], [x + 1, z], [x, z + 1]]] });
  const feats = []; for (let i = 0; i < 40; i++) feats.push(sq(10 + i * 0.1, 10, 100));
  const big = { kind: 'area', id: 'big', p: Array.from({ length: 5000 }, (_, i) => [i * 0.2, i % 2 ? 0 : 700]), h: [[[1, 1], [2, 1], [1, 2]]] };
  feats.push(big);
  const idx = P.buildIndex(feats, {});
  const ids = idx.units.flatMap((u) => u.feats.map((f) => f.id));
  assert.strictEqual(ids.length, 41); assert.strictEqual(new Set(ids).size, 41);
  assert.ok(idx.units.filter((u) => u.feats[0] !== big).every((u) => u.vertices <= 1500));
  assert.strictEqual(idx.units.filter((u) => u.feats.includes(big)).length, 1);
  assert.strictEqual(idx.units.find((u) => u.feats.includes(big)).feats[0].h, big.h);
  const live = new Set(); let n = 0;
  const res = P.makeResidency(idx, () => { live.add(++n); return n; }, (h) => live.delete(h), {});
  const rect = { minX: -1e5, maxX: 1e5, minZ: -1e5, maxZ: 1e5, cx: 10, cz: 10, r: 1e5 };
  let r, t = 0; do { r = res.sync(rect, true, K.makeBudget(1500, 0)); t++; } while (r.pending > 0 && t < 100);
  assert.ok(t > 3); assert.strictEqual(live.size, idx.units.length);
  assert.strictEqual(res.stats.residentVertices, idx.units.reduce((s, u) => s + u.vertices, 0));
});

// 226A: 選択キャッシュ
test('226A: 同一セル範囲の再 sync は選択を再利用し、構築結果は同じ・移動すると再選択', () => {
  const idx = K.buildIndex([{ id: 'a', p: line(200, 10, 10, 2) }], st, 400);
  const built = []; const r = K.makeResidency(idx, (k) => { built.push(k); return k; }, () => {});
  r.sync(K.viewRect(100, 10, 300), true); const n = built.length;
  assert.ok(n > 0);
  r.sync(K.viewRect(103, 10, 300), true);
  assert.equal(built.length, n);
  assert.equal(r.stats.selHits, 1);
  r.sync(K.viewRect(3000, 3000, 300), true);
  assert.equal(r.stats.selMisses, 2);
  r.clear(); assert.equal(r.stats.residentVertices, 0);
});
