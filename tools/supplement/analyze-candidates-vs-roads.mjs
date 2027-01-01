#!/usr/bin/env node
// Issue #77: 補完候補(overlay統合)と既存2025輪郭を、同一の道路面(PLATEAU2025 tran)・区境に対して同じ指標で測る匿名集計。
//   node tools/supplement/analyze-candidates-vs-roads.mjs --work-root temp/ward-run/ward-27103 --ward-code 27103 \
//        --layers-dir temp/layers-root/fukushima/layers --existing-jsonl temp/mission79/fukushima-work/fukushima.jsonl \
//        --quarantine temp/mission79/fukushima-work/fukushima.quarantine.json --out <新規.json>
// 全て znorth-neg-v1 のローカルm。補正・移動はしない。出力は件数と相対量のみ(ID/座標/形状/パスなし)。
// 指標(候補 と 既存対照群で同一定義): 重心が道路面内 / 輪郭内サンプルの道路面内率 / 区境までの最短距離の層別。
// 重なり>5%の候補は、既存GML・隣接候補・自己交差隔離bbox・道路・他チャンクでの分類を個別に精査し、相対量のみ記録する。
import fs from 'node:fs';
import path from 'node:path';
import { isMainModule } from '../lib/paths.js';
import { wardRings, pointInWard } from '../lib/ward-chunks.js';
import { centroid, overlapStats, nearestBoundaryDist, pip, ringArea } from './analyze-offset-suspects.mjs';

const CELL = 50;
const q = (a, p) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const i = (s.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i); return +(s[lo] + (s[hi] - s[lo]) * (i - lo)).toFixed(2); };
const rd = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const bbox = (r) => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const [x, z] of r) { if (x < a) a = x; if (x > c) c = x; if (z < b) b = z; if (z > d) d = z; } return [a, b, c, d]; };

export function makeGrid(items) { // items: [{ring}]
  const g = new Map();
  items.forEach((it, i) => { const [x0, z0, x1, z1] = bbox(it.ring); for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) { const k = cx + ',' + cz; (g.get(k) || g.set(k, []).get(k)).push(i); } });
  return { g, items, near(ring, m = 0) { const [x0, z0, x1, z1] = bbox(ring); const s = new Set(); for (let cx = Math.floor((x0 - m) / CELL); cx <= Math.floor((x1 + m) / CELL); cx++) for (let cz = Math.floor((z0 - m) / CELL); cz <= Math.floor((z1 + m) / CELL); cz++) for (const i of g.get(cx + ',' + cz) || []) s.add(i); return [...s]; } };
}
export function inRoad(roadGrid, x, z) { for (const i of roadGrid.g.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL)) || []) if (pip(x, z, roadGrid.items[i].ring)) return true; return false; }
export function roadFraction(roadGrid, ring) {
  const [x0, z0, x1, z1] = bbox(ring); let n = 0, h = 0;
  for (let x = x0; x <= x1; x += 1) for (let z = z0; z <= z1; z += 1) if (pip(x, z, ring)) { n++; if (inRoad(roadGrid, x, z)) h++; }
  if (!n) { const c = centroid(ring); return inRoad(roadGrid, c.x, c.z) ? 1 : 0; }
  return h / n;
}
export function distToRings(x, z, rings) {
  let best = Infinity;
  for (const r of rings) for (let i = 0; i < r.length; i++) { const [ax, az] = r[i], [bx, bz] = r[(i + 1) % r.length]; const dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz; let t = l ? ((x - ax) * dx + (z - az) * dz) / l : 0; t = Math.max(0, Math.min(1, t)); best = Math.min(best, Math.hypot(x - ax - t * dx, z - az - t * dz)); }
  return best;
}
const BANDS = [[0, 50], [50, 150], [150, 1e9]];
function metrics(rings, roadGrid, wardR) {
  const out = { n: rings.length, centroidInRoad: 0, roadFracGt5: 0, roadFracGt50: 0, byBand: BANDS.map(([a, b]) => ({ fromM: a, toM: b > 1e8 ? null : b, n: 0, centroidInRoad: 0 })) , fracs: [] };
  for (const ring of rings) {
    const c = centroid(ring); const cin = inRoad(roadGrid, c.x, c.z); const f = roadFraction(roadGrid, ring);
    if (cin) out.centroidInRoad++; if (f > 0.05) out.roadFracGt5++; if (f > 0.5) out.roadFracGt50++; out.fracs.push(f);
    const d = distToRings(c.x, c.z, wardR); const bi = BANDS.findIndex(([a, b]) => d >= a && d < b); if (bi >= 0) { out.byBand[bi].n++; if (cin) out.byBand[bi].centroidInRoad++; }
  }
  const mean = out.fracs.length ? out.fracs.reduce((s, v) => s + v, 0) / out.fracs.length : null;
  const res = { n: out.n, centroidInRoad: out.centroidInRoad, centroidInRoadPct: out.n ? +(100 * out.centroidInRoad / out.n).toFixed(2) : null, roadFracMeanPct: mean == null ? null : +(100 * mean).toFixed(2), roadFracGt5pct: out.roadFracGt5, roadFracGt50pct: out.roadFracGt50, byWardBoundaryBand: out.byBand };
  return res;
}

export function analyze(o) {
  const boundary = rd(o.boundary || 'data/processed/osaka-city/boundaries/administrative-boundaries.json');
  const { rings: wardR } = wardRings(boundary, o.wardCode);
  const inWard = (ring) => { const c = centroid(ring); return pointInWard([c.x, c.z], wardR); };
  // 道路面
  const roads = (rd(path.join(o.layersDir, 'roads.json')).features || []).filter((x) => x.kind === 'area' && Array.isArray(x.p) && x.p.length >= 3).map((x) => ({ ring: x.p }));
  const roadGrid = makeGrid(roads);
  // 候補(統合overlay)
  const cands = [];
  for (const f of fs.readdirSync(o.overlayDir)) { if (!/^tile_/.test(f)) continue; for (const b of rd(path.join(o.overlayDir, f)).buildings || []) { const r = b.polys?.[0]?.[0] || b.fp; if (r && r.length >= 3) cands.push({ sid: b.sourceId, ring: r, h: b.heightSource, ds: (b.sourceDatasets || []).join('+') || 'unknown' }); } }
  // 既存(対照群=区内・既存2025輪郭)
  const exAll = fs.readFileSync(o.existingJsonl, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((x) => Array.isArray(x.fp) && x.fp.length >= 3).map((x) => ({ id: x.id, ring: x.fp, h: x.h }));
  const ex = exAll.filter((e) => inWard(e.ring));
  const exGrid = makeGrid(exAll);
  // 分類(チャンク横断)と matched 対応
  const cls = new Map(); const matchedIds = new Set(); let exQ = [];
  if (o.quarantine && fs.existsSync(o.quarantine)) exQ = (rd(o.quarantine).items || []).map((i) => i.bbox);
  const judge = [];
  for (const c of fs.readdirSync(o.workRoot).filter((d) => d.startsWith('chunk-'))) {
    const dir = path.join(o.workRoot, c);
    try { for (const [sid, v] of Object.entries(rd(path.join(dir, 'classes.json')).cls || {})) { (cls.get(sid) || cls.set(sid, new Set()).get(sid)).add(v); } } catch {}
    try { for (const it of rd(path.join(dir, 'compare', 'matched-existing.json')).items || []) for (const id of it.matchedExistingIds || []) matchedIds.add(id); } catch {}
    try { const s = rd(path.join(dir, 'compare', 'summary.json')); if (s.judge) judge.push(s.judge); } catch {}
  }
  // 指標(候補 vs 既存対照群 同一定義)
  const candRings = cands.filter((c) => inWard(c.ring)).map((c) => c.ring);
  const mC = metrics(candRings, roadGrid, wardR);
  const mE = metrics(ex.map((e) => e.ring), roadGrid, wardR);

  // 道路面の平行移動走査(候補/既存対照それぞれ。最小が(0,0)なら相対ずれ兆候なし)。補正はしない。
  const scanOf = (rings, SC = 24, ST = 4) => { const pts = rings.map((r) => { const c = centroid(r); return [c.x, c.z]; }); const rows = []; for (let dx = -SC; dx <= SC; dx += ST) for (let dz = -SC; dz <= SC; dz += ST) { let h = 0; for (const [x, z] of pts) if (inRoad(roadGrid, x - dx, z - dz)) h++; rows.push({ dx, dz, frac: h / pts.length }); } const base = rows.find((r) => r.dx === 0 && r.dz === 0), min = rows.reduce((m, r) => (r.frac < m.frac ? r : m), rows[0]), max = rows.reduce((m, r) => (r.frac > m.frac ? r : m), rows[0]); return { n: pts.length, rangeM: SC, stepM: ST, atZeroPct: +(100 * base.frac).toFixed(2), minAt: { dx: min.dx, dz: min.dz }, minPct: +(100 * min.frac).toFixed(2), maxAt: { dx: max.dx, dz: max.dz }, maxPct: +(100 * max.frac).toFixed(2), zeroIsMin: base.frac <= min.frac }; };
  const scanCand = scanOf(candRings);
  const exSample = ex.filter((_, i) => i % 4 === 0).map((e) => e.ring);
  const scanEx = scanOf(exSample);
  // 道路内(>50%)候補の性格(相対量のみ): 面積・出典データセット・高さ出典
  const inRoadC = cands.filter((c) => inWard(c.ring) && roadFraction(roadGrid, c.ring) > 0.5);
  const dsCount = {}; for (const c of cands.filter((x) => inWard(x.ring))) { const k = c.ds; dsCount[k] = dsCount[k] || { all: 0, roadGt50: 0 }; dsCount[k].all++; }
  for (const c of inRoadC) dsCount[c.ds].roadGt50++;
  const inRoadProfile = { n: inRoadC.length, areaM2: { p10: q(inRoadC.map((c) => Math.abs(ringArea(c.ring))), .1), p50: q(inRoadC.map((c) => Math.abs(ringArea(c.ring))), .5), p90: q(inRoadC.map((c) => Math.abs(ringArea(c.ring))), .9) }, allCandidateAreaM2: { p50: q(candRings.map((r) => Math.abs(ringArea(r))), .5) }, byDatasets: dsCount };
  // 重なり>5%
  const candGrid = makeGrid(cands);
  const overlaps = [];
  let ovGt0 = 0, ovGt5 = 0, ovGt50 = 0, candCandOverlap = 0;
  cands.forEach((c, ci) => {
    if (!inWard(c.ring)) return;
    let best = { inA: 0, iou: 0, e: null };
    for (const i of exGrid.near(c.ring, 1)) { const E = exGrid.items[i]; const s = overlapStats(c.ring, E.ring, 0, 0, 0.5); if (s.inA > best.inA) best = { inA: s.inA, iou: s.iou, e: E, inB: s.inB }; }
    if (best.inA > 0) ovGt0++; if (best.inA > 0.05) ovGt5++; if (best.inA > 0.5) ovGt50++;
    for (const j of candGrid.near(c.ring, 0)) if (j !== ci) { const s = overlapStats(c.ring, candGrid.items[j].ring, 0, 0, 0.5); if (s.inA > 0.01) { candCandOverlap++; break; } }
    if (best.inA > 0.05) overlaps.push({ c, best });
  });
  const detail = overlaps.map(({ c, best }) => {
    const E = best.e; const cc = centroid(c.ring), ce = centroid(E.ring);
    let nearestOtherCand = Infinity, otherCandOv = 0;
    for (const j of candGrid.near(c.ring, 10)) { const O = candGrid.items[j]; if (O === c) continue; nearestOtherCand = Math.min(nearestOtherCand, nearestBoundaryDist(c.ring, O.ring)); otherCandOv = Math.max(otherCandOv, overlapStats(c.ring, O.ring, 0, 0, 0.5).inA); }
    const near = (bb, m) => { const [a, b, cx, d] = bbox(c.ring); return !(cx < bb[0] - m || a > bb[2] + m || d < bb[1] - m || b > bb[3] + m); };
    const distQ = exQ.length ? Math.min(...exQ.map((bb) => { const dx = Math.max(bb[0] - cc.x, 0, cc.x - bb[2]), dz = Math.max(bb[1] - cc.z, 0, cc.z - bb[3]); return Math.hypot(dx, dz); })) : null;
    return {
      overlapOfCandidatePct: +(100 * best.inA).toFixed(1), overlapOfExistingPct: +(100 * (best.inB || 0)).toFixed(1), iouPct: +(100 * best.iou).toFixed(1),
      candidateAreaM2: +Math.abs(ringArea(c.ring)).toFixed(1), existingAreaM2: +Math.abs(ringArea(E.ring)).toFixed(1),
      centroidDistM: +Math.hypot(cc.x - ce.x, cc.z - ce.z).toFixed(2), nearestBoundaryM: +nearestBoundaryDist(c.ring, E.ring).toFixed(2),
      existingHeightM: E.h ?? null, existingAlreadyMatchedToOtherOverture: matchedIds.has(E.id),
      candidateRoadFracPct: +(100 * roadFraction(roadGrid, c.ring)).toFixed(1), existingRoadFracPct: +(100 * roadFraction(roadGrid, E.ring)).toFixed(1),
      nearestOtherCandidateM: Number.isFinite(nearestOtherCand) ? +nearestOtherCand.toFixed(2) : null, otherCandidateOverlapPct: +(100 * otherCandOv).toFixed(1),
      distToSelfIntersectionQuarantineBboxM: distQ == null ? null : +distQ.toFixed(1),
      classesAcrossChunks: [...(cls.get(c.sid) || [])].sort(), candidateHeightSource: c.h || 'unknown',
      existingOverlapsRoadAndCandidateToo: false,
    };
  });
  // 根拠に基づく保留判定(確証が無い限り採用しない)
  for (const d of detail) {
    const r = [];
    if (d.overlapOfCandidatePct > 5) r.push('既存2025輪郭と面積重なりあり(候補の' + d.overlapOfCandidatePct + '%)');
    if (d.iouPct >= 70) r.push('IoU高く同一建物の二重表示の疑い'); else if (d.iouPct >= 20) r.push('部分重なり(分棟/合棟/形状差の疑い)');
    if (d.existingAlreadyMatchedToOtherOverture) r.push('既存は別Overture候補と一致済み(隣接別棟の可能性)');
    if (d.candidateRoadFracPct > 5) r.push('道路面と重なる');
    if (d.distToSelfIntersectionQuarantineBboxM != null && d.distToSelfIntersectionQuarantineBboxM < 30) r.push('自己交差隔離bbox近傍');
    if (d.nearestOtherCandidateM != null && d.nearestOtherCandidateM < 1) r.push('隣接候補と接触');
    if (d.candidateHeightSource === 'unknown') r.push('高さ不明');
    d.holdBasis = r; d.decision = 'hold-not-adopted (確証なし・昇格/削除しない)';
  }
  return {
    schema: 'candidates-vs-roads-aggregate-v1', wardCode: o.wardCode, provenance: 'measured-in-ci', coordinateConvention: 'znorth-neg-v1', publishable: false, adopted: 0,
    counts: { candidatesInWard: candRings.length, candidatesTotalInOverlay: cands.length, existingControlInWard: ex.length, existingAllLoaded: exAll.length, roadFaces: roads.length },
    roadMetricsSameDefinition: { candidates: mC, existingControl: mE },
    roadShiftScan: { candidates: scanCand, existingControlSample: scanEx },
    candidatesMostlyInRoadProfile: inRoadProfile,
    overlapWithExisting: { candidates: candRings.length, gt0: ovGt0, gt5pct: ovGt5, gt50pct: ovGt50, candidateCandidateOverlaps: candCandOverlap },
    overlapGt5Detail: detail,
    selfIntersectionQuarantineBboxes: exQ.length,
    notMeasured: ['河川中心線', '高さ(候補は高さ不明)', '実GPU', '本体ブラウザ描画'],
    note: '一律移動なし。道路重なりは候補/既存対照で同一定義。自己交差は変換器が落とした既存棟のbboxのみ(形状修復なし)。',
  };
}

if (isMainModule(import.meta.url)) {
  const a = {}; for (let i = 2; i < process.argv.length; i += 2) a[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
  const res = analyze({ workRoot: path.resolve(a['work-root']), wardCode: a['ward-code'], layersDir: a['layers-dir'], existingJsonl: a['existing-jsonl'], quarantine: a.quarantine, overlayDir: a['overlay-dir'] || path.join(a['work-root'], 'overlay-merged'), boundary: a.boundary });
  if (a.out) { if (fs.existsSync(a.out)) throw new Error('--out は新規パスのみ'); fs.mkdirSync(path.dirname(a.out), { recursive: true }); fs.writeFileSync(a.out, JSON.stringify(res, null, 2) + '\n'); }
  console.log(JSON.stringify(res, null, 2));
}
