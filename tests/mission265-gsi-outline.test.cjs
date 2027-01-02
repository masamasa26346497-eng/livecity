const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), crypto = require('crypto');
require('../public/mission265-gsi-outline.js'); const validateShard = globalThis.LC265.validateShard;
const dir = path.join(__dirname, '../public/gsi-bvmap');
test('manifest と実シャードの件数・SHA256・サイズが一致、高さなし・非公開', () => {
  const m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  assert.equal(m.height.class, 'none'); assert.equal(m.publishable, false); assert.equal(m.coordinateConvention, 'znorth-neg-v1');
  let sum = 0; const ids = new Set();
  for (const e of m.shards) { const t = fs.readFileSync(path.join(dir, e.file), 'utf8'); assert.equal(crypto.createHash('sha256').update(t).digest('hex'), e.sha256); assert.equal(Buffer.byteLength(t), e.bytes);
    const d = JSON.parse(t); assert.equal(validateShard(d, e), null); sum += d.b.length; for (const b of d.b) { assert.ok(!ids.has(b.id), 'dup ' + b.id); ids.add(b.id); assert.equal(b.h, undefined); } }
  assert.equal(sum, m.counts.buildings); assert.equal(m.shards.length, 24); assert.ok(m.shards.find((s) => s.ward === '27127').count > 0 && m.shards.find((s) => s.ward === '27128').count > 0);
});
test('不正シャードは拒否される', () => {
  const ok = { schema: 'livecity.gsi-bvmap-outline-shard/1', coordinateConvention: 'znorth-neg-v1', heightClass: 'none', b: [{ id: 'a', fp: [[0, 0], [1, 0], [1, 1]] }] };
  assert.equal(validateShard(ok, { count: 1 }), null);
  assert.ok(validateShard({ ...ok, heightClass: 'estimated' }));
  assert.ok(validateShard({ ...ok, coordinateConvention: 'x' }));
  assert.ok(validateShard(ok, { count: 2 }));
  assert.ok(validateShard({ ...ok, b: [{ id: 'a', fp: [[0, 0], [NaN, 0], [1, 1]] }] }));
});
test('本体HTMLは既定で自動ロードし gsi=0 で無効、公式建物を消さない', () => {
  const h = fs.readFileSync(path.join(__dirname, '../public/mission37g-osaka-24ward-mvp.html'), 'utf8');
  assert.match(h, /q\.get\('gsi'\) !== '0'/); assert.match(h, /mission265-gsi-outline\.js/);
  const j = fs.readFileSync(path.join(__dirname, '../public/mission265-gsi-outline.js'), 'utf8'); assert.ok(!/primitives\.remove\(.*allSets/.test(j));
});
