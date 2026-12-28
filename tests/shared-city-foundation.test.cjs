// Issue #75 共通都市基盤 Phase 1 のテスト(fixture/実在アセット混在。実ブラウザ計測は ab-bench 側で別扱い)。
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const ROOT = path.resolve(__dirname, '..'), PUB = path.join(ROOT, 'public');
const M = JSON.parse(fs.readFileSync(path.join(PUB, 'shared-city-pilot/manifest.json'), 'utf8'));
const lib = () => import('../tools/shared-city/lib.mjs');
const TILES = path.join(PUB, 'mission37b-3dtiles/osaka-sumiyoshi-9tile'), LAYERS = path.join(PUB, 'mission37c-layers/osaka-sumiyoshi-9tile');

test('manifest は決定的で最新(--check 相当)', async () => {
  const { buildManifest } = await lib(); const m = buildManifest({ tilesDir: TILES, layersDir: LAYERS, version: M.version, source: M.source });
  const strip = (x) => JSON.stringify({ ...x, overview: undefined });
  assert.equal(strip(m), strip(M));
});
test('全アセットの sha256/bytes/URL が実ファイルと一致し、URL は内容ハッシュ由来', async () => {
  const { sha256 } = await lib();
  for (const a of M.assets) {
    const root = a.kind.startsWith('glb') || a.kind === 'ids' ? TILES : LAYERS; const buf = fs.readFileSync(path.join(root, a.src));
    assert.equal(sha256(buf), a.sha256, a.id); assert.equal(buf.length, a.bytes); assert.ok(a.url.includes(a.sha256.slice(0, 16)), a.id);
  }
  assert.equal(new Set(M.assets.map((a) => a.url)).size, M.assets.length, 'URL 重複なし(同一内容は同一hashで可だが現状は全て異なる)');
});
test('座標系・canonicalId・出典・権利ゲートが manifest に明記され、公開は未承認のまま', () => {
  assert.equal(M.coordinate.convention, 'znorth-neg-v1'); assert.equal(M.coordinate.projection.clat, 34.604208); assert.equal(M.coordinate.projection.clon, 135.52502); assert.equal(M.coordinate.projection.metersPerDegree, 111320);
  assert.match(M.canonicalId.policy, /unchanged/); assert.ok(M.source.buildings && M.source.roads_water_rail);
  assert.match(M.rights.publish, /NOT approved/);
});
test('LOD・空間範囲: 詳細9タイル+粗2。各詳細タイルは 500m 格子で bboxLocal 内、ids sidecar と建物数が一致', () => {
  const det = M.assets.filter((a) => a.kind === 'glb-detail'), co = M.assets.filter((a) => a.kind === 'glb-coarse');
  assert.equal(det.length, 9); assert.equal(co.length, 2);
  const b = M.coordinate.bboxLocal, s = M.coordinate.tileSizeM;
  for (const a of det) {
    assert.ok(a.tile.tx * s >= b.minX && (a.tile.tx + 1) * s <= b.maxX && a.tile.tz * s >= b.minZ && (a.tile.tz + 1) * s <= b.maxZ, a.src);
    const ids = JSON.parse(fs.readFileSync(path.join(TILES, a.idsUrlSrc), 'utf8')); assert.equal(ids.length, a.buildings); assert.ok(ids.every((i) => /^bldg_/.test(i)));
    assert.equal(a.modelMatrix.length, 16);
  }
});
test('座標整合: manifest の modelMatrix が tileset.json の累積 transform と完全一致し、原点が地表付近(ECEF)', async () => {
  const ts = JSON.parse(fs.readFileSync(path.join(TILES, 'tileset.json'), 'utf8')); const { walkTileset } = await lib();
  const flat = walkTileset(ts);
  for (const a of M.assets.filter((x) => x.kind.startsWith('glb'))) { const t = flat.find((f) => f.uri === a.src); assert.deepEqual(a.modelMatrix, t.modelMatrix); }
  for (const a of M.assets.filter((x) => x.kind === 'glb-detail')) { // 原点(ECEF)の地心距離=地表付近(WGS84 6.35–6.40e6m)
    const r = Math.hypot(a.modelMatrix[12], a.modelMatrix[13], a.modelMatrix[14]); assert.ok(r > 6.35e6 && r < 6.40e6, a.src + ' r=' + r);
  }
});
test('mul4: 単位行列と平行移動の合成', async () => { const { mul4 } = await lib(); const I = [1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1], T = [1,0,0,0,0,1,0,0,0,0,1,0,5,6,7,1]; assert.deepEqual(mul4(I, T), T); assert.deepEqual(mul4(T, T).slice(12), [10, 12, 14, 1]); });
test('overview.svg: 道路/河川/鉄道/公園レイヤー + 9 クリック領域、manifest ハッシュと一致', () => {
  const svg = fs.readFileSync(path.join(PUB, 'shared-city-pilot/overview.svg'), 'utf8'); const crypto = require('node:crypto');
  assert.equal(crypto.createHash('sha256').update(svg).digest('hex'), M.overview.sha256);
  for (const c of ['roads-major', 'roads-minor', 'rail', 'water']) assert.ok(svg.includes(`class="${c}"`), c);
  assert.equal((svg.match(/data-tile=/g) || []).length, 9); assert.ok(M.overview.bytes < 100 * 1024);
});
test('既存レイヤー接続契約: 道路/河川/駅名/町名ソースの件数が 37C manifest と同じ(欠損補完レイヤーを改変・削除していない)', () => {
  const lm = JSON.parse(fs.readFileSync(path.join(LAYERS, 'manifest.json'), 'utf8'));
  for (const l of lm.layers) { const a = M.assets.find((x) => x.kind === 'layer' && x.layer === l.layer); assert.ok(a, l.layer); assert.equal(a.count, l.count); assert.equal(JSON.parse(fs.readFileSync(path.join(LAYERS, l.file), 'utf8')).count, l.count); }
  const labels = JSON.parse(fs.readFileSync(path.join(LAYERS, 'labels.json'), 'utf8')).items; assert.ok(labels.some((i) => i.kind === 'station') && labels.some((i) => i.kind === 'place' || i.kind === 'town' || i.kind === 'ward' || i.kind));
});
test('既存成果物は無変更(元GLB/tileset を共通版が複製・改変していない): shared-city-pilot 配下に GLB なし', () => {
  const files = fs.readdirSync(path.join(PUB, 'shared-city-pilot')); assert.deepEqual(files.sort(), ['index.html', 'manifest.json', 'overview.svg', 'select.js']);
});
test('配信アダプタ: immutable/ETag/304/圧縮/CORS/404、manifest は短命キャッシュ、legacy URL は別扱い', async () => {
  const { createServer } = await import('../tools/shared-city/serve.mjs'); const { srv } = createServer({});
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const base = 'http://127.0.0.1:' + srv.address().port;
  const get = (p, h = {}) => new Promise((res, rej) => http.get(base + p, { headers: h }, (r) => { const c = []; r.on('data', (d) => c.push(d)); r.on('end', () => res({ s: r.statusCode, h: r.headers, b: Buffer.concat(c) })); }).on('error', rej));
  try {
    const det = M.assets.find((a) => a.kind === 'glb-detail'); const r1 = await get('/shared-city-pilot/' + det.url);
    assert.equal(r1.s, 200); assert.match(r1.h['cache-control'], /immutable/); assert.equal(r1.b.length, det.bytes); assert.equal(r1.h['access-control-allow-origin'], '*');
    const r2 = await get('/shared-city-pilot/' + det.url, { 'if-none-match': r1.h.etag }); assert.equal(r2.s, 304);
    const lay = M.assets.find((a) => a.kind === 'layer' && a.layer === 'roads'); const rg = await get('/shared-city-pilot/' + lay.url, { 'accept-encoding': 'gzip' });
    assert.equal(rg.h['content-encoding'], 'gzip'); assert.ok(rg.b.length < lay.bytes / 2); assert.equal(require('node:zlib').gunzipSync(rg.b).length, lay.bytes);
    const rm = await get('/shared-city-pilot/manifest.json'); assert.match(rm.h['cache-control'], /must-revalidate/);
    assert.equal((await get('/shared-city-pilot/a/glb-detail/0000000000000000.glb')).s, 404);
    const rl = await get('/mission37b-3dtiles/osaka-sumiyoshi-9tile/tileset.json'); assert.equal(rl.s, 200); assert.match(rl.h['cache-control'], /max-age=0/);
    assert.equal((await get('/../package.json')).s === 200, false);
  } finally { srv.close(); }
});
test('preview HTML: 要求キャンセル・世代トークン・LRU 解放・fallback・再試行・GPU不要の遠景を実装している(静的契約)', () => {
  const h = fs.readFileSync(path.join(PUB, 'shared-city-pilot/index.html'), 'utf8');
  for (const k of ['AbortController', 'ctl.abort()', 'myGen !== gen', 'model.destroy()', 'URL.revokeObjectURL', 'M.fallbacks.push', "id=\"retry\"", 'legacyBoot', 'requestRenderMode', 'canonicalId']) assert.ok(h.includes(k), k);
  assert.ok(!/<script[^>]+src=["']https?:\/\/(?!cdn\.jsdelivr)/.test(h), '外部スクリプトなし');
});

// --- ab-bench 逐次保存・再開・集計(ブラウザ不要の純粋ロジック) ---
test('bench-lib: 試行JSONを逐次保存し、再開で既存を読み、壊れた/別SHAの試行は無視する', async () => {
  const os = require('node:os'); const B = await import('../tools/shared-city/bench-lib.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-'));
  const mk = (mode, cold, trial, sha, p95) => ({ mode, cold, trial, targetSha: sha, gpuClass: 'headless-swiftshader', marks: { detailStable: 1000 + trial, firstBuilding: 500 }, errors: [], appBytes: 100, frameMsP95: p95 });
  B.saveTrial(dir, mk('shared', true, 1, 'AAA', 10)); B.saveTrial(dir, mk('shared', true, 2, 'AAA', 30)); B.saveTrial(dir, mk('shared', true, 3, 'BBB', 99));
  fs.writeFileSync(path.join(dir, 'trial-shared-cold-04.json'), '{"mode":"shared","co'); // 途中で切れた
  assert.ok(!fs.readdirSync(dir).some((f) => f.endsWith('.tmp')), 'tmp が残らない');
  const t = B.loadTrials(dir, { sha: 'AAA' }); assert.equal(t.length, 2);
  assert.ok(B.hasTrial(t, 'shared', true, 2)); assert.ok(!B.hasTrial(t, 'shared', true, 3)); assert.ok(!B.hasTrial(t, 'shared', true, 4)); assert.ok(!B.hasTrial(t, 'shared', false, 1));
  assert.equal(B.loadTrials(dir).length, 3, 'sha 未指定なら有効な全試行(壊れたものは除外)');
});
test('bench-lib: 集計は中央値・失敗(timeout/error/未安定)を数える', async () => {
  const B = await import('../tools/shared-city/bench-lib.mjs');
  const r = (trial, p95, extra = {}) => ({ mode: 'shared', cold: true, trial, marks: { detailStable: 1000, firstBuilding: 400 }, errors: [], appBytes: 10 * trial, frameMsP95: p95, ...extra });
  const agg = B.aggregate([r(1, 10), r(2, 20), r(3, 30), r(4, 0, { timedOut: true, marks: {} })], ['shared']);
  const c = agg['shared/cold']; assert.equal(c.n, 4); assert.equal(c.failures, 1); assert.equal(c.frameMsP95, 20); assert.equal(agg['shared/warm'].n, 0);
  assert.equal(B.trialPath('/x', 'shared-coarse', false, 3), path.join('/x', 'trial-shared-coarse-warm-03.json'));
});
test('ab-bench: 試行timeout・逐次保存・resume・対象SHA記録のオプションが実装されている', () => {
  const s = fs.readFileSync(path.join(ROOT, 'tools/shared-city/ab-bench.mjs'), 'utf8');
  for (const k of ['trials-dir', 'resume', 'trial-timeout-ms', 'TARGET_SHA', 'saveTrial', 'TRIAL TIMEOUT', 'hasTrial']) assert.ok(s.includes(k), k);
});

// --- クリック同等性(Issue #75): shared の Model は Cesium3DTileset と同じ forwardAxis(X)で置く ---
test('pilot: Model.fromGltfAsync は forwardAxis=Cesium.Axis.X を指定(未指定だと従来方式と水平90°ずれて pick 対象が変わる)', () => {
  const h = fs.readFileSync(path.join(ROOT, 'public/shared-city-pilot/index.html'), 'utf8');
  const m = h.match(/Cesium\.Model\.fromGltfAsync\(\{[^}]*\}\)/); assert.ok(m, 'fromGltfAsync 呼び出し');
  assert.ok(/forwardAxis:\s*Cesium\.Axis\.X/.test(m[0]), 'forwardAxis X');
  assert.ok(/allowPicking:\s*true/.test(m[0]));
});
test('pilot: 従来方式では空の #ov を非表示にする(canvas を覆い画面が黒くなる計測アーティファクトの防止)', () => {
  const h = fs.readFileSync(path.join(ROOT, 'public/shared-city-pilot/index.html'), 'utf8');
  assert.ok(/MODE === 'legacy'\) \{ \$\('ov'\)\.style\.display = 'none'/.test(h));
});
test('pick-diag: 診断ハーネスが同一格子・カメラ・境界球・pick対象を記録する', () => {
  const s = fs.readFileSync(path.join(ROOT, 'tools/shared-city/pick-diag.mjs'), 'utf8');
  for (const k of ['pickDetail', 'bounds', 'camera', 'visibleContents', 'bySrc']) assert.ok(s.includes(k), k);
});

// --- 公平な比較条件(Issue #75 job 1510): 実描画リーフ・LOD親・35点格子 ---
const B2 = () => import('../tools/shared-city/bench-lib.mjs');
const mkRow = (mode, trial, sel, grid) => ({ mode, cold: true, trial, marks: { detailStable: 1 }, errors: [], selected: sel, pickGrid: grid });
const grid = (cids) => cids.map((c) => ({ hit: !!c, cid: c }));
const L6 = ['tiles/t_-4_-2.glb', 'tiles/t_-4_-3.glb'];
test('fairness: leafSet/lodSet は実描画対象からリーフと LOD 親を分ける', async () => {
  const b = await B2(); const sel = ['lod/g_-1_-1.glb', 'tiles/t_-4_-2.glb', 'tiles/t_-5_-1.glb'];
  assert.deepEqual(b.leafSet(sel), ['t_-4_-2.glb', 't_-5_-1.glb']); assert.deepEqual(b.lodSet(sel), ['g_-1_-1.glb']);
});
test('fairness: 同一リーフ・同一格子なら fair', async () => {
  const b = await B2(); const g = grid(['a', 'b', null]);
  const r = b.fairnessReport([mkRow('legacy', 1, L6, g), mkRow('shared', 1, L6, g)], ['legacy', 'shared']);
  assert.equal(r.verdict, 'fair'); assert.equal(r.perMode.shared.gridCidMatch, 2);
});
test('fairness: リーフ集合が違えば NOT-FAIR(累積履歴の8枚 vs 実描画6枚の取り違え防止)', async () => {
  const b = await B2(); const g = grid(['a']);
  const r = b.fairnessReport([mkRow('legacy', 1, L6, g), mkRow('shared', 1, [...L6, 'tiles/t_-5_-1.glb'], g)], ['legacy', 'shared']);
  assert.equal(r.verdict, 'NOT-FAIR'); assert.ok(r.reasons.some((x) => /リーフ集合/.test(x)));
});
test('fairness: LOD親条件の違い・cid不一致・hit食い違いを検出、legacy 有効試行が無ければ NOT-FAIR', async () => {
  const b = await B2();
  let r = b.fairnessReport([mkRow('legacy', 1, [...L6, 'lod/g_-1_-1.glb'], grid(['a'])), mkRow('shared', 1, L6, grid(['a']))], ['legacy', 'shared']);
  assert.ok(r.reasons.some((x) => /LOD/.test(x)));
  r = b.fairnessReport([mkRow('legacy', 1, L6, grid(['a', 'b'])), mkRow('shared', 1, L6, grid(['a', 'X']))], ['legacy', 'shared']);
  assert.ok(r.reasons.some((x) => /cid 不一致 1/.test(x)));
  r = b.fairnessReport([mkRow('legacy', 1, L6, grid(['a', 'b'])), mkRow('shared', 1, L6, grid(['a', null]))], ['legacy', 'shared']);
  assert.ok(r.reasons.some((x) => /hit 食い違い 1/.test(x)));
  assert.equal(b.fairnessReport([mkRow('shared', 1, L6, grid(['a']))], ['shared']).verdict, 'NOT-FAIR');
});
test('ab-bench: 基準リーフは累積履歴でなく詳細安定後の実描画(selected)から作り、sel-mode と比較ラベルを記録する', () => {
  const s = fs.readFileSync(path.join(ROOT, 'tools/shared-city/ab-bench.mjs'), 'utf8');
  for (const k of ['leafSet(probe.selected)', 'sel-mode', 'forced-same-leaves', 'realistic-auto', 'pickGrid', 'tileRequests', 'fairnessReport']) assert.ok(s.includes(k), k);
  assert.ok(!/SEL = probe\.leaves\.join/.test(s));
});

// ---------- 動的選択(視錐台+親LOD SSE)。select.js は ESM パッケージ配下の UMD のため vm で読み込む ----------
const vmSel = (() => { const vm = require('node:vm'), ctx = {}; ctx.globalThis = ctx; vm.runInNewContext(require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'public/shared-city-pilot/select.js'), 'utf8'), ctx); return ctx.SharedSelect; })();
const selManifest = require('../public/shared-city-pilot/manifest.json');
const FOVY = 2 * Math.atan(Math.tan(Math.PI / 6) / (1000 / 700)); // Cesium 既定 fov=60°(水平) / 1000x700 の縦 fov
const J = (o) => JSON.parse(JSON.stringify(o)); // vm 由来オブジェクト(別 realm)を通常の Array/Object へ
const selAt = (x, z, range, headingDeg, margin) => J(vmSel.select(vmSel.cameraFromLookAt({ x, z, range, heading: headingDeg * Math.PI / 180, pitch: -Math.PI / 4 }, FOVY, 1000 / 700), vmSel.tilesFromManifest(selManifest), { margin }));
test('select: 既定視点の可視リーフは legacy の実描画 6 枚(t_-4..-6 × -2,-3)と一致し、固定半径の 1 枚ではない', () => {
  const r = selAt(-2250, -750, 500, 0, 0);
  assert.deepEqual([...r.leaves].sort(), ['tiles/t_-4_-2.glb', 'tiles/t_-4_-3.glb', 'tiles/t_-5_-2.glb', 'tiles/t_-5_-3.glb', 'tiles/t_-6_-2.glb', 'tiles/t_-6_-3.glb']);
  assert.deepEqual(r.lods, []);
});
test('select: 視点移動(pan/回転/ズーム)で選択集合が変わる。範囲外は空、俯瞰は全 9 枚', () => {
  assert.equal(selAt(-3000, -1500, 500, 0, 0).leaves.length, 1);
  assert.equal(selAt(-1500, -750, 500, 0, 0).leaves.length, 3);
  assert.equal(selAt(2000, 2000, 500, 0, 0).leaves.length, 0);
  assert.equal(selAt(-2250, -750, 1600, 0, 0).leaves.length, 9);
  assert.notDeepEqual(selAt(-2250, -750, 500, 90, 0).culled, selAt(-2250, -750, 500, 0, 0).culled);
});
test('select: 先読み余白は単調(余白を増やすと可視集合は減らない)で、可視集合を必ず包含する', () => {
  const a = selAt(-2250, -750, 500, 0, 0).leaves, b = selAt(-2250, -750, 500, 0, 60).leaves, c = selAt(-2250, -750, 500, 0, 200).leaves;
  assert.ok(a.every((x) => b.includes(x)) && b.every((x) => c.includes(x)) && a.length <= b.length && b.length <= c.length);
});
test('select: 遠距離(親 LOD の SSE <= 閾値)では親 LOD で代替し、親が無ければ詳細で代替(欠落させない)', () => {
  const tiles = vmSel.tilesFromManifest(selManifest), cam = vmSel.cameraFromLookAt({ x: -2250, z: -750, range: 500, heading: 0, pitch: -Math.PI / 4 }, FOVY, 1000 / 700);
  const far = J(vmSel.select(cam, tiles, { margin: 0, parentError: 1 })); // 親誤差を極小にして SSE を閾値以下へ
  assert.ok(far.lods.length > 0 && far.leaves.length === 0);
  const noParent = J(vmSel.select(cam, tiles.map((t) => ({ ...t, parent: null })), { margin: 0, parentError: 1 }));
  assert.equal(noParent.leaves.length, 6);
  assert.ok(vmSel.select(cam, tiles, { margin: 0, maxTiles: 2 }).leaves.length <= 2); // 過剰取得の上限
});
test('pilot: 既定は動的選択(固定半径は rsel 指定時のみ)・タイル単位の取消し/結果破棄/LRU/先読みの配線がある', () => {
  const h = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'public/shared-city-pilot/index.html'), 'utf8');
  assert.ok(/const R_SEL = q\.get\('rsel'\) \? \+q\.get\('rsel'\) : 0/.test(h), 'rsel 未指定なら固定半径を使わない');
  assert.ok(/SharedSelect\.select\(cam, T, \{ margin: 0/.test(h) && /margin: PRE_M/.test(h), '可視=余白0 / 先読み=余白 PRE_M');
  assert.ok(/e\.ctl\.abort\(\)/.test(h) && /M\.discarded/.test(h) && /function evict\(\)/.test(h) && /filter\(\(\[k\]\) => !curKeep\.has\(k\)\)/.test(h));
  assert.ok(/camera\.changed|cam\.changed\.addEventListener/.test(h) && /cam\.moveEnd\.addEventListener/.test(h));
  assert.ok(/moved \? \[\.\.\.pre\.leaves/.test(h), '先読みは視点移動時のみ(初期表示では取得を増やさない)');
});
test('select: タイル AABB は regionRad(実範囲)由来で名目格子を包含し、zoom-in(range200)で t_-4_-2 を選ぶ(Cesium 実測 OBB と一致する根拠)', () => {
  const T = J(vmSel.tilesFromManifest(selManifest)), t = T.find((x) => x.src === 'tiles/t_-4_-2.glb');
  assert.ok(t.box.min[0] < -2000 && Math.abs(t.box.min[0] - -2038.45) < 1, '西端は名目 -2000 でなく実範囲 -2038.45(Cesium OBB 実測 -2038)');
  assert.ok(Math.abs(t.box.max[0] - -1486.28) < 1 && Math.abs(t.box.min[2] - -1005.42) < 1 && Math.abs(t.box.max[2] - -498.33) < 1);
  for (const x of T) { const a = selManifest.assets.find((q) => q.src === x.src), s = selManifest.coordinate.tileSizeM; assert.ok(x.box.min[0] <= a.tile.tx * s && x.box.max[0] >= a.tile.tx * s + s && x.box.min[2] <= a.tile.tz * s && x.box.max[2] >= a.tile.tz * s + s, x.src + ' は名目格子を包含'); }
  const r = selAt(-2250, -750, 200, 0, 0);
  assert.ok(r.leaves.includes('tiles/t_-4_-2.glb') && r.leaves.includes('tiles/t_-5_-2.glb'), 'zoom-in で legacy と同じ 2 枚');
  const noRegion = J(vmSel.tilesFromManifest({ coordinate: selManifest.coordinate, assets: [{ kind: 'glb-detail', src: 'x', tile: { tx: -4, tz: -2 }, regionRad: [0, 0, 0, 0, 0, 30] }] }));
  assert.equal(noRegion.length, 1);
});

// ---------- 連続 pan/zoom: 描画カバレッジ判定・取得ゲート・到着後 discard(決定論 fixture は pan-path.mjs --only discard) ----------
const cvTiles = [
  { src: 'tiles/a', parent: 'lod/g', box: { min: [0, 0, 0], max: [100, 50, 100] } },
  { src: 'tiles/b', parent: 'lod/g', box: { min: [100, 0, 0], max: [200, 50, 100] } },
  { src: 'tiles/c', parent: null, box: { min: [300, 0, 0], max: [400, 50, 100] } },
];
const cov = (pts, vis, shown) => J(vmSel.coverageState(pts, cvTiles, vis, new Set(shown)));
test('coverageState: leaf 期待で leaf 表示=ok、親LODのみ=degraded、どちらも無い=blank。可視計画外の点は数えない', () => {
  const vis = { leaves: ['tiles/a', 'tiles/b'], lods: [] }, pts = [[50, 50], [150, 50], [999, 999]];
  assert.deepEqual([cov(pts, vis, ['tiles/a', 'tiles/b']).ok, cov(pts, vis, ['tiles/a', 'tiles/b']).n], [2, 2]);
  const d = cov(pts, vis, ['tiles/a', 'lod/g']); assert.equal(d.ok, 1); assert.equal(d.degraded, 1); assert.equal(d.blank, 0);
  const b = cov(pts, vis, []); assert.equal(b.blank, 2); assert.equal(b.n, 2); assert.equal(b.tiles['tiles/a'], 'blank');
});
test('coverageState: 親LOD 期待(遠景)では LOD か子 leaf のどちらかが出ていれば ok、無ければ blank。親が無い tile は leaf 必須', () => {
  const vis = { leaves: [], lods: ['lod/g'] }, pts = [[50, 50], [150, 50]];
  assert.equal(cov(pts, vis, ['lod/g']).ok, 2); assert.equal(cov(pts, vis, ['tiles/a']).ok, 1); assert.equal(cov(pts, vis, ['tiles/a']).blank, 1); assert.equal(cov(pts, vis, []).blank, 2);
  assert.equal(cov([[350, 50]], { leaves: ['tiles/c'], lods: [] }, []).blank, 1);
});
test('index.html: 到着後 discard は取得完了後/モデル生成後の 2 箇所で計数され、不要結果は destroy される。試験用遅延は通常未設定', () => {
  const h = fs.readFileSync(path.join(ROOT, 'public/shared-city-pilot/index.html'), 'utf8');
  assert.ok(/await hook\('fetch'\); if \(stale\(\)\) \{ M\.lateDropped/.test(h), '取得完了後に不要→破棄を計数');
  assert.ok(/await hook\('model'\); if \(stale\(\)\) \{ m\.destroy\(\); M\.lateDropped/.test(h), 'モデル生成後に不要→destroy');
  assert.ok(/window\.__scDelay && window\.__scDelay\[/.test(h) && !/__scDelay\s*=/.test(h.replace(/setDelay\(o\) \{ window\.__scDelay = o; \}/, '')), '遅延は setDelay 経由のみ(通常経路で設定しない)');
  assert.ok(/if \(inflight\.get\(a\.src\) === e\) inflight\.delete/.test(h), '旧要求の finally が新要求の inflight を消さない');
});
test('index.html: 移動時のみ取得ゲート(同時 GATE_N 本・画面中心から近い順)、LOD 期待で未ロードの間は子 leaf を保持する', () => {
  const h = fs.readFileSync(path.join(ROOT, 'public/shared-city-pilot/index.html'), 'utf8');
  assert.ok(/GATE_N = \+\(q\.get\('gate'\) \|\| 2\)/.test(h) && /if \(gated\) \{ await acquire\(signal\)/.test(h) && /ensure\(a, gated\)/.test(h));
  assert.ok(/reconcile\(want, preA\.filter\(\(a\) => !want\.includes\(a\)\), moved,/.test(h), '初期表示(moved=false)はゲート無し=従来の取得');
  assert.ok(/holdKids/.test(h));
});
test('pan-path ハーネス: 経路・指標・discard 3 経路・条件(throttle)を持つ', () => {
  const s = fs.readFileSync(path.join(ROOT, 'tools/shared-city/pan-path.mjs'), 'utf8');
  for (const k of ['runPath', 'blankMs', 'maxBlankRunMs', 'degradedMs', 'leafBackslideEvents', 'frameDtMs', 'throttle', "'fetch:", "'model:", 'discardVerdict', 'maxlive=0']) assert.ok(s.includes(k), k);
});
// ---------- 動的な親LOD/leaf 先読み(planPrefetch: 純関数)。決定論入力で判定 ----------
const pfTiles = vmSel.tilesFromManifest(selManifest), pfBytes = (s) => (selManifest.assets.find((a) => a.src === s) || {}).bytes;
const pfCam = (v) => vmSel.cameraFromLookAt(Object.assign({ pitch: -Math.PI / 4, heading: 0 }, v), FOVY, 1000 / 700);
const pfHist = (c0, c1, ms) => [{ t: 0, p: c0.pos }, { t: ms, p: c1.pos }];
const pfBase = (extra) => Object.assign({ tiles: pfTiles, bytesOf: pfBytes, have: new Set(), skip: new Set(), horizonMs: 5000, margin: 60, budgetLeft: 1.6e6, thrBpms: 210, maxN: 1, minTiles: 2 }, extra);
test('planPrefetch: 静止/低速(初期表示を含む)では何も先読みしない', () => {
  const c = pfCam({ x: -2250, z: -750, range: 500 }); const r = vmSel.planPrefetch(pfBase({ hist: pfHist(c, c, 500), cam: c })); assert.equal(r.picks.length, 0); assert.equal(r.reason, 'static');
  assert.equal(vmSel.planPrefetch(pfBase({ hist: [{ t: 0, p: c.pos }], cam: c })).picks.length, 0);
});
test('planPrefetch: 移動方向(ズームアウト)の予測視錐台に入る少数の候補のみ。予算を超える/保持済みは選ばない', () => {
  const c0 = pfCam({ x: -2250, z: -750, range: 400 }), c1 = pfCam({ x: -2250, z: -750, range: 500 }); // 後退(ズームアウト)中
  const base = pfBase({ hist: pfHist(c0, c1, 400), cam: c1, allowLeaf: true }), r = vmSel.planPrefetch(base);
  assert.ok(r.picks.length <= 1, '同時 maxN=1'); assert.ok(r.speed > 0.002);
  const rb = vmSel.planPrefetch(Object.assign({}, base, { budgetLeft: 100 })); assert.equal(rb.picks.length, 0, '予算ゼロ付近では取得しない');
  const all = new Set(selManifest.assets.filter((a) => a.kind.startsWith('glb')).map((a) => a.src)); assert.equal(vmSel.planPrefetch(Object.assign({}, base, { have: all })).picks.length, 0, '重複排除: 保持/要求中は選ばない');
  const sk = vmSel.planPrefetch(Object.assign({}, base, { skip: all })); assert.equal(sk.picks.length, 0, '現在の必要集合は先読み対象外');
});
test('planPrefetch: 推定転送時間が長すぎる親LODは選ばない(実測通信速度を考慮)・外挿距離に上限', () => {
  const c0 = pfCam({ x: -2250, z: -750, range: 400 }), c1 = pfCam({ x: -2250, z: -750, range: 500 }), base = pfBase({ hist: pfHist(c0, c1, 400), cam: c1, allowLeaf: false });
  const slow = vmSel.planPrefetch(Object.assign({}, base, { thrBpms: 1, horizonMs: 1000 })); assert.equal(slow.picks.length, 0);
  const pc = vmSel.predictCam(pfHist(c0, pfCam({ x: -2250, z: -750, range: 1500 }), 100), c1, 6000, 30, 1500); const d = Math.hypot(pc.cam.pos[0] - c1.pos[0], pc.cam.pos[1] - c1.pos[1], pc.cam.pos[2] - c1.pos[2]); assert.ok(d <= 1500 + 1e-6 || pc.cam.pos[1] === 30, '外挿距離上限');
});
test('index.html: 先読みは pf=off で無効化でき、postRender throttle・必要要求優先・予算/取消し/計数を持つ。初期表示では動かない(autoOn 後のみ)', () => {
  const h = fs.readFileSync(path.join(ROOT, 'public/shared-city-pilot/index.html'), 'utf8');
  for (const k of ["PF.mode === 'off'", 'function pfTick', 'PF.budget - PF.spent', 'planPrefetch', 'PF.cancelled', 'usedBytes', 'issuedBytes', 'skippedBusy', '!autoOn']) assert.ok(h.includes(k), k);
});

test('index.html: 動的先読みの既定は pf=off(採用保留)。dyn は明示指定のみ', () => {
  const h = fs.readFileSync(path.join(ROOT, 'public/shared-city-pilot/index.html'), 'utf8');
  assert.ok(h.includes("mode: q.get('pf') || 'off'")); assert.ok(h.includes("PF.mode !== 'off'"));
  const pp = fs.readFileSync(path.join(ROOT, 'tools/shared-city/pan-path.mjs'), 'utf8'); assert.ok(pp.includes("opt('pf', 'off')"));
});
test('serve 安全化: resolveInside(../・symlink・dotfile・秘密拡張子拒否)、parseRange', async () => {
  const { resolveInside, parseRange } = await import('../tools/shared-city/serve.mjs'); const os = require('node:os');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-')), root = path.join(d, 'root'); fs.mkdirSync(root); fs.writeFileSync(path.join(root, 'a.json'), '{}'); fs.writeFileSync(path.join(root, '.env'), 'x'); fs.writeFileSync(path.join(d, 'secret.txt'), 's');
  fs.symlinkSync(path.join(d, 'secret.txt'), path.join(root, 'link.txt')); fs.mkdirSync(path.join(d, 'root2')); fs.writeFileSync(path.join(d, 'root2', 'x.json'), '{}');
  try {
    assert.ok(resolveInside(root, '/a.json')); assert.equal(resolveInside(root, '/../secret.txt'), null); assert.equal(resolveInside(root, '/../root2/x.json'), null);
    assert.equal(resolveInside(root, '/link.txt'), null); assert.equal(resolveInside(root, '/.env'), null); assert.equal(resolveInside(root, '/a.json\0'), null); assert.equal(resolveInside(root, '/'), null);
    assert.deepEqual(parseRange('bytes=0-9', 100), { a: 0, b: 9 }); assert.deepEqual(parseRange('bytes=-10', 100), { a: 90, b: 99 }); assert.equal(parseRange('bytes=200-', 100), 'bad'); assert.equal(parseRange('x', 100), null);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});
test('serve 安全化(HTTP): 不正 %エンコード=400、POST=405、Range=206、HEAD、.env/package.json 拒否、事前圧縮の再利用、localhost 既定', async () => {
  const { createServer } = await import('../tools/shared-city/serve.mjs'); const { srv } = createServer({});
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const port = srv.address().port;
  const rq = (p, o = {}) => new Promise((res, rej) => { const r = http.request({ host: '127.0.0.1', port, path: p, ...o }, (x) => { const c = []; x.on('data', (d) => c.push(d)); x.on('end', () => res({ s: x.statusCode, h: x.headers, b: Buffer.concat(c) })); }); r.on('error', rej); r.end(); });
  try {
    assert.equal((await rq('/%E0%A4%A')).s, 400); assert.equal((await rq('/shared-city-pilot/index.html', { method: 'POST' })).s, 405);
    assert.equal((await rq('/%2e%2e/package.json')).s === 200, false); assert.equal((await rq('/shared-city-pilot/%00x')).s, 400);
    const det = M.assets.find((a) => a.kind === 'glb-detail'); const r = await rq('/shared-city-pilot/' + det.url, { headers: { range: 'bytes=0-15' } });
    assert.equal(r.s, 206); assert.equal(r.b.length, 16); assert.equal(r.h['content-range'], 'bytes 0-15/' + det.bytes);
    assert.equal((await rq('/shared-city-pilot/' + det.url, { headers: { range: 'bytes=999999999-' } })).s, 416);
    const hd = await rq('/shared-city-pilot/' + det.url, { method: 'HEAD' }); assert.equal(hd.s, 200); assert.equal(hd.b.length, 0);
    const lay = M.assets.find((a) => a.kind === 'layer' && a.layer === 'roads'); const g = { 'accept-encoding': 'gzip' };
    const a1 = await rq('/shared-city-pilot/' + lay.url, { headers: g }), a2 = await rq('/shared-city-pilot/' + lay.url, { headers: g }); assert.ok(a1.b.equals(a2.b)); assert.equal(a1.h['content-encoding'], 'gzip');
    assert.equal(srv.address().address, '127.0.0.1');
  } finally { srv.close(); }
});

test('serve 回帰(ブラウザ実測で判明): overview SVG の内容ハッシュ URL が 200(以前は 404)、画像/wasm の MIME、圧縮キャッシュに総量上限がある', async () => {
  const { createServer } = await import('../tools/shared-city/serve.mjs'); const { srv, stats } = createServer({});
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const port = srv.address().port;
  const rq = (p, o = {}) => new Promise((res) => { const r = http.request({ host: '127.0.0.1', port, path: p, ...o }, (x) => { const c = []; x.on('data', (d) => c.push(d)); x.on('end', () => res({ s: x.statusCode, h: x.headers, b: Buffer.concat(c) })); }); r.end(); });
  try {
    const ov = await rq('/shared-city-pilot/' + M.overview.url); assert.equal(ov.s, 200); assert.match(ov.h['content-type'], /image\/svg\+xml/); assert.match(ov.h['cache-control'], /immutable/);
    const z = stats.zcache(); assert.ok(z.bytes >= 0 && z.entries >= 0);
  } finally { srv.close(); }
  const src = require('node:fs').readFileSync(path.join(__dirname, '..', 'tools/shared-city/serve.mjs'), 'utf8');
  for (const e of ['.png', '.jpg', '.webp', '.wasm', '.ico']) assert.ok(src.includes("'" + e + "'"), 'MIME ' + e);
  assert.match(src, /ZCAP/); assert.match(src, /while \(zbytes > ZCAP\)/);
});

test('pick 高速化(pickScene): 光線×region-OBB で非交差 Model のみ pick 中に非表示→必ず復元。?pickcull=0 で無効。API の pick は全て pickScene 経由', () => {
  const h = fs.readFileSync(path.join(PUB, 'shared-city-pilot/index.html'), 'utf8');
  assert.match(h, /pickcull'\) \?\? '1'\) !== '0'/); assert.match(h, /function pickScene\(pt\)/); assert.match(h, /finally \{ for \(const m of hid\) m\.show = true; \}/);
  assert.match(h, /OrientedBoundingBox\.fromRectangle/); assert.match(h, /PAD_M = 15/);
  const api = h.slice(h.indexOf('window.__scApi = {')); assert.equal((api.match(/scene\.pick\(/g) || []).length, 0, 'API の pick は pickScene を使う');
  assert.ok((api.match(/pickScene\(/g) || []).length >= 4);
  // region がある leaf 全てで OBB が作れる前提(regionRad 6 要素)
  for (const a of M.assets.filter((x) => x.kind === 'glb-detail')) assert.equal(a.regionRad.length, 6);
});
test('pilot クリック: 実 pointer 経由で pickScene→canonicalId→attrs。ドラッグ/時間で誤クリック除外、連打は最新のみ反映、本番HTMLは未変更', () => {
  const h = fs.readFileSync(path.join(ROOT, 'public/shared-city-pilot/index.html'), 'utf8');
  assert.match(h, /addEventListener\('pointerdown'/); assert.match(h, /addEventListener\('pointerup'/); assert.match(h, /> 5 \|\| e\.timeStamp - d\.t > 600/);
  const fn = h.slice(h.indexOf('async function handleClick'), h.indexOf('function wireClick')); assert.match(fn, /pickScene\(/); assert.doesNotMatch(fn, /scene\.pick\(/); assert.match(fn, /my !== CLICK\.seq/);
  const t = fs.readFileSync(path.join(ROOT, 'tools/shared-city/click-test.mjs'), 'utf8'); assert.match(t, /Input\.dispatchMouseEvent/);
  assert.equal(require('node:child_process').execSync('git diff --name-only HEAD -- public/osaka_3d_buildings.html', { cwd: ROOT }).toString().trim(), '');
});
test('r2-layout(ローカル dry-run/staging・実R2未接続): 公開ゲート fail-closed、stage→verify→switch→rollback、改ざん/混入/不正パスを遮断', async () => {
  const L = await import('../tools/shared-city/r2-layout.mjs'), os = require('node:os'); const master = L.loadMaster(), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'r2t-'));
  assert.equal(L.publishGate(master.manifest).ok, false); assert.equal(L.publishGate({ rights: { publish: 'approved by owner' } }).ok, true); assert.equal(L.publishGate({}).ok, false);
  assert.throws(() => L.stage({ dir, master }), /公開ゲート未承認/); assert.equal(fs.readdirSync(dir).length, 0, '拒否時は何も書かない');
  const inv = L.buildInventory(master); assert.equal(inv.rejected.length, 0); assert.equal(inv.items.length, master.manifest.assets.length + 1);
  assert.ok(inv.items.every((i) => i.headers['Cache-Control'] === L.IMMUTABLE_CC && /^a\/[a-z-]+\/[0-9a-f]{16}\./.test(i.url)));
  // allowlist 外 kind は inventory から除外(rejected へ)
  const evil = { manifest: { ...master.manifest, assets: [...master.manifest.assets, { kind: 'private-photo', url: 'a/private-photo/' + 'f'.repeat(16) + '.jpg', sha256: 'f'.repeat(64), bytes: 1 }] }, map: master.map };
  assert.equal(L.buildInventory(evil).rejected[0].kind, 'private-photo');
  const r1 = L.stage({ dir, master, allowUnapprovedLocal: true }); assert.equal(r1.localOnly, true); assert.equal(r1.put, inv.items.length); assert.equal(L.stage({ dir, master, allowUnapprovedLocal: true }).put, 0, '同一 hash は再送しない(差分のみ)');
  assert.equal(L.verify({ dir, area: 'osaka-sumiyoshi', version: 'pilot-1' }).ok, true);
  assert.deepEqual(L.switchTo({ dir, area: 'osaka-sumiyoshi', version: 'pilot-1' }).switched, true);
  L.stage({ dir, master, version: 'pilot-2', allowUnapprovedLocal: true }); assert.equal(L.switchTo({ dir, area: 'osaka-sumiyoshi', version: 'pilot-2' }).from, 'pilot-1');
  const cur = () => JSON.parse(fs.readFileSync(path.join(dir, 'osaka-sumiyoshi/current.json'), 'utf8')); assert.equal(cur().version, 'pilot-2'); assert.equal(cur().headers['Cache-Control'], L.MUTABLE_CC);
  assert.equal(fs.readdirSync(path.join(dir, 'osaka-sumiyoshi')).filter((f) => f.includes('.tmp-')).length, 0, '一時ファイルが残らない');
  // 検証失敗の版へは切替できず、ポインタは変わらない
  const b = path.join(dir, 'osaka-sumiyoshi/pilot-2', inv.items[0].url); fs.appendFileSync(b, 'x'); assert.match(L.verify({ dir, area: 'osaka-sumiyoshi', version: 'pilot-2' }).errors[0], /hash 不一致/);
  fs.writeFileSync(path.join(dir, 'osaka-sumiyoshi/pilot-2/a/leak.glb'), 'x'); assert.ok(L.verify({ dir, area: 'osaka-sumiyoshi', version: 'pilot-2' }).errors.some((e) => /未登録/.test(e)));
  fs.copyFileSync(inv.items[0].file, b); fs.rmSync(path.join(dir, 'osaka-sumiyoshi/pilot-2/a/leak.glb')); fs.rmSync(path.join(dir, 'osaka-sumiyoshi/pilot-2', inv.items[1].url));
  assert.throws(() => L.switchTo({ dir, area: 'osaka-sumiyoshi', version: 'pilot-2' }), /検証失敗/);
  assert.equal(cur().version, 'pilot-2');
  // rollback: 旧版 pilot-1 が完全なら戻る
  assert.deepEqual(L.rollback({ dir, area: 'osaka-sumiyoshi' }).to, 'pilot-1'); assert.equal(cur().version, 'pilot-1'); assert.equal(cur().rolledBackFrom, 'pilot-2');
  assert.throws(() => L.rollback({ dir, area: 'osaka-sumiyoshi' }), /rollback 先なし/);
  for (const bad of ['..', '../x', 'a/b', '', '.hidden', 'a..b']) assert.equal(L.safeSeg(bad), false, bad); assert.equal(L.safeSeg('pilot-1'), true);
  assert.throws(() => L.stage({ dir, master, version: '../evil', allowUnapprovedLocal: true }), /unsafe/);
  const ex = L.extrapolate(L.capacity(inv.items)); assert.match(ex.kind, /ESTIMATE/); assert.equal(ex.measured.sumiyoshiObjects, 37);
  assert.equal(L.CORS_PROPOSAL(['https://x'])[0].AllowedMethods.join(), 'GET,HEAD'); fs.rmSync(dir, { recursive: true });
});
test('gpu-check: SwiftShader/llvmpipe 等のソフトウェア描画は無効、実GPU名は有効。WINDOWS_GPU.md に手順/期待出力/ライセンスゲートがある。--gpu 対応ハーネス', async () => {
  const G = await import('../tools/shared-city/gpu-check.mjs');
  for (const r of ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device))', 'llvmpipe (LLVM 15)', 'Microsoft Basic Render Driver', '']) assert.equal(G.verdict({ renderer: r }).valid, false, r);
  assert.equal(G.verdict({ renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0)' }).valid, true);
  const d = fs.readFileSync(path.join(ROOT, 'docs/shared-city-foundation/WINDOWS_GPU.md'), 'utf8'); for (const k of ['gpu-check.mjs', 'click-test.mjs', 'select-smoke.mjs', '30FPS', '権利ゲート', 'valid', '実GPUなしで']) assert.ok(d.includes(k), k);
  for (const f of ['select-smoke', 'click-test']) assert.match(fs.readFileSync(path.join(ROOT, 'tools/shared-city', f + '.mjs'), 'utf8'), /includes\('--gpu'\)/);
});

// ---- 第5段階: 24区展開準備(ローカル。実R2/外部送信なし) ----
const w24 = () => import('../tools/shared-city/ward24.mjs');
test('24区棚卸し: registry 24区、実測/報告/未取得を区別、権利は未承認のまま、手元に無い区を捏造しない', async () => {
  const W = await w24(), inv = W.buildInventory();
  assert.equal(inv.wardCount, 24); assert.equal(new Set(inv.wards.map((w) => w.code)).size, 24);
  const nishi = inv.wards.find((w) => w.id === 'nishi'), nan = inv.wards.find((w) => w.id === 'minato');
  assert.equal(nishi.status, 'tiles-partial'); assert.equal(nishi.tiledBuildings.value, 3893); assert.match(nishi.tiledBuildings.provenance, /^measured/);
  assert.equal(nishi.buildingsAllWard.value, 12098); assert.match(nishi.buildingsAllWard.provenance, /^reported/);
  assert.equal(nan.status, 'not-acquired'); assert.equal(nan.tiledBuildings.value, 0); assert.equal(nan.tiledBuildings.provenance, 'missing'); assert.equal(nan.tilesets.length, 0);
  assert.ok(inv.wards.every((w) => !w.published && /NOT approved/.test(w.rights)));
  assert.ok(inv.wards.filter((w) => w.status === 'tiles-partial').every((w) => w.coverage > 0 && w.coverage < 1)); // 区全体ではない
});
test('24区: 都市共通原点で region→局所m が名目 500m 格子と整合、区間で canonicalId 衝突なし、区 bbox 重複なし(住吉+西)', async () => {
  const W = await w24(), os = require('node:os'), out = fs.mkdtempSync(path.join(os.tmpdir(), 'w24-')); const r = W.dryRun({ out });
  assert.deepEqual(r.cross.gridInconsistent, []); assert.ok(r.cross.gridChecked >= 20); assert.deepEqual(r.cross.idCollisions, []); assert.deepEqual(r.cross.bboxOverlaps, []);
  const p = W.radToLocal(135.52502 * Math.PI / 180, 34.604208 * Math.PI / 180); assert.ok(Math.abs(p.x) < 1e-6 && Math.abs(p.z) < 1e-6);
});
test('24区 dryrun: 区別名前空間で stage→verify→switch、版更新→rollback、公開ゲートは blocked(localOnly)、既存住吉 manifest と同一 37 asset', async () => {
  const W = await w24(), os = require('node:os'), out = fs.mkdtempSync(path.join(os.tmpdir(), 'w24-')); const r = W.dryRun({ out });
  const s = r.wards.find((x) => x.id === 'sumiyoshi'), n = r.wards.find((x) => x.id === 'nishi');
  assert.equal(s.objects, 37); assert.equal(s.area, 'osaka-sumiyoshi'); assert.ok(s.verify.ok && n.verify.ok); assert.equal(n.area, 'osaka-nishi'); assert.match(n.publishGate, /blocked/);
  assert.equal(r.versionCycle.pointerAfter, 'ward-pilot-1'); assert.equal(r.versionCycle.rollback.rolledBack, true);
  assert.ok(fs.existsSync(path.join(out, 'city-index.json')));
  // fail closed: 未承認 manifest は allowUnapprovedLocal 無しで stage 不可
  const L = await import('../tools/shared-city/r2-layout.mjs'), ts = (await W.discoverTilesets()).nishi[0], { manifest } = W.buildWardManifest({ id: 'nishi', name: '西区', code: '27106', datasetId: 'osaka-nishi' }, ts);
  assert.throws(() => L.stage({ dir: out, master: { manifest, map: new Map() } }), /公開ゲート/);
  // 改ざん: staged asset を壊すと verify NG → switch 拒否
  const area = 'osaka-nishi', f = fs.readdirSync(path.join(out, area, 'ward-pilot-1/a/glb-detail'))[0]; fs.appendFileSync(path.join(out, area, 'ward-pilot-1/a/glb-detail', f), 'x'); assert.equal(L.verify({ dir: out, area, version: 'ward-pilot-1' }).ok, false);
});
test('24区: canonicalId 衝突を fixture で検出(区間の同一 ID)、同一区内の再掲は衝突扱いしない', async () => {
  const W = await w24(), os = require('node:os'), base = fs.mkdtempSync(path.join(os.tmpdir(), 'w24c-')); const mk = (n, ids) => { const d = path.join(base, n); fs.mkdirSync(path.join(d, 'ids'), { recursive: true }); fs.writeFileSync(path.join(d, 'ids/a.json'), JSON.stringify(ids)); fs.writeFileSync(path.join(d, 'ids/b.json'), JSON.stringify(ids.slice(0, 1))); return d; };
  const desc = { leafRegions: [], bbox: { minX: 0, maxX: 1, minZ: 0, maxZ: 1 } };
  const ok = W.crossWardChecks([{ wardId: 'a', dir: mk('a', ['x1', 'x2']), desc }, { wardId: 'b', dir: mk('b', ['y1']), desc: { ...desc, bbox: { minX: 5, maxX: 6, minZ: 5, maxZ: 6 } } }]);
  assert.deepEqual(ok.idCollisions, []); const bad = W.crossWardChecks([{ wardId: 'a', dir: mk('c', ['x1']), desc }, { wardId: 'b', dir: mk('d', ['x1']), desc }]);
  assert.equal(bad.idCollisions.length >= 1, true); assert.deepEqual(bad.bboxOverlaps, [['a', 'b']]);
  assert.equal(W.tileGridConsistent('t_-4_-2', { minX: -2000, maxX: -1500, minZ: -1000, maxZ: -500 }), true); assert.equal(W.tileGridConsistent('t_-4_-2', { minX: 2000, maxX: 2500, minZ: -1000, maxZ: -500 }), false); // 座標ズレを検知
});
test('24区: 区選択→必要区、区横断のキャッシュ(LRU 解放・上限)、自動更新の状態機械(承認前に切替不可)と差分', async () => {
  const W = await w24(), idx = { wards: [{ id: 'a', bboxLocal: { minX: 0, maxX: 1000, minZ: 0, maxZ: 1000 } }, { id: 'b', bboxLocal: { minX: 1100, maxX: 2000, minZ: 0, maxZ: 1000 } }, { id: 'c', bboxLocal: { minX: 9000, maxX: 9500, minZ: 0, maxZ: 1000 } }] };
  assert.deepEqual(W.wardsForView(idx, { minX: 900, maxX: 1000, minZ: 100, maxZ: 200 }, 250), ['a', 'b']); assert.deepEqual(W.wardsForView(idx, { minX: 100, maxX: 200, minZ: 100, maxZ: 200 }, 250), ['a']);
  assert.deepEqual(W.planWardCache(['a', 'b'], ['b', 'c'], 2), { toLoad: ['c'], evict: ['a'], resident: ['b', 'c'] }); assert.deepEqual(W.planWardCache(['a'], ['a'], 1).evict, []);
  let st = 'detected'; for (const e of ['diff', 'build', 'verify', 'approve', 'switch', 'rollback']) st = W.nextUpdateState(st, e); assert.equal(st, 'rolled-back');
  assert.throws(() => W.nextUpdateState('verified', 'switch'), /不正な遷移/); assert.throws(() => W.nextUpdateState('built', 'switch'), /不正な遷移/);
  assert.deepEqual(W.diffInputs({ a: { inputSha: '1' }, b: { inputSha: '2' }, z: { inputSha: '9' } }, { a: { inputSha: '1' }, b: { inputSha: '3' }, n: { inputSha: '4' } }), { rebuild: ['b', 'n'], unchanged: ['a'], removed: ['z'] });
});

// --- Windows 非管理者対応(symlink EPERM 退避)と one-click 起動入口。Windows 実機は未検証(模擬)。
test('linkOrCopy: symlink が EPERM でも hardlink/copy に退避し、内容とサイズが一致する(Windows模擬)', async () => {
  const { linkOrCopy } = await import('../tools/supplement/run-ward-chunks.mjs'); const os = require('node:os');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-link-')); const src = path.join(d, 's.gml'); fs.writeFileSync(src, 'abc');
  const eperm = () => { const e = new Error('EPERM: operation not permitted, symlink'); e.code = 'EPERM'; throw e; };
  const noLink = { ...fs, symlinkSync: eperm, linkSync: eperm, copyFileSync: fs.copyFileSync, statSync: fs.statSync, rmSync: fs.rmSync };
  assert.equal(linkOrCopy(src, path.join(d, 'a.gml'), noLink, 'linux'), 'copy'); assert.equal(fs.readFileSync(path.join(d, 'a.gml'), 'utf8'), 'abc');
  assert.equal(linkOrCopy(src, path.join(d, 'b.gml'), { ...fs, symlinkSync: eperm }, 'linux'), 'hardlink');
  assert.equal(linkOrCopy(src, path.join(d, 'c.gml'), { ...fs, symlinkSync: () => { throw new Error('must not be called'); } }, 'win32'), 'hardlink');
  assert.equal(linkOrCopy(src, path.join(d, 'd.gml'), fs, 'linux'), 'symlink'); // 既存Linux動作は維持
  const other = Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
  assert.throws(() => linkOrCopy(src, path.join(d, 'e.gml'), { ...fs, symlinkSync: () => { throw other; } }, 'linux'), /ENOENT/);
  const bad = { ...fs, symlinkSync: eperm, linkSync: eperm, copyFileSync: (a, b) => fs.writeFileSync(b, 'x') };
  assert.throws(() => linkOrCopy(src, path.join(d, 'f.gml'), bad, 'linux'), /サイズ不一致/);
  fs.rmSync(d, { recursive: true, force: true });
});
test('start-private: 前提チェック・ブラウザ起動コマンド・cmd の安全性(ASCII/127.0.0.1/管理者不要)', async () => {
  const m = await import('../tools/shared-city/start-private.mjs');
  assert.equal(m.checkPrereqs({ nodeVersion: '24.18.0', has: () => true }).length, 0);
  assert.equal(m.checkPrereqs({ nodeVersion: '16.0.0', has: () => false }).length, 2);
  assert.equal(m.openCommand('http://127.0.0.1:1/', 'win32')[0], 'rundll32');
  const cmd = fs.readFileSync(path.join(ROOT, 'start-livecity-private.cmd'), 'utf8'); assert.ok(/^[\x00-\x7f]*$/.test(cmd), 'ASCII only');
  assert.ok(!/runas|reg add|setx|powershell|curl|bitsadmin/i.test(cmd));
  const src = fs.readFileSync(path.join(ROOT, 'tools/shared-city/start-private.mjs'), 'utf8'); assert.ok(/host = '127\.0\.0\.1'/.test(src) && /srv\.listen\(p, host/.test(src)); // 既定ホストは loopback 固定(--host 指定時のみ変更) assert.ok(!/0\.0\.0\.0/.test(src));
  assert.equal(m.DEFAULT_OVERLAY.split(path.sep)[0], 'temp');
});
test('start-private --check-only: overlay 未生成なら生成せず NG(exit 1)', async () => {
  const { spawnSync } = require('node:child_process');
  const r = spawnSync(process.execPath, [path.join(ROOT, 'tools/shared-city/start-private.mjs'), '--check-only'], { cwd: ROOT, encoding: 'utf8' });
  assert.notEqual(r.status, null); if (!fs.existsSync(path.join(ROOT, 'temp/ward-run/sumiyoshi/overlay-merged/manifest.json'))) assert.equal(r.status, 1);
});
test('起動cmd: CRLF・ASCII・ログ/LAST-ERROR/ZIP内検出/入れ子フォルダ検出・括弧ブロック内にパス展開なし・外部送信なし', () => {
  for (const f of ['start-livecity-private.cmd', 'SHOW-LOG.cmd']) {
    const raw = fs.readFileSync(path.join(ROOT, f), 'latin1');
    assert.ok(/^[\x00-\x7f]*$/.test(raw), f + ' ASCII'); assert.ok(!/[^\r]\n/.test(raw), f + ' は全行CRLF'); assert.ok(!/runas|reg add|setx|curl|bitsadmin|Invoke-WebRequest/i.test(raw));
  }
  const cmd = fs.readFileSync(path.join(ROOT, 'start-livecity-private.cmd'), 'latin1');
  for (const k of ['logs\\launcher.log', 'LAST-ERROR.txt', 'notepad', '2>> logs\\launcher.log', '.zip', 'for /d', 'pause']) assert.ok(cmd.includes(k), k);
  // 括弧ブロック内で %~dp0 / %HERE% を展開しない("Program Files (x86)" 等のパスで構文が壊れるため)
  for (const m of cmd.replace(/"[^"\r\n]*"/g, '""').matchAll(/\(([^()\r\n]*)\)/g)) assert.ok(!/%~?dp0|%HERE%/.test(m[1]), m[0]); // 引用内(for の set 等)は安全
  assert.ok(!/^\s*goto /mi.test(cmd) && !/^:/m.test(cmd), 'ラベル/gotoなし(LF改行でも壊れにくい)');
  assert.ok(/gitignore/.test('gitignore') && /^logs\/$/m.test(fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8')), 'logs/ は git 追跡外');
});
test('start-private: ログのredact(ユーザー名/座標/長いID)・旧フォルダ検出と安全コピー・失敗時 LAST-ERROR.txt', async () => {
  const m = await import('../tools/shared-city/start-private.mjs');
  const r = m.redact('C:\\Users\\alice\\x lat=34.6123456 id=0123456789abcdef0123', { home: 'C:\\Users\\alice', user: 'alice' });
  assert.ok(!/alice|34\.6123456|0123456789abcdef/.test(r), r);
  const base = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'lc-mig-'));
  const oldW = path.join(base, 'old', 'livecity-x', 'temp', 'ward-run', 'sumiyoshi'); fs.mkdirSync(path.join(oldW, 'cache-bldg'), { recursive: true });
  fs.writeFileSync(path.join(oldW, 'state.json'), '{}'); fs.writeFileSync(path.join(oldW, 'cache-bldg', 'a.gml'), 'abc');
  const nu = path.join(base, 'new'); fs.mkdirSync(nu);
  const found = m.findOldWorkdirs(nu); assert.deepEqual(found.map((x) => path.resolve(x)), [path.resolve(oldW)]);
  m.importWorkdir(found[0], nu);
  assert.equal(fs.readFileSync(path.join(nu, 'temp/ward-run/sumiyoshi/cache-bldg/a.gml'), 'utf8'), 'abc');
  assert.ok(fs.existsSync(path.join(oldW, 'cache-bldg', 'a.gml')), '元は変更しない');
  // 失敗時: 空リポジトリ風ディレクトリで --check-only → LAST-ERROR.txt が残り exit 1(overlay 無し)
  m.initLog(nu); m.logLine('hello'); m.writeLastError('boom', ['detail']);
  const le = fs.readFileSync(path.join(nu, 'logs', 'LAST-ERROR.txt'), 'utf8'); assert.ok(/boom/.test(le) && /hello/.test(le) && /写真/.test(le));
  fs.rmSync(base, { recursive: true, force: true });
});
test('start-private: stdin が閉じていても確認プロンプトで黙って終了せず exit 1 + LAST-ERROR.txt を残す', () => {
  const { spawnSync } = require('node:child_process');
  const d = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'lc-noin-'));
  // 本物の overlay が無い一時ルートでは preflight が NG → 生成確認プロンプトに到達 → stdin EOF → 中止扱い
  const r = spawnSync(process.execPath, ['-e', `import(${JSON.stringify(require('node:url').pathToFileURL(path.join(ROOT, 'tools/shared-city/start-private.mjs')).href)}).then(m=>m.main([], ${JSON.stringify(d)})).then(c=>process.exit(c))`], { input: '', encoding: 'utf8', timeout: 60000 });
  assert.equal(r.status, 1, r.stdout + r.stderr); assert.ok(fs.existsSync(path.join(d, 'logs', 'LAST-ERROR.txt')));
  fs.rmSync(d, { recursive: true, force: true });
});
