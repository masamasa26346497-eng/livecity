import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const sq = (x, z, s = 10) => [[x, z], [x + s, z], [x + s, z + s], [x, z + s]];
const mk = (dir, bs) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'tile_0_0.json'), JSON.stringify({ buildings: bs })); };
const run = (f, args) => JSON.parse(execFileSync('node', [path.resolve('tools/supplement', f), ...args], { encoding: 'utf8' }));
test('boundary dup: same id and overlap are counted, aggregate only', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'bd-'));
  mk(path.join(d, 'a'), [{ id: 'x', fp: sq(0, 0) }, { id: 'y', fp: sq(100, 100) }]);
  mk(path.join(d, 'b'), [{ id: 'x', fp: sq(2, 2) }, { id: 'z', fp: sq(500, 500) }]);
  const r = run('check-ward-boundary-dup.mjs', ['--a', path.join(d, 'a'), '--b', path.join(d, 'b')]);
  assert.equal(r.sameIdAcrossWards, 1); assert.equal(r.bboxOverlapGt50pct, 1); assert.equal(r.checkedB, 2);
  assert.ok(!JSON.stringify(r).includes('"fp"'));
});
test('building vs rail/park: park membership counted, shift not applied', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'br-'));
  mk(path.join(d, 'b'), [{ id: 'p', fp: sq(10, 10) }, { id: 'q', fp: sq(200, 200) }]);
  const lay = path.join(d, 'l'); fs.mkdirSync(lay);
  const bboxLocal = { minX: -50, maxX: 400, minZ: -50, maxZ: 400 };
  fs.writeFileSync(path.join(lay, 'railways.json'), JSON.stringify({ bboxLocal, features: [{ kind: 'line', p: [[300, 0], [300, 300]] }] }));
  fs.writeFileSync(path.join(lay, 'parks.json'), JSON.stringify({ features: [{ kind: 'area', p: sq(0, 0, 40) }] }));
  const r = run('check-building-vs-rail-park.mjs', ['--buildings', path.join(d, 'b'), '--layers', lay]);
  assert.equal(r.atZeroShift.inPark, 1); assert.equal(r.atZeroShift.rail3m, 0); assert.equal(r.coordinateShiftApplied, false);
});
