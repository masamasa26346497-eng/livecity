// Issue #75 共通都市基盤 Phase 1: manifest 生成・配信アダプタの純関数群(ネットワーク不要)。
// 既存の静的成果物(3D Tiles GLB / 37C レイヤー)を「読むだけ」。元ファイルは変更しない。
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import zlib from 'node:zlib';

export const SCHEMA = 'livecity-shared-city-manifest/1';
export const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
/** version/hash 付き URL。内容が変われば URL が変わる → immutable キャッシュ可。 */
export const hashedPath = (kind, hash, ext) => `a/${kind}/${hash.slice(0, 16)}${ext}`;
export const localToLonLat = (x, z, p) => ({ lon: p.clon + x / (Math.cos(p.clat * Math.PI / 180) * p.metersPerDegree), lat: p.clat - z / p.metersPerDegree });

/** 4x4 列優先行列の積 a*b(3D Tiles の transform 合成: 親 × 子) */
export function mul4(a, b) { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; }
const I4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

export function walkTileset(tileset) {
  // 親→子の transform を持つタイルを、content ごとにフラット化(LOD と親子関係を保持)
  const out = [];
  (function w(n, parent, depth, acc) {
    const world = n.transform ? mul4(acc, n.transform) : acc; // 親からの累積 = glTF をローカル→ECEF に置く modelMatrix
    const e = { uri: n.content && n.content.uri, depth, parent, region: n.boundingVolume && n.boundingVolume.region, geometricError: n.geometricError, transform: n.transform || null, modelMatrix: world, extras: n.extras || null };
    if (e.uri) out.push(e);
    (n.children || []).forEach((c) => w(c, e.uri || parent, depth + 1, world));
  })(tileset.root, null, 0, I4);
  return out;
}

export function buildManifest({ tilesDir, layersDir, version, source, coordinate }) {
  const ts = JSON.parse(fs.readFileSync(path.join(tilesDir, 'tileset.json'), 'utf8'));
  const lm = layersDir ? JSON.parse(fs.readFileSync(path.join(layersDir, 'manifest.json'), 'utf8')) : null; // layersDir 省略=建物タイルのみの区(24区拡張)
  const assets = [];
  const add = (kind, rel, abs, meta) => {
    const buf = fs.readFileSync(abs);
    const ext = path.extname(rel);
    assets.push({ id: `${kind}:${rel}`, kind, src: rel, url: hashedPath(kind, sha256(buf), ext), sha256: sha256(buf), bytes: buf.length, gzipBytes: zlib.gzipSync(buf, { level: 9 }).length, ...meta });
  };
  const tiles = walkTileset(ts);
  for (const t of tiles) {
    const lod = /^lod\//.test(t.uri) ? 'coarse' : 'detail';
    const ex = t.extras || {};
    add(lod === 'coarse' ? 'glb-coarse' : 'glb-detail', t.uri, path.join(tilesDir, t.uri), {
      lod, parent: t.parent, regionRad: t.region, geometricError: t.geometricError, modelMatrix: t.modelMatrix,
      buildings: ex.buildings || null, idsUrlSrc: ex.idsUri || null, tile: ex.tx !== undefined ? { tx: ex.tx, tz: ex.tz } : null,
    });
  }
  for (const t of tiles) { const ex = t.extras && t.extras.idsUri; if (ex) add('ids', ex, path.join(tilesDir, ex), { forTile: t.uri }); }
  for (const l of lm ? lm.layers : []) add('layer', l.file, path.join(layersDir, l.file), { layer: l.layer, count: l.count });
  const attrDir = path.join(layersDir || tilesDir, 'attrs');
  if (fs.existsSync(attrDir)) for (const f of fs.readdirSync(attrDir).sort()) add('attrs', 'attrs/' + f, path.join(attrDir, f), {});
  assets.sort((a, b) => a.id.localeCompare(b.id));
  const totals = (k) => assets.filter((a) => a.kind === k).reduce((s, a) => s + a.bytes, 0);
  const manifest = {
    schema: SCHEMA, version, area: ts.extras && ts.extras.dataset || 'osaka-sumiyoshi',
    coordinate: lm ? { convention: lm.coordinateConvention, system: lm.coordinateSystem, projection: lm.projection, bboxLocal: lm.bboxLocal, tileSizeM: lm.buildingTileRange && lm.buildingTileRange.tileSize } : (coordinate || null),
    canonicalId: { policy: 'building.id unchanged (bldg_<uuid>)', sidecar: 'ids/*.json', note: 'GLB 内 EXT_structural_metadata canonicalId と同値。共通版でも書き換えない' },
    source, rights: { gate: 'unchanged', publish: 'NOT approved: localhost / 認可済みpreview専用。CDN/R2への実アップロード禁止(Issue #75)' },
    lodPolicy: { overview: 'overview.svg (固定俯瞰・GPU不要・クリックで範囲選択)', coarse: 'glb-coarse (LOD0/bbox 集約)', detail: 'glb-detail (実建物 LOD1/2 相当、選択範囲のみ)' },
    totals: { glbCoarse: totals('glb-coarse'), glbDetail: totals('glb-detail'), layers: totals('layer'), attrs: totals('attrs'), ids: totals('ids') },
    assets,
  };
  return manifest;
}

/** 内容アドレス化したファイル群 → 実ファイル解決マップ(配信アダプタの共通部)。 */
export function buildUrlMap(manifest, roots) {
  const m = new Map();
  for (const a of manifest.assets) {
    const root = a.kind.startsWith('glb') || a.kind === 'ids' || !roots.layersDir ? roots.tilesDir : roots.layersDir;
    m.set('/' + a.url, { file: path.join(root, a.src), sha256: a.sha256, bytes: a.bytes });
  }
  return m;
}

/** 配信アダプタ(ローカル静的HTTP)。R2/CDN は同じ Cache-Control/ETag 契約を設定で再現する(docs 参照)。 */
export function cacheHeaders(urlPath) {
  if (/^\/a\//.test(urlPath)) return { 'Cache-Control': 'public, max-age=31536000, immutable' }; // 内容ハッシュ URL
  if (/manifest\.json$/.test(urlPath)) return { 'Cache-Control': 'public, max-age=60, must-revalidate' }; // 版切替点だけ短命
  return { 'Cache-Control': 'public, max-age=300' };
}
export function pickEncoding(acceptEncoding = '') { return /\bbr\b/.test(acceptEncoding) ? 'br' : /\bgzip\b/.test(acceptEncoding) ? 'gzip' : null; }
export function compress(buf, enc) { return enc === 'br' ? zlib.brotliCompressSync(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }) : zlib.gzipSync(buf, { level: 6 }); }
export const COMPRESSIBLE = /\.(json|svg|html|js|css)$/; // GLB は meshopt/draco 無しの場合も gzip で一定削減できるが、CPU/効果を別計測するため opt-in
