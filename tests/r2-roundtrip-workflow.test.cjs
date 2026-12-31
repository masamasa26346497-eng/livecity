// Offline test of docs/ops/livecity-r2-roundtrip.yml.txt: dummy credentials + stub `aws`, no network.
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
const src = fs.readFileSync(path.join(__dirname, '..', 'docs/ops/livecity-r2-roundtrip.yml.txt'), 'utf8');
const run = src.split('        run: |\n')[1].split('\n').map(l => l.replace(/^ {10}/, '')).join('\n');
const SECRET = 'DUMMYSECRETVALUE123', KEY = 'DUMMYKEYID456', ACC = 'a'.repeat(32);
// stub: logs args; leaks secrets to stderr/stdout on purpose; modes via STUB_PUT/STUB_GET/STUB_BODY
const stub = d => `#!/bin/bash
echo "$@" >> "${d}/calls"
echo "LEAK $AWS_SECRET_ACCESS_KEY RAWERR" >&2
echo "LEAK $AWS_SECRET_ACCESS_KEY {\\"ETag\\":1}"
case "$2" in
  put-object) exit \${STUB_PUT:-0};;
  get-object) [ "\${STUB_GET:-0}" != 0 ] && exit \${STUB_GET}; printf '%s' "\${STUB_BODY-livecity r2 roundtrip check v1
}" > "\${@: -1}"; exit 0;;
esac
exit 9
`;
function exec(env) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'r2rt-'));
  fs.writeFileSync(path.join(d, 'aws'), stub(d), { mode: 0o755 });
  const r = cp.spawnSync('bash', ['-c', run], { env: { PATH: d + ':/usr/bin:/bin', GITHUB_RUN_ID: '123456', GITHUB_RUN_ATTEMPT: '2', ...env }, encoding: 'utf8' });
  const calls = fs.existsSync(d + '/calls') ? fs.readFileSync(d + '/calls', 'utf8').trim().split('\n') : [];
  return { ...r, out: (r.stdout + r.stderr).split('\n').filter(l => !l.startsWith('::add-mask::')).join('\n'), calls };
}
const ok = { R2_ACCOUNT_ID: ACC, R2_BUCKET: 'livecity-osaka', R2_ACCESS_KEY_ID: KEY, R2_SECRET_ACCESS_KEY: SECRET };
const noLeak = r => { assert.doesNotMatch(r.out, new RegExp(SECRET)); assert.doesNotMatch(r.out, /LEAK|RAWERR|ETag/); };
test('static safety', () => {
  const body = src.split('\n').filter(l => !l.startsWith('#')).join('\n');
  assert.match(src, /^on:\n  workflow_dispatch:\n/m); assert.match(src, /^permissions: \{\}/m);
  assert.doesNotMatch(body, /^\s*uses:|inputs:|checkout|pull_request/m);
  assert.match(src, /github\.repository == 'masamasa26346497-eng\/livecity' && github\.ref == 'refs\/heads\/main'/);
  assert.equal((src.match(/secrets\./g) || []).length, 4);
  assert.doesNotMatch(body, /delete-object|list-objects|\bs3 (rm|ls|sync|cp)\b|--debug|set -x/);
  assert.equal((body.match(/s3api put-object/g) || []).length, 1);
  assert.equal((body.match(/s3api get-object/g) || []).length, 1);
  assert.match(body, /--if-none-match '\*'/);
});
test('success: one PUT then one GET, unique key, no leak', () => {
  const r = exec(ok); assert.equal(r.status, 0); assert.equal(r.calls.length, 2);
  assert.match(r.calls[0], /^s3api put-object --bucket livecity-osaka --key _checks\/roundtrip-123456-2\.txt .*--if-none-match \* --endpoint-url https:\/\/a{32}\.r2\.cloudflarestorage\.com /);
  assert.match(r.calls[1], /^s3api get-object --bucket livecity-osaka --key _checks\/roundtrip-123456-2\.txt /);
  assert.match(r.out, /read-back bytes match/); noLeak(r);
});
test('missing secrets: names only, no aws call', () => {
  const r = exec({ ...ok, R2_BUCKET: '', R2_SECRET_ACCESS_KEY: '' });
  assert.equal(r.status, 1); assert.match(r.out, /R2_BUCKET R2_SECRET_ACCESS_KEY/); assert.equal(r.calls.length, 0);
});
test('invalid account / bucket / whitespace credential / run id rejected before aws', () => {
  for (const e of [{ R2_ACCOUNT_ID: 'xyz' }, { R2_BUCKET: 'other' }, { R2_SECRET_ACCESS_KEY: 'a b' }, { GITHUB_RUN_ID: '../x' }]) {
    const r = exec({ ...ok, ...e }); assert.equal(r.status, 1); assert.equal(r.calls.length, 0); noLeak(r);
  }
});
test('PUT failure: exit 1, no GET, no retry, no leak', () => {
  const r = exec({ ...ok, STUB_PUT: '255' }); assert.equal(r.status, 1); assert.equal(r.calls.length, 1);
  assert.match(r.out, /put-object did not succeed/); noLeak(r);
});
test('GET failure: exit 1, single GET, no leak', () => {
  const r = exec({ ...ok, STUB_GET: '255' }); assert.equal(r.status, 1); assert.equal(r.calls.length, 2);
  assert.match(r.out, /get-object did not succeed/); noLeak(r);
});
test('byte mismatch: exit 1, no leak', () => {
  const r = exec({ ...ok, STUB_BODY: 'tampered' }); assert.equal(r.status, 1); assert.equal(r.calls.length, 2);
  assert.match(r.out, /bytes differ/); noLeak(r);
});
