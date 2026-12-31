// Offline test of docs/ops/livecity-r2-check.yml.txt: dummy credentials + stub `aws`, no network.
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
const src = fs.readFileSync(path.join(__dirname, '..', 'docs/ops/livecity-r2-check.yml.txt'), 'utf8');
const run = src.split('        run: |\n')[1].split('\n').map(l => l.replace(/^ {10}/, '')).join('\n');
const SECRET = 'DUMMYSECRETVALUE123', KEY = 'DUMMYKEYID456', ACC = 'a'.repeat(32);
function exec(env, awsExit) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'r2t-'));
  fs.writeFileSync(path.join(d, 'aws'), `#!/bin/bash\necho "$@" >> "${d}/calls"\necho "LEAK $AWS_SECRET_ACCESS_KEY" >&2\nexit ${awsExit}\n`, { mode: 0o755 });
  const r = cp.spawnSync('bash', ['-c', run], { env: { PATH: d + ':/usr/bin:/bin', ...env }, encoding: 'utf8' });
  const calls = fs.existsSync(d + '/calls') ? fs.readFileSync(d + '/calls', 'utf8').trim().split('\n') : [];
  return { ...r, out: (r.stdout + r.stderr).split('\n').filter(l => !l.startsWith('::add-mask::')).join('\n'), calls };
}
const ok = { R2_ACCOUNT_ID: ACC, R2_BUCKET: 'livecity-osaka', R2_ACCESS_KEY_ID: KEY, R2_SECRET_ACCESS_KEY: SECRET };
test('static safety', () => {
  assert.match(src, /^on:\n  workflow_dispatch:\n/m); assert.match(src, /^permissions: \{\}/m);
  assert.doesNotMatch(src, /^\s*uses:/m); assert.doesNotMatch(src.split('\n').filter(l => !l.startsWith('#')).join('\n'), /inputs:|checkout|pull_request/);
  assert.match(src, /github\.ref == 'refs\/heads\/main'/);
  assert.equal((src.match(/secrets\./g) || []).length, 4);
});
test('missing secrets: names only, no aws call', () => {
  const r = exec({ ...ok, R2_BUCKET: '', R2_SECRET_ACCESS_KEY: '' }, 0);
  assert.equal(r.status, 1); assert.match(r.out, /R2_BUCKET R2_SECRET_ACCESS_KEY/); assert.equal(r.calls.length, 0);
});
test('bad account / bad bucket rejected before aws', () => {
  assert.equal(exec({ ...ok, R2_ACCOUNT_ID: 'xyz' }, 0).status, 1);
  const r = exec({ ...ok, R2_BUCKET: 'other' }, 0); assert.equal(r.status, 1); assert.equal(r.calls.length, 0);
});
test('failure path: exit 1, no secret leak', () => {
  const r = exec(ok, 255); assert.equal(r.status, 1); assert.equal(r.calls.length, 1);
  assert.doesNotMatch(r.out, new RegExp(SECRET)); assert.doesNotMatch(r.out, /LEAK/);
});
test('success path: single head-bucket to fixed endpoint', () => {
  const r = exec(ok, 0); assert.equal(r.status, 0); assert.equal(r.calls.length, 1);
  assert.match(r.calls[0], new RegExp(`^s3api head-bucket --bucket livecity-osaka --endpoint-url https://${ACC}\\.r2\\.cloudflarestorage\\.com `));
  assert.doesNotMatch(r.out, new RegExp(SECRET)); assert.match(r.out, /^OK/m);
});
