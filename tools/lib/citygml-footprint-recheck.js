// tools/lib/citygml-footprint-recheck.js  [Issue #65 / Mission 241H-2]
// 元 CityGML(取得済み bldg GML)から「内周(中庭)・分棟」を含む建物形状を読み、暫定候補を再照合する。
//   変換器(PR#74 mission36k-convert-citygml-runtime.mjs)は lod0FootPrint の「面積最大の外周1リング」だけを JSONL に残すため、
//   内周・他ポリゴン(分棟)・BuildingPart 内の footprint は失われる。ここでは同じ規則(lod0FootPrint → GroundSurface → lod1 最低面)で
//   ただし全ポリゴン・全内周を保持して読む。投影・軸判定・0.01m 丸めは変換器と同一(PLATEAU_PROJECTION)。
// 重複防止条件・閾値は一切変更しない（building-supplement-diff の classifyCandidate をそのまま使う）。高さは推測しない。
import fs from 'node:fs';
import path from 'node:path';
import { PLATEAU_PROJECTION } from './plateau2025-jsonl-extract.js';
import { SupplementInputError } from './supplement-pipeline.js';
import { auditCandidates, DECISION, geomBbox, normalizeGeometry, intersectionArea, geomArea, EPS_ON, EPS_SLIVER } from './building-supplement-diff.js';

const MAX_BUILDING_BYTES = 64 * 1024 * 1024;

function project(lat, lon, p) {
  const x = (lon - p.centerLon) * Math.cos(p.centerLat * Math.PI / 180) * p.metersPerDegree, z = -(lat - p.centerLat) * p.metersPerDegree;
  return [Math.round(x * 100) / 100, Math.round(z * 100) / 100];
}
function posListToRing(text, p) {
  const n = text.trim().split(/\s+/).map(Number);
  if (n.length < 6 || n.some((v) => !Number.isFinite(v))) return null;
  const dim = n.length % 3 === 0 ? 3 : n.length % 2 === 0 ? 2 : 0;
  if (!dim) return null;
  const pts = [];
  for (let i = 0; i + dim - 1 < n.length; i += dim) {
    const a = n[i], b = n[i + 1];
    let lat, lon;
    if (Math.abs(a) <= 90 && Math.abs(b) > 90 && Math.abs(b) <= 180) { lat = a; lon = b; }
    else if (Math.abs(b) <= 90 && Math.abs(a) > 90 && Math.abs(a) <= 180) { lat = b; lon = a; }
    else return null;
    pts.push([...project(lat, lon, p), dim === 3 ? n[i + 2] : 0]);
  }
  return pts;
}
const open2d = (pts) => { let r = pts.map((q) => [q[0], q[1]]); if (r.length >= 2 && r[0][0] === r.at(-1)[0] && r[0][1] === r.at(-1)[1]) r = r.slice(0, -1); return r; };
const POS = /<gml:posList[^>]*>([\s\S]*?)<\/gml:posList>/g;
const posLists = (s) => { const o = []; let m; POS.lastIndex = 0; while ((m = POS.exec(s))) o.push(m[1]); return o; };

/** <gml:Polygon>..</gml:Polygon> を切り出し、{outer, holes[]} へ。 */
function polygonsIn(section, p, stats) {
  const out = [], re = /<gml:Polygon\b[\s\S]*?<\/gml:Polygon>/g; let m;
  while ((m = re.exec(section))) {
    const poly = m[0];
    const ext = /<gml:exterior>([\s\S]*?)<\/gml:exterior>/.exec(poly);
    if (!ext) { stats.noExterior++; continue; }
    const eText = posLists(ext[1])[0], er = eText && posListToRing(eText, p);
    if (!er) { stats.badRing++; continue; }
    const rings = [open2d(er)];
    const ire = /<gml:interior>([\s\S]*?)<\/gml:interior>/g; let im;
    while ((im = ire.exec(poly))) { const t = posLists(im[1])[0], r = t && posListToRing(t, p); if (r) rings.push(open2d(r)); else stats.badRing++; }
    if (rings[0].length >= 3) out.push(rings);
  }
  return out;
}

/**
 * 1 棟(Building 要素全体 = 入れ子 BuildingPart を含む)の全 footprint 形状。
 * @returns {{polys:number[][][][], source:string, parts:number, holes:number, stats:object}|null}
 */
export function parseBuildingGeometry(xml, projection = PLATEAU_PROJECTION) {
  const p = { centerLat: projection.centerLat, centerLon: projection.centerLon, metersPerDegree: projection.metersPerDegree };
  const stats = { noExterior: 0, badRing: 0 };
  const grab = (re) => { const o = []; let m; const g = new RegExp(re.source, 'g'); while ((m = g.exec(xml))) o.push(m[0]); return o.join('\n'); };
  let source = 'lod0FootPrint', polys = polygonsIn(grab(/<bldg:lod0FootPrint>[\s\S]*?<\/bldg:lod0FootPrint>/), p, stats);
  if (!polys.length) { source = 'GroundSurface'; polys = polygonsIn(grab(/<bldg:GroundSurface\b[\s\S]*?<\/bldg:GroundSurface>/), p, stats); }
  if (!polys.length) { // 変換器と同じ最終手段: lod1Solid の最低面（内周は無視される形式）
    const lod1 = /<bldg:lod1Solid>[\s\S]*?<\/bldg:lod1Solid>/.exec(xml);
    let best = null, bestAlt = Infinity;
    if (lod1) for (const t of posLists(lod1[0])) { const r = posListToRing(t, p); if (!r || r.length < 3) continue; const alt = r.reduce((n, q) => n + q[2], 0) / r.length; if (alt < bestAlt) { bestAlt = alt; best = r; } }
    if (best) { source = 'lod1-lowest-ring'; polys = [[open2d(best)]]; }
  }
  if (!polys.length) return null;
  const seen = new Set(), uniq = [];
  for (const g of polys) { const k = JSON.stringify(g); if (!seen.has(k)) { seen.add(k); uniq.push(g); } }
  return { polys: uniq, source, parts: uniq.length, holes: uniq.reduce((s, g) => s + g.length - 1, 0), stats };
}

/** 変換器と同じ入れ子深さ追跡の Building ストリーム（top-level Building 単位）。 */
export async function streamBuildings(file, onBuilding) {
  const stream = fs.createReadStream(file, { encoding: 'utf8', highWaterMark: 1 << 20 });
  let buf = '', inside = false;
  for await (const chunk of stream) {
    buf += chunk;
    for (;;) {
      if (!inside) {
        const m = /<bldg:Building(?=[\s/>])/.exec(buf);
        if (!m) { if (buf.length > 64) buf = buf.slice(-64); break; }
        buf = buf.slice(m.index); inside = true;
      }
      const tokRe = /<(\/?)bldg:Building(Part)?(?=[\s/>])/g; tokRe.lastIndex = 1;
      let depth = 1, t, closeEnd = -1;
      while ((t = tokRe.exec(buf))) { if (t[1] === '/') { depth--; if (depth === 0) { closeEnd = tokRe.lastIndex; break; } } else depth++; }
      if (closeEnd < 0) { if (buf.length > MAX_BUILDING_BYTES) throw new SupplementInputError('gml-building-too-large', `Building exceeds ${MAX_BUILDING_BYTES} bytes: ${path.basename(file)}`); break; }
      const gt = buf.indexOf('>', closeEnd - 1), end = gt >= 0 ? gt + 1 : closeEnd, xml = buf.slice(0, end);
      const id = (xml.match(/^<bldg:Building[^>]*\sgml:id="([^"]+)"/) || xml.match(/gml:id="([^"]+)"/))?.[1] || null;
      await onBuilding(id, xml);
      buf = buf.slice(end); inside = false;
    }
  }
  if (inside) throw new SupplementInputError('gml-unclosed-building', `Unclosed Building element in ${path.basename(file)}`);
}

export function listGmlFiles(dir) {
  const out = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const q = path.join(d, e.name); if (e.isDirectory()) walk(q); else if (/\.gml$/i.test(e.name)) out.push(q); } };
  try { walk(dir); } catch (e) { throw new SupplementInputError('gml-dir-read', `cannot read GML dir: ${e.code || e.message}`); }
  if (!out.length) throw new SupplementInputError('gml-none', 'GML ファイルが 0 件');
  return out.sort();
}

const hit = (a, b) => a.maxX >= b.minX && a.minX <= b.maxX && a.maxZ >= b.minZ && a.minZ <= b.maxZ;
const infl = (b, d) => ({ minX: b.minX - d, maxX: b.maxX + d, minZ: b.minZ - d, maxZ: b.maxZ + d });

/**
 * GML を走査し、いずれかの注目 bbox(world, margin 込み)と交差する建物の全形状を返す。
 * 重複 gml:id は変換器同様先頭のみ採用（件数は duplicateIds）。
 */
export async function scanGmlGeometries({ files, focusBoxes, marginM = 5, projection = PLATEAU_PROJECTION }) {
  const boxes = focusBoxes.map((b) => infl(b, marginM)), found = new Map(), seen = new Set();
  const st = { files: files.length, buildingElements: 0, duplicateIds: 0, noGeometry: 0, noId: 0, kept: 0, withHoles: 0, multiPart: 0, bySource: {} };
  for (const f of files) {
    await streamBuildings(f, async (id, xml) => {
      st.buildingElements++;
      if (!id) { st.noId++; return; }
      if (seen.has(id)) { st.duplicateIds++; return; }
      seen.add(id);
      const g = parseBuildingGeometry(xml, projection);
      if (!g) { st.noGeometry++; return; }
      const bb = geomBbox(g.polys);
      if (!boxes.some((b) => hit(bb, b))) return;
      found.set(id, g); st.kept++; if (g.holes) st.withHoles++; if (g.parts > 1) st.multiPart++;
      st.bySource[g.source] = (st.bySource[g.source] || 0) + 1;
    });
  }
  return { found, stats: st };
}

/**
 * 暫定候補を、元 GML の完全形状(内周・分棟)で再照合する。
 * @param {{candidates:object[], existingItems:{id:string,polys:any[]}[], gml:Map<string,{polys:any[]}>, ctx:object}} o
 * existingItems: JSONL 由来(外周のみ)。gml に同 id があればその完全形状で置換、JSONL に無い GML 建物は追加する。
 * 返り値の transitions は {before→after} の件数。閾値・判定規則は変更しない。
 */
/**
 * 新規候補（candidate / candidate-hold-license）の出典情報の件数集計。実レコードの sourceRefs / sourceDatasets のみ参照。
 * ID・座標・record_id は含めない（件数のみ）。0件の場合は measured:true, newCandidates:0（未計測と区別）。
 *  withSourceRef: sourceRefs が1件以上 / withoutSourceRef: 0件（出典不明）
 *  multiSource: 異なる dataset が2つ以上 / withUpdateTime: updateTime を持つ ref が1件以上
 *  allRefsHaveUpdateTime: 全 ref が updateTime を持つ（ref が1件以上の候補のみ）
 */
export function summarizeCandidateProvenance(records) {
  const out = { measured: true, newCandidates: 0, withSourceRef: 0, withoutSourceRef: 0, multiSource: 0, withUpdateTime: 0, allRefsHaveUpdateTime: 0 };
  for (const r of records || []) {
    if (r.status !== 'candidate' && r.status !== 'candidate-hold-license') continue;
    out.newCandidates++;
    const refs = Array.isArray(r.sourceRefs) ? r.sourceRefs : [];
    const ds = new Set([...(Array.isArray(r.sourceDatasets) ? r.sourceDatasets : []), ...refs.map((x) => x && x.dataset)].filter((d) => typeof d === 'string' && d));
    if (refs.length) out.withSourceRef++; else out.withoutSourceRef++;
    if (ds.size >= 2) out.multiSource++;
    const has = (x) => x && x.updateTime != null && x.updateTime !== '';
    if (refs.some(has)) out.withUpdateTime++;
    if (refs.length && refs.every(has)) out.allRefsHaveUpdateTime++;
  }
  return out;
}

export function recheckWithSourceGeometry({ candidates, existingItems, gml, ctx, before = new Map() }) {
  const ids = new Set(existingItems.map((e) => e.id));
  let replaced = 0, replacedWithHoles = 0, replacedMultiPart = 0, added = 0, jsonlOnly = 0;
  const refined = existingItems.map((e) => {
    const g = gml.get(e.id);
    if (!g) { jsonlOnly++; return e; }
    replaced++; if (g.holes) replacedWithHoles++; if (g.parts > 1) replacedMultiPart++;
    return { ...e, polys: g.polys, geometrySource: g.source };
  });
  for (const [id, g] of gml) if (!ids.has(id)) { added++; refined.push({ id, polys: g.polys, geometrySource: g.source }); }
  const audit = auditCandidates(candidates, refined, ctx);
  const transitions = {}, results = [];
  for (const r of audit.records) {
    const b = before.get(r.sourceId) ?? 'unknown';
    const a = r.status === 'candidate' || r.status === 'candidate-hold-license' ? 'new-candidate' : r.status === 'matched-existing' ? 'matched-existing' : `hold:${r.decisionReason}`;
    const k = `${b} -> ${a}`; transitions[k] = (transitions[k] || 0) + 1;
    results.push({ sourceId: r.sourceId, status: r.status, decisionReason: r.decisionReason, matchedExistingIds: r.matchedExistingIds, metrics: r.metrics, heightSource: r.heightSource, heightEstimated: r.estimated });
  }
  return { summary: audit.summary, transitions, results, provenance: summarizeCandidateProvenance(audit.records), refinedStats: { existingFromJsonl: existingItems.length, replacedWithSourceGeometry: replaced, replacedWithHoles, replacedMultiPart, addedFromGmlOnly: added, jsonlOnlyNotFoundInGml: jsonlOnly } };
}

// ---------------- 保留の原因診断（集計のみ。形状は出さない） ----------------
function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz, t = L > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / L)) : 0;
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}
const distToRings = (x, z, rings) => { let d = Infinity; for (const r of rings) for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; d = Math.min(d, segDist(x, z, p[0], p[1], q[0], q[1])); } return d; };
const allRings = (polys) => polys.flatMap((p) => p);
const bucket = (v, edges, labels) => { for (let i = 0; i < edges.length; i++) if (v < edges[i]) return labels[i]; return labels[edges.length]; };
const DEV_EDGES = [EPS_ON, EPS_SLIVER, 1e-2, 0.1, 0.5, 1], DEV_LABELS = ['<1e-6m', '<1e-3m', '<1cm', '<10cm', '<50cm', '<1m', '>=1m'];
const RATIO_EDGES = [0.05, 0.15, 0.5, 0.95], RATIO_LABELS = ['<0.05', '0.05-0.15', '0.15-0.5', '0.5-0.95', '>=0.95'];

/**
 * 保留レコードごとに、最重なり相手との (交差面積/小さい方) と、候補頂点→相手境界の最大/中央偏差を測り、バケット集計する。
 * 閾値は変更しない。「なぜ保留か」の診断であり、判定の置換ではない。
 * @param {{_cand:{polys:any[]}, status:string, decisionReason:string}[]} records  buildSupplement の records
 * @param {{id:string, polys:any[]}[]} existingItems
 */
export function diagnoseHolds(records, existingItems) {
  const norm = existingItems.map((e) => { const polys = normalizeGeometry(e); return { id: e.id, polys, bb: polys.length ? geomBbox(polys) : null, area: polys.length ? geomArea(polys) : 0 }; }).filter((e) => e.bb);
  const out = { holds: 0, byReason: {}, ambiguous: { count: 0, ratio: {}, maxVertexDeviation: {}, partnerBoundaryUnsureCount: 0, nearIdenticalRoundingLike: 0, noPartner: 0, partnerCountHist: {} } };
  const inc = (o, k) => { o[k] = (o[k] || 0) + 1; };
  for (const r of records) {
    if (r.status !== 'hold') continue;
    out.holds++; inc(out.byReason, r.decisionReason);
    if (r.decisionReason !== 'numerically-ambiguous-boundary' && r.decisionReason !== 'threshold-borderline') continue;
    const A = out.ambiguous; A.count++;
    const polys = r._cand && r._cand.polys; if (!polys || !polys.length) continue;
    const bb = geomBbox(polys), area = geomArea(polys);
    let best = null, partners = 0;
    for (const e of norm) {
      if (!hit(bb, infl(e.bb, 0))) continue;
      const { area: inter, unsure } = intersectionArea(polys, e.polys), ratio = inter / Math.max(1e-9, Math.min(area, e.area));
      if (ratio > 0 || unsure) partners++;
      if (!best || ratio > best.ratio || (ratio === best.ratio && unsure && !best.unsure)) best = { e, ratio, unsure };
    }
    inc(A.partnerCountHist, String(Math.min(partners, 5)));
    if (!best || (best.ratio === 0 && !best.unsure)) { A.noPartner++; continue; }
    inc(A.ratio, bucket(best.ratio, RATIO_EDGES, RATIO_LABELS));
    if (best.unsure) A.partnerBoundaryUnsureCount++;
    const devs = allRings(polys).flatMap((ring) => ring.map(([x, z]) => distToRings(x, z, allRings(best.e.polys))));
    const maxDev = devs.length ? Math.max(...devs) : Infinity;
    inc(A.maxVertexDeviation, bucket(maxDev, DEV_EDGES, DEV_LABELS));
    if (best.ratio >= 0.95 && maxDev < 1e-2) A.nearIdenticalRoundingLike++;
  }
  out.note = '診断のみ。閾値・保留条件は緩めていない。nearIdenticalRoundingLike は「重なり≥0.95 かつ頂点偏差<1cm」＝同一建物の二重ソース/丸め差が疑われる件数（既存一致へ昇格はしていない）。';
  return out;
}
