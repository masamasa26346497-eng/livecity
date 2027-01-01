// Issue #77: オフライン一括補完の入力準備(ZIP展開・候補索引・uvx代替)。小さな合成サンプルのみ(実データ・ネットワーク不要)。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { indexCandidates, queryIndex, extractMeshes, listZip, geomBbox } from '../tools/lib/city-offline.js';
import { parseArgs } from '../tools/supplement/run-city-offline.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cityoff-'));
const poly = (x, y, d = 0.0002) => ({ type: 'Polygon', coordinates: [[[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]]] });
const feat = (id, x, y) => JSON.stringify({ type: 'Feature', id, geometry: poly(x, y), properties: { id } });

test('候補索引: 不正行/形状なし/範囲外を分けて数え、bbox照会は重複排除して返す', async () => {
  const d = tmp(), f = path.join(d, 'c.geojsonseq');
  fs.writeFileSync(f, [feat('a', 135.50, 34.60), '\u001e' + feat('b', 135.5101, 34.6101), 'not json', JSON.stringify({ type: 'Feature', id: 'n', geometry: null }), feat('far', 140, 40),
    JSON.stringify({ type: 'Feature', id: 'span', geometry: { type: 'Polygon', coordinates: [[[135.5095, 34.60], [135.5115, 34.60], [135.5115, 34.6002], [135.5095, 34.6002], [135.5095, 34.60]]] } })].join('\n'));
  const st = await indexCandidates({ file: f, dir: path.join(d, 'idx'), region: [135.4, 34.5, 135.6, 34.7] });
  assert.equal(st.features, 3); assert.equal(st.invalid, 1); assert.equal(st.noGeometry, 1); assert.equal(st.outsideRegion, 1);
  const ids = queryIndex(path.join(d, 'idx'), [135.499, 34.599, 135.512, 34.602]).map((x) => x.id).sort();
  assert.deepEqual(ids, ['a', 'span']); // セルをまたぐ span は1件のみ
  assert.equal(queryIndex(path.join(d, 'idx'), [135.55, 34.65, 135.56, 34.66]).length, 0);
  assert.equal((await indexCandidates({ file: f, dir: path.join(d, 'idx'), region: [135.4, 34.5, 135.6, 34.7] })).resumed, true); // 再開
});

test('uvx代替: bbox指定でFeatureCollectionを書き、--helpに --release を出す', async () => {
  const d = tmp(), f = path.join(d, 'c.geojsonseq'); fs.writeFileSync(f, feat('a', 135.5, 34.6) + '\n' + feat('z', 135.7, 34.8));
  await indexCandidates({ file: f, dir: path.join(d, 'idx') });
  const shim = new URL('../tools/supplement/city-offline-uvx-shim.mjs', import.meta.url).pathname, env = { ...process.env, LC_CAND_INDEX: path.join(d, 'idx') };
  const h = spawnSync(process.execPath, [shim, 'overturemaps', 'download', '--help'], { env, encoding: 'utf8' });
  assert.match(h.stdout, /--release/);
  const o = path.join(d, 'o.geojson');
  const r = spawnSync(process.execPath, [shim, 'overturemaps', 'download', '--bbox=135.49,34.59,135.51,34.61', '-f', 'geojson', '--type=building', '--release', 'X', '-o', o], { env });
  assert.equal(r.status, 0); const j = JSON.parse(fs.readFileSync(o, 'utf8')); assert.equal(j.type, 'FeatureCollection'); assert.deepEqual(j.features.map((x) => x.id), ['a']);
});

test('ZIP展開: 必要メッシュのbldgだけ1回展開し、再開でスキップ。欠落/サイズ不一致は検出', (t) => {
  if (spawnSync('zip', ['-v']).error || spawnSync('unzip', ['-v']).error) return t.skip('zip/unzip なし');
  const d = tmp(), src = path.join(d, 'src', 'udx', 'bldg'); fs.mkdirSync(src, { recursive: true });
  fs.writeFileSync(path.join(src, '51357309_bldg_6697_op.gml'), 'AAAA'); fs.writeFileSync(path.join(src, '51357310_bldg_6697_op.gml'), 'BB');
  const z = path.join(d, 'c.zip'); assert.equal(spawnSync('zip', ['-qr', z, 'udx'], { cwd: path.join(d, 'src') }).status, 0);
  const mk = (mesh, n, sz) => ({ name: `udx/bldg/${mesh}_bldg_6697_op.gml`, kind: 'bldg', mesh, uncompressedBytes: sz });
  const lock = { entries: [mk('51357309', 0, 4), mk('51357310', 0, 99), mk('51357311', 0, 1)] };
  const r = extractMeshes({ zip: z, lock, meshes: ['51357309', '51357310', '51357311', '51357312'], cacheDir: path.join(d, 'cache') });
  assert.equal(r.extracted, 1); assert.deepEqual(r.sizeMismatch, ['51357310']); assert.deepEqual(r.missingInZip, ['51357311']); assert.equal(r.inLock, 3);
  assert.equal(fs.readFileSync(path.join(d, 'cache', '51357309_bldg_6697_op.gml'), 'utf8'), 'AAAA');
  assert.equal(extractMeshes({ zip: z, lock, meshes: ['51357309'], cacheDir: path.join(d, 'cache') }).skippedResume, 1);
  assert.ok(listZip(z).has('udx/bldg/51357309_bldg_6697_op.gml'));
});

test('geomBbox/引数解析/CLI配線', () => {
  assert.deepEqual(geomBbox(poly(1, 2, 1)), [1, 2, 2, 3]); assert.equal(geomBbox({ coordinates: [] }), null);
  assert.deepEqual(parseArgs(['--zip', 'a', '--prepare-only', '--out', 'o']), { zip: 'a', 'prepare-only': true, out: 'o' });
  const src = fs.readFileSync(new URL('../tools/supplement/run-city-offline.mjs', import.meta.url), 'utf8');
  for (const s of ['runWard', 'extractMeshes', 'indexCandidates', 'mergeCity', 'verifyCityOverlay', 'LC_CAND_INDEX', 'checkOverlayDir']) assert.ok(src.includes(s), s);
  assert.ok(/publishable: false/.test(src) && /adopted: 0/.test(src));
});
