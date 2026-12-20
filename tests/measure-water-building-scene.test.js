import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { nearestWaterEdge, inWater, selectSamples, classifyMismatch } from '../tools/supplement/measure-water-building-scene.mjs';

const sq = (x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1], [x0, z0]];
const feats = [{ kind: 'area', p: sq(0, 0, 100, 100), h: [sq(40, 40, 60, 60)] }];
test('水面内/穴/外の判定と最寄り縁', () => {
  assert.equal(inWater(feats, 10, 10), true);
  assert.equal(inWater(feats, 50, 50), false);
  assert.equal(inWater(feats, 200, 200), false);
  const e = nearestWaterEdge(feats, 130, 50, 150);
  assert.ok(Math.abs(e.d - 30) < 1e-9 && e.x === 100);
  assert.equal(nearestWaterEdge(feats, 400, 50, 150), null);
});
test('標本選定は水面内を優先し50m超は除く', () => {
  const at = [['in', [10, 0, 10, 10]], ['near', [10, 0, 120, 50]], ['far', [10, 0, 300, 50]]];
  const s = selectSamples(at, feats, 5, 5);
  assert.equal(s.inWaterTotal, 1); assert.equal(s.near50Total, 1);
  assert.deepEqual(s.samples.map((x) => x.kind), ['inWater', 'near50']);
});
test('本体HTMLは水面層のために変更されない(既存 waterways.json 経路を再利用)', () => {
  const h = fs.readFileSync('public/mission37g-osaka-24ward-mvp.html', 'utf8');
  assert.match(h, /makeAreaLayer\('waterways\.json'/);
  assert.doesNotMatch(h, /gsi-water-wa-supplement/);
});

test('ID不一致の原因分類', () => {
  const by = new Map([['a', [10, 0, 0, 0]], ['n', [30, 0, 8, 0]], ['f', [10, 0, 500, 0]]]);
  const s = { id: 'a', h: 10, x: 0, z: 0 };
  assert.equal(classifyMismatch(s, { kind: 'existing', pickedId: 'a' }, by), null);
  assert.equal(classifyMismatch(s, { kind: 'none' }, by).cause, 'pick-none');
  assert.equal(classifyMismatch(s, { kind: 'existing', pickedId: 'n', drill: ['n', 'a'] }, by).cause, 'roof-occlusion-by-taller-neighbor');
  assert.equal(classifyMismatch(s, { kind: 'existing', pickedId: 'n', drill: ['n'] }, by).cause, 'adjacent-building-picked(own-not-pickable)');
  assert.equal(classifyMismatch(s, { kind: 'existing', pickedId: 'f', drill: ['f'] }, by).cause, 'projection-or-other');
  assert.equal(classifyMismatch(s, { kind: 'other', drill: ['a'] }, by).cause, 'covered-by-non-building-layer');
});
