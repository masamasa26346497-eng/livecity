// Issue #75 第6段階: 既存本体(ext45 配信レイアウト)→ 共通 manifest アダプタ、位置ずれゲート、ローカル棚卸しの回帰テスト。
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const ROOT = path.resolve(__dirname, '..'), PUB = path.join(ROOT, 'public');
const A = () => import('../tools/shared-city/ext45-adapter.mjs'), W = () => import('../tools/shared-city/ward24.mjs'), INV = () => import('../tools/shared-city/inventory-local.mjs'), L = () => import('../tools/shared-city/r2-layout.mjs');
const TILES = path.join(PUB, 'mission37b-3dtiles/osaka-sumiyoshi-9tile'), LAYERS = path.join(PUB, 'mission37c-layers/osaka-sumiyoshi-9tile'), NISHI = path.join(PUB, 'mission37h-3dtiles/nishi-sample');
const ward = (id, code) => ({ id, name: id, code });
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));

test('アダプタ: 住吉(実データ)の既存 ext45 論理パスが hash URL に解決され、本体契約の全ファイルが alias を持つ', async () => {
  const X = await A(), { manifest, buildings } = X.adaptExt45Ward({ ward: ward('sumiyoshi', '27120'), tilesDir: TILES, layersDir: LAYERS });
  assert.equal(buildings, 10546); assert.equal(manifest.area, 'osaka-sumiyoshi'); assert.equal(manifest.coordinate.convention, 'znorth-neg-v1');
  for (const p of ['tileset.json', 'build-report.json', 'layers/roads.json', 'layers/waterways.json']) { const r = X.resolveAlias(manifest, 'ext-3dtiles/sumiyoshi/' + p); assert.ok(r && /^a\//.test(r.url), p); }
  const glb = manifest.assets.filter((a) => a.kind === 'glb-detail'); assert.ok(glb.length >= 6); for (const a of glb) assert.ok(X.resolveAlias(manifest, 'ext-3dtiles/sumiyoshi/' + a.src));
  assert.equal(X.resolveAlias(manifest, 'ext-3dtiles/sumiyoshi/../x'), null); assert.equal(X.resolveAlias(manifest, 'ext-3dtiles/sumiyoshi/nonexistent.json'), null);
  assert.equal(manifest.rights.gate, 'unchanged'); assert.match(manifest.rights.publish, /NOT approved/);
  assert.equal(manifest.viewerContract.host, 'public/mission37g-osaka-24ward-mvp.html');
});
test('アダプタ: 既存 canonicalId(bldg_*)は ids/ をそのまま hash 化するだけで、書き換えない(バイト同一)', async () => {
  const X = await A(), { manifest } = X.adaptExt45Ward({ ward: ward('sumiyoshi', '27120'), tilesDir: TILES, layersDir: LAYERS }), crypto = require('node:crypto');
  const ids = manifest.assets.filter((a) => a.kind === 'ids'); assert.ok(ids.length > 0);
  for (const a of ids) assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(TILES, a.src))).digest('hex'), a.sha256);
});
test('位置ずれゲート: 住吉の道路/河川/鉄道/公園は建物と整合(pass)。北=+z 反転/lon-lat 混入/別規約は fail', async () => {
  const X = await A(), { manifest } = X.adaptExt45Ward({ ward: ward('sumiyoshi', '27120'), tilesDir: TILES, layersDir: LAYERS });
  assert.equal(manifest.alignmentGate.pass, true); assert.ok(manifest.alignmentGate.layers.roads.coverage >= 0.9); assert.ok(manifest.alignmentGate.layers.roads.insideFrac >= 0.8);
  const bb = manifest.coordinate.bboxLocal, roads = JSON.parse(fs.readFileSync(path.join(LAYERS, 'roads.json'), 'utf8'));
  const flip = JSON.parse(JSON.stringify(roads)); for (const f of flip.features) f.p = f.p.map(([x, z]) => [x, -z]);
  const g1 = X.alignmentGate({ buildingBbox: bb, layers: { roads: flip } }); assert.equal(g1.pass, false); assert.ok(g1.reasons.some((r) => /roads:/.test(r)));
  const ll = JSON.parse(JSON.stringify(roads)); for (const f of ll.features) f.p = f.p.map(([x, z]) => [135.5 + x / 1e5, 34.6 - z / 1e5]);
  const g2 = X.alignmentGate({ buildingBbox: bb, layers: { roads: ll } }); assert.equal(g2.pass, false);
  const g3 = X.alignmentGate({ buildingBbox: bb, layers: { roads: { ...roads, coordinateConvention: 'znorth-pos' } } }); assert.equal(g3.pass, false); assert.ok(g3.reasons.some((r) => /convention/.test(r)));
  const shift = JSON.parse(JSON.stringify(roads)); for (const f of shift.features) f.p = f.p.map(([x, z]) => [x + 800, z]); // 800m の原点ずれ
  assert.equal(X.alignmentGate({ buildingBbox: bb, layers: { roads: shift } }).pass, false);
});
test('アダプタ: レイヤー未供給の区(西区)は gate=null(未検証)で、pass を主張しない', async () => {
  const X = await A(), { manifest, buildings } = X.adaptExt45Ward({ ward: ward('nishi', '27106'), tilesDir: NISHI });
  assert.equal(buildings, 3893); assert.equal(manifest.alignmentGate.pass, null); assert.ok(manifest.alignmentGate.reasons.some((r) => /未検証/.test(r))); assert.equal(manifest.viewerContract.hasLayers, false);
});
test('ext-3dtiles/index.json 互換出力: verified は常に false(24/24 証明は 45D の責務)、layersWards は layers を持つ区だけ', async () => {
  const X = await A(), a = X.adaptExt45Ward({ ward: ward('sumiyoshi', '27120'), tilesDir: TILES, layersDir: LAYERS }), b = X.adaptExt45Ward({ ward: ward('nishi', '27106'), tilesDir: NISHI });
  const idx = X.ext45IndexFrom([a, b]); assert.equal(idx.schema, 'livecity.mission45e.preview/1'); assert.equal(idx.verified, false);
  assert.deepEqual(idx.layersWards, [{ ward: 'sumiyoshi' }]); assert.deepEqual(idx.wards.map((w) => w.ward), ['sumiyoshi', 'nishi']); assert.deepEqual(idx.lod0Wards, []);
});
test('アダプタ→R2 ローカル配置(住吉+西): stage→verify→switch が全件一致、公開ゲート未承認は既定で stage 拒否', async () => {
  const X = await A(), R = await L(), { buildUrlMap } = await import('../tools/shared-city/lib.mjs'), out = tmp('ext45-r2-');
  for (const [w, t, l] of [[ward('sumiyoshi', '27120'), TILES, LAYERS], [ward('nishi', '27106'), NISHI, null]]) {
    const { manifest } = X.adaptExt45Ward({ ward: w, tilesDir: t, layersDir: l });
    // layer/meta/tileset も同じ tilesDir/layersDir から解決する(adapter の src は各 root からの相対)
    const map = new Map(); for (const a of manifest.assets) { const root = (a.kind === 'layer' || a.fromLayersDir) ? l : t; map.set('/' + a.url, { file: path.join(root, a.src), sha256: a.sha256, bytes: a.bytes }); }
    assert.throws(() => R.stage({ dir: out, master: { manifest, map } }), /公開ゲート/);
    const st = R.stage({ dir: out, master: { manifest, map }, allowUnapprovedLocal: true }), v = R.verify({ dir: out, area: manifest.area, version: manifest.version });
    assert.ok(v.ok, JSON.stringify(v).slice(0, 200)); assert.equal(v.expected, v.present); assert.ok(st.objects >= manifest.assets.length);
  }
});
test('区間: 住吉+西の canonicalId 衝突 0・bbox 重複 0・タイル格子ずれ 0(既存 ward24 回帰を維持)', async () => {
  const Wd = await W(), out = tmp('ext45-w24-'), r = Wd.dryRun({ out });
  assert.deepEqual(r.cross.idCollisions, []); assert.deepEqual(r.cross.bboxOverlaps, []); assert.deepEqual(r.cross.gridInconsistent, []);
});
test('ローカル棚卸し: 欠落ルートは gap として報告(捏造しない)、絶対パス/ユーザー名を出力しない', async () => {
  const I = await INV(), r = I.inventoryRoots({ tiles: '/definitely/not/here/x', layers: null, lod0: null });
  assert.equal(r.roots.tiles.exists, false); assert.ok(r.gaps.length >= 1); assert.equal(r.totals.wardsWithTiles, 0); assert.equal(r.readOnly, true);
  assert.ok(!/definitely|\/home\/|C:\\\\|Users/.test(JSON.stringify(r)));
});
test('ローカル棚卸し: fixture の 45D/45I/LOD0 風ルートを件数・attempt・ラベルで集計し、574,213/574,112 との差を返す。ファイルは書き換えない', async () => {
  const I = await INV(), base = tmp('inv-'), tiles = path.join(base, 'T'), layers = path.join(base, 'L'), lod0 = path.join(base, 'Z');
  const mk = (d, o) => { fs.mkdirSync(d, { recursive: true }); for (const [k, v] of Object.entries(o)) { fs.mkdirSync(path.dirname(path.join(d, k)), { recursive: true }); fs.writeFileSync(path.join(d, k), typeof v === 'string' ? v : JSON.stringify(v)); } };
  mk(tiles, { '.livecity-45d-root.json': { schema: 'x' }, 'osaka-a-a1/tileset.json': { extras: { buildings: 100, tiles: 2 } }, 'osaka-a-a2/tileset.json': { extras: { buildings: 120, tiles: 2 } }, 'osaka-a-a2/tiles/t.glb': 'GLB', 'osaka-b/tileset.json': { extras: { buildings: 50 } } });
  mk(layers, { '.livecity-45i-layers.json': { schema: 'livecity.mission45i.layers/1' }, 'osaka-a/layers/layers-report.json': { coordinateConvention: 'znorth-neg-v1', counts: { roads: 3 } }, 'osaka-a/layers/roads.json': {} });
  mk(lod0, { 'osaka-a/tileset.json': {} });
  const snap = () => fs.readdirSync(base, { recursive: true }).sort().join('|'), before = snap(), r = I.inventoryRoots({ tiles, layers, lod0 });
  assert.equal(r.wards['osaka-a'].tiles.attempt, 2); assert.equal(r.wards['osaka-a'].tiles.buildings, 120); assert.equal(r.wards['osaka-a'].attempts, 2); assert.equal(r.wards['osaka-b'].tiles.buildings, 50);
  assert.equal(r.totals.buildingsInTilesets, 170); assert.equal(r.comparison.vsRootManifest574213, 170 - 574213); assert.equal(r.comparison.vsClassified574112, 170 - 574112);
  assert.equal(r.wards['osaka-a'].layers.convention, 'znorth-neg-v1'); assert.ok(r.wards['osaka-a'].lod0); assert.ok(r.gaps.some((g) => /2\/24/.test(g)));
  assert.ok(!JSON.stringify(r).includes(base)); assert.equal(snap(), before);
});
