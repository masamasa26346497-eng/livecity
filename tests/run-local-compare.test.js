import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseArgs, checkOutDir, preflight, main } from '../tools/supplement/run-local-compare.mjs';

const lock = { package: { name: 'plateau-27100-osaka-shi-2025', metadataModified: 'x' }, license: { title: 'PLATEAU' }, entries: [
  { kind: 'bldg', mesh: '51357329', compressedBytes: 1048576, uncompressedBytes: 4194304 },
  { kind: 'bldg', mesh: '51357339', compressedBytes: 1048576, uncompressedBytes: 4194304 },
  { kind: 'tran', mesh: '51357329', compressedBytes: 1, uncompressedBytes: 1 } ] };
const BB = '135.4928,34.6047,135.4972,34.6083';

test('parseArgs: boolean flags', () => { const a = parseArgs(['--offline', '--eval-bbox', BB]); assert.equal(a.offline, true); assert.equal(a['eval-bbox'], BB); });
test('checkOutDir: tracked dirs rejected, temp ok', () => {
  assert.throws(() => checkOutDir('public/x', '/r'), (e) => e.code === 'out-dir-tracked');
  assert.throws(() => checkOutDir('data/x', '/r'), (e) => e.code === 'out-dir-tracked');
  assert.doesNotThrow(() => checkOutDir('temp/x', '/r'));
});
test('preflight: sums bldg only; missing mesh / size cap abort (no auto expansion)', () => {
  const p = preflight({ lock, meshes: ['51357329', '51357339'], maxMb: 100 });
  assert.equal(p.files, 2); assert.equal(p.inflatedMB, 8);
  assert.throws(() => preflight({ lock, meshes: ['51357329', '99999999'] }), (e) => e.code === 'mesh-not-in-lock');
  assert.throws(() => preflight({ lock, meshes: ['51357329', '51357339'], maxMb: 5 }), (e) => e.code === 'size-exceeds-cap');
});
test('main: offline without local jsonl fails closed; mesh mismatch rejected; missing bbox', async () => {
  await assert.rejects(main(['--eval-bbox', BB, '--offline']), (e) => e.code === 'offline-needs-local');
  await assert.rejects(main(['--eval-bbox', BB, '--meshes', '51357329', '--offline']), (e) => e.code === 'mesh-mismatch');
  await assert.rejects(main([]), (e) => e.code === 'missing-arg');
  await assert.rejects(main(['--eval-bbox', BB, '--jsonl', 'a.jsonl', '--out-dir', 'public/x']), (e) => e.code === 'out-dir-tracked');
});
