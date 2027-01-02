const test = require('node:test'); const assert = require('node:assert');
const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os');
const ROOT = path.join(__dirname, '..');
const walk = (d) => { const o = []; (function w(x) { for (const e of fs.readdirSync(x, { withFileTypes: true })) { const p = path.join(x, e.name); e.isDirectory() ? w(p) : o.push(p); } })(d); return o; };
test('238A: 実データから写真索引3ファイルだけをコピーし、guard を通る', async () => {
  const { copyPhotoIndex, copyFacilities, findForbidden } = await import('../tools/cloud/facilities-pack.mjs');
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'ph-'));
  const r = copyPhotoIndex(path.join(ROOT, 'public'), out);
  assert.strictEqual(r.files, 3); assert.ok(r.records > 0 && r.bytes > 0);
  const d = path.join(out, 'map-data/osaka-city/derived');
  assert.deepStrictEqual(fs.readdirSync(d).sort(), ['building-photo-index.json', 'photo-dates.json', 'photo-review.json']);
  copyFacilities(path.join(ROOT, 'public'), out);
  assert.deepStrictEqual(findForbidden(walk(out), out), []);
  const bad = [path.join(d, 'google-places-pilot-mapping.json'), path.join(d, 'x.local.json'), path.join(out, 'map-data/osaka-city/other/a.json')];
  assert.deepStrictEqual(findForbidden(bad, out), bad);
});
test('238A: 欠損・不正構造・不正JSONは fail-closed', async () => {
  const { copyPhotoIndex } = await import('../tools/cloud/facilities-pack.mjs');
  const mk = (mut) => {
    const pub = fs.mkdtempSync(path.join(os.tmpdir(), 'pub-')); const d = path.join(pub, 'map-data/osaka-city/derived'); fs.mkdirSync(d, { recursive: true });
    const good = { 'building-photo-index.json': { records: [{}], byCanonicalId: {}, policy: {}, sources: [] }, 'photo-dates.json': { dates: {} }, 'photo-review.json': { holds: [], adds: [] } };
    mut(good); for (const k in good) if (good[k] !== null) fs.writeFileSync(path.join(d, k), typeof good[k] === 'string' ? good[k] : JSON.stringify(good[k]));
    return [pub, fs.mkdtempSync(path.join(os.tmpdir(), 'o-'))];
  };
  assert.strictEqual(copyPhotoIndex(...mk(() => {})).files, 3);
  assert.throws(() => copyPhotoIndex(...mk((g) => { g['photo-dates.json'] = null; })), /ありません/);
  assert.throws(() => copyPhotoIndex(...mk((g) => { g['photo-review.json'] = { holds: 1 }; })), /構造/);
  assert.throws(() => copyPhotoIndex(...mk((g) => { g['building-photo-index.json'].records = []; })), /構造/);
  assert.throws(() => copyPhotoIndex(...mk((g) => { g['photo-dates.json'] = '{bad'; })), /JSON/);
});
test('238A: loadPhotoIndex は 404 を 20 秒間は再取得せず、時間後に復旧する(HTML から実コードを抽出)', async () => {
  const h = fs.readFileSync(path.join(ROOT, 'public/mission37g-osaka-24ward-mvp.html'), 'utf8');
  const a = h.indexOf('  let photoIdxPromise = null;'); const b = h.indexOf('  const safeUrl', a);
  const src = h.slice(a, b);
  let calls = 0, ok = false, now = 1000;
  const fetch = (u) => { if (/building-photo-index/.test(u)) calls++; return Promise.resolve(/building-photo-index/.test(u) && !ok ? { ok: false, status: 404 } : { ok: true, json: async () => (/dates/.test(u) ? { dates: { a: 1 } } : /review/.test(u) ? { holds: [{ x: 1 }], adds: [] } : { records: [] }) }); };
  const fn = new Function('fetch', 'Date', 'PHOTO_DATES_URL', 'PHOTO_REVIEW_URL', 'PHOTO_INDEX_URL', src + '; return loadPhotoIndex;');
  const load = fn(fetch, { now: () => now }, 'photo-dates.json', 'photo-review.json', 'building-photo-index.json');
  for (let i = 0; i < 5; i++) await assert.rejects(load(), /404/);
  assert.strictEqual(calls, 1);
  now += 21000; ok = true;
  const idx = await load();
  assert.strictEqual(calls, 2); assert.deepStrictEqual(idx.__holds, [{ x: 1 }]); assert.deepStrictEqual(idx.__dates, { a: 1 });
  assert.strictEqual(await load(), idx); assert.strictEqual(calls, 2);
});
test('238A: build は copyPhotoIndex を呼び map-data 全体は除外のまま', () => {
  const b = fs.readFileSync(path.join(ROOT, 'tools/cloud/build-cloud-preview.mjs'), 'utf8');
  assert.ok(b.includes('copyPhotoIndex(path.join(ROOT'));
  assert.ok(/EXCLUDE_TOP = new Set\(\['map-data'/.test(b));
});
