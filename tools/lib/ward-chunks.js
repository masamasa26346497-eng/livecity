// tools/lib/ward-chunks.js  [Issue #77 / 住吉区全域の分割処理]
// 公式N03行政区境界（data/processed/osaka-city/boundaries/administrative-boundaries.json, znorth-neg-v1 のローカルm座標）から、
// 3次メッシュ(約1km)単位のチャンク計画を作る純関数群。ネットワーク不要。形状は出力に含めない（件数・bboxのみ）。
import { toWorld, PLATEAU_PROJECTION, meshCodeOf, meshRectWorld, mesh3Bounds, ringIntersectsRect, bboxRectWorld, planScanFromEval } from './plateau2025-jsonl-extract.js';
import { SupplementInputError } from './supplement-pipeline.js';

export function worldToLonLat(x, z, p = PLATEAU_PROJECTION) {
  return [p.centerLon + x / (Math.cos(p.centerLat * Math.PI / 180) * p.metersPerDegree), p.centerLat - z / p.metersPerDegree];
}

/** N03 records から区のリング（world座標）を取り出す。区コード不一致/公式でない/座標変換規約違いは中断。 */
export function wardRings(boundaryJson, wardCode) {
  const rec = (boundaryJson.records || []).find((r) => r.wardCode === wardCode);
  if (!rec) throw new SupplementInputError('ward-not-found', `wardCode ${wardCode} が境界データに無い`);
  if (rec.boundaryDataStatus !== 'official' || rec.officialBoundary !== true) throw new SupplementInputError('boundary-not-official', '公式N03境界ではない。チャンク計画を作らない', { status: rec.boundaryDataStatus });
  const g = rec.geometry || {};
  if (g.coordinateConvention !== 'znorth-neg-v1' || !Array.isArray(g.rings) || !g.rings.length) throw new SupplementInputError('boundary-bad-geometry', '境界座標規約が znorth-neg-v1 でない');
  return { rings: g.rings, source: boundaryJson.metadata || null, wardName: rec.wardName };
}

export function pointInRing(pt, ring) {
  let ins = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < ((b[0] - a[0]) * (pt[1] - a[1])) / (b[1] - a[1]) + a[0]) ins = !ins;
  }
  return ins;
}
export const pointInWard = (pt, rings) => rings.reduce((n, r) => n + (pointInRing(pt, r) ? 1 : 0), 0) % 2 === 1;

export function ringsBboxLonLat(rings) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const r of rings) for (const [x, z] of r) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
  const nw = worldToLonLat(x0, z0), se = worldToLonLat(x1, z1);
  return [nw[0], se[1], se[0], nw[1]];
}

const polyRingsIntersect = (rings, rect) => rings.some((r) => ringIntersectsRect(r, rect)) || rings.some((r) => pointInRing([(rect.minX + rect.maxX) / 2, (rect.minZ + rect.maxZ) / 2], r));

/**
 * チャンク計画。1チャンク=3次メッシュ1つ（区bboxと区ポリゴンに交差するもの）。評価bboxは メッシュ∩区bbox。
 * 隣接チャンクの評価範囲は互いに重ならないが、planScanFromEval の周辺2タイル(200m)の既存建物走査帯が境界のオーバーラップ帯になる。
 * 区をまたぐ候補の最終採否は「重心が区ポリゴン内」かつ「canonicalId で重複排除」（mergeChunks）で決める。
 */
export function planWardChunks({ rings, regressionBbox = null, lockMeshes = null }) {
  const wb = ringsBboxLonLat(rings);
  const cells = new Set();
  const dLat = 30 / 3600 / 2, dLon = 45 / 3600 / 2;
  for (let lat = wb[1]; lat <= wb[3] + dLat; lat += dLat) for (let lon = wb[0]; lon <= wb[2] + dLon; lon += dLon) cells.add(meshCodeOf(Math.min(lat, wb[3]), Math.min(lon, wb[2])));
  const reg = regressionBbox ? bboxRectWorld(regressionBbox) : null;
  const chunks = [];
  for (const code of [...cells].sort()) {
    const rect = meshRectWorld(code);
    if (!polyRingsIntersect(rings, rect)) continue;
    const b = mesh3Bounds(code);
    const bbox = [Math.max(b.west, wb[0]), Math.max(b.south, wb[1]), Math.min(b.east, wb[2]), Math.min(b.north, wb[3])];
    if (!(bbox[0] < bbox[2] && bbox[1] < bbox[3])) continue;
    const plan = planScanFromEval(bbox);
    const containsRegression = !!reg && !(reg.maxX < rect.minX || reg.minX > rect.maxX || reg.maxZ < rect.minZ || reg.minZ > rect.maxZ);
    chunks.push({ id: code, evalBbox: bbox.map((v) => +v.toFixed(6)), requiredMeshes: plan.requiredMeshes, fetchMeshes: lockMeshes ? plan.requiredMeshes.filter((m) => lockMeshes.has(m)) : plan.requiredMeshes, containsRegressionBbox: containsRegression });
  }
  return { wardBbox: wb.map((v) => +v.toFixed(6)), chunks };
}

/** チャンクの取得見積り（展開後MiB、lock集計）。 */
export function chunkSizeMB(lock, meshes) {
  return +(lock.entries.filter((e) => e.kind === 'bldg' && meshes.includes(e.mesh)).reduce((n, e) => n + e.uncompressedBytes, 0) / 1048576).toFixed(2);
}

/**
 * チャンク間マージ: 区ポリゴン内の重心の棟だけを残し、id(supp:<source>:<uuid>) 重複を除外。件数のみ返す（形状は tiles に入るが呼び出し側で非公開出力）。
 * @param {{tiles:Map<string,object>, ...}} acc
 */
export function mergeBuildings(chunkTileFiles, rings, excludeSourceIds = null, allowedSourceIds = null) {
  const seen = new Set(), tiles = new Map(); let outside = 0, dup = 0, kept = 0, heldByUnion = 0, notClassified = 0;
  const keptSids = new Set(), outsideSids = new Set(), emittedSids = new Set();
  for (const t of chunkTileFiles) for (const b of t.buildings) {
    const id = String(b.id ?? b.sourceId);
    emittedSids.add(String(b.sourceId ?? ''));
    // 他チャンクで matched/hold と判定された sourceId は暫定表示から除外（保守側。unionClasses と同じ規則）
    if (excludeSourceIds && excludeSourceIds.has(String(b.sourceId ?? ''))) { heldByUnion++; continue; }
    // 一意集計(unionClasses)に含まれない sourceId(Overture側の重心判定では区外/未分類)は、変換後fpの重心だけが区内でも暫定表示に出さない(保守側)。
    if (allowedSourceIds && !allowedSourceIds.has(String(b.sourceId ?? ''))) { notClassified++; continue; }
    if (seen.has(id)) { dup++; continue; }
    const pts = (b.fp && b.fp.length) ? b.fp : null; if (!pts) continue;
    const c = [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
    if (!pointInWard(c, rings)) { outside++; outsideSids.add(String(b.sourceId ?? '')); continue; }
    seen.add(id); kept++; keptSids.add(String(b.sourceId ?? ''));
    const k = `${t.tx}_${t.tz}`;
    (tiles.get(k) || tiles.set(k, { tx: t.tx, tz: t.tz, buildings: [] }).get(k)).buildings.push(b);
  }
  return { tiles, kept, outsideWard: outside, duplicates: dup, heldByUnion, notClassified, keptSids, outsideSids, emittedSids };
}

/** チャンク横断で『new 以外』に解決された sourceId の集合（matched/hold が1チャンクでもあれば new にしない）。 */
export function nonNewIds(perChunk) {
  const out = new Set();
  for (const m of perChunk) for (const [id, c] of Object.entries(m)) if (c !== 'new') out.add(id);
  return out;
}

/** Overture GeoJSON から「重心が区ポリゴン内」の feature id 集合（区外=隣接市/区の候補を件数に混ぜない）。形状は返さない。 */
export function inWardCandidateIds(geojson, rings, excludeBbox = null) {
  const ids = new Set(), regIds = new Set(); let total = 0, excluded = 0;
  const ex = excludeBbox ? bboxRectWorld(excludeBbox) : null;
  for (const f of geojson.features || []) {
    total++;
    const g = f.geometry; const ring = g && (g.type === 'Polygon' ? g.coordinates[0] : g.type === 'MultiPolygon' ? g.coordinates[0][0] : null);
    if (!ring || !ring.length || f.id == null) continue;
    const w = ring.map(([lo, la]) => { const q = toWorld(lo, la); return [q.x, q.z]; });
    const c = [w.reduce((n, p) => n + p[0], 0) / w.length, w.reduce((n, p) => n + p[1], 0) / w.length];
    if (!pointInWard(c, rings)) continue;
    if (ex && c[0] >= ex.minX && c[0] <= ex.maxX && c[1] >= ex.minZ && c[1] <= ex.maxZ) { excluded++; regIds.add(String(f.id)); continue; }
    ids.add(String(f.id));
  }
  return { ids, regIds, total, excludedRegression: excluded };
}

/**
 * チャンク横断の一意集計。同じ sourceId が複数チャンクに現れる（チャンク境界をまたぐ建物）ときは1件として数える。
 * 分類が食い違う場合は保守側（matched > hold > new）に倒す＝新規側へ寄せない。
 * @param {Array<{[id:string]: string}>} perChunk  各チャンクの {sourceId: 'matched'|'hold:<reason>'|'new'}
 */
export function unionClasses(perChunk) {
  const rank = (c) => (c === 'matched' ? 2 : c.startsWith('hold') ? 1 : 0);
  const all = new Map(); let seenMulti = 0, conflicts = 0;
  for (const m of perChunk) for (const [id, c] of Object.entries(m)) {
    if (!all.has(id)) { all.set(id, c); continue; }
    seenMulti++;
    const prev = all.get(id); if (prev !== c) conflicts++;
    if (rank(c) > rank(prev)) all.set(id, c);
  }
  const by = { matched: 0, hold: 0, new: 0 }, holdBy = {};
  for (const c of all.values()) { if (c === 'matched') by.matched++; else if (c === 'new') by.new++; else { by.hold++; const r = c.slice(5); holdBy[r] = (holdBy[r] || 0) + 1; } }
  return { unique: all.size, ...by, holdByReason: holdBy, idsInMultipleChunks: seenMulti, classConflicts: conflicts };
}

/**
 * overlay棟数と一意「暫定新規」数の差の内訳(匿名・件数のみ)。一意新規 = 全チャンクで new のみの sourceId。
 * 内訳: overlayに載った / 区外重心(変換後fp)で除外 / overlayファイルに一度も出ていない(再照合で脱落など) / overlayにあるが一意新規でない(逆方向の差)。
 */
export function reconcileOverlay(perChunk, m) {
  const all = new Set(); for (const c of perChunk) for (const id of Object.keys(c)) all.add(id);
  const nonNew = nonNewIds(perChunk);
  const uniqueNew = [...all].filter((id) => !nonNew.has(id));
  let inOverlay = 0, outsideOnly = 0, notEmitted = 0, emittedOtherReason = 0;
  for (const id of uniqueNew) {
    if (m.keptSids.has(id)) inOverlay++;
    else if (!m.emittedSids.has(id)) notEmitted++;
    else if (m.outsideSids.has(id)) outsideOnly++;
    else emittedOtherReason++;
  }
  let keptNotUniqueNew = 0; for (const id of m.keptSids) if (nonNew.has(id) || !all.has(id)) keptNotUniqueNew++;
  return { uniqueNew: uniqueNew.length, inOverlay, outsideCentroidOnly: outsideOnly, notEmittedByRecheck: notEmitted, emittedOtherReason, keptNotUniqueNew, overlayBuildings: m.kept, overlaySourceIds: m.keptSids.size, overlayMinusUniqueSourceIds: m.keptSids.size - uniqueNew.length };
}

// resume 時のキャッシュ整合: state.json の cacheMeshes は「過去に取得した」記録にすぎない。run-all-wards は区ごとに cache-bldg を削除するため、
// 記録だけを信じると実GMLが無いのに「取得済み・被覆済み」と誤認し、既存被覆が欠けた状態で新規候補が過大に出る(福島/住之江で実測)。
// ディスク上の実在(.gml かつ非0バイト)だけを真とする。
export function reconcileCacheMeshes(recorded, filesOnDisk) {
  const present = new Set((filesOnDisk || []).filter((f) => /^\d{8}.*\.gml$/.test(f.name) && f.size > 0).map((f) => f.name.slice(0, 8)));
  const rec = new Set(recorded || []);
  return { cacheMeshes: [...rec].filter((m) => present.has(m)), staleRecorded: [...rec].filter((m) => !present.has(m)) };
}
// チャンクの fetchMeshes のうち、実GMLが揃っていないメッシュ。1つでもあれば「既存被覆を申告できない」ので判定してはならない。
export function missingGmlMeshes(fetchMeshes, gmlNames) {
  const have = new Set((gmlNames || []).map((n) => n.slice(0, 8)));
  return (fetchMeshes || []).filter((m) => !have.has(m));
}
