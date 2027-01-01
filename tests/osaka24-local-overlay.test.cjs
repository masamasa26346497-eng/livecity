'use strict';
// osaka24-local-overlay.js の検証関数(validate)と安全条件の静的確認。合成データのみ(実データ・実座標なし)。
const test = require('node:test'); const assert = require('node:assert'); const fs = require('node:fs'); const path = require('node:path');
const pub = path.join(__dirname, '..', 'public');
const src = fs.readFileSync(path.join(pub, 'osaka24-local-overlay.js'), 'utf8');
const g = {}; new Function('window', 'document', src.replace(/\}\)\(typeof window[^\n]*$/, '})(window);'))(g, {});
const V = g.Osaka24LocalOverlay.validate;
const doc = (n = 3, f) => { const b = []; for (let i = 0; i < n; i++) b.push({ id: 'a' + i, z0: 0, h: 6, heightEstimated: true, polys: [[[[0, 0], [5, 0], [5, 5]]]] });
  const d = { schema: 'livecity-supplement-export-v1', publishable: false, manifest: { schema: 'livecity-supplement-layer-v1', layer: 'supplement', coordinateConvention: 'znorth-neg-v1', publishable: false, counts: { buildings: n } }, tiles: { 't.json': { layer: 'supplement', buildings: b } } }; if (f) f(d); return d; };
test('正常', () => { const r = V(doc(5)); assert.ok(r.ok); assert.strictEqual(r.counts.estimated, 5); });
test('publishable/軸/schema/件数不一致/上限は拒否', () => {
  assert.ok(!V(doc(3, (d) => { d.publishable = true; })).ok);
  assert.ok(!V(doc(3, (d) => { d.manifest.coordinateConvention = 'znorth-pos'; })).ok);
  assert.ok(!V(doc(3, (d) => { d.schema = 'x'; })).ok);
  assert.ok(!V(doc(3, (d) => { d.manifest.counts.buildings = 2; })).ok);
  assert.ok(!V(doc(3), { buildings: 2, vertsPerBuilding: 400, coord: 60000, batch: 400, invalidRatio: 0.2 }).ok);
  assert.ok(!V(null).ok);
});
test('座標範囲外・頂点過多・重複は除外し、多すぎれば拒否', () => {
  const far = V(doc(10, (d) => { d.tiles['t.json'].buildings[0].polys = [[[[1e7, 0], [1e7, 1], [1e7 + 1, 1]]]]; }));
  assert.ok(far.ok); assert.strictEqual(far.skipped, 1);
  assert.ok(!V(doc(4, (d) => { d.tiles['t.json'].buildings.forEach((b) => { b.polys = [[[[1e7, 0], [1e7, 1], [1e7 + 1, 1]]]]; }); })).ok);
  assert.strictEqual(V(doc(10, (d) => { d.tiles['t.json'].buildings[1].id = 'a0'; })).duplicates, 1);
});
test('高さ区分: 実測/推定/未確認/不明', () => {
  const d = doc(4, (x) => { const b = x.tiles['t.json'].buildings; b[0].heightEstimated = false; b[0].heightSource = 's'; b[1].heightEstimated = true; delete b[2].heightEstimated; delete b[3].h; });
  const r = V(d); assert.deepStrictEqual(r.counts, { measured: 1, estimated: 1, unverified: 1, unknown: 1 });
});
test('端末内のみ: ネットワーク/保存APIを使わない・本体とビルダーに接続済み', () => {
  assert.ok(!/fetch\(|XMLHttpRequest|sendBeacon|localStorage|sessionStorage|indexedDB|WebSocket/.test(src.replace(/\/\*[\s\S]*?\*\//g, '')));
  assert.ok(/FileReader/.test(src));
  assert.ok(/osaka24-local-overlay\.js/.test(fs.readFileSync(path.join(pub, 'mission37g-osaka-24ward-mvp.html'), 'utf8')));
  assert.ok(/osaka24-local-overlay\.js/.test(fs.readFileSync(path.join(pub, 'livecity-osaka24-single.html'), 'utf8')));
});
