// tools/lib/plateau2025-jsonl-extract.js  [Issue #65 / Mission 241D]
// 正規 PLATEAU 2025 の「変換前」中間成果(PR#74 tools/mission36k-convert-citygml-runtime.mjs が出す JSONL)から、
// 指定 bbox と交差する建物を抽出し、supplement-pipeline の existing 入力へ渡す小さなオフライン処理。
//
// 入力(PR#74 HEAD 1a535a6 のコード読取で確認した実形式。実データ現物は未取得):
//   JSONL 1行=1建物 {id(=gml:id), fp:[[x,z]..](world m, 閉じ点なし, znorth-neg-v1), z0, dz, h, heightSource, footprintSource,
//                    sourceMesh(8桁3次メッシュ), sourceFile, coordinateConvention:'znorth-neg-v1', usage, ward}
//   投影は config/areas/osaka-city.json の projection(centerLat 34.604208, centerLon 135.52502, mpd 111320)= PR#74 PROJ と同一。
//   <jsonl>.report.json = {stats:{files, buildingElements, converted, duplicateIds, skipped:{理由:件数}, ...}}
// 重要な制約(コード読取の事実):
//   - 変換器は建物ごとに「面積最大の1リング」だけを fp に残す。内周(中庭の穴)と BuildingPart 分棟は JSONL に無い。
//     → holesAvailable=false。穴は塗りつぶしとして扱われ、中庭内の候補は「既存と重なる」側(重複/保留)に倒れる(誤追加しない側)。
//     将来 record.rings=[outer,hole..] が付けばそれを保持する。
//   - 変換器は no-footprint/invalid-footprint/self-intersection を JSONL から落とす(位置情報なし)。skipped>0 なら既定で fail closed。
// 走査範囲の扱い(「未走査=新規」にしない):
//   coveredTiles = 「scan bbox の内側」かつ「宣言した完全取得メッシュの和集合の内側」にある tileSize 格子のみ。
//   bbox 外・宣言外メッシュ・不良レコードを含むメッシュの領域は covered に入らず、周辺候補は no-existing-coverage で保留される。
//   境界をまたぐ棟は切り取らず全形状を保持する(bbox と交差すれば採用)。
import fs from 'node:fs';
import readline from 'node:readline';
import { SupplementInputError } from './supplement-pipeline.js';

export const PLATEAU_PROJECTION = Object.freeze({ centerLat: 34.604208, centerLon: 135.52502, metersPerDegree: 111320 });
const fin = (v) => typeof v === 'number' && Number.isFinite(v);

export function toWorld(lon, lat, p = PLATEAU_PROJECTION) {
  return { x: (lon - p.centerLon) * Math.cos(p.centerLat * Math.PI / 180) * p.metersPerDegree, z: -(lat - p.centerLat) * p.metersPerDegree };
}
/** 3次メッシュ(8桁)の WGS84 範囲。PR#74 mission79-run.mjs mesh3Bounds と同式。 */
export function mesh3Bounds(code) {
  const s = String(code);
  if (!/^\d{8}$/.test(s)) throw new SupplementInputError('bad-mesh', `bad mesh code ${code}`);
  const south = Number(s.slice(0, 2)) / 1.5 + Number(s[4]) * (5 / 60) + Number(s[6]) * (30 / 3600);
  const west = Number(s.slice(2, 4)) + 100 + Number(s[5]) * (7.5 / 60) + Number(s[7]) * (45 / 3600);
  return { south, west, north: south + 30 / 3600, east: west + 45 / 3600 };
}
/** world 軸平行矩形 {minX,maxX,minZ,maxZ}（znorth-neg: 北が z 小）。 */
export function meshRectWorld(code) {
  const b = mesh3Bounds(code), a = toWorld(b.west, b.north), c = toWorld(b.east, b.south);
  return { minX: a.x, maxX: c.x, minZ: a.z, maxZ: c.z };
}
export function bboxRectWorld([minLon, minLat, maxLon, maxLat]) {
  if (![minLon, minLat, maxLon, maxLat].every(fin) || !(minLon < maxLon) || !(minLat < maxLat)) throw new SupplementInputError('bad-bbox', 'bbox must be minLon,minLat,maxLon,maxLat with min<max');
  const a = toWorld(minLon, maxLat), c = toWorld(maxLon, minLat);
  return { minX: a.x, maxX: c.x, minZ: a.z, maxZ: c.z };
}

const inRect = (p, r) => p[0] >= r.minX && p[0] <= r.maxX && p[1] >= r.minZ && p[1] <= r.maxZ;
function segHitsSeg(a, b, c, d) {
  const o = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  const on = (p, q, r) => Math.min(p[0], q[0]) <= r[0] && r[0] <= Math.max(p[0], q[0]) && Math.min(p[1], q[1]) <= r[1] && r[1] <= Math.max(p[1], q[1]);
  const o1 = o(a, b, c), o2 = o(a, b, d), o3 = o(c, d, a), o4 = o(c, d, b);
  if (o1 !== o2 && o3 !== o4) return true;
  return (o1 === 0 && on(a, b, c)) || (o2 === 0 && on(a, b, d)) || (o3 === 0 && on(c, d, a)) || (o4 === 0 && on(c, d, b));
}
function pointInRing(pt, ring) {
  let ins = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < ((b[0] - a[0]) * (pt[1] - a[1])) / (b[1] - a[1]) + a[0]) ins = !ins;
  }
  return ins;
}
/** 外周リングと矩形の厳密な交差（接触も交差）。頂点包含・矩形角の包含・辺交差のいずれか。重心では判定しない。 */
export function ringIntersectsRect(ring, r) {
  if (ring.some((p) => inRect(p, r))) return true;
  const corners = [[r.minX, r.minZ], [r.maxX, r.minZ], [r.maxX, r.maxZ], [r.minX, r.maxZ]];
  if (corners.some((c) => pointInRing(c, ring))) return true;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    for (let k = 0; k < 4; k++) if (segHitsSeg(a, b, corners[k], corners[(k + 1) % 4])) return true;
  }
  return false;
}

function recordRings(rec) {
  const ok = (r) => Array.isArray(r) && r.length >= 3 && r.every((p) => Array.isArray(p) && fin(p[0]) && fin(p[1]));
  if (Array.isArray(rec.rings) && rec.rings.length && rec.rings.every(ok)) return { rings: rec.rings, holes: rec.rings.length > 1 };
  if (ok(rec.fp)) return { rings: [rec.fp], holes: false };
  return null;
}

/** 矩形 t が rect 群の和集合に完全に含まれるか（メッシュ辺で分割した小区画の中心がいずれかに入るか）。 */
export function rectInUnion(t, rects) {
  const xs = new Set([t.minX, t.maxX]), zs = new Set([t.minZ, t.maxZ]);
  for (const r of rects) { for (const x of [r.minX, r.maxX]) if (x > t.minX && x < t.maxX) xs.add(x); for (const z of [r.minZ, r.maxZ]) if (z > t.minZ && z < t.maxZ) zs.add(z); }
  // 隣接メッシュの共有辺は別々に投影計算されるため浮動小数の誤差(~1e-12m)で僅かにずれる。その極薄の隙間セルを「未被覆」と誤判定すると、
  // メッシュ継ぎ目をまたぐタイルが全て未被覆になる(福島/西の判定不能チャンクの原因)。EPS未満の幅のセルは判定から除く。
  const SEAM_EPS = 1e-4;
  const X = [...xs].sort((a, b) => a - b), Z = [...zs].sort((a, b) => a - b);
  for (let i = 0; i + 1 < X.length; i++) for (let j = 0; j + 1 < Z.length; j++) {
    if (X[i + 1] - X[i] < SEAM_EPS || Z[j + 1] - Z[j] < SEAM_EPS) continue;
    const c = [(X[i] + X[i + 1]) / 2, (Z[j] + Z[j + 1]) / 2];
    if (!rects.some((r) => inRect(c, r))) return false;
  }
  return true;
}

const worldToLonLat = (x, z, p = PLATEAU_PROJECTION) => [p.centerLon + x / (Math.cos(p.centerLat * Math.PI / 180) * p.metersPerDegree), p.centerLat - z / p.metersPerDegree];
export function meshCodeOf(lat, lon) {
  const p = Math.floor(lat * 1.5), a = lat * 1.5 - p, q = Math.floor(a * 8), b = a * 8 - q, r = Math.floor(b * 10);
  const u = Math.floor(lon) - 100, f = lon - Math.floor(lon), v = Math.floor(f * 8), g = f * 8 - v, w = Math.floor(g * 10);
  return `${p}${u}${q}${v}${r}${w}`;
}
/**
 * 評価 bbox（候補を判定したい範囲）から、判定に必要な「走査範囲」を導出する。
 * buildSupplement は 候補タイル＋8近傍 がすべて covered のときだけ判定するため、
 * 走査範囲は 評価範囲が触れるタイル格子を外側へ 2 タイル分（covered 化の1 + 3×3近傍の1）広げた矩形になる。
 * 走査 bbox == 評価 bbox のままだと、400m 評価域 × 200m タイルでは判定可能タイルが 0 になり全件が no-existing-coverage で保留される。
 */
export function planScanFromEval(evalBbox, tileSize = 200) {
  const e = bboxRectWorld(evalBbox);
  const scan = { minX: (Math.floor(e.minX / tileSize) - 1) * tileSize, maxX: (Math.floor(e.maxX / tileSize) + 2) * tileSize, minZ: (Math.floor(e.minZ / tileSize) - 1) * tileSize, maxZ: (Math.floor(e.maxZ / tileSize) + 2) * tileSize };
  const nw = worldToLonLat(scan.minX, scan.minZ), se = worldToLonLat(scan.maxX, scan.maxZ);
  const scanBbox = [nw[0], se[1], se[0], nw[1]];
  const meshes = new Set(), sLat = 30 / 3600 / 2, sLon = 45 / 3600 / 2;
  for (let lat = scanBbox[1]; lat < scanBbox[3] + sLat; lat += sLat) for (let lon = scanBbox[0]; lon < scanBbox[2] + sLon; lon += sLon) meshes.add(meshCodeOf(Math.min(lat, scanBbox[3]), Math.min(lon, scanBbox[2])));
  return { evalRect: e, scanRect: scan, scanBbox, requiredMeshes: [...meshes].sort(), tileSize };
}
const rectContains = (o, i) => o.minX <= i.minX + 1e-6 && o.maxX >= i.maxX - 1e-6 && o.minZ <= i.minZ + 1e-6 && o.maxZ >= i.maxZ - 1e-6;

export const REQUIRED_JSONL_SPEC = {
  jsonl: 'mission36k-convert-citygml-runtime の出力 JSONL（1行1建物 {id, fp|rings, sourceMesh, coordinateConvention:"znorth-neg-v1", h, heightSource}）',
  report: '<jsonl>.report.json（stats.files/converted/duplicateIds/skipped）。skipped>0 は既定で受理しない',
  scan: 'scanBbox=[minLon,minLat,maxLon,maxLat], scanMeshes=[8桁メッシュ..]（その全 CityGML を変換済みと宣言するもの）',
};

/**
 * @param {{jsonlPath:string, reportPath:string, scanBbox:number[], scanMeshes:string[], tileSize?:number, acceptConverterSkips?:boolean}} o
 * @returns {Promise<{items, tileSize, coveredTiles:Set<string>, missingTiles:[], degradedTiles:object[], meta:object, stats:object, manifestRef:object}>}
 */
export async function extractPlateau2025Existing(o) {
  const { jsonlPath, reportPath, evalBbox, scanMeshes, tileSize = 200, acceptConverterSkips = false, quarantineSelfIntersections = false } = o || {};
  let scanBbox = o && o.scanBbox, plan = null;
  if (evalBbox) {
    if (!(tileSize > 0)) throw new SupplementInputError('bad-tile-size', 'tileSize must be > 0');
    plan = planScanFromEval(evalBbox, tileSize);
    if (scanBbox) { if (!rectContains(bboxRectWorld(scanBbox), plan.scanRect)) throw new SupplementInputError('scan-bbox-too-small', '指定 scanBbox が 評価範囲＋周辺2タイルを含まない。判定可能範囲が空になるため受理しない', { required: plan.scanBbox }); }
    else scanBbox = plan.scanBbox;
  }
  if (!jsonlPath || !reportPath) throw new SupplementInputError('jsonl-required', 'jsonlPath と reportPath が必須（件数だけ・形状なしでは採用しない）', REQUIRED_JSONL_SPEC);
  if (!Array.isArray(scanMeshes) || !scanMeshes.length) throw new SupplementInputError('scan-meshes-required', 'scanMeshes（完全に変換済みと宣言するメッシュ）が必須。未宣言範囲は走査済み扱いにしない', REQUIRED_JSONL_SPEC);
  if (!(tileSize > 0)) throw new SupplementInputError('bad-tile-size', 'tileSize must be > 0');
  const bbox = bboxRectWorld(scanBbox || []);
  const meshRect = new Map(scanMeshes.map((m) => [String(m), meshRectWorld(m)]));

  let report;
  try { report = JSON.parse(fs.readFileSync(reportPath, 'utf-8')); } catch (e) { throw new SupplementInputError('report-read', `cannot read converter report: ${e.code || e.message}`, REQUIRED_JSONL_SPEC); }
  const st = report && report.stats;
  if (!st || !fin(st.converted) || !fin(st.files)) throw new SupplementInputError('report-shape', 'report.stats.{files,converted} が無い', REQUIRED_JSONL_SPEC);
  const skipped = Object.values(st.skipped || {}).reduce((n, v) => n + (Number(v) || 0), 0);
  // 自己交差のみで落ちた場合に限り、sidecar の外接矩形が件数と一致するなら受理し、その矩形に触れるタイルを未被覆にする(周辺候補は保留。新規とは判定しない)。
  // 他の理由(no-footprint/invalid-footprint)や件数不一致・sidecar不在は従来どおり受理しない。
  let quarantineRects = null;
  if (skipped > 0 && !acceptConverterSkips && quarantineSelfIntersections) {
    const reasons = Object.keys(st.skipped || {}).filter((k) => Number(st.skipped[k]) > 0);
    if (reasons.length === 1 && reasons[0] === 'self-intersection') {
      try {
        const q = JSON.parse(fs.readFileSync(jsonlPath.replace(/\.jsonl$/i, '') + '.quarantine.json', 'utf-8'));
        // 有効性: 座標規約が znorth-neg-v1、全値が有限、min<=max、局所座標の妥当範囲(±60km)内、2km四方以下。
        const sane = (b) => b.every((v) => Math.abs(v) <= 60000) && b[0] <= b[2] && b[1] <= b[3] && (b[2] - b[0]) <= 2000 && (b[3] - b[1]) <= 2000;
        const ok = q && q.coordinateConvention === 'znorth-neg-v1' && Array.isArray(q.items) && q.items.length === skipped && q.items.every((i) => Array.isArray(i.bbox) && i.bbox.length === 4 && i.bbox.every(fin) && sane(i.bbox));
        if (ok) quarantineRects = q.items.map((i) => ({ minX: i.bbox[0], minZ: i.bbox[1], maxX: i.bbox[2], maxZ: i.bbox[3] }));
      } catch { /* sidecar 不在/不正 → 従来どおり受理しない */ }
    }
  }
  if (skipped > 0 && !acceptConverterSkips && !quarantineRects) throw new SupplementInputError('converter-skipped', `変換器が ${skipped} 棟を位置情報なしで落としている(${JSON.stringify(st.skipped)})。落ちた棟の近傍を「新規」にしないため受理しない。承知の上なら acceptConverterSkips`, { skipped: st.skipped });

  let rs;
  try { rs = fs.createReadStream(jsonlPath, { encoding: 'utf8' }); await new Promise((res, rej) => { rs.once('open', res); rs.once('error', rej); }); }
  catch (e) { throw new SupplementInputError('jsonl-read', `cannot read jsonl: ${e.code || e.message}`, REQUIRED_JSONL_SPEC); }

  const byId = new Map(), degradeMeshes = new Map();
  const stats = { lines: 0, parsed: 0, badJson: 0, badConvention: 0, invalidGeometry: 0, outOfDeclaredMesh: 0, noMesh: 0, intersectingBbox: 0, duplicateIdSame: 0, duplicateIdConflict: 0, anyHoles: false };
  const degrade = (mesh, why) => { if (!degradeMeshes.has(mesh)) degradeMeshes.set(mesh, { mesh, reasons: {} }); const d = degradeMeshes.get(mesh); d.reasons[why] = (d.reasons[why] || 0) + 1; };
  const conflictIds = new Set();
  const rl = readline.createInterface({ input: rs, crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line.trim()) continue;
    stats.lines++;
    let rec; try { rec = JSON.parse(line); } catch { stats.badJson++; throw new SupplementInputError('jsonl-bad-line', `JSONL ${stats.lines} 行目が不正。位置不明の欠落を「新規」にしないため中断`, { line: stats.lines }); }
    stats.parsed++;
    if (rec.coordinateConvention !== 'znorth-neg-v1') { stats.badConvention++; throw new SupplementInputError('bad-convention', `座標規約が znorth-neg-v1 ではない(${rec.coordinateConvention}) id=${rec.id}`); }
    const mesh = rec.sourceMesh == null ? null : String(rec.sourceMesh);
    if (mesh == null) { stats.noMesh++; throw new SupplementInputError('no-source-mesh', `sourceMesh 無しのレコード id=${rec.id}。どのメッシュの欠落か判別できないため中断`); }
    const rr = typeof rec.id === 'string' && rec.id ? recordRings(rec) : null;
    if (!rr) { stats.invalidGeometry++; if (meshRect.has(mesh)) degrade(mesh, 'invalid-record'); continue; }
    if (!meshRect.has(mesh)) stats.outOfDeclaredMesh++;
    if (rr.holes) stats.anyHoles = true;
    const outer = rr.rings[0];
    if (!ringIntersectsRect(outer, bbox)) continue;
    const prev = byId.get(rec.id);
    if (prev) {
      const same = JSON.stringify(prev.rings[0]) === JSON.stringify(outer);
      if (same) { stats.duplicateIdSame++; continue; }
      stats.duplicateIdConflict++; conflictIds.add(rec.id); degrade(mesh, 'duplicate-id-conflict'); degrade(prev.mesh, 'duplicate-id-conflict'); continue;
    }
    stats.intersectingBbox++;
    byId.set(rec.id, { id: rec.id, rings: rr.rings, mesh, h: fin(rec.h) ? rec.h : null, heightSource: typeof rec.heightSource === 'string' ? rec.heightSource : null });
  }

  const items = [...byId.values()].filter((b) => !conflictIds.has(b.id)).map((b) => ({ id: b.id, polys: [b.rings], height: b.heightSource === 'measuredHeight' ? b.h : null, heightSource: b.heightSource, sourceMesh: b.mesh }));
  const usable = [...meshRect.entries()].filter(([m]) => !degradeMeshes.has(m)).map(([, r]) => r);
  const coveredTiles = new Set();
  let quarantinedTiles = 0;
  const tx0 = Math.floor(bbox.minX / tileSize), tx1 = Math.floor(bbox.maxX / tileSize), tz0 = Math.floor(bbox.minZ / tileSize), tz1 = Math.floor(bbox.maxZ / tileSize);
  for (let tx = tx0; tx <= tx1; tx++) for (let tz = tz0; tz <= tz1; tz++) {
    const t = { minX: tx * tileSize, maxX: (tx + 1) * tileSize, minZ: tz * tileSize, maxZ: (tz + 1) * tileSize };
    const E = 1e-6, inside = t.minX >= bbox.minX - E && t.maxX <= bbox.maxX + E && t.minZ >= bbox.minZ - E && t.maxZ <= bbox.maxZ + E;
    if (inside && usable.length && rectInUnion(t, usable)) {
      if (quarantineRects && quarantineRects.some((q) => q.minX < t.maxX && q.maxX > t.minX && q.minZ < t.maxZ && q.maxZ > t.minZ)) { quarantinedTiles++; continue; }
      coveredTiles.add(`${tx},${tz}`);
    }
  }
  // 判定可能タイル = 評価範囲が触れるタイルのうち 3×3 近傍が全て covered のもの（buildSupplement と同じ規則）
  let judgeableTiles = 0, evalTiles = 0;
  if (plan) {
    const e = plan.evalRect;
    for (let tx = Math.floor(e.minX / tileSize); tx <= Math.floor(e.maxX / tileSize); tx++) for (let tz = Math.floor(e.minZ / tileSize); tz <= Math.floor(e.maxZ / tileSize); tz++) {
      evalTiles++;
      let ok = true; for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) if (!coveredTiles.has(`${tx + dx},${tz + dz}`)) ok = false;
      if (ok) judgeableTiles++;
    }
  }
  const degradedTiles = [...degradeMeshes.values()].map((d) => ({ key: `mesh:${d.mesh}`, mesh: d.mesh, reasons: d.reasons }));
  const manifestRef = { kind: 'plateau2025-jsonl', jsonl: jsonlPath.split(/[\\/]/).pop(), scanBboxWgs84: scanBbox, scanMeshes: [...meshRect.keys()], tileSize, converterReport: { files: st.files, converted: st.converted, duplicateIds: st.duplicateIds ?? null, skipped: st.skipped ?? {} } };
  return {
    items, tileSize, coveredTiles, missingTiles: [], degradedTiles, manifestRef,
    stats: { ...stats, extracted: items.length, coveredTileCount: coveredTiles.size, degradedMeshes: degradeMeshes.size, converterSkipped: skipped, quarantinedBuildings: quarantineRects ? quarantineRects.length : 0, quarantinedTiles, holesAvailable: stats.anyHoles, evalTiles, judgeableTiles },
    plan,
    meta: { scope: 'bbox-limited', evalBbox: evalBbox ?? null, scanBboxWgs84: scanBbox, requiredMeshes: plan ? plan.requiredMeshes : null,
      adoption: 'provisional-until-source-geometry-check（JSONL は分棟・内周を持たない。元 GML 形状との照合が済むまで candidate は採用確定にしない）', note: 'bbox 外・宣言外メッシュ・不良メッシュ・bbox 辺縁の tile は covered ではない。区全体件数(source.json counts.inWard)との照合は別（bbox 限定入力では行わない）。', holesAvailable: stats.anyHoles, partsAvailable: false },
  };
}
