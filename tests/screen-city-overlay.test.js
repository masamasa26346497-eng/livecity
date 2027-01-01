// Issue #77: 24区候補の道路重複・既存重複の最終検査(合成fixture。実データではない)。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { screenCityOverlay, geometryProblem, PolyIndex, screenBuildings, summarize, meshOfTranFile } from '../tools/supplement/screen-city-overlay.mjs';
import { meshRectWorld } from '../tools/lib/plateau2025-jsonl-extract.js';

const sq = (x, z, s) => [[x, z], [x + s, z], [x + s, z + s], [x, z + s]];
const mk = (id, fp) => ({ id, sourceId: id, fp });

test('不正形状(頂点不足・面積過小・自己交差)を検出', () => {
  assert.equal(geometryProblem([[0, 0], [1, 1]], 2), 'too-few-vertices');
  assert.equal(geometryProblem(sq(0, 0, 1), 2), 'area-too-small');
  assert.equal(geometryProblem([[0, 0], [10, 10], [10, 0], [0, 8], [5, -3]], 2), 'self-intersection');
  assert.equal(geometryProblem(sq(0, 0, 10), 2), null);
});

test('理由を分離して保留し、通過分だけ残す', () => {
  const roads = new PolyIndex(), existing = new PolyIndex();
  roads.add(sq(100, 0, 20)); existing.add(sq(200, 0, 20));
  const rect = { minX: -1000, maxX: 1000, minZ: -1000, maxZ: 1000 };
  const items = [mk('ok', sq(0, 0, 10)), mk('road', sq(105, 5, 8)), mk('ex', sq(202, 2, 10)), mk('bad', [[0, 0], [10, 10], [10, 0], [0, 8], [5, -3]]),
    mk('a', sq(300, 0, 10)), mk('b', sq(302, 0, 10)), mk('far', sq(5000, 5000, 10))];
  const res = screenBuildings(items, { roads, existing, roadMeshRects: [rect] });
  const s = summarize(items, res);
  assert.equal(s.passed, 1); // ok のみ
  assert.equal(s.heldByPrimaryReason['centroid-in-road'], 1);
  assert.equal(s.heldByPrimaryReason['existing-overlap'], 1);
  assert.equal(s.heldByPrimaryReason['invalid-geometry'], 1);
  assert.equal(s.heldByPrimaryReason['candidate-duplicate'], 2);
  assert.equal(s.heldByPrimaryReason['road-mesh-unconfirmed'], 1);
  assert.ok(!res.has(0));
});

test('tranメッシュ無しは全件 road-mesh-unconfirmed(0件扱いにしない)', () => {
  const items = [mk('x', sq(0, 0, 10))];
  const res = screenBuildings(items, { roads: new PolyIndex(), existing: new PolyIndex(), roadMeshRects: null });
  assert.ok(res.get(0).has('road-mesh-unconfirmed'));
  assert.equal(meshOfTranFile('/a/51357329_tran_6697_op.gml'), '51357329');
});

test('CLI本体: 契約維持・publishable=false・上書き禁止・単一JSON出力', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scr-'));
  const dir = path.join(tmp, 'ov'), tran = path.join(tmp, 'tran'), out = path.join(tmp, 'out');
  fs.mkdirSync(dir); fs.mkdirSync(tran);
  const rect = meshRectWorld('51357329'), cx = (rect.minX + rect.maxX) / 2, cz = (rect.minZ + rect.maxZ) / 2;
  const bs = [mk('p1', sq(cx, cz, 10)), mk('p2', sq(cx + 50, cz, 10)), mk('dupex', sq(cx, cz + 50, 10))];
  fs.writeFileSync(path.join(dir, 'tile_0_0.json'), JSON.stringify({ tx: 0, tz: 0, tileSize: 200, layer: 'supplement', count: 3, buildings: bs }));
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ schema: 'livecity-supplement-layer-v1', coordinateConvention: 'znorth-neg-v1', tileSize: 200, layer: 'supplement', publishable: false, counts: { buildings: 3, tiles: 1 }, tiles: [{ tx: 0, tz: 0, file: 'tile_0_0.json', count: 3 }] }));
  fs.writeFileSync(path.join(tran, '51357329_tran_6697_op.gml'), '<core></core>');
  const jl = path.join(tmp, 'all.jsonl'); fs.writeFileSync(jl, JSON.stringify({ id: 'E1', fp: sq(cx, cz + 50, 10) }) + '\n');
  const proj = { centerLat: 34.604208, centerLon: 135.52502, metersPerDegree: 111320 };
  const r = await screenCityOverlay({ dir, tranDir: tran, existing: jl, out, exportJson: path.join(tmp, 'e.json'), cwd: '/', projection: proj });
  assert.equal(r.passed, 2); assert.equal(r.held, 1); assert.equal(r.heldByPrimaryReason['existing-overlap'], 1);
  assert.equal(r.publishable, false); assert.ok(r.verifyPassed.ok);
  const ex = JSON.parse(fs.readFileSync(path.join(tmp, 'e.json'), 'utf8'));
  assert.equal(ex.manifest.publishable, false); assert.equal(ex.manifest.counts.buildings, 2);
  await assert.rejects(screenCityOverlay({ dir, tranDir: tran, existing: jl, out, cwd: '/', projection: proj }), /上書き禁止/);
  fs.rmSync(tmp, { recursive: true });
});
