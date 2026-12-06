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
test('main: 実コマンド経路(run-local-compare→build-supplement-layer)を --eval-bbox のみで summary.json まで完走（合成fixture。実データではない）', async () => {
  const fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'rlc-'));
  const meshes = ['51357329', '51357339', '51357420', '51357430'];
  // 既存: 評価域の外れに1棟（world座標 znorth-neg-v1）。候補の近傍は空き地。
  const jsonl = path.join(d, 'e.jsonl');
  fs.writeFileSync(jsonl, JSON.stringify({ id: 'bldg_far', fp: [[-2700, -400], [-2690, -400], [-2690, -390], [-2700, -390]], z0: 0, dz: 9, h: 9, heightSource: 'measuredHeight', sourceMesh: meshes[0], coordinateConvention: 'znorth-neg-v1' }) + '\n');
  fs.writeFileSync(path.join(d, 'e.report.json'), JSON.stringify({ stats: { files: 4, converted: 1, duplicateIds: 0, skipped: {} } }));
  const c = [135.4950, 34.6065], s = 0.0001;
  fs.writeFileSync(path.join(d, 'c.geojson'), JSON.stringify({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: { id: 'ov1' }, geometry: { type: 'Polygon', coordinates: [[[c[0], c[1]], [c[0] + s, c[1]], [c[0] + s, c[1] + s], [c[0], c[1] + s], [c[0], c[1]]]] } }] }));
  const out = path.join(d, 'out');
  const sum = await main(['--eval-bbox', BB, '--offline', '--jsonl', jsonl, '--candidates', path.join(d, 'c.geojson'), '--candidates-source-version', '2026-10-21.0', '--out-dir', out, '--work-dir', path.join(d, 'w')]);
  assert.equal(sum.measured, true);
  assert.deepEqual(sum.requiredMeshes, meshes);
  assert.equal(sum.publishable, false);                       // 権利未確認は解除されない
  assert.ok(fs.existsSync(path.join(out, 'summary.json')));
  assert.equal(sum.counts.hold + sum.counts.newBuildings + sum.counts.matchedExisting, 1);
  assert.ok(!sum.byStatus.candidate);                         // license保留のまま 'candidate' にならない
});
test('main: offline without local jsonl fails closed; mesh mismatch rejected; missing bbox', async () => {
  await assert.rejects(main(['--eval-bbox', BB, '--offline']), (e) => e.code === 'offline-needs-local');
  await assert.rejects(main(['--eval-bbox', BB, '--meshes', '51357329', '--offline']), (e) => e.code === 'mesh-mismatch');
  await assert.rejects(main([]), (e) => e.code === 'missing-arg');
  await assert.rejects(main(['--eval-bbox', BB, '--jsonl', 'a.jsonl', '--out-dir', 'public/x']), (e) => e.code === 'out-dir-tracked');
});
test('runRecheck: 暫定候補なし=not-needed、GML無し=not-run（0件ではなく未実施）', async () => {
  const { runRecheck } = await import('../tools/supplement/run-local-compare.mjs');
  assert.equal((await runRecheck({ captured: { result: { records: [] } }, gmlDir: null, outDir: '.' })).status, 'not-needed');
  const r = await runRecheck({ captured: { result: { records: [{ status: 'candidate-hold-license', sourceId: 'a', _cand: { polys: [] } }] } }, gmlDir: null, outDir: '.' });
  assert.equal(r.status, 'not-run'); assert.equal(r.provisional, 1);
});
