const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'vault-'));
const mk = (files) => { const d = tmp(); for (const [k, v] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, k)), { recursive: true }); fs.writeFileSync(path.join(d, k), v); } return d; };
let V; test.before(async () => { V = await import('../tools/shared-city/city-vault.mjs'); });
const NS = 'osaka-test/processed';
test('dry-run plan は通信/書込なし、push は冪等・差分のみ、版は不変', async () => {
  const be = new V.LocalBackend(tmp()), s1 = mk({ 'a.json': 'AAAA', 'b/c.json': 'BBBB' });
  const p = await V.plan({ backend: be, ns: NS, srcDir: s1 }); assert.equal(p.toPut, 2); assert.equal(be.puts, 0);
  const r = await V.push({ backend: be, ns: NS, version: 'v1', srcDir: s1 }); assert.equal(r.status, 'committed'); assert.equal(r.put, 2);
  assert.equal((await V.push({ backend: be, ns: NS, version: 'v1', srcDir: s1 })).status, 'noop-already-committed');
  const s2 = mk({ 'a.json': 'AAAA', 'b/c.json': 'CHANGED', 'd': 'D' }); const r2 = await V.push({ backend: be, ns: NS, version: 'v2', srcDir: s2 }); assert.equal(r2.reused, 1); assert.equal(r2.put, 2);
  await assert.rejects(() => V.push({ backend: be, ns: NS, version: 'v1', srcDir: s2 }), /不変/);
});
test('失敗注入: 版は確定せずポインタ・旧版不変、再実行で再開', async () => {
  const be = new V.LocalBackend(tmp()), s1 = mk({ a: 'A1', b: 'B1' }), s2 = mk({ a: 'A2', b: 'B2', c: 'C2' });
  await V.push({ backend: be, ns: NS, version: 'v1', srcDir: s1 }); await V.activate({ backend: be, ns: NS, version: 'v1' });
  be.failAfterPuts = be.puts + 2; await assert.rejects(() => V.push({ backend: be, ns: NS, version: 'v2', srcDir: s2 }), /INJECTED/); be.failAfterPuts = null;
  assert.equal(await be.head(NS + '/versions/v2.json'), null); assert.equal((await V.current(be, NS)).version, 'v1'); assert.ok((await V.verify({ backend: be, ns: NS, version: 'v1' })).ok);
  await assert.rejects(() => V.activate({ backend: be, ns: NS, version: 'v2' }));
  const r = await V.push({ backend: be, ns: NS, version: 'v2', srcDir: s2 }); assert.equal(r.resumed, true); assert.equal(r.status, 'committed');
  await V.activate({ backend: be, ns: NS, version: 'v2' }); assert.equal((await V.rollback({ backend: be, ns: NS })).to, 'v1');
});
test('サイズ不変の破損: shallow は見逃し deep が検出、restore/activate 拒否、push で修復', async () => {
  const be = new V.LocalBackend(tmp()), s = mk({ a: 'AAAAAAAA' }); await V.push({ backend: be, ns: NS, version: 'v1', srcDir: s });
  const h = V.scanDir(s).files[0].sha256, f = path.join(be.dir, NS, 'objects', h.slice(0, 2), h); fs.writeFileSync(f, 'AAAAAAAB');
  assert.ok((await V.verify({ backend: be, ns: NS, version: 'v1', deep: false })).ok); assert.equal((await V.verify({ backend: be, ns: NS, version: 'v1' })).ok, false);
  const dest = path.join(tmp(), 'out'); await assert.rejects(() => V.restore({ backend: be, ns: NS, version: 'v1', destDir: dest }), /破損/); assert.equal(fs.existsSync(dest), false);
  assert.equal((await V.plan({ backend: be, ns: NS, srcDir: s, deep: true })).corruptExisting.length, 1);
  assert.equal((await V.push({ backend: be, ns: NS, version: 'v1r', srcDir: s })).repairedCorrupt, 1); assert.ok((await V.verify({ backend: be, ns: NS, version: 'v1' })).ok);
  assert.deepEqual(V.scanDir(await V.restore({ backend: be, ns: NS, version: 'v1', destDir: dest }) && dest).files.map((x) => x.sha256), [h]);
});
test('秘密様ファイル/symlink/不正キー/不正 ns を拒否', async () => {
  const be = new V.LocalBackend(tmp()); await assert.rejects(() => V.push({ backend: be, ns: NS, version: 'v', srcDir: mk({ '.env': 'x' }) }), /禁止/); await assert.rejects(() => V.push({ backend: be, ns: '../x', version: 'v', srcDir: mk({ a: '1' }) }), /unsafe/);
  assert.throws(() => be.put('../escape', Buffer.from('x')), /unsafe key/); const d = mk({ a: '1' }); fs.symlinkSync('/etc/hostname', path.join(d, 'l')); await assert.rejects(() => V.push({ backend: be, ns: NS, version: 'v', srcDir: d }), /禁止/);
});
test('書込ゲート: 承認なし/設定不足/承認+設定でも本ビルドは実R2に書かない(backend=null)', async () => {
  assert.equal(V.resolveBackend({}).mode, 'dry-run-only'); assert.equal(V.resolveBackend({ LIVECITY_VAULT_APPROVED: 'yes' }).mode, 'dry-run-only');
  const all = { LIVECITY_VAULT_APPROVED: 'yes', R2_ACCOUNT_ID: 'x', R2_BUCKET: 'x', R2_ACCESS_KEY_ID: 'x', R2_SECRET_ACCESS_KEY: 'x' }; const g = V.resolveBackend(all); assert.equal(g.mode, 'blocked'); assert.equal(g.backend, null);
  assert.ok(!JSON.stringify(g).includes('"x"')); // 値を出力しない
});
test('台帳: 24区・lock 固定・オフライン生成・出所の区別', async () => {
  const L = (await import('../tools/shared-city/ward-ledger.mjs')).buildLedger(); assert.equal(L.ward.length, 24); assert.equal(L.sources.overture.lockedRelease, '2026-11-18.0');
  assert.ok(L.ward.some((w) => w.id === 'sumiyoshi') && L.ward.every((w) => /computed/.test(w.plateau2025.provenance)));
  const up = await (await import('../tools/shared-city/ward-ledger.mjs')).checkUpstream(L, async (u) => ({ status: 200, headers: { get: () => '"new"' }, json: async () => ({ latest: '2099-01.0', links: [], result: { metadata_modified: 'x', resources: [] } }) }));
  assert.equal(up.plateauZip.changed, true); assert.equal(up.overture.newerAvailable, true); assert.equal(up.overture.autoMix, false);
});
