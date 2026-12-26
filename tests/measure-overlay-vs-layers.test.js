import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
test('measure-overlay-vs-layers: fixture で道路重なり率と(0,0)最小を集計し、ID/座標を出力しない', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ovl-')), ov = path.join(d, 'ov'), ly = path.join(d, 'ly');
  fs.mkdirSync(ov); fs.mkdirSync(ly);
  const sq = (x, z, s) => [[x, z], [x + s, z], [x + s, z + s], [x, z + s]];
  fs.writeFileSync(path.join(ov, 'tile_0_0.json'), JSON.stringify({ buildings: [{ id: 'supp:x:1', polys: [[sq(100, 100, 10)]] }] }));
  fs.writeFileSync(path.join(ly, 'roads.json'), JSON.stringify({ features: [{ kind: 'area', p: sq(0, 0, 20) }] }));
  fs.writeFileSync(path.join(ly, 'waterways.json'), JSON.stringify({ features: [] }));
  const out = path.join(d, 'o.json');
  const r = spawnSync('node', ['tools/supplement/measure-overlay-vs-layers.mjs', '--overlay-dir', ov, '--layers-dir', ly, '--out', out, '--scan', '8', '--step', '4'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const j = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(j.footprints, 1); assert.equal(j.roadSampleFracAtZero, 0); assert.ok(!/supp:x:1|100/.test(JSON.stringify(j.roadScan)));
});
