import test from 'node:test';
import assert from 'node:assert/strict';
import { indexFaces, classifyOne, measureOutline, readRoadFaces } from '../tools/supplement/classify-road-overlap-cause.mjs';
const sq = (x, z, s) => [[x, z], [x + s, z], [x + s, z + s], [x, z + s]];
const face = (p, o = {}) => { const xs = p.map((q) => q[0]), zs = p.map((q) => q[1]); return { p, holes: [], h: 5, structure: 'ground', adminClass: 'unknown', bb: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)], ...o }; };
test('面の内部に深く入る輪郭は deep-inside、橋構造は elevated に分類', () => {
  const ix = indexFaces([face(sq(0, 0, 100))]);
  const c = classifyOne(sq(40, 40, 8), ix, 0.5, 5);
  assert.equal(c.cat, 'deep-inside-single-ground-face');
  const ix2 = indexFaces([face(sq(0, 0, 100), { structure: 'bridge' })]);
  assert.equal(classifyOne(sq(40, 40, 8), ix2, 0.5, 5).cat, 'on-elevated-or-bridge-face');
});
test('縁をまたぐ輪郭は感度ありで edge-straddling、閾値以下は分類対象外', () => {
  const ix = indexFaces([face(sq(0, 0, 100))]);
  assert.equal(classifyOne(sq(98, 40, 6), ix, 0.5, 5).cat, null);
  assert.equal(classifyOne(sq(95, 40, 8), ix, 0.5, 5).cat, 'edge-straddling-or-sensitive');
});
test('近傍より4m超高い面は構造区分unknownでも高架扱い。穴の中は道路面に数えない', () => {
  const ix = indexFaces([face(sq(0, 0, 100), { h: 20 })]);
  assert.equal(classifyOne(sq(40, 40, 8), ix, 0.5, 5).cat, 'on-elevated-or-bridge-face');
  const f = face(sq(0, 0, 100)); f.holes = [sq(30, 30, 40)];
  assert.equal(measureOutline(sq(45, 45, 8), indexFaces([f])).frac, 0);
});
test('readRoadFaces: トンネル除外・重複gml:id除外', () => {
  const gml = (id, sec) => `<tran:Road gml:id="${id}"><tran:function>1</tran:function><uro:sectionType>${sec}</uro:sectionType><tran:lod1MultiSurface><gml:Polygon><gml:exterior><gml:LinearRing><gml:posList srsDimension="3">34.70 135.47 3 34.70 135.4701 3 34.7001 135.4701 3 34.70 135.47 3</gml:posList></gml:LinearRing></gml:exterior></gml:Polygon></tran:lod1MultiSurface></tran:Road>`;
  const proj = { centerLat: 34.604208, centerLon: 135.52502, metersPerDegree: 111320 };
  const f = readRoadFaces(['a'], proj, () => gml('A', 1) + gml('A', 1) + gml('T', 6));
  assert.equal(f.length, 1); assert.equal(f[0].structure, 'ground'); assert.equal(f[0].h, 3);
});
