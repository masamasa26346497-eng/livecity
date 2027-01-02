'use strict';
const test = require('node:test'); const assert = require('node:assert');
const fs = require('fs'); const os = require('os'); const path = require('path');
const ROOT = path.join(__dirname, '..');

test('236A: copyFacilities は実データで 24/24 区を allowlist コピーし facilities.json は載せない', async () => {
  const { copyFacilities } = await import('../tools/cloud/facilities-pack.mjs');
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'fac-'));
  const r = copyFacilities(path.join(ROOT, 'public'), out);
  assert.strictEqual(r.wards, 24); assert.strictEqual(r.records, 40585);
  const d = path.join(out, 'map-data/osaka-city/facilities');
  assert.ok(fs.existsSync(path.join(d, 'wards/kita.json')));
  assert.ok(!fs.existsSync(path.join(d, 'facilities.json')));
  assert.ok(!fs.existsSync(path.join(out, 'map-data/osaka-sumiyoshi')));
  console.log('copied files=' + r.files + ' bytes=' + r.bytes);
});

test('236A: manifest 不整合・不正パスは fail-closed', async () => {
  const { copyFacilities } = await import('../tools/cloud/facilities-pack.mjs');
  const pub = fs.mkdtempSync(path.join(os.tmpdir(), 'pub-'));
  const fd = path.join(pub, 'map-data/osaka-city/facilities'); fs.mkdirSync(path.join(fd, 'wards'), { recursive: true });
  const mk = (m) => fs.writeFileSync(path.join(fd, 'ward-manifest.json'), JSON.stringify(m));
  const wards = Array.from({ length: 24 }, (_, i) => ({ wardId: 'w' + i, recordCount: 1, url: 'wards/w' + i + '.json' }));
  for (const w of wards) fs.writeFileSync(path.join(fd, w.url), JSON.stringify({ records: [{}] }));
  mk({ wardCount: 24, sourceRecordCount: 24, wards });
  assert.strictEqual(copyFacilities(pub, fs.mkdtempSync(path.join(os.tmpdir(), 'o-'))).records, 24);
  mk({ wardCount: 24, sourceRecordCount: 25, wards });
  assert.throws(() => copyFacilities(pub, fs.mkdtempSync(path.join(os.tmpdir(), 'o-'))), /総件数/);
  mk({ wardCount: 24, sourceRecordCount: 24, wards: wards.map((w, i) => i ? w : { ...w, url: 'wards/../../x.json' }) });
  assert.throws(() => copyFacilities(pub, fs.mkdtempSync(path.join(os.tmpdir(), 'o-'))), /不正/);
  fs.rmSync(path.join(fd, 'wards/w3.json'));
  mk({ wardCount: 24, sourceRecordCount: 24, wards });
  assert.throws(() => copyFacilities(pub, fs.mkdtempSync(path.join(os.tmpdir(), 'o-'))), /欠落/);
});

test('236A: 404 連打は抑止され、復旧後(クールダウン後)に再取得できる', async () => {
  const vm = require('vm'); const sb = { module: { exports: {} }, console, Promise };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'public/mission38f-facility-fastload.js'), 'utf8'), sb); const F = sb.module.exports;
  let t = 0, up = false, calls = 0;
  const fetchImpl = async (u) => { calls++; if (!up) return { ok: false, status: 404 };
    const body = /manifest/.test(u) ? { wards: [{ wardId: 'kita', url: 'wards/kita.json', recordCount: 1 }] } : { records: [{ sourceId: 'a' }] };
    return { ok: true, text: async () => JSON.stringify(body) }; };
  const L = F.createLoader({ fetchImpl, now: () => t, failCooldownMs: 20000 });
  for (let i = 0; i < 15; i++) { t += 100; await assert.rejects(L.loadWard('kita'), /HTTP 404/); }
  assert.strictEqual(calls, 1);
  await assert.rejects(L.loadWard('kita'), (e) => e.suppressed === true);
  assert.match(fs.readFileSync(path.join(ROOT, 'public/mission37g-osaka-24ward-mvp.html'), 'utf8'), /e && e\.suppressed/);
  up = true; t += 25000;
  assert.strictEqual((await L.loadWard('kita')).length, 1);
  assert.ok(L.getStats().suppressed >= 14);
});

test('236A: 診断ヒント — wardgroups/allMode.on で誤警告せず、真の異常は警告する', () => {
  const src = fs.readFileSync(path.join(ROOT, 'tools/lod2/lod2-diagnose.js'), 'utf8');
  assert.match(src, /selectValue !== 'all' && !am\.on && !\(\/\[\?&\]wardgroups=1\//);
  assert.match(src, /out\.wardgroups =/);
});
