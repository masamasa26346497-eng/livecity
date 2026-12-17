// tools/lib/plateau2025-source-adapter.js  [Issue #65 / Mission 241B]
// PR#74 の 2025 source.json（mission37h/mission79 形式: ward/wardCode/sourceMeshes/counts{read,inWard,duplicate}）は
// 「件数と出典メタ」だけで形状を持たない。Cesium 3D Tiles も tile_{tx}_{tz}.json ではない。よって直接の差分入力にしない。
// この adapter は「source.json + 明示された WGS84 footprint GeoJSON（元 CityGML gml:id 付き）」の組だけを受理し、
// supplement-pipeline の既存タイル形式（world 座標, z北=負）へ変換する。形状が無い/件数が合わない場合は fail closed。
// 投影は PR#74 の PROJ（public/supplement-layer/projection.js と同一）。
import fs from 'node:fs';
import { SupplementInputError } from './supplement-pipeline.js';
import { makeProjection } from '../../public/supplement-layer/projection.js';

const fin = (v) => typeof v === 'number' && Number.isFinite(v);

/** 必要入力仕様（エラー detail にも載せる） */
export const REQUIRED_INPUT_SPEC = {
  sourceJson: 'PR#74 形式 {ward, wardCode, sourceMeshes[], counts:{read,inWard,duplicate}, source}',
  footprints: 'GeoJSON FeatureCollection(WGS84)。各 Feature.id または properties.canonicalId = gml:id(bldg_*)。geometry は Polygon|MultiPolygon（内周=穴を保持）',
  rule: 'features の一意ID数 == counts.inWard、重複ID 0、不正形状 0 でなければ受理しない（数だけでの採用禁止）',
};

function ringsOf(g) {
  if (!g) return null;
  if (g.type === 'Polygon') return [g.coordinates];
  if (g.type === 'MultiPolygon') return g.coordinates;
  return null;
}

/**
 * @returns {{existing: {id:string, polys:number[][][][], height:number|null, heightSource:string|null}[], meta:object}}
 *   polys = [part][ring][pt]=[x,z] world。外周=ring0、内周=ring1+。
 */
export function loadPlateau2025Footprints({ sourceJsonPath, footprintsPath, proj }) {
  let src, fc;
  try { src = JSON.parse(fs.readFileSync(sourceJsonPath, 'utf-8')); } catch (e) { throw new SupplementInputError('source-json', `cannot read source.json: ${e.code || e.message}`, REQUIRED_INPUT_SPEC); }
  if (!footprintsPath) throw new SupplementInputError('footprints-required', 'source.json は件数のみで形状を持たない。footprint GeoJSON が必須', REQUIRED_INPUT_SPEC);
  try { fc = JSON.parse(fs.readFileSync(footprintsPath, 'utf-8')); } catch (e) { throw new SupplementInputError('footprints-read', `cannot read footprints: ${e.code || e.message}`, REQUIRED_INPUT_SPEC); }
  if (!fc || fc.type !== 'FeatureCollection' || !Array.isArray(fc.features)) throw new SupplementInputError('footprints-shape', 'FeatureCollection ではない', REQUIRED_INPUT_SPEC);
  const inWard = src && src.counts && src.counts.inWard;
  if (!fin(inWard)) throw new SupplementInputError('source-counts', 'source.counts.inWard が無い', REQUIRED_INPUT_SPEC);

  const P = makeProjection(proj);
  const seen = new Set(), existing = []; let invalid = 0, duplicate = 0;
  for (const f of fc.features) {
    const id = f && (f.id ?? (f.properties && f.properties.canonicalId));
    const parts = ringsOf(f && f.geometry);
    const ok = typeof id === 'string' && id && parts && parts.length && parts.every((poly) => Array.isArray(poly) && poly.length && poly.every((r) => Array.isArray(r) && r.length >= 4 && r.every((p) => Array.isArray(p) && fin(p[0]) && fin(p[1]))));
    if (!ok) { invalid++; continue; }
    if (seen.has(id)) { duplicate++; continue; }
    seen.add(id);
    const polys = parts.map((poly) => poly.map((r) => { const ring = r.slice(0, r.length - 1).map(([lon, lat]) => { const l = P.toLocal(lon, lat); return [l.x, l.z]; }); return ring; }));
    const pr = f.properties || {};
    existing.push({ id, polys, height: fin(pr.measuredHeight) ? pr.measuredHeight : null, heightSource: typeof pr.heightSource === 'string' ? pr.heightSource : null });
  }
  const problems = [];
  if (invalid) problems.push(`invalid=${invalid}`);
  if (duplicate) problems.push(`duplicate=${duplicate}`);
  if (existing.length !== inWard) problems.push(`unique ${existing.length} != counts.inWard ${inWard}`);
  if (problems.length) throw new SupplementInputError('footprints-mismatch', `footprint が source.json と整合しない: ${problems.join(', ')}`, { ...REQUIRED_INPUT_SPEC, invalid, duplicate, unique: existing.length, inWard });
  return { existing, meta: { ward: src.ward ?? null, wardCode: src.wardCode ?? null, source: src.source ?? null, sourceMeshes: src.sourceMeshes ?? null, counts: src.counts, uniqueFootprints: existing.length } };
}

/**
 * buildSupplement の existing 引数形式へ変換。coveredTiles = footprint を1棟以上含むタイルのみ
 * （区境・未収録域の周辺は 3x3 規則で no-existing-coverage 保留になる＝fail closed）。
 */
export function toExistingInput(loaded, tileSize = 200) {
  const items = [], coveredTiles = new Set();
  for (const e of loaded.existing) {
    items.push({ id: e.id, polys: e.polys, height: e.height });
    const pts = e.polys.flat(2), xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
    coveredTiles.add(`${Math.floor((Math.min(...xs) + Math.max(...xs)) / 2 / tileSize)},${Math.floor((Math.min(...zs) + Math.max(...zs)) / 2 / tileSize)}`);
  }
  return { items, tileSize, coveredTiles, missingTiles: [], degradedTiles: [], meta: loaded.meta };
}
