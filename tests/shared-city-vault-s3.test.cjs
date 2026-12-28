// ローカル S3 互換モック(loopback・ダミー資格情報)だけで、実 S3 クライアント(SigV4)経由の保存/復元/中断再開/破損/並行更新/書込ゲートを検証。実 R2 へは接続しない。
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'vs3-'));
const mk = (files) => { const d = tmp(); for (const [k, v] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, k)), { recursive: true }); fs.writeFileSync(path.join(d, k), v); } return d; };
const NS = 'osaka-test/raw'; let V, S, M;
test.before(async () => { V = await import('../tools/shared-city/city-vault.mjs'); S = await import('../tools/shared-city/s3-client.mjs'); M = await import('../tools/shared-city/mock-s3-server.mjs'); });
const setup = async (o = {}) => { const m = await M.startMockS3(o); const be = new S.S3Backend({ endpoint: m.endpoint, bucket: m.bucket, accessKeyId: m.accessKeyId, secretAccessKey: m.secretAccessKey, ...(o.be || {}) }); return { m, be }; };

test('S3: push→verify→activate→restore(別dir)が全件一致、二重実行は no-op、署名は検証される', async () => {
  const { m, be } = await setup(); try {
    const src = mk({ 'a.json': 'AAAA', 'b/c.bin': Buffer.alloc(70000, 7), 'z/日本.txt': 'ZZ' });
    const p = await V.plan({ backend: be, ns: NS, srcDir: src }); assert.equal(p.toPut, 3); assert.equal(m.stats.put, 0);
    const r = await V.push({ backend: be, ns: NS, version: 'v1', srcDir: src }); assert.equal(r.status, 'committed'); assert.equal(r.put, 3);
    assert.equal((await V.push({ backend: be, ns: NS, version: 'v1', srcDir: src })).status, 'noop-already-committed');
    await V.activate({ backend: be, ns: NS, version: 'v1' }); assert.equal((await V.current(be, NS)).version, 'v1');
    const dest = path.join(tmp(), 'out'); await V.restore({ backend: be, ns: NS, version: 'v1', destDir: dest });
    assert.deepEqual(V.scanDir(dest).files.map((f) => f.sha256), V.scanDir(src).files.map((f) => f.sha256));
    assert.equal((await be.list(NS + '/objects')).length, 3);
    const bad = new S.S3Backend({ endpoint: m.endpoint, bucket: m.bucket, accessKeyId: m.accessKeyId, secretAccessKey: 'WRONG' }); await assert.rejects(() => bad.get('x'), /403/); assert.ok(m.stats.forbidden >= 1);
  } finally { await m.close(); }
});
test('S3: LIST ページング(pageSize=2)と retry(500 を2回返しても成功)', async () => {
  const { m, be } = await setup({ pageSize: 2 }); try {
    const src = mk({ a: '1', b: '2', c: '3', d: '4', e: '5' }); m.fault.failNextPuts = 2; m.fault.status = 500;
    await V.push({ backend: be, ns: NS, version: 'v1', srcDir: src }); assert.ok(be.retries >= 2); assert.equal((await be.list(NS + '/objects')).length, 5); assert.ok(m.stats.list >= 3);
  } finally { await m.close(); }
});
test('S3: 中断(put 失敗)→版未確定・旧版/ポインタ不変→再実行で resume', async () => {
  const { m, be } = await setup(); try {
    const s1 = mk({ a: 'A1', b: 'B1' }), s2 = mk({ a: 'A2', b: 'B2', c: 'C2' });
    await V.push({ backend: be, ns: NS, version: 'v1', srcDir: s1 }); await V.activate({ backend: be, ns: NS, version: 'v1' });
    be.failAfterPuts = be.puts + 2; await assert.rejects(() => V.push({ backend: be, ns: NS, version: 'v2', srcDir: s2 }), /INJECTED/); be.failAfterPuts = null;
    assert.equal(await be.head(NS + '/versions/v2.json'), null); assert.equal((await V.current(be, NS)).version, 'v1'); assert.ok((await V.verify({ backend: be, ns: NS, version: 'v1' })).ok);
    await assert.rejects(() => V.activate({ backend: be, ns: NS, version: 'v2' }));
    const r = await V.push({ backend: be, ns: NS, version: 'v2', srcDir: s2 }); assert.equal(r.resumed, true); assert.equal(r.status, 'committed'); assert.equal(r.reused, 1); assert.equal(r.put, 2);
    await V.activate({ backend: be, ns: NS, version: 'v2' }); assert.equal((await V.rollback({ backend: be, ns: NS })).to, 'v1');
  } finally { await m.close(); }
});
test('S3: サーバー側の破損(サイズ不変)を deep verify が検出、restore/activate 拒否、push で修復', async () => {
  const { m, be } = await setup(); try {
    const src = mk({ a: 'AAAAAAAA' }); await V.push({ backend: be, ns: NS, version: 'v1', srcDir: src });
    const h = V.scanDir(src).files[0].sha256, key = `${NS}/objects/${h.slice(0, 2)}/${h}`; m.store.get(key).body = Buffer.from('AAAAAAAB');
    assert.ok((await V.verify({ backend: be, ns: NS, version: 'v1', deep: false })).ok); assert.equal((await V.verify({ backend: be, ns: NS, version: 'v1' })).ok, false);
    const dest = path.join(tmp(), 'o'); await assert.rejects(() => V.restore({ backend: be, ns: NS, version: 'v1', destDir: dest }), /破損/); assert.equal(fs.existsSync(dest), false);
    await assert.rejects(() => V.activate({ backend: be, ns: NS, version: 'v1' }), /検証失敗/);
    assert.equal((await V.plan({ backend: be, ns: NS, srcDir: src, deep: true })).corruptExisting.length, 1);
    assert.equal((await V.push({ backend: be, ns: NS, version: 'v1r', srcDir: src })).repairedCorrupt, 1); assert.ok((await V.verify({ backend: be, ns: NS, version: 'v1' })).ok);
  } finally { await m.close(); }
});
test('S3: 並行 activate は条件付き書込(If-Match)で1者だけ成功、他は CONFLICT で何も書かない', async () => {
  const { m, be } = await setup(); const be2 = new S.S3Backend({ endpoint: m.endpoint, bucket: m.bucket, accessKeyId: m.accessKeyId, secretAccessKey: m.secretAccessKey }); try {
    for (const v of ['v1', 'v2', 'v3']) await V.push({ backend: be, ns: NS, version: v, srcDir: mk({ f: v }) }); await V.activate({ backend: be, ns: NS, version: 'v1' });
    const res = await Promise.allSettled([V.activate({ backend: be, ns: NS, version: 'v2' }), V.activate({ backend: be2, ns: NS, version: 'v3' })]);
    const ok = res.filter((r) => r.status === 'fulfilled'), ng = res.filter((r) => r.status === 'rejected');
    assert.equal(ok.length, 1); assert.equal(ng.length, 1); assert.equal(ng[0].reason.code, 'CONFLICT'); assert.ok(m.stats.precondFailed >= 1);
    const cur = (await V.current(be, NS)).version, hist = await V.history(be, NS); assert.ok(['v2', 'v3'].includes(cur)); assert.deepEqual(hist.map((x) => x.version), ['v1']); // 履歴は二重に積まれない
    await assert.rejects(() => be.putIf(NS + '/current.json', Buffer.from('{}'), '"stale"'), (e) => e.code === 'CONFLICT');
    await be.putIf(NS + '/fresh.json', Buffer.from('1'), null); await assert.rejects(() => be.putIf(NS + '/fresh.json', Buffer.from('2'), null), (e) => e.code === 'CONFLICT'); // If-None-Match:*
  } finally { await m.close(); }
});
test('書込ゲート: 承認/設定なしは dry-run のみ、外部 endpoint は拒否、loopback + ダミー設定のみ ready', async () => {
  assert.equal(V.resolveBackend({}).backend, null); assert.equal(V.resolveBackend({ LIVECITY_VAULT_APPROVED: 'yes' }).mode, 'dry-run-only');
  const cfg = { LIVECITY_VAULT_APPROVED: 'yes', R2_ACCOUNT_ID: 'dummy', R2_BUCKET: 'test-bucket', R2_ACCESS_KEY_ID: 'DUMMYKEYID', R2_SECRET_ACCESS_KEY: 'DUMMYSECRET' };
  const g1 = V.resolveBackend(cfg); assert.equal(g1.mode, 'blocked'); assert.equal(g1.backend, null); assert.match(g1.reason, /loopback/); // 既定 endpoint は外部 R2 URL → 拒否(通信もしない)
  assert.equal(V.resolveBackend({ ...cfg, R2_ENDPOINT: 'https://example.com' }).mode, 'blocked');
  const g2 = V.resolveBackend({ ...cfg, R2_ENDPOINT: 'http://127.0.0.1:9' }); assert.equal(g2.mode, 'ready-loopback'); assert.ok(!JSON.stringify(g2).includes('DUMMYSECRET'));
  assert.ok(!JSON.stringify(g2.backend).includes('DUMMYSECRET')); // 資格情報は列挙不可
});
test('台帳: 不足6区=検収表の「部分(lock外あり)」と一致し、層ごとの不足が区別される', async () => {
  const L = (await import('../tools/shared-city/ward-ledger.mjs')).buildLedger(), p = L.totals.partialWards;
  assert.equal(p.matchesOwnerDefinition, true); assert.deepEqual([...p.codes].sort(), ['27104', '27113', '27114', '27117', '27123', '27125']);
  for (const w of L.ward.filter((x) => p.codes.includes(x.code))) { assert.ok(w.layers.buildingsPlateau2025.ownOutsideLock > 0); assert.equal(w.layers.supplementOverture.notJudgeableEqualsOwnOutsideLock, true); }
  for (const w of L.ward.filter((x) => !p.codes.includes(x.code))) assert.equal(w.layers.buildingsPlateau2025.ownOutsideLock, 0);
  const k = L.ward.find((x) => x.code === '27104'); assert.equal(k.layers.roadsPlateauTran.ownMeshesWithTranInLock < k.layers.roadsPlateauTran.ownMeshes, true);
  assert.equal(L.ward[0].layers.rivers.status, 'missing');
});

// --- 第21段階: レビュー指摘 2 点(決定的な再現→修正) ---
test('S3: 同一ns/同一版名の並行確定で、別内容は後着が先着を上書きせず CONFLICT、同内容は冪等', async () => {
  const { m, be } = await setup(); const be2 = new S.S3Backend({ endpoint: m.endpoint, bucket: m.bucket, accessKeyId: m.accessKeyId, secretAccessKey: m.secretAccessKey }); try {
    const A = mk({ f: 'AAAA' }), B = mk({ f: 'BBBB' });
    // 決定的な競合: be の verKey 事前読取(null)の後、確定 PUT の直前に be2 が別内容を確定する
    const orig = be.putIf.bind(be); let injected = false;
    be.putIf = async (key, buf, tag) => { if (!injected && key.endsWith('/versions/v1.json')) { injected = true; await V.push({ backend: be2, ns: NS, version: 'v1', srcDir: B }); } return orig(key, buf, tag); };
    await assert.rejects(() => V.push({ backend: be, ns: NS, version: 'v1', srcDir: A }), (e) => e.code === 'CONFLICT');
    be.putIf = orig;
    const man = JSON.parse((await be.get(NS + '/versions/v1.json')).toString()); assert.equal(man.files[0].sha256, V.sha256(Buffer.from('BBBB'))); // 先着(B)が残る
    assert.equal((await V.verify({ backend: be, ns: NS, version: 'v1' })).ok, true);
    // 同内容を並行確定 → 後着は冪等 no-op
    const C = mk({ f: 'CCCC' }); let inj2 = false; be.putIf = async (key, buf, tag) => { if (!inj2 && key.endsWith('/versions/v2.json')) { inj2 = true; await V.push({ backend: be2, ns: NS, version: 'v2', srcDir: C }); } return orig(key, buf, tag); };
    const r = await V.push({ backend: be, ns: NS, version: 'v2', srcDir: C }); assert.equal(r.status, 'noop-already-committed'); assert.equal(r.raceResolved, true); be.putIf = orig;
    // 通常の並行 push(Promise.all)でも、異内容は片方だけ確定
    const res = await Promise.allSettled([V.push({ backend: be, ns: NS, version: 'v3', srcDir: A }), V.push({ backend: be2, ns: NS, version: 'v3', srcDir: B })]);
    assert.ok(res.filter((x) => x.status === 'fulfilled').length >= 1); assert.equal((await V.verify({ backend: be, ns: NS, version: 'v3' })).ok, true);
  } finally { await m.close(); }
});
test('S3: current 書込の失敗注入でも直前版と履歴を失わない(単一CAS)・失敗後の再試行・rollback・旧形式の読取互換', async () => {
  const { m, be } = await setup(); try {
    for (const v of ['v1', 'v2', 'v3']) await V.push({ backend: be, ns: NS, version: v, srcDir: mk({ f: v }) });
    await V.activate({ backend: be, ns: NS, version: 'v1' }); await V.activate({ backend: be, ns: NS, version: 'v2' });
    const snap = async () => ({ cur: (await be.get(NS + '/current.json')).toString(), hist: (await V.history(be, NS)).map((x) => x.version) });
    const before = await snap(); assert.deepEqual(before.hist, ['v1']); assert.equal(JSON.parse(before.cur).version, 'v2');
    // activate の PUT が 500 で失敗(retry 上限超え)
    m.fault.failNextPuts = 10; await assert.rejects(() => V.activate({ backend: be, ns: NS, version: 'v3' })); m.fault.failNextPuts = 0;
    assert.deepEqual(await snap(), before); // 現行も履歴も不変(history だけ進んだ中間状態が無い)
    assert.ok(!(await be.head(NS + '/history.json'))); // 別ファイルの履歴は作らない
    await V.activate({ backend: be, ns: NS, version: 'v3' }); assert.deepEqual((await snap()).hist, ['v1', 'v2']); // 再試行で成功
    // rollback の失敗注入
    const b2 = await snap(); m.fault.failNextPuts = 10; await assert.rejects(() => V.rollback({ backend: be, ns: NS })); m.fault.failNextPuts = 0; assert.deepEqual(await snap(), b2);
    const rb = await V.rollback({ backend: be, ns: NS }); assert.equal(rb.to, 'v2'); assert.deepEqual((await snap()).hist, ['v1']); assert.equal((await V.current(be, NS)).version, 'v2');
    // 同時 rollback と activate: 1者だけ成功
    const be2 = new S.S3Backend({ endpoint: m.endpoint, bucket: m.bucket, accessKeyId: m.accessKeyId, secretAccessKey: m.secretAccessKey });
    const res = await Promise.allSettled([V.rollback({ backend: be, ns: NS }), V.activate({ backend: be2, ns: NS, version: 'v3' })]);
    assert.equal(res.filter((x) => x.status === 'fulfilled').length, 1); const h = await V.history(be, NS), cv = (await V.current(be, NS)).version;
    assert.ok((cv === 'v1' && h.length === 0) || (cv === 'v3' && h.map((x) => x.version).join() === 'v1,v2')); // どちらかの完全な状態のみ
    // 旧形式(current に history 無し + history.json)の読取互換
    const ns2 = 'osaka-test/legacy'; await V.push({ backend: be, ns: ns2, version: 'a', srcDir: mk({ f: 'a' }) }); await V.push({ backend: be, ns: ns2, version: 'b', srcDir: mk({ f: 'b' }) });
    await be.put(ns2 + '/current.json', Buffer.from(JSON.stringify({ version: 'b' }))); await be.put(ns2 + '/history.json', Buffer.from(JSON.stringify([{ version: 'a' }])));
    assert.deepEqual((await V.history(be, ns2)).map((x) => x.version), ['a']);
    const rb2 = await V.rollback({ backend: be, ns: ns2 }); assert.equal(rb2.to, 'a'); assert.equal((await V.current(be, ns2)).version, 'a');
  } finally { await m.close(); }
});
