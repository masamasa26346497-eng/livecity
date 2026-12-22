import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectLatLon, gmlFootprintLatLon, overlapPts } from '../tools/supplement/compare-gml-footprint-vs-layers.mjs';

const P = { centerLat: 34.604208, centerLon: 135.52502, metersPerDegree: 111320 };
test('projectLatLon: origin -> 0,0 / north is -z / east is +x (znorth-neg-v1)', () => {
  assert.deepEqual(projectLatLon(P.centerLat, P.centerLon, P).map((v) => Math.abs(v) < 1e-9), [true, true]);
  const n = projectLatLon(P.centerLat + 0.001, P.centerLon, P); assert.ok(n[1] < 0);
  const e = projectLatLon(P.centerLat, P.centerLon + 0.001, P); assert.ok(e[0] > 0);
});
test('gmlFootprintLatLon: lod0FootPrint のリングを lat,lon で取り出す(fixture)', () => {
  const xml = '<bldg:Building gml:id="bldg_x"><bldg:lod0FootPrint><gml:posList>34.6 135.5 0 34.6 135.501 0 34.601 135.501 0 34.6 135.5 0</gml:posList></bldg:lod0FootPrint></bldg:Building>';
  const r = gmlFootprintLatLon(xml, 'bldg_x'); assert.equal(r.length, 4); assert.equal(r[0][0], 34.6);
  assert.equal(gmlFootprintLatLon(xml, 'nope'), null);
});
test('overlapPts: 10x10 の建物が x>5 の道路面に半分重なる', () => {
  const fp = [[0, 0], [10, 0], [10, 10], [0, 10]];
  const road = [{ p: [[5, -5], [20, -5], [20, 20], [5, 20]] }];
  const o = overlapPts(fp, road, 1); assert.ok(o.hit > 0.3 * o.tot && o.hit < 0.7 * o.tot);
});
import fs from 'node:fs';
test('描画頂点との対応は ID 直接(最寄り重心推測を成功扱いに使わない)・未照合に理由を付ける(静的配線 fixture)', () => {
  const t = fs.readFileSync('tools/supplement/compare-gml-footprint-vs-layers.mjs', 'utf8');
  const v = fs.readFileSync('tools/supplement/verify-rendered-vs-attrs.mjs', 'utf8');
  assert.match(v, /rows\.push\(\{ id,/);
  assert.match(v, /no-glb-vertices-for-feature/);
  assert.match(v, /no-attrs-row/);
  assert.doesNotMatch(t, /bd < 15 && wantIds/);
  assert.match(t, /centroid-far/);
  assert.match(t, /missingRenderedReasons/);
  assert.match(t, /idCorrespondence/);
});
test('標本は描画対象(tileset ids)のみから抽出し、未描画の重なりは N03 区内外で分類する(静的配線 fixture)', () => {
  const t = fs.readFileSync('tools/supplement/compare-gml-footprint-vs-layers.mjs', 'utf8');
  assert.match(t, /renderedIds\.has\(r\.id\)/);
  assert.match(t, /outsideWardN03/);
  assert.match(t, /insideWardUnexplained/);
  assert.match(t, /overlappingButNotRendered/);
});
