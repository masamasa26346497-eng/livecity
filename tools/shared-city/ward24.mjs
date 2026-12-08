// Issue #75 第5段階: 大阪24区展開準備(ローカル専用・読み取り専用の棚卸し + 24区 manifest 設計の純関数 + 小規模 dry-run)。
// 元データの再取得・再変換はしない。既存の成果物(public/mission37b|37h-3dtiles, data/reports の実測)を「読むだけ」。
//   inventory : 24区の所在・版・件数・容量・権利を棚卸し(実測/報告値/未取得を区別)
//   dryrun    : 住吉区 + 代表1区(西区)を区別名前空間で stage→verify→switch→rollback(ローカルのみ・実R2/外部送信なし)
// 使い方: node tools/shared-city/ward24.mjs inventory|dryrun [--out <dir>] [--json <file>]
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { buildManifest, buildUrlMap, sha256 } from './lib.mjs';
import * as R2 from './r2-layout.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export const CITY_SCHEMA = 'livecity-shared-city-index/1';
// 都市共通の局所座標(config/areas/osaka-city.json と住吉 pilot manifest は同一原点)。全区で共有し、区ごとに変えない。
export const CITY_PROJECTION = { clat: 34.604208, clon: 135.52502, metersPerDegree: 111320 };
export const TILE_M = 500;
const rel = (p, root = ROOT) => path.relative(root, p).split(path.sep).join('/');
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const dirBytes = (d) => { let n = 0, c = 0; for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) { const r = dirBytes(p); n += r.bytes; c += r.files; } else { n += fs.statSync(p).size; c++; } } return { bytes: n, files: c }; };

/** 緯度経度(rad) → 局所m(znorth-neg-v1: 北=z負)。lib.localToLonLat の逆変換。 */
export function radToLocal(lonRad, latRad, p = CITY_PROJECTION) { const lon = lonRad * 180 / Math.PI, lat = latRad * 180 / Math.PI; return { x: (lon - p.clon) * Math.cos(p.clat * Math.PI / 180) * p.metersPerDegree, z: (p.clat - lat) * p.metersPerDegree }; }
/** 3D Tiles region [w,s,e,n,..](rad) → 局所m bbox */
export function regionToBbox(r, p = CITY_PROJECTION) { const a = radToLocal(r[0], r[3], p), b = radToLocal(r[2], r[1], p); return { minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x), minZ: Math.min(a.z, b.z), maxZ: Math.max(a.z, b.z) }; }
export const bboxOverlap = (a, b) => a.minX < b.maxX && b.minX < a.maxX && a.minZ < b.maxZ && b.minZ < a.maxZ;
export const bboxUnion = (bs) => bs.reduce((u, b) => u ? { minX: Math.min(u.minX, b.minX), maxX: Math.max(u.maxX, b.maxX), minZ: Math.min(u.minZ, b.minZ), maxZ: Math.max(u.maxZ, b.maxZ) } : { ...b }, null);
/** タイル名 t_<tx>_<tz>(名目 500m 格子)に region 由来 bbox が概ね含まれるか(座標系ズレ検知)。許容は重心割当によるはみ出し。 */
export function tileGridConsistent(name, bbox, tol = 120) { const m = /^t_(-?\d+)_(-?\d+)$/.exec(name); if (!m) return null; const x0 = +m[1] * TILE_M, z0 = +m[2] * TILE_M; return bbox.minX >= x0 - tol && bbox.maxX <= x0 + TILE_M + tol && bbox.minZ >= z0 - tol && bbox.maxZ <= z0 + TILE_M + tol; }

export function loadRegistry(root = ROOT) { return readJson(path.join(root, 'config/wards/registry.json')); }
/** 名前空間: city/ward。キーは安全文字のみ(r2-layout.safeSeg)。区コードは registry の 27xxx。 */
export const wardNamespace = (w) => w.datasetId; // 例 osaka-nishi。既存 pilot の area(osaka-sumiyoshi)と一致=後方互換

/** 区ごとの既存 3D Tiles 成果物を探す(読み取りのみ)。 */
export function discoverTilesets(root = ROOT) {
  const found = {}; const pub = path.join(root, 'public');
  const add = (wardId, o) => { (found[wardId] = found[wardId] || []).push(o); };
  const pilot = path.join(pub, 'mission37b-3dtiles/osaka-sumiyoshi-9tile'); if (fs.existsSync(path.join(pilot, 'tileset.json'))) add('sumiyoshi', { dir: pilot, layersDir: path.join(pub, 'mission37c-layers/osaka-sumiyoshi-9tile'), mission: '37B', partial: true, note: '住吉区 9 タイルのみ(区全体ではない)' });
  const h = path.join(pub, 'mission37h-3dtiles'); if (fs.existsSync(h)) for (const d of fs.readdirSync(h)) { const m = /^(.+)-sample$/.exec(d); if (m && fs.existsSync(path.join(h, d, 'tileset.json'))) add(m[1], { dir: path.join(h, d), layersDir: null, mission: '37H', partial: true, note: 'メッシュ単位の限定取得(区全体ではない)' }); }
  return found;
}
export function describeTileset(t, root = ROOT) {
  const ts = readJson(path.join(t.dir, 'tileset.json')), ex = ts.extras || {}; const du = dirBytes(t.dir);
  const regions = []; (function w(n) { if (n.boundingVolume && n.boundingVolume.region && n.content && n.content.uri && !/^lod\//.test(n.content.uri)) regions.push({ uri: n.content.uri, bbox: regionToBbox(n.boundingVolume.region) }); (n.children || []).forEach(w); })(ts.root);
  let ids = 0, idFiles = 0; const idDir = path.join(t.dir, 'ids'); if (fs.existsSync(idDir)) for (const f of fs.readdirSync(idDir)) { idFiles++; const d = readJson(path.join(idDir, f)); ids += Array.isArray(d) ? d.length : Object.keys(d).length; }
  const src = fs.existsSync(path.join(t.dir, 'source.json')) ? readJson(path.join(t.dir, 'source.json')) : null;
  return { path: rel(t.dir, root), mission: t.mission, dataset: ex.dataset || null, tilesetBuildings: ex.buildings ?? null, tilesetTiles: ex.tiles ?? null, bytesMeasured: du.bytes, filesMeasured: du.files, idSidecarFiles: idFiles, idSidecarEntries: ids, bbox: bboxUnion(regions.map((r) => r.bbox)), leafRegions: regions, sourceText: src && src.source || null, sourceMeshes: src && src.sourceMeshes || null, generatedAt: src && src.generatedAt || null, partial: t.partial, note: t.note };
}

/** 24区の棚卸し。値の出所を explicit に区別: measured(実ファイル実測)/reported(既存 report の記載)/missing(未取得)。 */
export function buildInventory(root = ROOT) {
  const reg = loadRegistry(root); const found = discoverTilesets(root);
  let cls = null; try { cls = readJson(path.join(root, 'data/reports/building-ward-classification.json')); } catch {}
  let published = []; try { published = readJson(path.join(root, 'public/mission40j-3dtiles/published.json')).wards || []; } catch {}
  const pocDir = path.join(root, 'public/__test__/ward-poc/buildings'); const poc = {}; if (fs.existsSync(path.join(pocDir, 'manifest.json'))) for (const d of readJson(path.join(pocDir, 'manifest.json')).datasets) poc[d.id] = { path: rel(path.join(pocDir, d.id), root), buildings: d.buildings, tiles: d.tiles, bytesMeasured: fs.existsSync(path.join(pocDir, d.id)) ? dirBytes(path.join(pocDir, d.id)).bytes : null };
  const wards = reg.wards.map((w) => {
    const t = (found[w.id] || []).map((x) => describeTileset(x, root));
    const total = cls && cls.counts[w.id] != null ? cls.counts[w.id] : null;
    const tiled = t.reduce((s, x) => s + (x.tilesetBuildings || 0), 0);
    const status = t.length ? 'tiles-partial' : poc[w.datasetId] ? 'json-poc-only' : 'not-acquired';
    return { id: w.id, name: w.name, code: w.code, namespace: wardNamespace(w), datasetId: w.datasetId,
      buildingsAllWard: { value: total, provenance: total == null ? 'missing' : 'reported(data/reports/building-ward-classification.json, N03 点内判定, PLATEAU LOD1 584,490棟の分類。原データは repo 外)' },
      tilesets: t, tiledBuildings: { value: tiled, provenance: t.length ? 'measured(tileset.json extras)' : 'missing' }, coverage: total && tiled ? +(tiled / total).toFixed(3) : null,
      tiledBytes: { value: t.reduce((s, x) => s + x.bytesMeasured, 0), provenance: t.length ? 'measured(実ファイル合計。ids/attrs/lod 込み)' : 'missing' },
      jsonPoc: poc[w.datasetId] || null, status, published: published.includes(w.id), rights: published.includes(w.id) ? 'published(published.json)' : 'NOT approved(published.json に未掲載。公開ゲート維持)',
      coordinate: t.length ? 'znorth-neg-v1, 都市共通原点(config/areas/osaka-city.json)' : null, lod: t.length ? 'LOD1 建物(+ lod/ の集約 LOD0)。LOD2 は mission79/80 系の別成果で本 repo には未同梱' : null,
      license: 'PLATEAU 3D都市モデル(国土交通省, CC BY 4.0 相当)。出典表記要。再配布条件は権利ゲート(Mission43/公開承認)で確認済みの範囲のみ', accessible: t.length ? 'repo 内ローカル(読み取り可)' : 'repo 内に無し。元 PLATEAU 27100 ZIP(約 1.3GB)は repo 外・外部取得が必要(本ジョブでは未取得)' };
  });
  const sum = (k) => wards.reduce((s, w) => s + (w[k].value || 0), 0);
  return { schema: 'livecity-ward24-inventory/1', generatedFrom: 'repo read-only', wardCount: wards.length, totals: { buildingsAllWardReported: sum('buildingsAllWard'), tiledBuildingsMeasured: sum('tiledBuildings'), tiledBytesMeasured: sum('tiledBytes'), wardsWithTiles: wards.filter((w) => w.tilesets.length).length, wardsNotAcquired: wards.filter((w) => w.status === 'not-acquired').length }, wards };
}

/** 区 manifest を作る(既存 buildManifest 再利用)。建物タイルのみの区は座標を都市共通原点から継承し、region から bbox を計算。 */
export function buildWardManifest(w, t, version = 'ward-pilot-1') {
  const d = describeTileset(t); const coordinate = t.layersDir ? undefined : { convention: 'znorth-neg-v1', system: 'local-meters', projection: { ...CITY_PROJECTION, note: '都市共通原点を継承(区ごとに変えない)' }, bboxLocal: d.bbox, tileSizeM: TILE_M };
  const m = buildManifest({ tilesDir: t.dir, layersDir: t.layersDir || undefined, version, source: { buildings: 'PLATEAU 3D都市モデル 大阪市 2024 (既存 ' + t.mission + ' 生成物)', note: '元データ再取得なし', partial: t.partial }, coordinate });
  m.area = wardNamespace(w); m.ward = { id: w.id, name: w.name, code: w.code }; m.coordinate = { ...m.coordinate, bboxLocal: m.coordinate.bboxLocal || d.bbox, tilesBboxLocal: d.bbox };
  m.rights = { gate: 'unchanged', publish: 'NOT approved: localhost / 認可済みpreview専用。CDN/R2への実アップロード禁止(Issue #75)' }; return { manifest: m, desc: d };
}

/** 都市ルート index(可変は各区 current.json のみ。index 自体は区一覧と bbox・ポインタキーだけの小さな JSON)。 */
export function buildCityIndex(entries, version = 'city-pilot-1') {
  return { schema: CITY_SCHEMA, city: 'osaka', cityCode: '27100', version, coordinate: { convention: 'znorth-neg-v1', projection: CITY_PROJECTION, tileSizeM: TILE_M }, canonicalIdPolicy: 'bldg_<uuid> 不変。区をまたいで一意(区分類は重心の N03 点内判定で重複なし)',
    wards: entries.map((e) => ({ id: e.ward.id, code: e.ward.code, namespace: e.area, pointerKey: `${e.area}/current.json`, version: e.version, bboxLocal: e.coordinate.tilesBboxLocal, buildings: e.assets.filter((a) => a.kind === 'glb-detail').reduce((s, a) => s + (a.buildings || 0), 0), bytes: e.assets.reduce((s, a) => s + a.bytes, 0), overview: e.overview ? e.overview.url : null })) };
}

/** 検査: canonicalId 衝突(区間)、タイル名の区間重複(名前空間で分離されるので情報のみ)、region と名目格子の整合、区 bbox 重複。 */
export function crossWardChecks(items) { // items: [{ wardId, dir, desc }]
  const seen = new Map(), collisions = []; let total = 0;
  for (const it of items) { const idDir = path.join(it.dir, 'ids'); for (const f of fs.existsSync(idDir) ? fs.readdirSync(idDir) : []) { const d = readJson(path.join(idDir, f)); for (const id of (Array.isArray(d) ? d : Object.keys(d))) { total++; const o = seen.get(id); if (o && o !== it.wardId) collisions.push({ id, wards: [o, it.wardId] }); else seen.set(id, it.wardId); } } }
  // 同一区内で複数 LOD(lod/ の集約 GLB)が同じ ids を指す場合を除くため、同一区の重複は衝突扱いしない
  const grid = []; for (const it of items) for (const r of it.desc.leafRegions) { const name = path.basename(r.uri).replace(/\.glb$/, ''); const ok = tileGridConsistent(name, r.bbox); grid.push({ ward: it.wardId, tile: name, consistent: ok }); }
  const overlaps = []; for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) if (bboxOverlap(items[i].desc.bbox, items[j].desc.bbox)) overlaps.push([items[i].wardId, items[j].wardId]);
  return { idsChecked: total, uniqueIds: seen.size, idCollisions: collisions, gridChecked: grid.length, gridInconsistent: grid.filter((g) => g.consistent === false), bboxOverlaps: overlaps };
}

/** 区選択 → 必要区: 視点 bbox(+margin)と区 bbox が重なる区。viewport 外の区は不要。 */
export function wardsForView(index, view, marginM = 250) { const v = { minX: view.minX - marginM, maxX: view.maxX + marginM, minZ: view.minZ - marginM, maxZ: view.maxZ + marginM }; return index.wards.filter((w) => w.bboxLocal && bboxOverlap(w.bboxLocal, v)).map((w) => w.id); }
/** 区単位キャッシュ: 必要区を保持し、LRU で maxWards まで。解放対象(destroy すべき区)と追加取得を返す純関数。 */
export function planWardCache(loaded, needed, maxWards = 3) {
  const keep = new Set(needed), lru = loaded.filter((w) => !keep.has(w)); // loaded は古い順
  const toLoad = needed.filter((w) => !loaded.includes(w)); const total = new Set([...loaded, ...needed]).size; const evict = [];
  for (const w of lru) { if (total - evict.length <= maxWards) break; evict.push(w); }
  return { toLoad, evict, resident: [...new Set([...loaded.filter((w) => !evict.includes(w)), ...needed])] };
}

/** 自動更新の状態機械(設計のみ。実スケジュール/外部接続なし)。承認前は pointer 切替不可。 */
export const UPDATE_STATES = ['detected', 'diffed', 'built', 'verified', 'approved', 'switched', 'rolled-back'];
export function nextUpdateState(st, ev) {
  const T = { detected: { diff: 'diffed' }, diffed: { build: 'built', noop: 'detected' }, built: { verify: 'verified', fail: 'detected' }, verified: { approve: 'approved', reject: 'detected' }, approved: { switch: 'switched' }, switched: { rollback: 'rolled-back' }, 'rolled-back': { detect: 'detected' } };
  const n = T[st] && T[st][ev]; if (!n) throw new Error(`不正な遷移: ${st} --${ev}-->`); return n;
}
/** 入力版検出 + 差分: 入力(区→{inputSha, buildings})の前回と今回を比較し、再生成が必要な区だけを返す(未変更区は再変換しない)。 */
export function diffInputs(prev, cur) { const changed = [], unchanged = [], added = [], removed = []; for (const k of Object.keys(cur)) { if (!(k in prev)) added.push(k); else if (prev[k].inputSha !== cur[k].inputSha) changed.push(k); else unchanged.push(k); } for (const k of Object.keys(prev)) if (!(k in cur)) removed.push(k); return { rebuild: [...added, ...changed].sort(), unchanged: unchanged.sort(), removed: removed.sort() }; }

export function dryRun({ out, root = ROOT, wardIds = ['sumiyoshi', 'nishi'] } = {}) {
  const reg = loadRegistry(root), found = discoverTilesets(root), res = { noNetwork: true, realR2: false, wards: [], steps: [] }; const entries = [], chk = [];
  fs.mkdirSync(out, { recursive: true });
  for (const id of wardIds) {
    const w = reg.wards.find((x) => x.id === id), ts = found[id] && found[id][0]; if (!w || !ts) { res.wards.push({ id, skipped: '既存タイルが repo に無い(実データ実証未達)' }); continue; }
    const { manifest, desc } = buildWardManifest(w, ts); const map = buildUrlMap(manifest, { tilesDir: ts.dir, layersDir: ts.layersDir || undefined }); const master = { manifest, map };
    if (ts.layersDir) { const pm = readJson(path.join(root, 'public/shared-city-pilot/manifest.json')); manifest.overview = pm.overview; map.set('/' + pm.overview.url, { file: path.join(root, 'public/shared-city-pilot/overview.svg'), sha256: pm.overview.sha256, bytes: pm.overview.bytes }); }
    const st = R2.stage({ dir: out, master, allowUnapprovedLocal: true }), v = R2.verify({ dir: out, area: manifest.area, version: manifest.version }), sw = R2.switchTo({ dir: out, area: manifest.area, version: manifest.version });
    res.wards.push({ id, area: manifest.area, objects: st.objects, put: st.put, verify: { ok: v.ok, expected: v.expected, present: v.present }, switched: sw.switched, publishGate: R2.publishGate(manifest).ok ? 'approved' : 'blocked(localOnly 印)', bytes: R2.capacity(R2.buildInventory(master).items).bytes }); entries.push(manifest); chk.push({ wardId: id, dir: ts.dir, desc });
  }
  const idx = buildCityIndex(entries); fs.writeFileSync(path.join(out, 'city-index.json'), JSON.stringify(idx, null, 1) + '\n'); res.cityIndexWards = idx.wards.length;
  res.cross = crossWardChecks(chk);
  // 版更新+rollback を西区で実演(同一内容の別版名。asset は内容ハッシュ同一=再送 0)
  const n = entries.find((e) => e.ward.id === 'nishi'); if (n) { const ts = found.nishi[0], mm = { manifest: { ...n, version: 'ward-pilot-2' }, map: buildUrlMap(n, { tilesDir: ts.dir }) }; const s2 = R2.stage({ dir: out, master: mm, allowUnapprovedLocal: true }); const sw2 = R2.switchTo({ dir: out, area: n.area, version: 'ward-pilot-2' }); const rb = R2.rollback({ dir: out, area: n.area }); res.versionCycle = { area: n.area, stage2: { put: s2.put, objects: s2.objects }, switch: sw2, rollback: rb, pointerAfter: readJson(path.join(out, n.area, 'current.json')).version }; }
  // 区選択→必要区→解放(住吉+西区の bbox を使った純関数デモ)
  const sb = idx.wards.find((w) => w.id === 'sumiyoshi'), nb = idx.wards.find((w) => w.id === 'nishi'); if (sb && nb) { const at = (b) => ({ minX: (b.minX + b.maxX) / 2 - 100, maxX: (b.minX + b.maxX) / 2 + 100, minZ: (b.minZ + b.maxZ) / 2 - 100, maxZ: (b.minZ + b.maxZ) / 2 + 100 }); const a = wardsForView(idx, at(sb.bboxLocal)), b = wardsForView(idx, at(nb.bboxLocal)); res.crossing = { viewAtSumiyoshi: a, viewAtNishi: b, cache: planWardCache(a, b, 1) }; }
  return res;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const a = process.argv.slice(2), cmd = a[0], opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
  let out; try {
    if (cmd === 'inventory') out = buildInventory();
    else if (cmd === 'dryrun') out = dryRun({ out: path.resolve(opt('out', '/tmp/ward24-staging')) });
    else { console.error('usage: ward24.mjs inventory|dryrun [--out dir] [--json file]'); process.exit(2); }
    const s = JSON.stringify(out, null, 1) + '\n'; if (opt('json')) fs.writeFileSync(opt('json'), s); else process.stdout.write(s);
  } catch (e) { console.error('ERROR: ' + e.message); process.exit(1); }
}
