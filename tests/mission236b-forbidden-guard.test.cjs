const test = require('node:test'); const assert = require('node:assert');
const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os');
test('236B: build の混入検査は施設 allowlist 配下を許可し、他の map-data は拒否する', async () => {
  const { copyFacilities, findForbidden } = await import('../tools/cloud/facilities-pack.mjs');
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'fac-'));
  copyFacilities(path.join(__dirname, '..', 'public'), out);
  const files = []; (function w(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); e.isDirectory() ? w(p) : files.push(p); } })(out);
  assert.ok(files.length === 27);
  assert.deepStrictEqual(findForbidden(files, out), []);
  const bad = [path.join(out, 'map-data/osaka-city/other/x.json'), path.join(out, 'map-data/osaka-city/facilities/a.local.json'), path.join(out, 'osaka_3d_buildings.html'), path.join(out, 'x.local.json')];
  assert.deepStrictEqual(findForbidden(bad, out), bad);
});
test('236B: build は findForbidden を使う', () => {
  const b = fs.readFileSync(path.join(__dirname, '..', 'tools/cloud/build-cloud-preview.mjs'), 'utf8');
  assert.ok(b.includes('findForbidden(files, OUT)'));
});
