import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseArgs, checkOutDir, preflight, main, buildOvertureArgs, DEFAULT_MAX_MB } from '../tools/supplement/run-local-compare.mjs';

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
test('buildOvertureArgs: release passed; unsupported CLI / missing release abort', () => {
  const ok = buildOvertureArgs({ helpText: 'Options:\n  --release TEXT', release: '2026-10-21.0', bbox: [1, 2, 3, 4], out: 'o.geojson' });
  const i = ok.indexOf('--release'); assert.ok(i > 0); assert.equal(ok[i + 1], '2026-10-21.0'); assert.ok(ok.includes('--bbox=1,2,3,4'));
  assert.throws(() => buildOvertureArgs({ helpText: 'Options:\n  --bbox', release: '2026-10-21.0', bbox: [1, 2, 3, 4], out: 'o' }), (e) => e.code === 'overture-release-unsupported');
  assert.throws(() => buildOvertureArgs({ helpText: '--release', release: 'unspecified', bbox: [1, 2, 3, 4], out: 'o' }), (e) => e.code === 'overture-release-required');
  assert.throws(() => buildOvertureArgs({ helpText: '--release', release: 'x y', bbox: [1, 2, 3, 4], out: 'o' }), (e) => e.code === 'overture-release-invalid');
});
test('preflight: real Sumiyoshi 4-mesh inflated 244864939B fits default cap, not the old 100', () => {
  const MB = 1048576, per = Math.floor(244864939 / 4), rest = 244864939 - per * 3;
  const l = { entries: ['51357329', '51357339', '51357420', '51357430'].map((m, i) => ({ kind: 'bldg', mesh: m, compressedBytes: 1, uncompressedBytes: i === 3 ? rest : per })) };
  const ms = ['51357329', '51357339', '51357420', '51357430'];
  assert.equal(DEFAULT_MAX_MB, 256);
  assert.equal(preflight({ lock: l, meshes: ms, maxMb: DEFAULT_MAX_MB }).files, 4);
  assert.throws(() => preflight({ lock: l, meshes: ms, maxMb: 100 }), (e) => e.code === 'size-exceeds-cap');
  assert.ok(244864939 / MB < 256);
});
test('main: offline without local jsonl fails closed; mesh mismatch rejected; missing bbox', async () => {
  await assert.rejects(main(['--eval-bbox', BB, '--offline']), (e) => e.code === 'offline-needs-local');
  await assert.rejects(main(['--eval-bbox', BB, '--meshes', '51357329', '--offline']), (e) => e.code === 'mesh-mismatch');
  await assert.rejects(main([]), (e) => e.code === 'missing-arg');
  await assert.rejects(main(['--eval-bbox', BB, '--jsonl', 'a.jsonl', '--out-dir', 'public/x']), (e) => e.code === 'out-dir-tracked');
});
