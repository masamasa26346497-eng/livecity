// Issue #77: launcher(start-private)の autoAdoptLocalWards → 本体サーバ(serve-main) → 区別 index/tileset 配信までの統合(fixture。実PCデータではない)
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import http from 'node:http';
import { autoAdoptLocalWards } from '../tools/shared-city/start-private.mjs';
import { createMainServer } from '../tools/shared-city/serve-main.mjs';
function mk(root, name, { code, id, b }) {
  const d = path.join(root, name); fs.mkdirSync(path.join(d, 'tiles'), { recursive: true });
  fs.writeFileSync(path.join(d, 'tileset.json'), JSON.stringify({ asset: { version: '1.1' }, extras: { buildings: b }, root: {} }));
  fs.writeFileSync(path.join(d, 'source.json'), JSON.stringify({ wardId: id, wardCode: code, source: 'PLATEAU 大阪市2024 LOD1由来' }));
  fs.writeFileSync(path.join(d, 'build-report.json'), JSON.stringify({ selectedTiles: 1, totals: { buildings: b, sourceBuildings: b, uniqueCanonicalIds: b, skipped: 0 } }));
  fs.writeFileSync(path.join(d, 'verify-report.json'), JSON.stringify({ ok: true })); fs.writeFileSync(path.join(d, 'tiles', 't.glb'), 'x');
}
test('launcher: pc23ネスト+不整合区→匿名レポート出力→採用区のみ配信/未採用は404、元は不変', async () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'repo-')); fs.mkdirSync(path.join(repo, 'config', 'wards'), { recursive: true });
  fs.copyFileSync(new URL('../config/wards/registry.json', import.meta.url), path.join(repo, 'config', 'wards', 'registry.json'));
  const tiles = fs.mkdtempSync(path.join(os.tmpdir(), 'tiles-')); mk(path.join(tiles, 'pc23'), 'higashisumiyoshi-a1', { code: '27121', id: 'higashisumiyoshi', b: 9 });
  mk(path.join(tiles, 'pc23'), 'hirano-a1', { code: '27999', id: 'hirano', b: 4 }); // 区コード不整合
  const { d, localWards } = autoAdoptLocalWards(repo, { tiles, layers: null });
  assert.deepEqual(d.adopted, ['higashisumiyoshi']);
  const rep = fs.readFileSync(path.join(repo, 'logs', 'ward24-local-wards.json'), 'utf8'); assert.ok(!rep.includes(tiles) && !rep.includes(os.tmpdir()));
  assert.equal(JSON.parse(rep).totals.wardsAdopted, 1);
  const { srv } = createMainServer({ localWards }); await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const get = (p) => new Promise((res) => http.get({ host: '127.0.0.1', port: srv.address().port, path: p }, (r) => { let b = ''; r.on('data', (c) => (b += c)); r.on('end', () => res({ s: r.statusCode, b })); }));
  try { const idx = JSON.parse((await get('/ext-3dtiles/index.json')).b);
    assert.ok(idx.wards.some((x) => x.ward === 'higashisumiyoshi' && x.buildings === 9)); assert.ok(!idx.wards.some((x) => x.ward === 'hirano')); assert.equal(idx.verified, false);
    assert.equal((await get('/ext-3dtiles/higashisumiyoshi/tileset.json')).s, 200); assert.equal((await get('/ext-3dtiles/hirano/tileset.json')).s, 404);
  } finally { srv.close(); }
});
test('launcher: ルートが存在しなくても例外にせず起動を止めない', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'repo-')); fs.mkdirSync(path.join(repo, 'config', 'wards'), { recursive: true });
  fs.copyFileSync(new URL('../config/wards/registry.json', import.meta.url), path.join(repo, 'config', 'wards', 'registry.json'));
  const r = autoAdoptLocalWards(repo, { tiles: path.join(repo, 'nope'), layers: null }); assert.deepEqual(r.localWards, []);
});
