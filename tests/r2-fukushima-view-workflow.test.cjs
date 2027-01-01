// docs/ops/livecity-r2-fukushima-view.yml.txt のオフライン試験: ダミー資格情報 + stub `aws`、通信なし・実R2なし。
const test = require('node:test'), assert = require('node:assert'); const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process'), crypto = require('crypto');
const src = fs.readFileSync(path.join(__dirname, '..', 'docs/ops/livecity-r2-fukushima-view.yml.txt'), 'utf8');
const stepRun = (name) => { const i = src.indexOf('- name: ' + name); assert.ok(i >= 0, name); const rest = src.slice(i), j = rest.indexOf('        run: |\n'); return rest.slice(j + '        run: |\n'.length).split('\n      - ')[0].split('\n').map((l) => l.replace(/^ {10}/, '')).join('\n'); };
const fetchRun = stepRun('R2 read-only fetch'), showRun = stepRun('show anonymous aggregate'), dockerRun = stepRun('isolated restore');
const SECRET = 'DUMMYSECRETVALUE123', KEYID = 'DUMMYKEYID456', ACC = 'a'.repeat(32), BODY = Buffer.from('fake-archive-bytes');
const SHA = crypto.createHash('sha256').update(BODY).digest('hex'), GOODKEY = `_pilot/osaka-fukushima-27103/53106534584-1-${SHA.slice(0, 12)}.tar.gz`;
const stub = (d) => `#!/bin/bash
echo "$@" >> "${d}/calls"
echo "LEAK $AWS_SECRET_ACCESS_KEY RAWERR" >&2
case "$2" in
  list-objects-v2) [ "\${STUB_LIST_FAIL:-0}" != 0 ] && exit 3; printf '%b' "\${STUB_LISTING}"; exit 0;;
  get-object) [ "\${STUB_GET:-0}" != 0 ] && exit \${STUB_GET}; printf '%s' "\${STUB_BODY:-fake-archive-bytes}" > "\${@: -1}"; echo "LEAK $AWS_SECRET_ACCESS_KEY {}"; exit 0;;
esac
exit 9
`;
function setup() { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'r2fv-')), rt = path.join(d, 'rt'); fs.mkdirSync(path.join(rt, 'dl'), { recursive: true }); fs.writeFileSync(path.join(d, 'aws'), stub(d), { mode: 0o755 }); return { d, rt }; }
function exec(script, env, ctx) {
  const r = cp.spawnSync('bash', ['-c', script], { env: { PATH: ctx.d + ':/usr/bin:/bin', RUNNER_TEMP: ctx.rt, ...env }, encoding: 'utf8' });
  const calls = fs.existsSync(ctx.d + '/calls') ? fs.readFileSync(ctx.d + '/calls', 'utf8').trim().split('\n') : [];
  return { ...r, out: (r.stdout + r.stderr).split('\n').filter((l) => !l.startsWith('::add-mask::')).join('\n'), calls };
}
const ok = { R2_ACCOUNT_ID: ACC, R2_BUCKET: 'livecity-osaka', R2_ACCESS_KEY_ID: KEYID, R2_SECRET_ACCESS_KEY: SECRET, STUB_LISTING: `${GOODKEY}\t${BODY.length}\n` };
const noLeak = (r) => { assert.doesNotMatch(r.out, new RegExp(SECRET)); assert.doesNotMatch(r.out, /LEAK|RAWERR/); assert.doesNotMatch(r.out, /r2\.cloudflarestorage/); };
test('static safety', () => {
  const body = src.split('\n').filter((l) => !l.startsWith('#')).join('\n');
  assert.match(src, /^on:\n  workflow_dispatch:\n(?!    inputs)/m); assert.doesNotMatch(body, /pull_request|schedule:|push:|workflow_run|inputs:/);
  assert.match(src, /^permissions: \{\}/m); assert.match(src, /contents: read/); assert.doesNotMatch(body, /contents: write|id-token|actions: write/);
  assert.equal((src.match(/github\.repository == 'masamasa26346497-eng\/livecity' && github\.ref == 'refs\/heads\/main'/g) || []).length, 1);
  assert.match(src, /PINNED_SHA: [0-9a-f]{40}\n/); assert.match(src, /persist-credentials: false/); assert.equal((body.match(/uses: /g) || []).length, 1, 'actions/checkout のみ');
  assert.doesNotMatch(body, /upload-artifact|download-artifact|actions\/cache|GITHUB_STEP_SUMMARY/);
  assert.equal((src.match(/secrets\./g) || []).length, 4, '既存4 Secrets のみ');
  const i = src.indexOf('- name: R2 read-only fetch'), j = src.indexOf('- name: block cloud metadata'); for (const m of src.matchAll(/secrets\./g)) assert.ok(m.index > i && m.index < j, 'secrets は fetch step のみ');
  assert.doesNotMatch(fetchRun + showRun + dockerRun, /put-object|delete-object|copy-object|--acl|presign|sync |\bcp s3/, '書込/削除/公開系なし');
  assert.equal((fetchRun.match(/aws s3api/g) || []).length, 2, 'LIST と GET の2コールのみ'); assert.match(fetchRun, /list-objects-v2[\s\S]*--max-keys 2/); assert.match(fetchRun, /AWS_MAX_ATTEMPTS=1/);
  assert.match(fetchRun, /https:\/\/\$\{R2_ACCOUNT_ID\}\.r2\.cloudflarestorage\.com/); assert.doesNotMatch(fetchRun, /R2_ENDPOINT|\$\{?endpoint_in|inputs\./);
  assert.match(dockerRun, /--network none/); assert.match(dockerRun, /--read-only/); assert.match(dockerRun, /--cap-drop ALL/); assert.doesNotMatch(dockerRun, /R2_|AWS_|GITHUB_|docker\.sock|secrets/);
  assert.match(src, /npm pack cesium@1\.121\.1/, '--network none のため Cesium は image 作成時に取得'); assert.match(dockerRun, /LC_CESIUM_DIR=/); assert.match(dockerRun, /-v "\$RUNNER_TEMP\/dl:\/dl:ro"/); assert.match(dockerRun, />\/dev\/null 2>&1/);
  assert.doesNotMatch(showRun, /tar |unzip|node |bash -c|source |eval /, 'ホストは展開・実行しない');
});
test('成功: LIST1回(max-keys 2)・GET1回・固定endpoint、漏洩なし', () => {
  const c = setup(), r = exec(fetchRun, ok, c); assert.equal(r.status, 0, r.out); noLeak(r); assert.match(r.out, /OK: fetched 1 object/);
  assert.equal(r.calls.length, 2); assert.match(r.calls[0], /list-objects-v2.*--prefix _pilot\/osaka-fukushima-27103\/53106534584-1- --max-keys 2/); assert.match(r.calls[1], /get-object.*--key _pilot\/osaka-fukushima-27103\/53106534584-1-/);
  for (const l of r.calls) assert.match(l, new RegExp(`--endpoint-url https://${ACC}\\.r2\\.cloudflarestorage\\.com`)); assert.ok(fs.existsSync(path.join(c.rt, 'dl/archive.bin')));
});
test('停止: 0件/2件/形式違反/サイズ違反/別prefix は GET しない', () => {
  const run = (o) => { const c = setup(), r = exec(fetchRun, { ...ok, ...o }, c); noLeak(r); return { r, gets: r.calls.filter((l) => /get-object/.test(l)).length }; };
  for (const [name, listing] of [['0件', ''], ['2件', `${GOODKEY}\t18\n${GOODKEY.replace('.tar.gz', 'x.tar.gz')}\t18\n`], ['形式違反', `_pilot/osaka-fukushima-27103/53106534584-1-XYZ.tar.gz\t18\n`], ['traversal', `_pilot/osaka-fukushima-27103/53106534584-1-../../x.tar.gz\t18\n`],
    ['別run', `_pilot/osaka-fukushima-27103/53106534584-2-${SHA.slice(0, 12)}.tar.gz\t18\n`], ['サイズ0', `${GOODKEY}\t0\n`], ['サイズ超過', `${GOODKEY}\t25165825\n`], ['サイズ非数', `${GOODKEY}\tNone\n`]]) {
    const { r, gets } = run({ STUB_LISTING: listing }); assert.notEqual(r.status, 0, name); assert.equal(gets, 0, name); assert.match(r.out, /FAIL/, name);
  }
  assert.notEqual(run({ STUB_LIST_FAIL: '1' }).r.status, 0);
});
test('停止: GET失敗/サイズ不一致/SHA12不一致', () => {
  const run = (o) => { const c = setup(), r = exec(fetchRun, { ...ok, ...o }, c); noLeak(r); return r; };
  assert.notEqual(run({ STUB_GET: '1' }).status, 0); const r1 = run({ STUB_LISTING: `${GOODKEY}\t${BODY.length + 1}\n` }); assert.notEqual(r1.status, 0); assert.match(r1.out, /size differs/);
  const r2 = run({ STUB_BODY: 'fake-archive-BYTES' }); assert.notEqual(r2.status, 0); assert.match(r2.out, /SHA256 prefix/);
  assert.equal(r2.calls.filter((l) => /get-object/.test(l)).length, 1, '再試行なし');
});
test('停止: Secrets 欠落は名称のみ / 形式不正は aws 呼出前', () => {
  const c = setup(), r = exec(fetchRun, { ...ok, R2_BUCKET: '', R2_SECRET_ACCESS_KEY: '' }, c); assert.notEqual(r.status, 0); assert.match(r.out, /missing secrets \(names only\): R2_BUCKET R2_SECRET_ACCESS_KEY/); assert.equal(r.calls.length, 0); noLeak(r);
  for (const o of [{ R2_ACCOUNT_ID: 'XYZ' }, { R2_BUCKET: 'other' }, { R2_ACCESS_KEY_ID: 'a b' }]) { const c2 = setup(), r2 = exec(fetchRun, { ...ok, ...o }, c2); assert.notEqual(r2.status, 0); assert.equal(r2.calls.length, 0); noLeak(r2); }
});
test('ホスト表示: 許可フィールドのみ/想定外文字列は表示しない', () => {
  const put = (o) => { const c = setup(), dir = path.join(c.rt, 'out'); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'agg.json'), JSON.stringify(o)); fs.writeFileSync(path.join(c.rt, 'rc'), '0'); return exec(showRun, {}, c); };
  const good = { ok: true, stage: 'done', realR2Contacted: false, secretsInContainer: false, activate: { files: 185, hashOk: 185, existingBuildings: 13412, glb: 31, overlayBuildings: 324, overlayTiles: 92, publishable: false, archiveSha256: 'x'.repeat(10) }, view: { loopbackOnly: true }, browser: { jsErrors: 0 } };
  const r = put(good); assert.equal(r.status, 0, r.out); assert.match(r.out, /"existingBuildings":13412/); assert.doesNotMatch(r.out, /archiveSha256/);
  const bad = put({ ...good, error: { code: 'lon=135.4,lat=34.7 secret?!' } }); assert.notEqual(bad.status, 0); assert.doesNotMatch(bad.out, /lon=/);
});
