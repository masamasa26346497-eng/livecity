// docs/ops/livecity-r2-fukushima.yml.txt のオフライン試験: ダミー資格情報 + stub `aws`、通信なし。
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process'), crypto = require('crypto');
const src = fs.readFileSync(path.join(__dirname, '..', 'docs/ops/livecity-r2-fukushima.yml.txt'), 'utf8');
const stepRun = (name) => { const i = src.indexOf('- name: ' + name); assert.ok(i >= 0, name); const rest = src.slice(i), j = rest.indexOf('        run: |\n'); return rest.slice(j + '        run: |\n'.length).split('\n      - ')[0].split('\n').map((l) => l.replace(/^ {10}/, '')).join('\n'); };
const verifyRun = stepRun('verify fixed file only'), upRun = stepRun('R2 private put + get'), metaRun = stepRun('validate artifact files');
const SECRET = 'DUMMYSECRETVALUE123', KEY = 'DUMMYKEYID456', ACC = 'a'.repeat(32), BODY = Buffer.from('fake-archive-bytes-for-test');
const SHA = crypto.createHash('sha256').update(BODY).digest('hex');
const stub = (d) => `#!/bin/bash
echo "$@" >> "${d}/calls"
echo "LEAK $AWS_SECRET_ACCESS_KEY RAWERR" >&2
echo "LEAK $AWS_SECRET_ACCESS_KEY {\\"ETag\\":1}"
case "$2" in
  put-object) [ "\${STUB_PUT:-0}" != 0 ] && exit \${STUB_PUT}; while [ $# -gt 0 ]; do [ "$1" = --body ] && cp "$2" "${d}/stored"; shift; done; exit 0;;
  get-object) [ "\${STUB_GET:-0}" != 0 ] && exit \${STUB_GET}; cp "${d}/stored" "\${@: -1}"; [ -n "\${STUB_TAMPER:-}" ] && printf 'x' >> "\${@: -1}"; exit 0;;
esac
exit 9
`;
function setup(files = { 'fukushima-27103-pilot.tar.gz': BODY, 'fukushima-27103-pilot.tar.gz.sha256': Buffer.from(SHA + '  fukushima-27103-pilot.tar.gz\n') }) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'r2fk-')), rt = path.join(d, 'rt'); fs.mkdirSync(path.join(rt, 'in'), { recursive: true });
  for (const [k, v] of Object.entries(files)) fs.writeFileSync(path.join(rt, 'in', k), v);
  fs.writeFileSync(path.join(d, 'aws'), stub(d), { mode: 0o755 }); return { d, rt };
}
function exec(script, env, ctx) {
  const r = cp.spawnSync('bash', ['-c', script], { env: { PATH: ctx.d + ':/usr/bin:/bin', GITHUB_RUN_ID: '123456', GITHUB_RUN_ATTEMPT: '2', RUNNER_TEMP: ctx.rt, ...env }, encoding: 'utf8' });
  const calls = fs.existsSync(ctx.d + '/calls') ? fs.readFileSync(ctx.d + '/calls', 'utf8').trim().split('\n') : [];
  return { ...r, out: (r.stdout + r.stderr).split('\n').filter((l) => !l.startsWith('::add-mask::')).join('\n'), calls };
}
const ok = { MODE: 'upload', EXP_SHA: SHA, R2_ACCOUNT_ID: ACC, R2_BUCKET: 'livecity-osaka', R2_ACCESS_KEY_ID: KEY, R2_SECRET_ACCESS_KEY: SECRET };
const noLeak = (r) => { assert.doesNotMatch(r.out, new RegExp(SECRET)); assert.doesNotMatch(r.out, /LEAK|RAWERR|ETag/); };
test('static safety', () => {
  const body = src.split('\n').filter((l) => !l.startsWith('#')).join('\n');
  assert.match(src, /^on:\n  workflow_dispatch:\n    inputs:\n      mode:/m); assert.doesNotMatch(body, /pull_request|schedule:|push:|workflow_run/);
  assert.match(src, /default: dry-run/); assert.match(src, /options: \[dry-run, upload\]/);
  assert.match(src, /^permissions: \{\}/m);
  assert.equal((src.match(/github\.repository == 'masamasa26346497-eng\/livecity' && github\.ref == 'refs\/heads\/main'/g) || []).length, 2);
  assert.equal((src.match(/secrets\./g) || []).length, 4, '既存4 Secrets のみ');
  // secrets は upload ジョブの専用 step にだけ存在し、build ジョブには無い
  const [bj, uj] = body.split(/^  upload:/m); assert.doesNotMatch(bj, /secrets\.|R2_/); assert.match(uj, /secrets\.R2_ACCOUNT_ID/);
  assert.match(bj, /permissions:\n      contents: read/); assert.match(bj, /persist-credentials: false/); assert.match(bj, /ref: \$\{\{ env\.PINNED_SHA \}\}/);
  assert.match(uj, /permissions: \{\}/); assert.doesNotMatch(uj, /actions\/checkout|tar |unzip|npm |node |bash tools|python/); // 展開・コード実行なし
  assert.match(src, /PINNED_SHA: (__PINNED_SHA__|[0-9a-f]{40})/);
  assert.doesNotMatch(body, /delete-object|list-objects|\bs3 (rm|ls|sync|cp)\b|--debug|set -x|--endpoint-url \$\{\{|inputs\.(url|endpoint)/);
  assert.equal((body.match(/s3api put-object/g) || []).length, 1); assert.equal((body.match(/s3api get-object/g) || []).length, 1);
  assert.match(body, /--if-none-match '\*'/); assert.match(body, /AWS_MAX_ATTEMPTS=1/);
  assert.match(body, /endpoint="https:\/\/\$\{R2_ACCOUNT_ID\}\.r2\.cloudflarestorage\.com"/);
  const caps = [...body.matchAll(/"\$(?:b|bytes)" -gt (\d+)/g)].map((x) => Number(x[1])); assert.ok(caps.length >= 3 && caps.every((n) => n <= 256 * 1024 * 1024));
});
test('verify step: accepts the fixed single file; rejects extra file / size / sha / symlink', () => {
  const c = setup(); assert.equal(exec(verifyRun, { EXP_BYTES: String(BODY.length), EXP_SHA: SHA }, c).status, 0);
  assert.notEqual(exec(verifyRun, { EXP_BYTES: String(BODY.length + 1), EXP_SHA: SHA }, c).status, 0);
  assert.notEqual(exec(verifyRun, { EXP_BYTES: String(BODY.length), EXP_SHA: 'f'.repeat(64) }, c).status, 0);
  assert.notEqual(exec(verifyRun, { EXP_BYTES: 'x;rm', EXP_SHA: SHA }, c).status, 0);
  fs.writeFileSync(path.join(c.rt, 'in', 'extra.sh'), 'x'); assert.notEqual(exec(verifyRun, { EXP_BYTES: String(BODY.length), EXP_SHA: SHA }, c).status, 0);
  const c2 = setup(); fs.rmSync(path.join(c2.rt, 'in', 'fukushima-27103-pilot.tar.gz')); fs.symlinkSync('/etc/hostname', path.join(c2.rt, 'in', 'fukushima-27103-pilot.tar.gz'));
  assert.notEqual(exec(verifyRun, { EXP_BYTES: '10', EXP_SHA: SHA }, c2).status, 0);
});
test('build validate step: size cap enforced', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'r2fkb-')), out = path.join(d, 'pilot-out'); fs.mkdirSync(out);
  fs.writeFileSync(path.join(out, 'fukushima-27103-pilot.tar.gz'), BODY); fs.writeFileSync(path.join(out, 'fukushima-27103-pilot.tar.gz.sha256'), SHA + '  x\n');
  const go = () => { const o = path.join(d, 'gh'); fs.writeFileSync(o, ''); return cp.spawnSync('bash', ['-c', metaRun], { env: { PATH: '/usr/bin:/bin', RUNNER_TEMP: d, GITHUB_OUTPUT: o }, encoding: 'utf8' }); };
  assert.equal(go().status, 0); fs.writeFileSync(path.join(out, 'fukushima-27103-pilot.tar.gz.sha256'), 'f'.repeat(64) + '  x\n'); assert.notEqual(go().status, 0);
});
test('dry-run (default): preconditions only, aws never called', () => {
  const c = setup(), r = exec(upRun, { ...ok, MODE: 'dry-run' }, c); assert.equal(r.status, 0); assert.equal(r.calls.length, 0); assert.match(r.out, /DRY-RUN/); noLeak(r);
  const r2 = exec(upRun, { ...ok, MODE: '' }, c); assert.equal(r2.calls.length, 0); // 未指定も dry-run 扱い
});
test('upload success: one PUT then one GET, unique private key, no leak', () => {
  const c = setup(), r = exec(upRun, ok, c); assert.equal(r.status, 0); assert.equal(r.calls.length, 2);
  assert.match(r.calls[0], new RegExp('^s3api put-object --bucket livecity-osaka --key _pilot/osaka-fukushima-27103/123456-2-' + SHA.slice(0, 12) + '\\.tar\\.gz .*--if-none-match \\* --endpoint-url https://a{32}\\.r2\\.cloudflarestorage\\.com '));
  assert.match(r.calls[1], /^s3api get-object --bucket livecity-osaka --key _pilot\//); assert.match(r.out, /read-back bytes match/); noLeak(r);
});
test('missing secrets / invalid format: no aws call, names only', () => {
  const c = setup(), r = exec(upRun, { ...ok, R2_BUCKET: '', R2_SECRET_ACCESS_KEY: '' }, c); assert.equal(r.status, 1); assert.match(r.out, /R2_BUCKET R2_SECRET_ACCESS_KEY/); assert.equal(r.calls.length, 0);
  for (const e of [{ R2_ACCOUNT_ID: 'xyz' }, { R2_BUCKET: 'other' }, { R2_SECRET_ACCESS_KEY: 'a b' }, { GITHUB_RUN_ID: '../x' }]) { const x = exec(upRun, { ...ok, ...e }, c); assert.equal(x.status, 1); assert.equal(x.calls.length, 0); noLeak(x); }
});
test('file changed after verification: refused before any aws call', () => {
  const c = setup(), r = exec(upRun, { ...ok, EXP_SHA: 'e'.repeat(64) }, c); assert.equal(r.status, 1); assert.equal(r.calls.length, 0);
});
test('PUT failure: no GET, no retry; GET failure; byte mismatch', () => {
  let c = setup(), r = exec(upRun, { ...ok, STUB_PUT: '255' }, c); assert.equal(r.status, 1); assert.equal(r.calls.length, 1); assert.match(r.out, /put-object did not succeed/); noLeak(r);
  c = setup(); r = exec(upRun, { ...ok, STUB_GET: '255' }, c); assert.equal(r.status, 1); assert.equal(r.calls.length, 2); assert.match(r.out, /get-object did not succeed/); noLeak(r);
  c = setup(); r = exec(upRun, { ...ok, STUB_TAMPER: '1' }, c); assert.equal(r.status, 1); assert.equal(r.calls.length, 2); assert.match(r.out, /bytes differ/); noLeak(r);
});
