// Issue #75 第6段階: 既存本体(mission37g-osaka-24ward-mvp.html, ?ext45=1)が読む「45E/45I 配信レイアウト」→ 共通 manifest への読み取り専用アダプタ。
// 描画エンジン・補完ロジック・座標系は一切再実装/変更しない。既存変換済みタイル/レイヤーを「読んで hash 化するだけ」。
//   本体の契約(読み取りで確認済み, docs/shared-city-foundation/INTEGRATION_PLAN.md §1):
//     ext-3dtiles/index.json                 { schema, kind, verified, lod0Wards[], layersWards[{ward}], wards[{ward,wardCode,buildings}] }
//     ext-3dtiles/<ward>/tileset.json|source.json|build-report.json|tiles/*.glb|ids/*|attrs/*|lod/*
//     ext-3dtiles/<ward>/layers/{roads,waterways,parks,railways,labels,layers-report}.json   (45I)
//     ext-3dtiles/_lod0/<code>/tileset.json  (45G)
//   共通版は同じ論理パス(alias)から内容ハッシュ付き URL へ解決する表を持つ。本体 HTML は今回変更しない。
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib';
import { buildManifest, sha256, hashedPath } from './lib.mjs';
import { regionToBbox, bboxUnion, CITY_PROJECTION, TILE_M } from './ward24.mjs';

export const LAYER_FILE_RE = /^(roads|waterways|parks|railways|labels|layers-report)\.json$/; // 45E LAYER_FILES と同一
export const EXT45_SCHEMA = 'livecity.mission45e.preview/1'; // 本体が受け付ける index.json の schema(互換出力用)
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const area = (b) => Math.max(0, b.maxX - b.minX) * Math.max(0, b.maxZ - b.minZ);

/** 座標を持つ JSON(レイヤー)から bbox を計算。{p:[[x,z]..]} / {rings|coords|polygon} を再帰的に探索。非数/巨大値は invalid として数える。 */
export function layerBbox(json, within) {
  let inside = 0, minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, pts = 0, invalid = 0;
  const visit = (v) => {
    if (!Array.isArray(v)) return;
    if (v.length === 2 && typeof v[0] === 'number' && typeof v[1] === 'number') { pts++; if (!Number.isFinite(v[0]) || !Number.isFinite(v[1]) || Math.abs(v[0]) > 200000 || Math.abs(v[1]) > 200000) { invalid++; return; } if (within && v[0] >= within.minX && v[0] <= within.maxX && v[1] >= within.minZ && v[1] <= within.maxZ) inside++; minX = Math.min(minX, v[0]); maxX = Math.max(maxX, v[0]); minZ = Math.min(minZ, v[1]); maxZ = Math.max(maxZ, v[1]); return; }
    for (const x of v) visit(x);
  };
  for (const f of json.features || []) for (const k of ['p', 'rings', 'coords', 'polygon', 'pos']) if (f[k]) visit(f[k]);
  return pts ? { bbox: { minX, maxX, minZ, maxZ }, points: pts, invalid, inside } : { bbox: null, points: 0, invalid: 0, inside: 0 };
}

/**
 * 建物と道路等の位置ずれゲート(判定のみ。座標は変換しない)。
 *   - レイヤーが宣言する coordinateConvention があれば znorth-neg-v1 であること
 *   - 座標が局所m として妥当(invalid 0)
 *   - 全レイヤー: 頂点のうち建物 bbox(+marginM*2)内にある割合 >= minInside(符号反転/別原点は大半が外れる)
 *   - 道路(全域に張る密なレイヤー): 建物 bbox の面積のうち道路 bbox に含まれる割合 >= minCoverage(河川等は疎なので面積では判定しない)
 *   北=+z 等の符号反転・lon/lat 混入・別原点は、ここで coverage 0 / invalid>0 となり fail する。
 */
export function alignmentGate({ buildingBbox, layers, minCoverage = 0.9, minInside = 0.8, marginM = TILE_M / 2 }) {
  const out = { pass: true, reasons: [], layers: {} };
  if (!buildingBbox) { out.pass = false; out.reasons.push('building-bbox-missing'); return out; }
  for (const [name, j] of Object.entries(layers)) {
    if (name === 'layers-report' || name === 'labels') continue; // 座標を持たない/点のみは対象外(labels は p 点を持つが帯域確認のため roads 等で判定)
    const win = { minX: buildingBbox.minX - marginM * 2, maxX: buildingBbox.maxX + marginM * 2, minZ: buildingBbox.minZ - marginM * 2, maxZ: buildingBbox.maxZ + marginM * 2 }; const r = layerBbox(j, win), res = { count: j.count ?? (j.features || []).length, points: r.points, invalid: r.invalid, convention: j.coordinateConvention || null };
    if (j.coordinateConvention && j.coordinateConvention !== 'znorth-neg-v1') { out.pass = false; out.reasons.push(`${name}:convention=${j.coordinateConvention}`); }
    if (r.invalid) { out.pass = false; out.reasons.push(`${name}:invalid-coords=${r.invalid}`); }
    if (r.bbox) {
      const inter = { minX: Math.max(r.bbox.minX - marginM, buildingBbox.minX), maxX: Math.min(r.bbox.maxX + marginM, buildingBbox.maxX), minZ: Math.max(r.bbox.minZ - marginM, buildingBbox.minZ), maxZ: Math.min(r.bbox.maxZ + marginM, buildingBbox.maxZ) };
      res.bbox = r.bbox; res.coverage = +(area(inter) / (area(buildingBbox) || 1)).toFixed(3); res.insideFrac = +(r.inside / r.points).toFixed(3);
      if (res.insideFrac < minInside) { out.pass = false; out.reasons.push(`${name}:insideFrac=${res.insideFrac}<${minInside}`); }
      if (name === 'roads' && res.coverage < minCoverage) { out.pass = false; out.reasons.push(`${name}:coverage=${res.coverage}<${minCoverage}`); }
    } else if (res.count > 0) { out.pass = false; out.reasons.push(`${name}:no-coordinates`); }
    out.layers[name] = res;
  }
  return out;
}

function addAsset(assets, kind, src, abs, meta) {
  const buf = fs.readFileSync(abs), h = sha256(buf), ext = path.extname(src);
  assets.push({ id: `${kind}:${src}`, kind, src, url: hashedPath(kind, h, ext), sha256: h, bytes: buf.length, gzipBytes: zlib.gzipSync(buf, { level: 9 }).length, ...meta });
}
const walkFiles = (d, base = '') => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walkFiles(path.join(d, e.name), base + e.name + '/') : [base + e.name]);

/**
 * 1区の既存 45E/45I 成果物から共通 manifest を作る(読み取りのみ)。
 *   tilesDir  : <ward>/ (tileset.json, tiles/, ids/, attrs/, lod/, source.json?, build-report.json?)
 *   layersDir : 45I の <ward>/layers/ か 37C の束(roads.json 等。manifest.json の有無は問わない)。省略可
 *   lod0Dir   : 45G の _lod0/<code>/(tileset.json + GLB)。省略可
 * aliases: 本体が使う論理パス → asset id。共通版の配信/アダプタは alias から hash URL を解決する。
 */
export function adaptExt45Ward({ ward, tilesDir, layersDir, lod0Dir, version = 'ext45-adapt-1', datasetId }) {
  const base = buildManifest({ tilesDir, version, source: { buildings: 'PLATEAU 3D都市モデル 大阪市 2024(既存 45D/45E 変換済み。再変換なし)', adapter: 'ext45-adapter', partial: undefined }, coordinate: { convention: 'znorth-neg-v1', system: 'local-meters', projection: { ...CITY_PROJECTION, note: '都市共通原点を継承(区ごとに変えない)' } } });
  const ts = readJson(path.join(tilesDir, 'tileset.json')); const regions = [];
  (function w(n) { if (n.boundingVolume && n.boundingVolume.region && n.content && n.content.uri && !/^lod\//.test(n.content.uri)) regions.push(regionToBbox(n.boundingVolume.region)); (n.children || []).forEach(w); })(ts.root);
  const bbox = bboxUnion(regions); const assets = base.assets; const aliases = {}; const pre = `ext-3dtiles/${ward.id}/`;
  addAsset(assets, 'tileset', 'tileset.json', path.join(tilesDir, 'tileset.json'), {});
  for (const f of ['source.json', 'build-report.json']) if (fs.existsSync(path.join(tilesDir, f))) addAsset(assets, 'meta', f, path.join(tilesDir, f), {});
  const layerJson = {};
  if (layersDir) for (const f of fs.readdirSync(layersDir).filter((x) => LAYER_FILE_RE.test(x)).sort()) { const j = readJson(path.join(layersDir, f)); layerJson[f.replace(/\.json$/, '')] = j; addAsset(assets, 'layer', f, path.join(layersDir, f), { layer: f.replace(/\.json$/, ''), count: j.count ?? (j.features || []).length }); }
  if (layersDir && fs.existsSync(path.join(layersDir, 'attrs')) && !fs.existsSync(path.join(tilesDir, 'attrs'))) for (const f of fs.readdirSync(path.join(layersDir, 'attrs')).sort()) addAsset(assets, 'attrs', 'attrs/' + f, path.join(layersDir, 'attrs', f), { fromLayersDir: true }); // 37C 束は attrs を layers 側に持つ
  if (lod0Dir && fs.existsSync(path.join(lod0Dir, 'tileset.json'))) for (const f of walkFiles(lod0Dir)) addAsset(assets, 'lod0', 'lod0/' + f, path.join(lod0Dir, f), {});
  assets.sort((a, b) => a.id.localeCompare(b.id));
  for (const a of assets) {
    if (a.kind === 'glb-detail' || a.kind === 'glb-coarse' || a.kind === 'ids' || a.kind === 'attrs' || a.kind === 'tileset' || a.kind === 'meta') aliases[pre + a.src] = a.id;
    else if (a.kind === 'layer') aliases[pre + 'layers/' + a.src] = a.id;
    else if (a.kind === 'lod0') aliases[`ext-3dtiles/_lod0/${ward.code}/${a.src.slice(5)}`] = a.id;
  }
  const kinds = (k) => assets.filter((a) => a.kind === k);
  const gate = layersDir ? alignmentGate({ buildingBbox: bbox, layers: layerJson }) : { pass: null, reasons: ['layers-not-supplied(未検証)'], layers: {} };
  const manifest = { ...base, area: datasetId || `osaka-${ward.id}`, ward: { id: ward.id, name: ward.name, code: ward.code }, assets,
    coordinate: { ...base.coordinate, bboxLocal: bbox, tilesBboxLocal: bbox, tileSizeM: TILE_M },
    totals: { ...base.totals, tileset: kinds('tileset').reduce((s, a) => s + a.bytes, 0), layers: kinds('layer').reduce((s, a) => s + a.bytes, 0), lod0: kinds('lod0').reduce((s, a) => s + a.bytes, 0) },
    viewerContract: { host: 'public/mission37g-osaka-24ward-mvp.html', indexSchema: EXT45_SCHEMA, aliasPrefix: 'ext-3dtiles/', hasLayers: kinds('layer').length > 0, hasLod0: kinds('lod0').length > 0, supplement: 'maps/supplement は別レイヤー(?supplement=1)。本アダプタは補完建物を生成/変更しない。canonicalId・bldg_ID は不変' },
    aliases, alignmentGate: gate };
  manifest.source.partial = ts.extras && ts.extras.partial !== undefined ? ts.extras.partial : undefined;
  return { manifest, buildings: (ts.extras && ts.extras.buildings) ?? null };
}

/** 本体の ext-3dtiles/index.json 互換 JSON を共通 manifest から再構成する(verified は常に false。24/24 証明は 45D proof の責務で、共通版は主張しない)。 */
export function ext45IndexFrom(adapted) {
  return { schema: EXT45_SCHEMA, kind: 'local-only', verified: false, lod0Wards: adapted.filter((a) => a.manifest.viewerContract.hasLod0).map((a) => a.manifest.ward.code), layersWards: adapted.filter((a) => a.manifest.viewerContract.hasLayers).map((a) => ({ ward: a.manifest.ward.id })), wards: adapted.map((a) => ({ ward: a.manifest.ward.id, wardCode: a.manifest.ward.code, buildings: a.buildings })) };
}

/** alias(本体の論理パス)→ 共通版 hash URL。未登録/不正パスは null(fail closed)。 */
export function resolveAlias(manifest, logicalPath) {
  if (typeof logicalPath !== 'string' || logicalPath.includes('..') || logicalPath.includes('\\') || logicalPath.includes('\0')) return null;
  const id = manifest.aliases[logicalPath]; const a = id && manifest.assets.find((x) => x.id === id); return a ? { url: a.url, sha256: a.sha256, bytes: a.bytes } : null;
}
