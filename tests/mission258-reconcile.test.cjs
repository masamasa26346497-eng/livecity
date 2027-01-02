'use strict';
// Mission 258: 合成データによる照合ロジック回帰(実データ検証ではない)。
const test = require('node:test'), assert = require('node:assert');
const sq = (x, z, s) => [[x - s, z - s], [x + s, z - s], [x + s, z + s], [x - s, z + s]];
test('双方向照合: matched/partial/near/missing/binOnly と重複ID除去', async () => {
  const R = await import('../tools/shared-city/osaka24-reconcile.mjs');
  const rects = [{ x: 0, z: 0, w: 10, d: 10, h: 10, ang: 0, ward: 0 }, { x: 100, z: 0, w: 10, d: 10, h: 10, ang: 0, ward: 0 }, { x: 500, z: 500, w: 10, d: 10, h: 10, ang: 0, ward: 0 }];
  const off = [{ id: 'a', fp: sq(0, 0, 5), ward: '27102' }, { id: 'a', fp: sq(0, 0, 5), ward: '27102' },
    { id: 'b', fp: sq(102, 0, 5), ward: '27102' },      // 80%重なり=matched
    { id: 'c', fp: sq(200, 0, 5), ward: '27102' },      // 近傍BINなし=missing
    { id: 'd', fp: sq(107.5, 0, 2), ward: '27102' },    // BINの縁: 一部重なり
    { id: 'e', fp: sq(0, 0, 0.1), ward: '27102' }];     // 微小=判定不能
  const r = R.reconcile(rects, off, { collectMissing: true }); const w = r.rows.find((x) => x.ward === '27102');
  assert.equal(r.duplicatesDropped, 1); assert.equal(w.missing, 1); assert.equal(r.missing[0].id, 'c'); assert.equal(w.ambiguousMicro, 1);
  assert.ok(w.matched >= 2); assert.equal(w.binOnly, 1);   // (500,500) は公式と重ならない
  assert.equal(R.clipArea(sq(0, 0, 5), sq(0, 0, 5)).toFixed(1), '100.0');
});
test('encode→decodeRects が往復し、公式未取得の区は unchecked', async () => {
  const R = await import('../tools/shared-city/osaka24-reconcile.mjs'), P = await import('../tools/shared-city/osaka24-fast-pack.mjs');
  const buf = P.encode([{ x: 3000, z: 3000, w: 10, d: 8, h: 12, ang: 0.3, ward: 5 }], {}); const { rects } = R.decodeRects(buf);
  assert.equal(rects.length, 1); assert.ok(Math.abs(rects[0].x - 3000) < 0.05); assert.equal(rects[0].ward, 5);
  const r = R.reconcile(rects, [], {}); assert.match(r.rows[0].status, /unchecked/);
});
test('入力なしは合成代用せず終了コード2', () => {
  const x = require('node:child_process').spawnSync(process.execPath, ['tools/shared-city/osaka24-reconcile.mjs', '--bin', '/nonexist', '--official-dir', '/nonexist', '--out', '/tmp/x.json'], { encoding: 'utf8' });
  assert.equal(x.status, 2);
});
