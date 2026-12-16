// Issue #77: 公式tran GML由来の道路面レイヤー生成(fixture。実データではない)。
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRoadFeatures, roadBuildingAlignment, pip } from '../tools/supplement/build-ward-road-layer.mjs';
import { roadText } from '../tools/supplement/ward24-acceptance.mjs';

const proj = { centerLat: 34.604208, centerLon: 135.52502, metersPerDegree: 111320 };
const ring = (lat, lon, dl, dn) => [[lat, lon], [lat, lon + dn], [lat + dl, lon + dn], [lat + dl, lon], [lat, lon]].map(([a, b]) => `${a} ${b} 0`).join(' ');
const road = (id, fn, r) => `<tran:Road gml:id="${id}"><tran:function>${fn}</tran:function><tran:lod1MultiSurface><gml:MultiSurface><gml:surfaceMember><gml:Polygon><gml:exterior><gml:LinearRing><gml:posList srsDimension="3">${r}</gml:posList></gml:LinearRing></gml:exterior></gml:Polygon></gml:surfaceMember></gml:MultiSurface></tran:lod1MultiSurface></tran:Road>`;
const box = { minX: -500, maxX: 500, minZ: -500, maxZ: 500 };

test('道路面を znorth-neg-v1 のまま area として出し、区外・重複・不正を数える', () => {
  const xml = '<core>' + road('r1', '1', ring(34.6042, 135.5250, 0.0002, 0.0003)) + road('r1', '1', ring(34.6042, 135.5250, 0.0002, 0.0003))
    + road('far', '1', ring(35.5, 136.5, 0.0002, 0.0003)) + road('zero', '1', ring(34.6042, 135.5250, 0, 0)) + '</core>';
  const { features, stats } = buildRoadFeatures(['x.gml'], proj, box, () => xml);
  assert.equal(features.length, 1);
  assert.equal(features[0].kind, 'area');
  assert.equal(features[0].id, 'tran:r1');
  assert.equal(stats.duplicateIds, 1);
  assert.ok(stats.rejected['zero-area'] >= 1 || stats.rejected['bbox-violation'] >= 1);
  for (const [x, z] of features[0].p) assert.ok(Math.abs(x) < 100 && Math.abs(z) < 100); // 原点付近(補正なし)
});

test('建物重心が道路面に入る率を計測(補正しない)', () => {
  const f = [{ id: 'a', kind: 'area', p: [[0, 0], [10, 0], [10, 10], [0, 10]] }];
  const r = roadBuildingAlignment(f, [[5, 5], [50, 50], [60, 60], [70, 70]]);
  assert.deepEqual([r.buildingPoints, r.insideRoad, r.insideRoadPct], [4, 1, 25]);
  assert.equal(pip(5, 5, f[0].p), true);
});

test('roadText: 河川ソース無しは河川未測定と明記し、未生成は未生成と出す', () => {
  assert.match(roadText(null), /未生成/);
  const t = roadText({ roads: { status: 'ok', features: 10 }, waterways: { status: 'source-missing' }, alignment: { insideRoadPct: 0.15 }, mainE2E: { wardVec: { layers: { roads: 10 } } } });
  assert.match(t, /道路10面/); assert.match(t, /本体描画10/); assert.match(t, /河川=ソース無\/未測定/);
});
