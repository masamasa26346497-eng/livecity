const { test } = require('node:test'); const assert = require('node:assert'); const { execFileSync, spawnSync } = require('node:child_process'); const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os');
const S = path.join(__dirname, '../tools/cloud/pack-viewer-bundle.mjs');
test('251: bundle は本体HTML/JS/index を含み、実タイル/bin/補完を含まない', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'b251-'));
  execFileSync('node', [S, '--out', out], { encoding: 'utf8' });
  const m = JSON.parse(fs.readFileSync(path.join(out, 'BUNDLE-MANIFEST.json'), 'utf8'));
  const ps = m.files.map((f) => f.p);
  for (const n of ['index.html', 'mission37g-osaka-24ward-mvp.html', 'mission245-shared-city.js', 'osaka24-fast.js']) assert.ok(ps.includes(n), n);
  assert.strictEqual(m.bin.present, false); assert.ok(!ps.some((p) => /osaka24\.bin|Candidates|\.local\.json/.test(p)));
  assert.strictEqual(m.containsRealTiles, false);
});
test('251: --bin は SHA不一致・不正binを拒否', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'b251-')), f = path.join(out, 'x.bin'); fs.writeFileSync(f, Buffer.from('not a bin'));
  const r = spawnSync('node', [S, '--out', path.join(out, 'o'), '--bin', f, '--sha256', '0'.repeat(64)], { encoding: 'utf8' });
  assert.notStrictEqual(r.status, 0);
  const h = require('node:crypto').createHash('sha256').update('not a bin').digest('hex');
  const r2 = spawnSync('node', [S, '--out', path.join(out, 'o'), '--bin', f, '--sha256', h], { encoding: 'utf8' });
  assert.notStrictEqual(r2.status, 0); assert.match(r2.stderr, /検査不合格/);
});
