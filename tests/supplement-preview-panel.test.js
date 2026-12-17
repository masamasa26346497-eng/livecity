// 隔離ページのクリック経路テスト: 合成 fetch → connectSupplement → pickRecord → describe → 表示行。
// Cesium は最小スタブ（実 Cesium・実データ・ブラウザ描画ではない）。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeProjection } from '../public/supplement-layer/projection.js';
import { connectSupplement } from '../public/supplement-layer/supplement-cesium-adapter.js';
import { makeSyntheticFetch, formatDescription, handlePick, SYNTHETIC_MODES } from '../public/supplement-layer/preview-panel.js';

const Cesium = {
  Cartesian3: { fromDegrees: (lon, lat, h) => ({ lon, lat, h }) },
  Math: { toDegrees: (r) => r * 180 / Math.PI },
  PolygonHierarchy: class { constructor(p, h = []) { this.positions = p; this.holes = h; } },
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
const P = makeProjection();
const mkViewer = () => { const s = { prims: [], primitives: { add(p) { s.prims.push(p); }, remove(p) { s.prims = s.prims.filter((x) => x !== p); } }, requestRender() {} };
  return { scene: s, camera: { positionCartographic: { longitude: P.toLon(50) * Math.PI / 180, latitude: P.toLat(25) * Math.PI / 180, height: 220 }, moveEnd: { addEventListener() {}, removeEventListener() {} } } }; };
const allInstances = (viewer) => viewer.scene.prims.flatMap((p) => (p.items ? p.items : [p]).flatMap((q) => q.geometryInstances));

async function setup(mode) {
  const viewer = mkViewer();
  const sup = connectSupplement({ Cesium, viewer, baseUrl: 'x/', fetchImpl: makeSyntheticFetch(mode) });
  await sup.enable(); await sup.layer.idle();
  return { viewer, sup };
}

test('合成 both: 高さ不明=輪郭線、既知高さ=立体。クリック(pick)で高さ・出典が表示行に出る', async () => {
  const { viewer, sup } = await setup('both');
  const ins = allInstances(viewer);
  const unk = ins.find((i) => i.id.featureId === 'SYNTH-UNKNOWN-1'), known = ins.find((i) => i.id.featureId === 'SYNTH-KNOWN-1');
  assert.ok(unk.geometry.positions && !unk.geometry.extrudedHeight, '輪郭線');
  assert.equal(known.geometry.extrudedHeight, 12);
  const u = handlePick(sup, { id: unk.id });
  assert.equal(u.handled, true);
  assert.ok(u.lines.includes('高さ: 高さ不明（輪郭のみ）'), u.lines.join('|'));
  assert.ok(u.lines.some((l) => l.startsWith('出典: 合成データ')));
  assert.ok(u.lines.includes('帰属表記: 未確認'), '帰属は捏造せず未確認と出す');
  assert.ok(u.lines.includes('出典データセット: synthetic-fixture'));
  const k = handlePick(sup, { id: known.id });
  assert.ok(k.lines.includes('高さ: 推定高さ（12 m）'), k.lines.join('|'));
  assert.ok(k.lines.includes('高さ根拠: synthetic-levels*3m'));
});

test('合成 unknown / known: 各1件のみ。補完以外のピックは handled:false（既存処理へ委ねる）', async () => {
  for (const [mode, id] of [['unknown', 'SYNTH-UNKNOWN-1'], ['known', 'SYNTH-KNOWN-1']]) {
    const { viewer, sup } = await setup(mode);
    const ids = allInstances(viewer).map((i) => i.id.featureId);
    assert.deepEqual([...new Set(ids)], [id]);
    assert.equal(handlePick(sup, { id: { layer: 'plateau' } }).handled, false);
    assert.equal(handlePick(sup, undefined).handled, false);
    assert.deepEqual(handlePick(sup, { id: { layer: 'plateau' } }).lines, []);
  }
});

test('不正な mode は拒否、未知 URL は 404、公開フラグは固定 false のまま（合成 manifest だけが publishable を名乗る）', async () => {
  assert.throws(() => makeSyntheticFetch('real'), RangeError);
  assert.deepEqual(SYNTHETIC_MODES, ['both', 'unknown', 'known']);
  assert.equal((await makeSyntheticFetch('both')('x/other.json')).ok, false);
  const viewer = mkViewer();
  // 非公開 manifest なら合成でなくても読まない（allowUnpublishable は渡せない）
  const sup = connectSupplement({ Cesium, viewer, baseUrl: 'x/', allowUnpublishable: true,
    fetchImpl: async (u) => ({ ok: true, status: 200, json: async () => (u.endsWith('manifest.json') ? { schema: 'livecity-supplement-layer-v1', tileSize: 100, publishable: false, tiles: [] } : {}) }) });
  assert.equal(await sup.enable(), 'blocked-unpublishable');
});

test('formatDescription: null は空、未確認値は「未確認」', () => {
  assert.deepEqual(formatDescription(null), []);
  const l = formatDescription({ title: 'T', id: 'a', heightLabel: '高さ根拠未確認', height: 5, heightSource: null, sourceDataset: null, source: null, license: null, attribution: null, matchedExistingIds: [] });
  assert.ok(l.includes('高さ根拠: 未確認') && l.includes('ライセンス: 未確認') && l.includes('高さ: 高さ根拠未確認（5 m）'));
});

test('integration-preview.html: クリック処理と合成選択が接続されている（静的確認。ブラウザ実行ではない）', () => {
  const h = fs.readFileSync('public/supplement-layer/integration-preview.html', 'utf8');
  for (const s of ['ScreenSpaceEventHandler', 'LEFT_CLICK', 'scene.pick', 'handlePick', 'makeSyntheticFetch', "id=\"m\"", 'synthetic']) assert.ok(h.includes(s), s);
  assert.ok(!/allowUnpublishable/.test(h), 'ページから公開許可を渡さない');
});
