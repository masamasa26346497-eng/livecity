// 福島 非公開ビュー経路(fukushima-view.mjs)のオフライン試験: 合成fixture(実データではない)。通信なし・R2なし。
const test = require('node:test'), assert = require('node:assert'); const fs = require('fs'), os = require('os'), path = require('path'), zlib = require('zlib'), crypto = require('crypto');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
let P, V;
test.before(async () => { P = await import('../tools/shared-city/fukushima-pilot.mjs'); V = await import('../tools/shared-city/fukushima-view.mjs'); });
const PIN = '161abb967f8277ef2d0527eef5e2f1412b873ac6';
const EXP = () => ({ ...V.EXPECT, existingBuildings: 3, glb: 2, overlayBuildings: 2, chunks: 2 });
function fixture(mut = {}) {
  const b = (o) => Buffer.from(JSON.stringify(o));
  const ts = { root: { content: { uri: 'tiles/a.glb' }, children: [{ content: { uri: 'tiles/b.glb' } }] } };
  const ovT = { buildings: [{ id: 'x1' }, { id: 'x2' }] };
  const fs_ = { 'existing3d/tileset.json': b(ts), 'existing3d/source.json': b({ wardCode: '27103' }), 'existing3d/build-report.json': b({ totals: { buildings: 3 } }), 'existing3d/tiles/a.glb': Buffer.from('A'), 'existing3d/tiles/b.glb': Buffer.from('B'),
    'supplement/manifest.json': b({ schema: 'livecity-supplement-layer-v1', tileSize: 200, publishable: false, counts: { buildings: 2, tiles: 1 }, source: { version: '2026-11-18.0' }, tiles: [{ file: 't_0_0.json' }] }), 'supplement/t_0_0.json': b(ovT), ...(mut.files || {}) };
  const list = Object.entries(fs_).map(([p, buf]) => ({ path: p, kind: p.startsWith('existing3d') ? 'existing3d' : 'supplement', bytes: buf.length, sha256: sha(buf) }));
  const man = { schema: V.EXPECT.schema, wardCode: '27103', private: true, publishable: false, adopted: 0, generator: { fixedSha: PIN }, sources: { supplement: { version: '2026-11-18.0' } }, counts: { existingBuildings: 3, overlayBuildings: 2, chunksTotal: 2, chunksDone: 2 }, files: list, ...(mut.man || {}) };
  man.contentDigest = mut.digest || P.contentDigest(list);
  const entries = [{ path: 'manifest.json', buf: b(man) }, ...Object.entries(fs_).map(([p, buf]) => ({ path: p, buf }))]; return { entries, gz: P.makeTarGz(entries) };
}
const code = (fn) => { try { fn(); } catch (e) { return e.code; } return 'NOERR'; };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'fkv-'));
function rawTar(name, type, body = Buffer.alloc(0)) { const b = Buffer.alloc(512); b.write(name, 0); b.write('0000644\0', 100); b.write(body.length.toString(8).padStart(11, '0') + '\0', 124); b.write('        ', 148); b.write(type, 156); b.write('ustar\0', 257); let s = 0; for (const x of b) s += x; b.write(s.toString(8).padStart(6, '0') + '\0 ', 148); const pad = Buffer.alloc((512 - (body.length % 512)) % 512); return Buffer.concat([b, body, pad]); }
const gz = (...parts) => zlib.gzipSync(Buffer.concat([...parts, Buffer.alloc(1024)]));
test('正常: 検証通過→原子的有効化→ACTIVE', () => {
  const f = fixture(), root = tmp(), r = V.activate(f.gz, root, { expect: EXP(), cwd: '/' });
  assert.equal(r.existingBuildings, 3); assert.equal(r.overlayBuildings, 2); assert.equal(r.publishable, false);
  assert.ok(fs.existsSync(path.join(root, r.dir, 'localroot/pc23/fukushima-a1/tiles/a.glb'))); assert.ok(fs.existsSync(path.join(root, r.dir, 'overlay/t_0_0.json')));
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'ACTIVE.json'))).dir, r.dir); assert.equal(fs.readdirSync(root).filter((n) => n.startsWith('.staging')).length, 0);
  assert.equal(code(() => V.activate(f.gz, root, { expect: EXP(), cwd: '/' })), 'exists', '既存有効化ディレクトリは上書き不可');
});
test('拒否: 不正パス/リンク/重複/許可外/切断/解凍上限/展開爆弾', () => {
  const f = fixture();
  assert.equal(code(() => V.parseArchive(gz(rawTar('existing3d/../x', '0', Buffer.from('a'))))), 'bad-path');
  assert.equal(code(() => V.parseArchive(gz(rawTar('/abs', '0')))), 'bad-path');
  assert.equal(code(() => V.parseArchive(gz(rawTar('existing3d\\x', '0')))), 'bad-path');
  assert.equal(code(() => V.parseArchive(gz(rawTar('other/x', '0', Buffer.from('a'))))), 'bad-path', '許可外トップ');
  assert.equal(code(() => V.parseArchive(gz(rawTar('existing3d/l', '2')))), 'non-regular', 'symlink');
  assert.equal(code(() => V.parseArchive(gz(rawTar('existing3d/h', '1')))), 'non-regular', 'hardlink');
  assert.equal(code(() => V.parseArchive(gz(rawTar('existing3d/d', '5')))), 'non-regular', 'dir');
  assert.equal(code(() => V.parseArchive(gz(rawTar('existing3d/x', '0', Buffer.from('a')), rawTar('existing3d/x', '0', Buffer.from('b'))))), 'duplicate');
  assert.equal(code(() => V.parseArchive(zlib.gzipSync(rawTar('existing3d/x', '0', Buffer.from('a'))))), 'no-trailer', '終端なし');
  assert.equal(code(() => V.parseArchive(f.gz.subarray(0, f.gz.length - 20))), 'gunzip', '切断');
  assert.equal(code(() => V.parseArchive(f.gz, { ...V.LIMITS, uncompressedBytes: 100 })), 'gunzip', '解凍上限');
  assert.equal(code(() => V.parseArchive(gz(rawTar('existing3d/z', '0', Buffer.alloc(8 * 1024 * 1024))), { ...V.LIMITS, ratio: 2 })), 'ratio');
  assert.equal(code(() => V.parseArchive(gz(rawTar('existing3d/z', '0', Buffer.alloc(10))), { ...V.LIMITS, fileBytes: 5 })), 'file-size');
  assert.equal(code(() => V.parseArchive(Buffer.alloc(0))), 'archive-size');
  const bad = Buffer.from(f.gz); assert.ok(code(() => V.parseArchive(bad.subarray(0, 10))));
});
test('拒否: manifest/ハッシュ/固定版/件数/参照整合/権利', () => {
  const v = (m, e = EXP()) => code(() => V.verifyAssets(V.parseArchive(fixture(m).gz), e));
  assert.equal(v({}), 'NOERR');
  assert.equal(v({ man: { wardCode: '27104' } }), 'identity'); assert.equal(v({ man: { generator: { fixedSha: 'a'.repeat(40) } } }), 'pin');
  assert.equal(v({ man: { publishable: true } }), 'rights'); assert.equal(v({ man: { private: false } }), 'rights'); assert.equal(v({ man: { adopted: 1 } }), 'rights');
  assert.equal(v({ digest: 'f'.repeat(64) }), 'digest');
  assert.equal(v({}, { ...EXP(), existingBuildings: 13412 }), 'existing-count'); assert.equal(v({}, { ...EXP(), overlayBuildings: 324 }), 'overlay-count'); assert.equal(v({}, { ...EXP(), glb: 31 }), 'glb'); assert.equal(v({}, { ...EXP(), chunks: 13 }), 'chunks');
  assert.equal(v({}, { ...EXP(), supplementVersion: '2026-12-16.0' }), 'overlay-version');
  assert.equal(v({ files: { 'existing3d/tiles/c.glb': Buffer.from('C') } }, { ...EXP(), glb: 3 }), 'glb', '未参照GLB');
  assert.equal(v({ files: { 'existing3d/tileset.json': Buffer.from(JSON.stringify({ root: { content: { uri: '../x.glb' } } })) } }), 'ref-escape');
  assert.equal(v({ files: { 'existing3d/tileset.json': Buffer.from(JSON.stringify({ root: { content: { uri: 'tiles/zz.glb' } } })) } }), 'ref-missing');
  assert.equal(v({ files: { 'existing3d/build-report.json': Buffer.from(JSON.stringify({ totals: { buildings: 4 } })) } }), 'existing-count');
  assert.equal(v({ files: { 'supplement/manifest.json': Buffer.from(JSON.stringify({ schema: 'x', tileSize: 200, publishable: false })) } }), 'overlay-contract');
  assert.equal(v({ files: { 'supplement/manifest.json': Buffer.from(JSON.stringify({ schema: 'livecity-supplement-layer-v1', tileSize: 200, publishable: true })) } }), 'overlay-contract', '補完 publishable=true 拒否');
});
test('拒否: 内容改ざん(サイズ不変)/未登録ファイル/欠落は有効化されず何も残らない', () => {
  const f = fixture(), root = tmp();
  const tam = f.entries.map((e) => e.path === 'existing3d/tiles/a.glb' ? { ...e, buf: Buffer.from('Z') } : e);
  assert.equal(code(() => V.activate(P.makeTarGz(tam), root, { expect: EXP(), cwd: '/' })), 'hash');
  assert.equal(code(() => V.activate(P.makeTarGz([...f.entries, { path: 'existing3d/extra.json', buf: Buffer.from('{}') }]), root, { expect: EXP(), cwd: '/' })), 'file-set');
  assert.equal(code(() => V.activate(P.makeTarGz(f.entries.filter((e) => e.path !== 'existing3d/build-report.json')), root, { expect: EXP(), cwd: '/' })), 'file-set');
  assert.equal(code(() => V.activate(f.gz, root, { expect: EXP(), expectSha256: 'f'.repeat(64), cwd: '/' })), 'archive-sha');
  assert.deepEqual(fs.readdirSync(root), [], '失敗時は ACTIVE も最終ディレクトリも staging も残さない');
});
test('有効化済みの既存版は失敗した再有効化で変更されない', () => {
  const f = fixture(), root = tmp(), r = V.activate(f.gz, root, { expect: EXP(), cwd: '/' }), before = fs.readFileSync(path.join(root, 'ACTIVE.json'), 'utf8');
  const f2 = fixture({ man: { publishable: true } }); assert.equal(code(() => V.activate(f2.gz, root, { expect: EXP(), cwd: '/' })), 'rights');
  assert.equal(fs.readFileSync(path.join(root, 'ACTIVE.json'), 'utf8'), before); assert.ok(fs.existsSync(path.join(root, r.dir, 'VERIFIED.json')));
});
test('git追跡配下への有効化を拒否', () => { assert.ok(code(() => V.activate(fixture().gz, path.join(process.cwd(), 'docs', 'x-active'), { expect: EXP() })) !== 'NOERR'); assert.ok(!fs.existsSync(path.join(process.cwd(), 'docs', 'x-active'))); });
test('キー形式: 厳密な prefix のみ', () => {
  const ok = '_pilot/osaka-fukushima-27103/53106534584-1-0123456789ab.tar.gz'; assert.ok(V.KEY_RE.test(ok));
  for (const k of [ok + 'x', '_pilot/osaka-fukushima-27103/53106534584-2-0123456789ab.tar.gz', '_pilot/osaka-fukushima-27103/../53106534584-1-0123456789ab.tar.gz', '_pilot/osaka-fukushima-27103/53106534584-1-0123456789AB.tar.gz', '_checks/53106534584-1-0123456789ab.tar.gz']) assert.ok(!V.KEY_RE.test(k), k);
});
test('serve-main: cesiumDir 指定時のみ CDN を /__cesium/ へ書換え・traversal拒否、未指定は従来どおり', async () => {
  const http = require('http'), { createMainServer } = await import('../tools/shared-city/serve-main.mjs'); const cd = tmp(); fs.writeFileSync(path.join(cd, 'Cesium.js'), '//c');
  const go = async (o, p) => { const { srv } = createMainServer(o); await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const res = await new Promise((r) => http.get({ host: '127.0.0.1', port: srv.address().port, path: p }, (x) => { const c = []; x.on('data', (d) => c.push(d)); x.on('end', () => r({ s: x.statusCode, b: Buffer.concat(c).toString() })); })); srv.close(); return res; };
  const on = await go({ capture: true, cesiumDir: cd }, '/mission37g-osaka-24ward-mvp.html'); assert.equal(on.s, 200); assert.ok(!on.b.includes('cdn.jsdelivr.net/npm/cesium@1.121.1'), 'CDN 参照が残らない'); assert.ok(on.b.includes('/__cesium/Cesium.js'));
  assert.equal((await go({ cesiumDir: cd }, '/__cesium/Cesium.js')).s, 200); assert.notEqual((await go({ cesiumDir: cd }, '/__cesium/..%2f..%2fpackage.json')).s, 200);
  const off = await go({ capture: true }, '/mission37g-osaka-24ward-mvp.html'); assert.ok(off.b.includes('cdn.jsdelivr.net/npm/cesium@1.121.1'), '未指定は従来どおり'); assert.equal((await go({}, '/__cesium/Cesium.js')).s, 404, 'cesiumDir 未指定なら /__cesium/ は無効');
});
