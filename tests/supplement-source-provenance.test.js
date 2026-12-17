// 候補ごとの出典(sources)を 生成(buildSupplement/writeSupplement) → タイル → layer → describe → 表示行 まで引き継ぐテスト。
// 全て合成入力（架空）。実データ・実候補ではない。公開フラグは緩めない（合成の権利確認済みctxはテスト内のみ）。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseSources } from '../tools/audit/building-supplement-audit.js';
import { loadExistingTiles, buildSupplement, writeSupplement } from '../tools/lib/supplement-pipeline.js';
import { prepareTile } from '../public/supplement-layer/supplement-layer.js';
import { makeProjection } from '../public/supplement-layer/projection.js';
import { connectSupplement } from '../public/supplement-layer/supplement-cesium-adapter.js';
import { formatDescription, handlePick } from '../public/supplement-layer/preview-panel.js';

const sq = (x, z, w) => [[x, z], [x + w, z], [x + w, z + w], [x, z + w]];

test('parseSources: 複数出典の重複除去・順序保持、不明値は補わない', () => {
  const r = parseSources([
    { dataset: 'OpenStreetMap', record_id: 'w1', update_time: '2024-01-01' },
    { dataset: 'Microsoft ML Buildings', record_id: null },
    { dataset: 'OpenStreetMap', record_id: 'w2' },
    { record_id: 'x' }, null, '', 'Zenodo', { dataset: '  ' },
  ]);
  assert.deepEqual(r.sourceDatasets, ['OpenStreetMap', 'Microsoft ML Buildings', 'Zenodo']);
  assert.equal(r.sourceRefs.length, 4);
  assert.equal(r.sourceRefs[1].recordId, null); assert.equal(r.sourceRefs[1].updateTime, null);
  assert.deepEqual(parseSources(undefined), { sourceDatasets: [], sourceRefs: [] });
  assert.deepEqual(parseSources('bad'), { sourceDatasets: [], sourceRefs: [] });
});

test('prepareTile: 旧タイル(sourceDataset文字列/無し)と新タイル(配列)を読める', () => {
  const tile = { layer: 'supplement', buildings: [
    { id: 'old1', polys: [[sq(0, 0, 10)]], h: null, sourceDataset: 'OpenStreetMap' },
    { id: 'old2', polys: [[sq(20, 0, 10)]], h: null },
    { id: 'new1', polys: [[sq(40, 0, 10)]], h: null, sourceDatasets: ['A', 'B', 'A'], sourceRefs: [{ dataset: 'A', recordId: 'r', updateTime: null }] },
    { id: 'bad', polys: [[sq(60, 0, 10)]], h: null, sourceDatasets: 'oops' },
  ] };
  const by = Object.fromEntries(prepareTile(tile).buildings.map((b) => [b.id, b]));
  assert.deepEqual(by.old1.sourceDatasets, ['OpenStreetMap']); assert.equal(by.old1.sourceDataset, 'OpenStreetMap');
  assert.deepEqual(by.old2.sourceDatasets, []); assert.equal(by.old2.sourceDataset, null);
  assert.deepEqual(by.new1.sourceDatasets, ['A', 'B']); assert.equal(by.new1.sourceDataset, 'A, B');
  assert.equal(by.new1.sourceRefs.length, 1);
  assert.deepEqual(by.bad.sourceDatasets, []);
});

test('生成→タイル→layer→クリック詳細: 複数出典・不明値が保持される', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'supp-prov-')), exDir = path.join(root, 'existing'), out = path.join(root, 'out');
  fs.mkdirSync(exDir, { recursive: true });
  const tiles = [];
  for (let tx = -1; tx <= 1; tx++) for (let tz = -1; tz <= 1; tz++) {
    const file = `tile_${tx}_${tz}.json`; tiles.push({ tx, tz, file, count: 0 });
    fs.writeFileSync(path.join(exDir, file), JSON.stringify({ tx, tz, buildings: tx === 0 && tz === 0 ? [{ id: 'bldg_far', fp: sq(400, 400, 20), h: 9 }] : [] }));
  }
  fs.writeFileSync(path.join(exDir, 'manifest.json'), JSON.stringify({ id: 't', tileSize: 500, totalBuildings: 1, tiles }));
  const ex = loadExistingTiles(exDir);
  const multi = parseSources([{ dataset: 'OpenStreetMap', record_id: 'w9', update_time: '2024-05-01' }, { dataset: 'Microsoft ML Buildings' }]);
  const none = parseSources(undefined);
  const cands = [
    { id: 'multi', polys: [[sq(100, 100, 15)]], ...multi },
    { id: 'none', polys: [[sq(60, 60, 15)]], ...none },
  ];
  const ctx = { source: 'synthetic', sourceVersion: 't', license: 'synthetic-test-only', licenseVerified: true, attribution: '合成テスト用' };
  const result = buildSupplement({ existing: ex, candidates: cands, ctx });
  writeSupplement({ outDir: out, result, meta: { ctx, tileSize: ex.tileSize, existingDir: exDir, existingRef: ex.manifestRef, missingTiles: ex.missingTiles, inputs: {} } });

  const tile = JSON.parse(fs.readFileSync(path.join(out, 'tile_0_0.json'), 'utf-8'));
  const tm = Object.fromEntries(tile.buildings.map((b) => [b.sourceId, b]));
  assert.deepEqual(tm.multi.sourceDatasets, ['OpenStreetMap', 'Microsoft ML Buildings']);
  assert.equal(tm.multi.sourceRefs[0].recordId, 'w9'); assert.equal(tm.multi.sourceRefs[1].updateTime, null);
  assert.deepEqual(tm.none.sourceDatasets, []);

  // layer 経由（fs を fetch 化）→ pick → 表示行
  const Cesium = {
    Cartesian3: { fromDegrees: (lon, lat, h) => ({ lon, lat, h }) }, Math: { toDegrees: (r) => r * 180 / Math.PI },
    PolygonHierarchy: class { constructor(p, h = []) { this.positions = p; this.holes = h; } }, PolygonGeometry: class { constructor(o) { Object.assign(this, o); } },
    GeometryInstance: class { constructor(o) { Object.assign(this, o); } }, PerInstanceColorAppearance: Object.assign(class { constructor(o) { Object.assign(this, o); } }, { VERTEX_FORMAT: 'vf' }),
    ColorGeometryInstanceAttribute: { fromColor: (c) => ({ c }) }, Color: { fromCssColorString: (s) => ({ css: s, withAlpha(a) { return { css: s, a }; } }) },
    Primitive: class { constructor(o) { Object.assign(this, o); } }, PolylineGeometry: class { constructor(o) { Object.assign(this, o); } },
    PolylineColorAppearance: Object.assign(class { constructor(o) { Object.assign(this, o); } }, { VERTEX_FORMAT: 'pvf' }), PrimitiveCollection: class { constructor() { this.items = []; } add(p) { this.items.push(p); } },
  };
  const P = makeProjection(), s = { prims: [], primitives: { add(p) { s.prims.push(p); }, remove(p) { s.prims = s.prims.filter((x) => x !== p); } }, requestRender() {} };
  const viewer = { scene: s, camera: { positionCartographic: { longitude: P.toLon(80) * Math.PI / 180, latitude: P.toLat(80) * Math.PI / 180, height: 220 }, moveEnd: { addEventListener() {}, removeEventListener() {} } } };
  const fetchImpl = async (url) => { const f = path.join(out, path.basename(String(url))); return fs.existsSync(f) ? { ok: true, status: 200, json: async () => JSON.parse(fs.readFileSync(f, 'utf-8')) } : { ok: false, status: 404, json: async () => ({}) }; };
  const sup = connectSupplement({ Cesium, viewer, baseUrl: 'x/', fetchImpl });
  await sup.enable(); await sup.layer.idle();
  const ins = s.prims.flatMap((p) => (p.items ? p.items : [p]).flatMap((q) => q.geometryInstances));
  const line = (sid) => { const i = ins.find((x) => x.id.featureId === tm[sid].id); assert.ok(i, sid); return handlePick(sup, { id: i.id }).lines; };
  const multiLines = line('multi').join('\n'), noneLines = line('none').join('\n');
  assert.match(multiLines, /出典データセット: OpenStreetMap \/ Microsoft ML Buildings/);
  assert.match(multiLines, /OpenStreetMap（record: w9, 更新: 2024-05-01）/);
  assert.match(multiLines, /Microsoft ML Buildings（record: 未確認, 更新: 未確認）/);
  assert.match(noneLines, /出典データセット: 未確認/);
  assert.ok(!/record:/.test(noneLines));
  assert.ok(formatDescription({ title: 't', id: 'i', heightLabel: 'x', sourceDataset: 'legacy' }).join('\n').includes('出典データセット: legacy'));
});
