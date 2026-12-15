// Issue #77: ユーザーPCの区別成果の検証・自動採用(fixture。実PCデータではない)
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import http from 'node:http';
import { discoverLocalWards, anonymize, toServerWards } from '../tools/shared-city/local-wards.mjs';
import { createMainServer } from '../tools/shared-city/serve-main.mjs';
const registry = JSON.parse(fs.readFileSync(new URL('../config/wards/registry.json', import.meta.url), 'utf8'));
const w = (id, d) => { fs.mkdirSync(path.join(d, 'tiles'), { recursive: true }); return d; };
function mk(root, name, { code, id, b = 10, sb = 10, uc = 10, skipped = 0, extras = b, verify = { ok: true }, glb = true, tileset = true } = {}) {
  const d = path.join(root, name); fs.mkdirSync(path.join(d, 'tiles'), { recursive: true });
  if (tileset) fs.writeFileSync(path.join(d, 'tileset.json'), JSON.stringify({ asset: { version: '1.1' }, extras: { buildings: extras }, root: {} }));
  fs.writeFileSync(path.join(d, 'source.json'), JSON.stringify({ wardId: id, wardCode: code, source: 'PLATEAU 大阪市2024 LOD1由来' }));
  fs.writeFileSync(path.join(d, 'build-report.json'), JSON.stringify({ selectedTiles: 1, totals: { buildings: b, sourceBuildings: sb, uniqueCanonicalIds: uc, skipped } }));
  if (verify) fs.writeFileSync(path.join(d, 'verify-report.json'), JSON.stringify(verify)); if (glb) fs.writeFileSync(path.join(d, 'tiles', 't.glb'), 'x'); return d;
}
const snap = (d) => { const o = []; (function f(p) { for (const e of fs.readdirSync(p, { withFileTypes: true })) { const q = path.join(p, e.name); e.isDirectory() ? f(q) : o.push(path.relative(d, q) + ':' + fs.statSync(q).size); } })(d); return o.sort().join('|'); };
test('採用/不整合/未確認/未検出を区別し、pc23ネストも見つけ、入力を変更しない', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lw-')); mk(path.join(root, 'pc23'), 'higashisumiyoshi-a1', { code: '27121', id: 'higashisumiyoshi', b: 38489, sb: 38489, uc: 38489 });
  mk(path.join(root, 'pc23'), 'hirano-a1', { code: '27126', id: 'hirano', b: 5, sb: 6, uc: 5 }); // 件数不整合
  mk(path.join(root, 'pc23'), 'abeno-a1', { code: '27999', id: 'abeno' }); // 区コード不整合
  fs.mkdirSync(path.join(root, 'sumiyoshi-a1')); // 空スタブ
  const before = snap(root); const d = discoverLocalWards({ tilesRoot: root, layersRoot: null, registry });
  assert.deepEqual(d.adopted, ['higashisumiyoshi']); assert.equal(d.totals.adoptedBuildings, 38489);
  assert.ok(d.rejected.includes('hirano') && d.rejected.includes('abeno'));
  const by = Object.fromEntries(d.wards.map((x) => [x.ward, x])); assert.ok(by.hirano.reasons.includes('buildings-vs-source')); assert.ok(by.abeno.reasons.includes('wardCode-mismatch'));
  assert.equal(by.sumiyoshi.status, 'unconfirmed'); assert.equal(by.kita.status, 'not-found'); assert.equal(d.totals.wardsNotFound, 24 - 4);
  assert.equal(by.higashisumiyoshi.checks.sourceYear, 'plateau-2024'); assert.equal(snap(root), before);
  const txt = JSON.stringify(anonymize(d)); assert.ok(!txt.includes(root) && !txt.includes(os.tmpdir())); assert.equal(toServerWards(d).length, 1);
});
test('verify-report が失敗/glb無し/skipped>0 の区は採用しない', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lw-')); mk(root, 'kita-a1', { code: '27127', id: 'kita', verify: { ok: false } }); mk(root, 'chuo-a1', { code: '27128', id: 'chuo', glb: false }); mk(root, 'nishi-a1', { code: '27106', id: 'nishi', skipped: 2 });
  const d = discoverLocalWards({ tilesRoot: root, layersRoot: null, registry }); assert.deepEqual(d.adopted, []); assert.equal(d.rejected.length, 3);
});
test('serve-main: 採用区だけ /ext-3dtiles/<ward>/ で配信され、未採用は404、index に合流する', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lw-')); const dir = mk(root, 'higashisumiyoshi-a1', { code: '27121', id: 'higashisumiyoshi', b: 7, sb: 7, uc: 7 });
  const d = discoverLocalWards({ tilesRoot: root, layersRoot: null, registry }); const { srv } = createMainServer({ localWards: toServerWards(d) }); await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const get = (p) => new Promise((res) => http.get({ host: '127.0.0.1', port: srv.address().port, path: p }, (r) => { let b = ''; r.on('data', (c) => (b += c)); r.on('end', () => res({ s: r.statusCode, b })); }));
  try { const idx = JSON.parse((await get('/ext-3dtiles/index.json')).b); assert.ok(idx.wards.some((x) => x.ward === 'higashisumiyoshi' && x.buildings === 7)); assert.equal(idx.verified, false);
    assert.equal((await get('/ext-3dtiles/higashisumiyoshi/tileset.json')).s, 200); assert.equal((await get('/ext-3dtiles/higashisumiyoshi/../../etc/passwd')).s >= 400, true); assert.equal((await get('/ext-3dtiles/hirano/tileset.json')).s, 404); } finally { srv.close(); }
});
