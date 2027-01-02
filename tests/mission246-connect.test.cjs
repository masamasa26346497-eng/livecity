'use strict';
// Mission 246: 実データ接続CLI(osaka24-connect)の検査ロジックと、区単位LOD代替の配線。実ブラウザは tools/cloud/e2e-shared-city.mjs。
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), path = require('node:path');
const R = path.resolve(__dirname, '..');
const load = async () => ({ c: await import('../tools/shared-city/osaka24-connect.mjs'), p: await import('../tools/shared-city/osaka24-fast-pack.mjs') });
const recs = (p, wards) => wards.map((w, i) => ({ x: 3000 + i * 50, z: 3000, w: 10, d: 8, h: 12, ang: 0.3, ward: w }));
test('verifyBin: 24区すべてに棟がある非合成binは合格、合成/欠区/原点違いは不合格', async () => {
  const { c, p } = await load(); const all = [...Array(24).keys()];
  assert.deepEqual(c.verifyBin(p.encode(recs(p, all), {})).problems, []);
  assert.ok(c.verifyBin(p.encode(recs(p, all), { synthetic: true })).problems.some((x) => /合成/.test(x)));
  assert.ok(c.verifyBin(p.encode(recs(p, all.slice(1)), {})).problems.some((x) => /棟が0の区/.test(x)));
  assert.ok(c.verifyBin(p.encode(recs(p, all), { origin: { centerLat: 35, centerLon: 135.5, metersPerDegree: 111320 } })).problems.some((x) => /原点/.test(x)));
  assert.ok(c.verifyBin(Buffer.from('xxxxxxxx')).problems.length);
});
test('verifySupp: 不正JSON/対応外schema は採用0', async () => {
  const { c } = await load(); const os = require('node:os'); const f = path.join(os.tmpdir(), 'supp246.json');
  fs.writeFileSync(f, '{"schema":"x"}'); assert.equal((await c.verifySupp(f)).ok, false);
  fs.writeFileSync(f, 'not json'); assert.equal((await c.verifySupp(f)).ok, false);
});
test('入力が無いとき合成で代用せず終了コード2で所在候補を出す', () => {
  const r = require('node:child_process').spawnSync(process.execPath, [path.join(R, 'tools/shared-city/osaka24-connect.mjs'), '--bin', path.join(require('node:os').tmpdir(), 'no246.bin')], { encoding: 'utf8' });
  assert.equal(r.status, 2); assert.match(r.stderr, /必須入力/);
});
test('区単位LOD代替の配線: suppressWards を本体→アダプタ→fast へ(atlas は従来の全体抑止)', () => {
  const h = fs.readFileSync(path.join(R, 'public/mission37g-osaka-24ward-mvp.html'), 'utf8'), a = fs.readFileSync(path.join(R, 'public/mission245-shared-city.js'), 'utf8'), f = fs.readFileSync(path.join(R, 'public/osaka24-fast.js'), 'utf8');
  assert.match(h, /suppressWards: \(\) =>[^\n]*tilesLoaded/); assert.match(a, /setHiddenWards\(ws\)/); assert.match(a, /o\.suppressWards && !f\.atlas/);
  assert.match(f, /hid\.has\(dv\.getUint8\(r \+ 11\)\)/); assert.match(f, /function setHiddenWards/); assert.match(f, /if \(kept === 0\) return null/);
});
