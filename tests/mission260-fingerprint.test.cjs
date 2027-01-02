const test = require('node:test'), assert = require('node:assert');
test('fingerprint: 順序違い・生成時刻違いでも同一、1棟変更で検出', async () => {
  const P = await import('../tools/shared-city/osaka24-fast-pack.mjs'), F = await import('../tools/shared-city/osaka24-fingerprint.mjs');
  const mk = (n, ward) => Array.from({ length: n }, (_, i) => ({ x: 100 + i * 7.3, z: -200 - i * 3.1, w: 10 + (i % 5), d: 6 + (i % 3), h: 5 + i, ang: (i % 10) * 0.3, ward }));
  const recs = [...mk(30, 0), ...mk(20, 5).map((r) => ({ ...r, x: r.x + 1500 }))];
  const A = F.fingerprint(P.encode(recs, { generatedAt: 'a' }));
  const B = F.fingerprint(P.encode(recs.slice().reverse(), { generatedAt: 'b' }));
  const d = F.compare(A, B);
  assert.equal(d.tiles.exactEqual, d.tiles.total); assert.equal(d.headerStableIdentical, true);
  assert.equal(d.verdict, 'same-records-different-order');
  const r2 = recs.map((r) => ({ ...r })); r2[3].h += 2;
  const d2 = F.compare(A, F.fingerprint(P.encode(r2, {})));
  assert.equal(d2.verdict, 'records-differ'); assert.equal(d2.tiles.differ.length, 1);
  assert.ok(!JSON.stringify(A).includes('"x"'), '形状データを含まない');
});
test('正規化 draco 抽出: ecefToGeo 往復', async () => {
  const B = await import('../tools/shared-city/b3dm-footprints.mjs');
  const g = B.ecefToGeo(-3744572.623, 3677509.185, 3612155.968); assert.ok(g.lat > 34.6 && g.lat < 34.8 && g.lon > 135.4 && g.lon < 135.6);
});
