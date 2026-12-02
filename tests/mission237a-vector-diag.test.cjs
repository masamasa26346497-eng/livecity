'use strict';
const test = require('node:test');
const assert = require('node:assert');
require('../tools/lod2/lod2-diagnose.js');
const { classifyVector } = globalThis.LC152Diag;
const { vectorDataStatus, layersScope } = require('../tools/lod2/vector-diag.cjs');

test('classifyVector: 段階判定', () => {
  assert.strictEqual(classifyVector({}).stage, 'no-stats');
  assert.strictEqual(classifyVector({ vec45i: { available: 0, mounted: {} } }).stage, 'index-empty');
  assert.strictEqual(classifyVector({ vec45i: { available: 24, mounted: {}, lastError: 'x' } }).stage, 'error');
  assert.strictEqual(classifyVector({ vec45i: { available: 24, mounted: {}, layerFetches: 0 } }).stage, 'not-mounted');
  assert.strictEqual(classifyVector({ vec45i: { available: 24, mounted: { kita: { layers: ['roads:major:0'] } } } }).stage, 'zero-geometry');
  const ok = classifyVector({ vec45i: { available: 24, mounted: { kita: { layers: ['roads:major:120', 'waterways:5'] } } } });
  assert.strictEqual(ok.stage, 'mounted'); assert.strictEqual(ok.geometryCount, 125);
});
test('vectorDataStatus: off=true でも index.layersWards があれば「サンプルのみ」と言わない', () => {
  const lw = [{ ward: 'kita', layers: ['roads', 'waterways'] }, { ward: 'chuo', layers: ['roads'] }];
  const r = vectorDataStatus({ lay: null, indexLayersWards: lw, hasRoadSample: true, hasRiverSample: true });
  assert.ok(r.roads.ok && !/サンプルのみ/.test(r.roads.msg) && /2 区/.test(r.roads.msg));
  assert.ok(r.rivers.ok && /1 区/.test(r.rivers.msg) && !/サンプル/.test(r.rivers.msg));
});
test('vectorDataStatus: layersWards 空ならサンプル扱い、無ければ NG、河川未登録は ok=false', () => {
  assert.ok(/サンプル/.test(vectorDataStatus({ indexLayersWards: [], hasRoadSample: true }).roads.msg));
  assert.strictEqual(vectorDataStatus({ indexLayersWards: [] }).roads.ok, false);
  assert.strictEqual(vectorDataStatus({ indexLayersWards: [{ ward: 'a', layers: ['roads'] }] }).rivers.ok, false);
});
test('layersScope は off の意味を明示', () => {
  const s = layersScope(true, 24);
  assert.strictEqual(s.off, true); assert.strictEqual(s.indexLayersWards, 24); assert.match(s.note, /--no-auto-layers/);
});
