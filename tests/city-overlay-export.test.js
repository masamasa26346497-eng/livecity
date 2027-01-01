import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { exportCityOverlayJson } from '../tools/supplement/export-city-overlay-json.mjs';

const mkOverlay = (publishable) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-'));
  const b = { id: 'supp:t:1', sourceId: '1', fp: [[1, 1], [5, 1], [5, 5]] };
  fs.writeFileSync(path.join(d, 'tile_0_0.json'), JSON.stringify({ tx: 0, tz: 0, tileSize: 200, layer: 'supplement', count: 1, buildings: [b] }));
  fs.writeFileSync(path.join(d, 'manifest.json'), JSON.stringify({ schema: 'livecity-supplement-layer-v1', coordinateConvention: 'znorth-neg-v1', tileSize: 200, layer: 'supplement', counts: { buildings: 1, tiles: 1 }, tiles: [{ tx: 0, tz: 0, file: 'tile_0_0.json', count: 1 }], publishable }));
  return d;
};
test('export: 契約OK→単一JSON、publishable!=false は拒否、上書き禁止', () => {
  const d = mkOverlay(false), out = path.join(os.tmpdir(), 'exp-' + Date.now() + '.json');
  const r = exportCityOverlayJson({ dir: d, out, cwd: os.tmpdir() });
  assert.equal(r.buildings, 1);
  const j = JSON.parse(fs.readFileSync(out, 'utf8')); assert.equal(j.publishable, false); assert.ok(j.tiles['tile_0_0.json']);
  assert.throws(() => exportCityOverlayJson({ dir: d, out, cwd: os.tmpdir() }), /上書き/);
  assert.throws(() => exportCityOverlayJson({ dir: mkOverlay(true), out: out + '2', cwd: os.tmpdir() }), /契約検証/);
});
