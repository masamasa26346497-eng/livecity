// 補完レイヤーの Cesium アダプタ/座標回帰テスト。Cesium は最小スタブ（実 Cesium・実データではない）。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PROJ, makeProjection } from '../public/supplement-layer/projection.js';
import { createCesiumMeshBuilder, createCesiumGroup, connectSupplement } from '../public/supplement-layer/supplement-cesium-adapter.js';

const Cesium = {
  Cartesian3: { fromDegrees: (lon, lat, h) => ({ lon, lat, h }) },
  Math: { toDegrees: (r) => r * 180 / Math.PI },
  PolygonHierarchy: class { constructor(positions, holes = []) { this.positions = positions; this.holes = holes; } },
  PolygonGeometry: class { constructor(o) { Object.assign(this, o); } },
  GeometryInstance: class { constructor(o) { Object.assign(this, o); } },
  PerInstanceColorAppearance: Object.assign(class { constructor(o) { Object.assign(this, o); } }, { VERTEX_FORMAT: 'vf' }),
  ColorGeometryInstanceAttribute: { fromColor: (c) => ({ c }) },
  Color: { fromCssColorString: (s) => ({ css: s, withAlpha(a) { return { css: s, a }; } }) },
  Primitive: class { constructor(o) { Object.assign(this, o); } },
  PolylineGeometry: class { constructor(o) { Object.assign(this, o); } },
  PolylineColorAppearance: Object.assign(class { constructor(o) { Object.assign(this, o); } }, { VERTEX_FORMAT: 'pvf' }),
  PrimitiveCollection: class { constructor() { this.items = []; } add(p) { this.items.push(p); } },
};
const mkScene = () => { const s = { prims: [], renders: 0, primitives: { add(p) { s.prims.push(p); }, remove(p) { s.prims = s.prims.filter((x) => x !== p); } }, requestRender() { s.renders++; } }; return s; };
const mkViewer = (lon, lat, height) => { const L = []; return { scene: mkScene(), listeners: L, camera: { positionCartographic: { longitude: lon * Math.PI / 180, latitude: lat * Math.PI / 180, height }, moveEnd: { addEventListener: (f) => L.push(f), removeEventListener: (f) => { const i = L.indexOf(f); if (i >= 0) L.splice(i, 1); } } } }; };
const rec = (o = {}) => ({ id: 'a', polys: [[[[0, 0], [10, 0], [10, 10], [0, 10]], [[3, 3], [6, 3], [6, 6], [3, 6]]]], z0: 0, height: 9, heightClass: 'estimated', heightSource: 'levels*3m', ...o });
const json = (o, ok = true) => ({ ok, status: ok ? 200 : 404, json: async () => o });
const manifest = { schema: 'livecity-supplement-layer-v1', tileSize: 100, publishable: true, tiles: [{ tx: 0, tz: 0, file: 'tile_0_0.json' }] };
const tile = { layer: 'supplement', buildings: [{ id: 'a', polys: rec().polys, h: 9, heightEstimated: true, heightSource: 'levels*3m' }, { id: 'diag', geometry: null, diagnostic: true }] };

test('投影: PR68 の定数・式と一致し往復で戻る', () => {
  assert.deepEqual({ ...PROJ }, { clat: 34.604208, clon: 135.525020, mpd: 111320 });
  const P = makeProjection(); const cos = Math.cos(34.604208 * Math.PI / 180);
  assert.equal(P.toLon(0), 135.525020); assert.equal(P.toLat(0), 34.604208);
  assert.ok(Math.abs(P.toLon(111320 * cos) - 136.525020) < 1e-9);
  assert.ok(Math.abs(P.toLat(-111320) - 35.604208) < 1e-9, 'z北=負');
  const l = P.toLocal(P.toLon(1234.5), P.toLat(-567.8));
  assert.ok(Math.abs(l.x - 1234.5) < 1e-6 && Math.abs(l.z + 567.8) < 1e-6);
});

test('投影: PR68 HTML が checkout にあれば定数が一致（無ければ skip）', { skip: !fs.existsSync('public/mission37g-osaka-24ward-mvp.html') }, () => {
  const h = fs.readFileSync('public/mission37g-osaka-24ward-mvp.html', 'utf8');
  assert.match(h, /PROJ\s*=\s*\{\s*clat:\s*34\.604208,\s*clon:\s*135\.525020,\s*mpd:\s*111320\s*\}/);
});

test('メッシュ: 内周は holes、MultiPolygon は複数インスタンス、height/extrudedHeight', () => {
  const toCart = (x, z, h) => ({ x, z, h });
  const build = createCesiumMeshBuilder({ Cesium, toCart });
  const multi = rec({ id: 'm', polys: [[[[0, 0], [5, 0], [5, 5]]], [[[20, 20], [30, 20], [30, 30]]]], z0: 2, height: 4 });
  const out = build({ buildings: [rec(), multi] }, { tx: 0, tz: 0 });
  const ins = out.object.geometryInstances;
  assert.equal(ins.length, 3);
  assert.equal(ins[0].geometry.polygonHierarchy.holes.length, 1);
  assert.equal(ins[0].geometry.polygonHierarchy.holes[0].positions.length, 4);
  assert.equal(ins[0].geometry.height, 0); assert.equal(ins[0].geometry.extrudedHeight, 9);
  assert.equal(ins[1].geometry.height, 2); assert.equal(ins[1].geometry.extrudedHeight, 6);
  assert.equal(ins[0].id.layer, 'supplement'); assert.equal(out.pickMap.get(ins[0].id).id, 'a');
  assert.notEqual(ins[1].id, ins[2].id, 'MultiPolygon の各パートは別 id');
  assert.equal(ins[1].id.featureId, ins[2].id.featureId); assert.deepEqual([ins[1].id.part, ins[2].id.part], [0, 1]);
  assert.equal(new Set(ins.map((i) => i.id.key)).size, 3, 'key は衝突しない');
  assert.equal(out.pickMap.get(ins[2].id).id, 'm', 'どのパートを拾っても同じ建物レコード');
});

test('高さ不明: 押出さず地面の輪郭線（外周+内周）、高さ付きは従来の押出しを維持、通常の fetch→prepare→build 経路', async () => {
  const P = makeProjection();
  const unk = { id: 'u', polys: rec().polys, h: null, heightSource: null };
  const known = { id: 'k', polys: [[[[20, 20], [30, 20], [30, 30], [20, 30]]]], h: 9, heightEstimated: true, heightSource: 'levels*3m' };
  const t = { layer: 'supplement', buildings: [unk, known] };
  const m = { ...manifest, source: 'synthetic-test', license: 'test-only', attribution: null };
  const viewer = mkViewer(P.toLon(50), P.toLat(-50), 100);
  const c = connectSupplement({ Cesium, viewer, baseUrl: 'x/', fetchImpl: async (u) => json(u.endsWith('manifest.json') ? m : t) });
  await c.enable(); await c.layer.idle();
  const obj = viewer.scene.prims[0];
  assert.equal(obj.items.length, 3, '押出し Primitive と輪郭線 Primitive と当たり判定ポリゴン');
  const [ext, lines, fill] = obj.items;
  assert.equal(fill.geometryInstances.length, 1, '高さ不明1棟=当たり判定ポリゴン1');
  assert.equal(fill.geometryInstances[0].geometry.extrudedHeight, undefined, '押出さない');
  assert.equal(fill.geometryInstances[0].geometry.polygonHierarchy.holes.length, 1, '内周は穴（中庭は当たらない）');
  assert.equal(fill.geometryInstances[0].attributes.color.c.a, 0.12, '極薄');
  assert.equal(c.pickRecord({ id: fill.geometryInstances[0].id }).id, 'u', '当たり判定ポリゴンを拾っても同じ建物レコード');
  assert.equal(ext.geometryInstances.length, 1); assert.equal(ext.geometryInstances[0].id.featureId, 'k');
  assert.equal(ext.geometryInstances[0].geometry.extrudedHeight, 9);
  assert.equal(lines.geometryInstances.length, 2, '外周1+内周1');
  const g = lines.geometryInstances[0].geometry;
  assert.equal(g.positions.length, 5, '閉じた輪郭'); assert.deepEqual(g.positions[0], g.positions.at(-1)); assert.equal(g.positions[0].h, 0, '地面');
  assert.equal(lines.geometryInstances[0].geometry.extrudedHeight, undefined);
  assert.equal(lines.appearance.constructor, Cesium.PolylineColorAppearance);
  const rcd = c.pickRecord({ id: lines.geometryInstances[1].id });
  assert.equal(rcd.id, 'u'); assert.equal(rcd.outlineOnly, true);
  const d = c.describe(rcd);
  assert.equal(d.heightLabel, '高さ不明（輪郭のみ）'); assert.equal(d.height, null); assert.equal(d.source, 'synthetic-test'); assert.equal(d.license, 'test-only'); assert.equal(d.attribution, null, '未確認の帰属は捏造しない');
  assert.equal(c.describe(c.pickRecord({ id: ext.geometryInstances[0].id })).outlineOnly, false);
  c.disable(); assert.equal(viewer.scene.prims.length, 0);
});

test('高さ不明のみのタイルは輪郭線+当たり判定の Primitive になる', async () => {
  const P = makeProjection(); const viewer = mkViewer(P.toLon(50), P.toLat(-50), 100);
  const t = { layer: 'supplement', buildings: [{ id: 'u', polys: rec().polys, h: null }] };
  const c = connectSupplement({ Cesium, viewer, baseUrl: 'x/', fetchImpl: async (u) => json(u.endsWith('manifest.json') ? manifest : t) });
  await c.enable(); await c.layer.idle();
  assert.equal(viewer.scene.prims.length, 1);
  const items = viewer.scene.prims[0].items; assert.equal(items.length, 2);
  assert.equal(items[0].appearance.constructor, Cesium.PolylineColorAppearance); assert.equal(items[1].geometryInstances.length, 1);
});

test('注視点: 斜め俯瞰では画面中心の地表点を範囲中心にし、取れなければカメラ直下へ退避', async () => {
  const P = makeProjection(); const urls = [];
  const fetchImpl = async (u) => { urls.push(u); return json(u.endsWith('manifest.json') ? manifest : tile); };
  const C2 = { ...Cesium, Cartesian2: class { constructor(x, y) { this.x = x; this.y = y; } }, Cartographic: { fromCartesian: (c) => c } };
  // カメラは 5000m 東(タイル外)、注視点は (50,-50)(タイル0,0内)
  const viewer = mkViewer(P.toLon(5000), P.toLat(0), 400);
  viewer.scene.canvas = { clientWidth: 800, clientHeight: 600 };
  viewer.camera.pickEllipsoid = () => ({ longitude: P.toLon(50) * Math.PI / 180, latitude: P.toLat(-50) * Math.PI / 180, height: 0 });
  const c = connectSupplement({ Cesium: C2, viewer, baseUrl: 'x/', fetchImpl });
  await c.enable(); await c.layer.idle();
  assert.equal(c.viewFocus().from, 'focus'); assert.ok(Math.abs(c.viewFocus().x - 50) < 1e-3);
  assert.ok(urls.includes('x/tile_0_0.json'), '注視点側のタイルを取得');
  viewer.camera.pickEllipsoid = () => undefined; // 空を向いている
  assert.equal(c.viewFocus().from, 'nadir');
});

test('グループ切替: onGroupChange で旧プリミティブを全破棄（OFF では何もしない）、再取得される', async () => {
  const P = makeProjection(); const urls = [];
  const fetchImpl = async (u) => { urls.push(u); return json(u.endsWith('manifest.json') ? manifest : tile); };
  const viewer = mkViewer(P.toLon(50), P.toLat(-50), 100);
  const c = connectSupplement({ Cesium, viewer, baseUrl: 'x/', fetchImpl });
  c.onGroupChange(); assert.equal(urls.length, 0, 'OFF は通信なし');
  await c.enable(); await c.layer.idle(); assert.equal(viewer.scene.prims.length, 1);
  viewer.camera.positionCartographic = { longitude: P.toLon(9000) * Math.PI / 180, latitude: P.toLat(0) * Math.PI / 180, height: 100 }; // 別グループへ移動
  c.onGroupChange(); await c.layer.idle();
  assert.equal(viewer.scene.prims.length, 0, '旧補完プリミティブが残らない');
  assert.equal(c.describe(null), null);
  const d = c.describe({ id: 'a', heightClass: 'estimated', heightSource: 'levels*3m', height: 9, matchedExistingIds: [] });
  assert.equal(d.heightLabel, '推定高さ'); assert.equal(d.photo, null);
});

test('グループ: add/remove で requestRender、二重 remove は無害', () => {
  const s = mkScene(); const g = createCesiumGroup({ scene: s, requestRender: () => s.requestRender() });
  const p = {}; g.add(p); assert.equal(s.prims.length, 1); g.remove(p); g.remove(p);
  assert.equal(s.prims.length, 0); assert.equal(s.renders, 3);
});

test('接続: 既定OFFは通信ゼロ、enable で manifest、カメラ範囲のタイルだけ取得、座標は共通投影', async () => {
  const P = makeProjection(); const viewer = mkViewer(P.toLon(50), P.toLat(-50), 100); const urls = [];
  const fetchImpl = async (u) => { urls.push(u); return json(u.endsWith('manifest.json') ? manifest : tile); };
  const c = connectSupplement({ Cesium, viewer, baseUrl: 'x/', fetchImpl });
  assert.equal(urls.length, 0); assert.equal(c.layer.state, 'off');
  await c.enable(); await c.layer.idle();
  assert.deepEqual(urls, ['x/manifest.json', 'x/tile_0_0.json']);
  assert.equal(viewer.scene.prims.length, 1);
  const ins = viewer.scene.prims[0].geometryInstances[0];
  const p0 = ins.geometry.polygonHierarchy.positions[1]; // world (10,0)
  assert.ok(Math.abs(p0.lon - P.toLon(10)) < 1e-12 && Math.abs(p0.lat - P.toLat(0)) < 1e-12);
  assert.equal(c.layer.stats.skippedBuildings, 1, '診断レコードは描画しない');
  assert.equal(c.pickRecord({ id: ins.id }).id, 'a'); assert.equal(c.pickRecord({ id: { layer: 'plateau' } }), null); assert.equal(c.pickRecord(undefined), null);
  assert.ok(viewer.scene.renders > 0);
  c.disable(); assert.equal(viewer.scene.prims.length, 0); assert.equal(viewer.listeners.length, 0); assert.equal(c.layer.state, 'off');
});

test('接続: カメラが遠ければタイルを取得しない / moveEnd で範囲更新', async () => {
  const P = makeProjection(); const viewer = mkViewer(P.toLon(5000), P.toLat(0), 100); const urls = [];
  const fetchImpl = async (u) => { urls.push(u); return json(u.endsWith('manifest.json') ? manifest : tile); };
  const timers = []; const c = connectSupplement({ Cesium, viewer, baseUrl: 'x/', fetchImpl, setTimeoutImpl: (f) => (timers.push(f), timers.length), clearTimeoutImpl: () => {} });
  await c.enable(); await c.layer.idle(); assert.deepEqual(urls, ['x/manifest.json']);
  viewer.camera.positionCartographic = { longitude: P.toLon(50) * Math.PI / 180, latitude: P.toLat(-50) * Math.PI / 180, height: 100 };
  viewer.listeners[0](); timers.at(-1)(); await c.layer.idle();
  assert.ok(urls.includes('x/tile_0_0.json'));
  assert.equal(viewer.listeners.length, 1, 'リスナーは二重登録しない');
});

test('異常系: manifest 404 でも例外なし・何も描画せず、unpublishable は拒否（外部から緩められない）', async () => {
  const P = makeProjection();
  let viewer = mkViewer(P.toLon(0), P.toLat(0), 100);
  let c = connectSupplement({ Cesium, viewer, baseUrl: 'x/', fetchImpl: async () => json({}, false) });
  assert.equal(await c.enable(), 'error'); assert.equal(viewer.scene.prims.length, 0); assert.equal(viewer.listeners.length, 0);
  viewer = mkViewer(P.toLon(0), P.toLat(0), 100);
  c = connectSupplement({ Cesium, viewer, baseUrl: 'x/', allowUnpublishable: true, fetchImpl: async (u) => json(u.endsWith('manifest.json') ? { ...manifest, publishable: false } : tile) });
  assert.equal(await c.enable(), 'blocked-unpublishable'); assert.equal(viewer.scene.prims.length, 0);
});
