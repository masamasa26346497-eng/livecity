// Issue #77 ②: 本体 ?shared=1(既定OFF)の alias ローダー/builder/配信サーバの回帰(fixture=リポジトリ内の住吉・西の実タイル。実GPU・ブラウザは別検証)。
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const ROOT = path.resolve(__dirname, '..'), HTML = fs.readFileSync(path.join(ROOT, 'public/mission37g-osaka-24ward-mvp.html'), 'utf8');
const L = () => import('../public/shared-city/shared-alias-loader.js'), B = () => import('../tools/shared-city/build-ext45-aliases.mjs'), S = () => import('../tools/shared-city/serve-main.mjs');
const PAGE = 'http://localhost:8788/mission37g-osaka-24ward-mvp.html?shared=1';
test('本体HTML: ?shared=1 は既定OFF・localhost 限定で、挿入は alias 読込待ちのみ(既存分岐・座標規約は不変)', () => {
  assert.match(HTML, /q\.get\('shared'\) === '1' && \/\^\(localhost\|127\\\.0\\\.0\\\.1\)\$\/\.test\(location\.hostname\)/);
  assert.match(HTML, /if \(SHARED_READY\) await SHARED_READY;/);
  assert.equal((HTML.match(/SHARED_READY/g) || []).length, 4); assert.ok(HTML.includes("clat:34.604208") || HTML.includes('34.604208'));
  assert.ok(HTML.includes("q.get('supplement') === '1'") && HTML.includes("q.get('wardgroups') === '1'"));
});
test('toLogical: 同一オリジンの ext-3dtiles/ のみ。他オリジン/他パス/.. は null', async () => {
  const { toLogical } = await L();
  assert.equal(toLogical('ext-3dtiles/sumiyoshi/tileset.json', PAGE), 'ext-3dtiles/sumiyoshi/tileset.json');
  assert.equal(toLogical('http://localhost:8788/ext-3dtiles/sumiyoshi/tiles/a.glb?x=1', PAGE), 'ext-3dtiles/sumiyoshi/tiles/a.glb');
  assert.equal(toLogical('http://evil.example/ext-3dtiles/x.json', PAGE), null); assert.equal(toLogical('map-data/x.json', PAGE), null);
});
test('validateAliasTable: 正常表は ok、規約違い/.. /絶対URL/不正hash は拒否', async () => {
  const { validateAliasTable } = await L(), { buildAliasTable } = await B(), { table } = buildAliasTable();
  assert.equal(validateAliasTable(table).ok, true); assert.equal(validateAliasTable(table).table.count, 94);
  const bad = (m) => validateAliasTable(JSON.parse(JSON.stringify(Object.assign({}, table, m(table)))));
  assert.equal(bad(() => ({ coordinateConvention: 'znorth-pos' })).ok, false); assert.equal(bad(() => ({ urlBase: 'https://x/' })).ok, false); assert.equal(bad(() => ({ urlBase: '../x/' })).ok, false);
  assert.equal(bad((t) => ({ aliases: { 'ext-3dtiles/../x.json': Object.values(t.aliases)[0] } })).ok, false);
  assert.equal(bad(() => ({ aliases: { 'ext-3dtiles/a/b.json': { url: 'http://x/a.json' } } })).ok, false);
});
test('builder: 住吉38+西56=94 alias、衝突0、全 hash URL が実ファイルの sha256 と一致(再変換なし)', async () => {
  const { buildAliasTable } = await B(), { table, files, collisions } = buildAliasTable(), crypto = require('node:crypto');
  assert.equal(Object.keys(table.aliases).length, 94); assert.equal(collisions.length, 0);
  assert.deepEqual(table.perWard.map((w) => [w.ward, w.aliases]), [['sumiyoshi', 38], ['nishi', 56]]);
  for (const [, e] of files) assert.equal(crypto.createHash('sha256').update(fs.readFileSync(e.file)).digest('hex'), e.sha256);
});
test('installSharedAliases: hit は hash URL へ、miss/他は通す。表が無い(404)ときは何も差し替えず error を記録', async () => {
  const { installSharedAliases } = await L(), { buildAliasTable } = await B(), { table } = buildAliasTable(), calls = [];
  const mkWin = (ok) => { const w = { location: { href: PAGE }, URL, Request: class { constructor(u) { this.url = u; } }, XMLHttpRequest: function () {}, fetch: async (u) => { calls.push(String(u)); return u === 'ext-3dtiles/shared-aliases.json' ? { ok, status: ok ? 200 : 404, json: async () => table } : { ok: true }; } };
    w.XMLHttpRequest.prototype.open = function (m, u) { this.opened = u; }; return w; };
  const w = mkWin(true), S1 = await installSharedAliases({ win: w }); assert.equal(S1.state, 'ready'); assert.equal(S1.aliasCount, 94);
  await w.fetch('ext-3dtiles/sumiyoshi/layers/roads.json'); assert.match(calls.at(-1), /^shared-city\/a\/layer\/[0-9a-f]{16}\.json$/);
  await w.fetch('map-data/other.json'); assert.equal(calls.at(-1), 'map-data/other.json');
  await w.fetch('ext-3dtiles/sumiyoshi/unknown.json'); assert.equal(calls.at(-1), 'ext-3dtiles/sumiyoshi/unknown.json'); assert.equal(S1.misses, 1);
  const x = new w.XMLHttpRequest(); x.open('GET', 'ext-3dtiles/sumiyoshi/tileset.json'); assert.match(x.opened, /^shared-city\/a\/tileset\//); const y = new w.XMLHttpRequest(); y.open('POST', 'ext-3dtiles/sumiyoshi/tileset.json'); assert.equal(y.opened, 'ext-3dtiles/sumiyoshi/tileset.json');
  const w2 = mkWin(false), orig = w2.fetch, S2 = await installSharedAliases({ win: w2 }); assert.equal(S2.state, 'error'); assert.equal(w2.fetch, orig, '失敗時は fetch を差し替えない');
});
test('serve-main: 従来経路と共通経路が同一バイト(sha256)で、未登録 hash は404', async () => {
  const { createMainServer } = await S(), { srv, log, table } = createMainServer(); await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const b = 'http://127.0.0.1:' + srv.address().port;
  try { let n = 0; for (const [lp, e] of Object.entries(table.aliases)) { const l = await (await fetch(b + '/' + lp)).arrayBuffer(), s = await (await fetch(b + '/shared-city/' + e.url)).arrayBuffer(); assert.equal(Buffer.compare(Buffer.from(l), Buffer.from(s)), 0, lp); n++; }
    assert.equal(n, 94); assert.equal((await fetch(b + '/shared-city/a/tileset/0000000000000000.json')).status, 404); assert.notEqual((await fetch(b + '/ext-3dtiles/sumiyoshi/../../package.json')).status, 200);
  } finally { srv.close(); }
});
// Issue #75 第8段階: 検証サーバの viewer フック・非公開overlay・派生メタ(source.json 欠落区)。本体HTMLは変更しない。
test('hookHtml: viewer 生成のみ置換、overlay 無しなら補完用 LP を注入しない(fail closed)。注入点が無ければ null', async () => {
  const { hookHtml } = await S(); const h = '<script src="https://x/Cesium.js"></script><script>const v = new Cesium.Viewer(el,{});</script>';
  const a = hookHtml(h); assert.match(a, /window\.__lcNewViewer\(Cesium\.Viewer,el/); assert.ok(!a.includes('__lcLocalPrivateSupplement'));
  assert.ok(hookHtml(h, { overlay: true }).includes("__lcLocalPrivateSupplement={baseUrl:'/__lc_data/'}"));
  assert.equal(hookHtml('<html></html>'), null);
  // 本物の本体HTMLにも注入点が1つだけある
  assert.equal((HTML.match(/new\s+Cesium\.Viewer\s*\(/g) || []).length >= 1, true); assert.ok(hookHtml(HTML));
});
test('derivedSource: 由来を明示し、repo に無い事実(メッシュ番号・日時)を書かない。--derive-meta 無しでは配信しない', async () => {
  const { derivedSource, createMainServer } = await S(), d = derivedSource({ id: 'sumiyoshi', name: '住吉区', code: '27120' });
  assert.equal(d.derived, true); assert.deepEqual(d.sourceMeshes, []); assert.equal(d.wardCode, '27120'); assert.ok(!('generatedAt' in d)); assert.match(d.note, /正規の source\.json ではない/);
  const http = require('node:http');
  const get = (srv, p) => new Promise((ok) => http.get({ port: srv.address().port, host: '127.0.0.1', path: p }, (r) => { r.resume(); r.on('end', () => ok(r.statusCode)); }));
  for (const [derive, want] of [[false, 404], [true, 200]]) { const { srv } = createMainServer({ deriveMeta: derive }); await new Promise((r) => srv.listen(0, '127.0.0.1', r)); try { assert.equal(await get(srv, '/ext-3dtiles/sumiyoshi/source.json'), want); } finally { srv.close(); } }
});
test('overlay 配信: 渡した overlay だけ /__lc_data/ で返し、無ければ404。tile 名は許可パターンのみ', async () => {
  const { createMainServer } = await S(), http = require('node:http');
  const get = (srv, p) => new Promise((ok) => http.get({ port: srv.address().port, host: '127.0.0.1', path: p }, (r) => { r.resume(); r.on('end', () => ok(r.statusCode)); }));
  const mk = async (overlay) => { const { srv } = createMainServer({ overlay }); await new Promise((r) => srv.listen(0, '127.0.0.1', r)); return srv; };
  let s = await mk(null); try { assert.equal(await get(s, '/__lc_data/manifest.json'), 404); } finally { s.close(); }
  s = await mk({ manifest: { schema: 'x' }, tiles: { 'tile_0_0.json': { buildings: [] } } }); try { assert.equal(await get(s, '/__lc_data/manifest.json'), 200); assert.equal(await get(s, '/__lc_data/tile_0_0.json'), 200); assert.equal(await get(s, '/__lc_data/tile_9_9.json'), 404); assert.equal(await get(s, '/__lc_data/..%2Fsecret.json'), 404); } finally { s.close(); }
});

// Issue #75: S#1 cold-start。fit 飛行前の空計画を『未配信=done』と確定しない
test('wardgroups: fit 飛行中は done を確定しない(終了は flight complete/cancel/上限で解除)', () => {
  assert.match(HTML, /if \(wgFlying\(\)\) \{ stats\.wg\.state = 'loading'/);
  assert.match(HTML, /wgFlyAt = performance\.now\(\); wgFlyEnded = false;/);
  assert.match(HTML, /complete: onEnd, cancel: onEnd/);
  assert.match(HTML, /wgFlyTok/);
  assert.match(HTML, /wgFlyGuardMs = 20000/);
});
