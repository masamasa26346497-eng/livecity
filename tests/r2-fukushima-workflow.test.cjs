// docs/ops/livecity-r2-fukushima.yml.txt のオフライン試験: ダミー資格情報 + stub `aws`、通信なし。
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process'), crypto = require('crypto');
const src = fs.readFileSync(path.join(__dirname, '..', 'docs/ops/livecity-r2-fukushima.yml.txt'), 'utf8');
const stepRun = (name) => { const i = src.indexOf('- name: ' + name); assert.ok(i >= 0, name); const rest = src.slice(i), j = rest.indexOf('        run: |\n'); return rest.slice(j + '        run: |\n'.length).split('\n      - ')[0].split('\n').map((l) => l.replace(/^ {10}/, '')).join('\n'); };
const upRun = stepRun('R2 private put + get'), metaRun = stepRun('validate output on host'), genRun = stepRun('isolated generation'), archRun = stepRun('git archive of the pinned');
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
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'r2fk-')), rt = path.join(d, 'rt'); fs.mkdirSync(path.join(rt, 'out'), { recursive: true });
  for (const [k, v] of Object.entries(files)) fs.writeFileSync(path.join(rt, 'out', k), v);
  fs.writeFileSync(path.join(d, 'aws'), stub(d), { mode: 0o755 }); return { d, rt };
}
function exec(script, env, ctx) {
  const r = cp.spawnSync('bash', ['-c', script], { env: { PATH: ctx.d + ':/usr/bin:/bin', GITHUB_RUN_ID: '123456', GITHUB_RUN_ATTEMPT: '2', RUNNER_TEMP: ctx.rt, ...env }, encoding: 'utf8' });
  const calls = fs.existsSync(ctx.d + '/calls') ? fs.readFileSync(ctx.d + '/calls', 'utf8').trim().split('\n') : [];
  return { ...r, out: (r.stdout + r.stderr).split('\n').filter((l) => !l.startsWith('::add-mask::')).join('\n'), calls };
}
const ok = { MODE: 'upload', EXP_SHA: SHA, R2_ACCOUNT_ID: ACC, R2_BUCKET: 'livecity-osaka', R2_ACCESS_KEY_ID: KEY, R2_SECRET_ACCESS_KEY: SECRET };
const noLeak = (r) => { assert.doesNotMatch(r.out, new RegExp(SECRET)); assert.doesNotMatch(r.out, /LEAK|RAWERR|ETag/); };
test('static safety (single job, isolated docker, no artifact/cache)', () => {
  const body = src.split('\n').filter((l) => !l.startsWith('#')).join('\n');
  assert.match(src, /^on:\n  workflow_dispatch:\n    inputs:\n      mode:/m); assert.doesNotMatch(body, /pull_request|schedule:|push:|workflow_run/);
  assert.match(src, /default: dry-run/); assert.match(src, /options: \[dry-run, upload\]/);
  assert.match(src, /^permissions: \{\}/m);
  assert.equal((src.match(/github\.repository == 'masamasa26346497-eng\/livecity' && github\.ref == 'refs\/heads\/main'/g) || []).length, 1);
  assert.equal((body.match(/^  [a-z]+:\n    runs-on/gm) || []).length, 1, '単一ジョブ(単一runner)');
  assert.doesNotMatch(body, /upload-artifact|download-artifact|actions\/cache|GITHUB_STEP_SUMMARY|retention-days/, 'artifact/cache/summary に実データを残さない');
  assert.equal((src.match(/secrets\./g) || []).length, 4, '既存4 Secrets のみ');
  // secrets は最後の専用 step の env だけ
  const steps = body.split(/\n      - /); const withSecrets = steps.filter((x) => /secrets\./.test(x)); assert.equal(withSecrets.length, 1); assert.match(withSecrets[0], /^name: R2 private put \+ get/); assert.equal(steps[steps.length - 1].trimEnd(), withSecrets[0].trimEnd());
  assert.match(body, /permissions:\n      contents: read/); assert.match(body, /persist-credentials: false/); assert.match(body, /ref: \$\{\{ env\.PINNED_SHA \}\}/);
  assert.match(src, /PINNED_SHA: [0-9a-f]{40}/);
  // ホストは repo コードを実行しない
  const host = steps.filter((x) => !/^name: (build generator image|isolated generation)/.test(x)).join('\n');
  assert.doesNotMatch(host, /\bnode |\bnpm |bash tools|python|\btar -x|\bunzip|\bgunzip|zcat/);
  // docker 隔離フラグ
  for (const f of ['--read-only', '--cap-drop ALL', 'no-new-privileges', '--pids-limit', '--memory ', '--user "$(id -u):$(id -g)"', ':/in:ro', ':/out:rw', '--name livecity-fk-gen']) assert.ok(genRun.includes(f), f);
  assert.doesNotMatch(genRun, /docker\.sock|--privileged|--network host|--env-file|GITHUB_|ACTIONS_|\.git\b|-v "?\$(GITHUB_WORKSPACE|HOME|PWD)|secrets|R2_/);
  assert.equal((genRun.match(/ -v /g) || []).length, 3, 'mount は in:ro / out:rw / 匿名work のみ'); assert.match(genRun, />\/dev\/null 2>&1/);
  assert.match(body, /169\.254\.169\.254/); assert.match(body, /168\.63\.129\.16 -p tcp -m multiport --dports 80,32526/); assert.doesNotMatch(body, /-d 168\.63\.129\.16 -j DROP/, 'DNS(53)は遮断しない'); assert.match(archRun, /git archive/);
  assert.doesNotMatch(body, /delete-object|list-objects|\bs3 (rm|ls|sync|cp)\b|--debug|set -x|--endpoint-url \$\{\{|inputs\.(url|endpoint)/);
  assert.equal((body.match(/s3api put-object/g) || []).length, 1); assert.equal((body.match(/s3api get-object/g) || []).length, 1);
  assert.match(body, /--if-none-match '\*'/); assert.match(body, /AWS_MAX_ATTEMPTS=1/);
  assert.match(body, /endpoint="https:\/\/\$\{R2_ACCOUNT_ID\}\.r2\.cloudflarestorage\.com"/);
  const caps = [...body.matchAll(/"\$(?:b|bytes)" -gt (\d+)/g)].map((x) => Number(x[1])); assert.ok(caps.length >= 2 && caps.every((n) => n <= 256 * 1024 * 1024));
});
test('generation step: docker exit codes map to fail-closed (stub docker)', () => {
  for (const [rc, re, ok] of [[0, /OK: isolated/, true], [3, /not reproducible/, false], [4, /previous measurement/, false], [1, /generation failed/, false], [137, /generation failed/, false]]) {
    const c = setup(); fs.writeFileSync(path.join(c.d, 'docker'), `#!/bin/bash\necho "$@" >> "${c.d}/dcalls"\necho "SECRETLOGLINE 35.0,135.0" \nexit ${rc}\n`, { mode: 0o755 }); fs.writeFileSync(path.join(c.d, 'timeout'), '#!/bin/bash\nshift 2; exec "$@"\n', { mode: 0o755 });
    const r = exec(genRun, { PINNED_SHA: 'a'.repeat(40), EXPECT_EXISTING: '1', EXPECT_OVERLAY: '1', EXPECT_GLB: '1', EXPECT_CHUNKS: '1' }, c);
    assert.equal(r.status === 0, ok, `rc=${rc}`); assert.match(r.out, re); assert.doesNotMatch(r.out, /SECRETLOGLINE/, '生成ログは出さない');
  }
});
test('archive step: archive only, host never extracts', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'r2fka-')), repo = path.join(d, 'repo'); fs.mkdirSync(repo); const sh = (c) => cp.execSync(c, { cwd: repo, encoding: 'utf8' });
  sh('git init -q . && echo hi > a.txt && git add . && git -c user.email=a@b -c user.name=n commit -qm x'); const head = sh('git rev-parse HEAD').trim();
  const r = cp.spawnSync('bash', ['-c', archRun], { cwd: repo, env: { PATH: process.env.PATH, PINNED_SHA: head, RUNNER_TEMP: d }, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(fs.readdirSync(path.join(d, 'src')), ['src.tar']); assert.ok(!fs.existsSync(path.join(d, 'src', '.git')));
  assert.notEqual(cp.spawnSync('bash', ['-c', archRun], { cwd: repo, env: { PATH: process.env.PATH, PINNED_SHA: 'b'.repeat(40), RUNNER_TEMP: d + 'x' }, encoding: 'utf8' }).status, 0, 'HEAD が固定SHAでなければ失敗');
});
test('host validate step: accepts 2 regular files; rejects extra / size / sha / symlink / hardlink', () => {
  const run = (c) => { const o = path.join(c.d, 'gh'); fs.writeFileSync(o, ''); return cp.spawnSync('bash', ['-c', metaRun], { env: { PATH: '/usr/bin:/bin', RUNNER_TEMP: c.rt, GITHUB_OUTPUT: o }, encoding: 'utf8' }); };
  let c = setup(); assert.equal(run(c).status, 0);
  fs.writeFileSync(path.join(c.rt, 'out', 'fukushima-27103-pilot.tar.gz.sha256'), 'f'.repeat(64) + '  x\n'); assert.notEqual(run(c).status, 0);
  c = setup(); fs.writeFileSync(path.join(c.rt, 'out', 'extra.sh'), 'x'); assert.notEqual(run(c).status, 0);
  c = setup(); fs.writeFileSync(path.join(c.rt, 'out', 'fukushima-27103-pilot.tar.gz'), Buffer.alloc(25165825)); assert.notEqual(run(c).status, 0);
  c = setup(); const f = path.join(c.rt, 'out', 'fukushima-27103-pilot.tar.gz'); fs.rmSync(f); fs.symlinkSync('/etc/hostname', f); assert.notEqual(run(c).status, 0);
  c = setup(); fs.linkSync(path.join(c.rt, 'out', 'fukushima-27103-pilot.tar.gz'), path.join(c.d, 'other')); assert.notEqual(run(c).status, 0, 'ハードリンク拒否');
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
