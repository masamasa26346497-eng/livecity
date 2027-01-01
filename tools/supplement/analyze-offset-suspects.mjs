#!/usr/bin/env node
// tools/supplement/analyze-offset-suspects.mjs [Issue #77 / 福島 位置ずれ疑い(possible-offset-of-existing)の匿名集計]
//   node tools/supplement/analyze-offset-suspects.mjs --work-root temp/ward-run/ward-27103 --ward-code 27103 --out <新規.json>
// 入力: run-ward-chunks の作業ディレクトリ(temp/のみ)。出力: 件数・メートル単位の統計のみ(ID/座標/形状/パスは出さない)。
// 区別するもの: (a)対照=確実な一致(単一相手・高IoU)の重心差 (b)位置ずれ疑い(重ならず近接)の重心差 (c)一対多 (d)区境近傍 (e)補完候補(新規)と既存の二重表示
// 補正は一切しない。一律移動の根拠になる数値は「対照と疑いの差」としてのみ報告する。
import fs from 'node:fs';
import path from 'node:path';
import { PLATEAU_PROJECTION, toWorld } from '../lib/plateau2025-jsonl-extract.js';
import { isMainModule } from '../lib/paths.js';
import { wardRings, pointInWard } from '../lib/ward-chunks.js';

const CELL = 500; // 地域偏り用の格子(m)
const q = (a, p) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const i = (s.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i); return +(s[lo] + (s[hi] - s[lo]) * (i - lo)).toFixed(2); };
const mean = (a) => a.length ? a.reduce((s, v) => s + v, 0) / a.length : null;
const sd = (a) => { if (a.length < 2) return null; const m = mean(a); return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1)); };
const r2 = (v) => v == null ? null : +v.toFixed(2);

export function ringArea(r) { let s = 0; for (let i = 0; i < r.length; i++) { const [x1, z1] = r[i], [x2, z2] = r[(i + 1) % r.length]; s += x1 * z2 - x2 * z1; } return s / 2; }
export function centroid(r) {
  let a = 0, cx = 0, cz = 0;
  for (let i = 0; i < r.length; i++) { const [x1, z1] = r[i], [x2, z2] = r[(i + 1) % r.length]; const c = x1 * z2 - x2 * z1; a += c; cx += (x1 + x2) * c; cz += (z1 + z2) * c; }
  if (Math.abs(a) < 1e-9) { return { x: mean(r.map((p) => p[0])), z: mean(r.map((p) => p[1])) }; }
  return { x: cx / (3 * a), z: cz / (3 * a) };
}
export function pip(x, z, r) { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, zi] = r[i], [xj, zj] = r[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; }
const bb = (r) => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const [x, z] of r) { if (x < a) a = x; if (x > c) c = x; if (z < b) b = z; if (z > d) d = z; } return [a, b, c, d]; };
/** 2つの輪郭の重なり率を1mサンプリングで概算(fpA基準でfpBに入る割合、IoU)。dx,dzはBをずらす量。 */
export function overlapStats(A, B, dx = 0, dz = 0, step = 0.5) {
  const a = bb(A), b = bb(B).map((v, i) => v + (i % 2 ? dz : dx));
  const Bs = dx || dz ? B.map(([x, z]) => [x + dx, z + dz]) : B;
  let nA = 0, nB = 0, nI = 0;
  const x0 = Math.min(a[0], b[0]), z0 = Math.min(a[1], b[1]), x1 = Math.max(a[2], b[2]), z1 = Math.max(a[3], b[3]);
  for (let x = x0 + step / 2; x < x1; x += step) for (let z = z0 + step / 2; z < z1; z += step) { const ia = pip(x, z, A), ib = pip(x, z, Bs); if (ia) nA++; if (ib) nB++; if (ia && ib) nI++; }
  const u = nA + nB - nI;
  return { iou: u ? nI / u : 0, inA: nA ? nI / nA : 0, inB: nB ? nI / nB : 0 };
}
export function nearestBoundaryDist(A, B) {
  let best = Infinity;
  const seg = (px, pz, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz; let t = l ? ((px - ax) * dx + (pz - az) * dz) / l : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(px - (ax + t * dx), pz - (az + t * dz)); };
  for (const [px, pz] of A) for (let i = 0; i < B.length; i++) { const [ax, az] = B[i], [bx, bz] = B[(i + 1) % B.length]; best = Math.min(best, seg(px, pz, ax, az, bx, bz)); }
  for (const [px, pz] of B) for (let i = 0; i < A.length; i++) { const [ax, az] = A[i], [bx, bz] = A[(i + 1) % A.length]; best = Math.min(best, seg(px, pz, ax, az, bx, bz)); }
  return best;
}
/** ベクトル群の東西/南北の偏差・分散・方向集中度(R=1で完全一致方向, 0で無方向)。北=-z。 */
export function vecStats(v) {
  if (!v.length) return { n: 0 };
  const E = v.map((p) => p.dx), N = v.map((p) => -p.dz), D = v.map((p) => Math.hypot(p.dx, p.dz));
  const ang = v.map((p) => Math.atan2(-p.dz, p.dx));
  const R = Math.hypot(mean(ang.map(Math.cos)), mean(ang.map(Math.sin)));
  return { n: v.length, east: { mean: r2(mean(E)), median: q(E, .5), sd: r2(sd(E)), p10: q(E, .1), p90: q(E, .9) }, north: { mean: r2(mean(N)), median: q(N, .5), sd: r2(sd(N)), p10: q(N, .1), p90: q(N, .9) }, dist: { p50: q(D, .5), p90: q(D, .9), max: q(D, 1) }, directionConcentrationR: r2(R) };
}
function readJson(p) { return JSON.parse(fs.readFileSync(p, 'utf8')); }
function cellKey(x, z) { return `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`; }

export function analyze(workRoot, wardCode, opt = {}) {
  const boundary = JSON.parse(fs.readFileSync(opt.boundary || 'data/processed/osaka-city/boundaries/administrative-boundaries.json', 'utf8'));
  const { rings } = wardRings(boundary, wardCode);
  const inWard = (fp) => { const c = centroid(fp); return pointInWard([c.x, c.z], rings); };
  const ovRing = new Map(); let txMax = 0, txN = 0;
  const chunks = fs.readdirSync(workRoot).filter((d) => d.startsWith('chunk-'));
  const existing = new Map();
  const cand = new Map(); // sourceId -> {reason,fp,partners,m}
  const classes = new Map(); // sourceId -> Set(reason)
  const matchedCtl = new Map(); // sourceId -> {fp, ids}
  for (const c of chunks) {
    const dir = path.join(workRoot, c);
    const ex = path.join(dir, 'existing-2025.jsonl');
    if (fs.existsSync(ex)) for (const ln of fs.readFileSync(ex, 'utf8').split('\n')) { if (!ln) continue; const o = JSON.parse(ln); if (o.id && Array.isArray(o.fp) && o.fp.length >= 3 && !existing.has(o.id)) existing.set(o.id, o.fp); }
    const og = path.join(dir, 'overture.geojson');
    if (fs.existsSync(og)) { try { for (const f of readJson(og).features || []) { if (f.geometry && f.geometry.type === 'Polygon') ovRing.set(f.id, f.geometry.coordinates[0].slice(0, -1).map(([lo, la]) => { const w = toWorld(lo, la); return [w.x, w.z]; })); } } catch {} }
    const cd = path.join(dir, 'compare'); if (!fs.existsSync(cd)) continue;
    for (const f of fs.readdirSync(cd)) {
      if (!/^(hold|matched-existing)\.json$/.test(f) && !/^tile_.*\.json$/.test(f)) continue;
      let j; try { j = readJson(path.join(cd, f)); } catch { continue; }
      if (f === 'matched-existing.json') { for (const it of (j.items || [])) if (it.reason === 'existing-overlap') matchedCtl.set(it.sourceId, { ids: it.matchedExistingIds || [] }); continue; }
      for (const b of (j.buildings || [])) {
        if (!b.sourceId || !Array.isArray(b.fp)) continue;
        (classes.get(b.sourceId) || classes.set(b.sourceId, new Set()).get(b.sourceId)).add(b.decisionReason || b.status);
        if (!cand.has(b.sourceId)) cand.set(b.sourceId, { reason: b.decisionReason, status: b.status, fp: b.fp, ids: b.matchedExistingIds || [], m: b.metrics || {} });
      }
    }
  }
  // 空間索引(既存)
  const grid = new Map();
  for (const [id, fp] of existing) { const b = bb(fp); for (let gx = Math.floor(b[0] / 50); gx <= Math.floor(b[2] / 50); gx++) for (let gz = Math.floor(b[1] / 50); gz <= Math.floor(b[3] / 50); gz++) { const k = gx + ',' + gz; (grid.get(k) || grid.set(k, []).get(k)).push(id); } }
  const near = (fp, r) => { const b = bb(fp), out = new Set(); for (let gx = Math.floor((b[0] - r) / 50); gx <= Math.floor((b[2] + r) / 50); gx++) for (let gz = Math.floor((b[1] - r) / 50); gz <= Math.floor((b[3] + r) / 50); gz++) for (const id of grid.get(gx + ',' + gz) || []) out.add(id); return [...out]; };

  // (a) 対照: 単一相手・面積比0.8-1.25・IoU>=0.7 の確実な一致
  const ctl = [];
  for (const [sid, m] of matchedCtl) {
    const A = ovRing.get(sid); if (!A || m.ids.length !== 1 || !existing.has(m.ids[0]) || !inWard(A)) continue;
    const E = existing.get(m.ids[0]); const aA = Math.abs(ringArea(A)), aE = Math.abs(ringArea(E)); const ratio = Math.min(aA, aE) / Math.max(aA, aE);
    if (ratio < 0.8) continue;
    const st = overlapStats(A, E, 0, 0, 0.5); if (st.iou < 0.7) continue;
    const cA = centroid(A), cE = centroid(E); ctl.push({ dx: cE.x - cA.x, dz: cE.z - cA.z, x: cA.x, z: cA.z });
  }
  // (b) 位置ずれ疑い
  const sus = [], susDetail = { oneToMany: 0, existingAlsoMatched: 0, shapeSimilarAfterAlign: 0, shapeDissimilar: 0, reciprocalTwoSuspects: 0, noExistingFp: 0 };
  const perExisting = new Map(), matchedPartnerIds = new Set(); for (const m of matchedCtl.values()) for (const id of m.ids) matchedPartnerIds.add(id);
  const nearEdgeDist = [], sizeRatio = [], iouAligned = [], byCell = new Map();
  const susList = [...cand.entries()].filter(([sid, v]) => v.reason === 'possible-offset-of-existing' && inWard(v.fp) && !(classes.get(sid) || new Set()).has('no-existing-overlap'));
  for (const [sid, v] of susList) { const R = ovRing.get(sid); if (R && R.length === v.fp.length) { let mx = 0; for (let i = 0; i < R.length; i++) mx = Math.max(mx, Math.hypot(R[i][0] - v.fp[i][0], R[i][1] - v.fp[i][1])); txMax = Math.max(txMax, mx); txN++; } }
  for (const [sid, v] of susList) for (const id of v.ids) perExisting.set(id, (perExisting.get(id) || 0) + 1);
  for (const [sid, v] of susList) {
    const eid = v.ids[0], E = existing.get(eid); if (!E) { susDetail.noExistingFp++; continue; }
    if (perExisting.get(eid) > 1) susDetail.oneToMany++;
    if (matchedPartnerIds.has(eid)) susDetail.existingAlsoMatched++;
    const cA = centroid(v.fp), cE = centroid(E), dx = cE.x - cA.x, dz = cE.z - cA.z;
    const nb = nearestBoundaryDist(v.fp, E); nearEdgeDist.push(nb);
    const aA = Math.abs(ringArea(v.fp)), aE = Math.abs(ringArea(E)); sizeRatio.push(Math.min(aA, aE) / Math.max(aA, aE));
    const st = overlapStats(v.fp, E, -dx, -dz, 0.5); iouAligned.push(st.iou); if (st.iou >= 0.6) susDetail.shapeSimilarAfterAlign++; else susDetail.shapeDissimilar++;
    const rec = { dx, dz, x: cA.x, z: cA.z, sim: st.iou >= 0.6 }; sus.push(rec);
    const k = cellKey(cA.x, cA.z); (byCell.get(k) || byCell.set(k, []).get(k)).push(rec);
  }
  // 区境近傍(疑いが区の外周側にあるか)は、ward境界がここに無いので、作業領域bbox端からの距離で代用せず未測定として扱う
  // (e) 補完候補(新規)と既存の二重表示
  const news = [...cand.entries()].filter(([sid, v]) => (v.reason === 'no-existing-overlap' || v.status === 'new-candidate') && inWard(v.fp));
  const nd = { n: news.length, overlapGt0: 0, overlapGt5: 0, overlapGt50: 0, nearLt1m: 0, nearLt3mShapeSimilar: 0, nearLt3m: 0, classedElsewhere: 0 };
  for (const [sid, v] of news) {
    const cl = classes.get(sid); if (cl && [...cl].some((r) => r && r !== 'no-existing-overlap' && r !== 'new-candidate')) nd.classedElsewhere++;
    let maxOv = 0, minD = Infinity, nearestE = null;
    for (const id of near(v.fp, 3)) { const E = existing.get(id); const ov = overlapStats(v.fp, E, 0, 0, 1); if (ov.inA > maxOv) maxOv = ov.inA; const d = nearestBoundaryDist(v.fp, E); if (d < minD) { minD = d; nearestE = E; } }
    if (maxOv > 0) nd.overlapGt0++; if (maxOv > 0.05) nd.overlapGt5++; if (maxOv > 0.5) nd.overlapGt50++;
    if (minD < 1) nd.nearLt1m++;
    if (minD < 3) { nd.nearLt3m++; const cA = centroid(v.fp), cE = centroid(nearestE); if (overlapStats(v.fp, nearestE, cA.x - cE.x, cA.z - cE.z, 0.5).iou >= 0.6) nd.nearLt3mShapeSimilar++; }
  }
  // 地域偏り: 格子ごとの疑い平均ベクトルと対照平均ベクトル
  const cellRows = [];
  for (const [k, arr] of byCell) { if (arr.length < 5) continue; const cc = ctl.filter((c) => cellKey(c.x, c.z) === k); cellRows.push({ susN: arr.length, susMeanE: r2(mean(arr.map((a) => a.dx))), susMeanN: r2(mean(arr.map((a) => -a.dz))), ctlN: cc.length, ctlMeanE: cc.length ? r2(mean(cc.map((a) => a.dx))) : null, ctlMeanN: cc.length ? r2(mean(cc.map((a) => -a.dz))) : null }); }
  const holdByReason = {}; for (const v of cand.values()) if (v.status === 'hold' || v.reason) holdByReason[v.reason] = (holdByReason[v.reason] || 0) + 1;
  return {
    schema: 'offset-suspect-aggregate-v1', wardCode, publishable: false, adopted: 0,
    counts: { existingFootprints: existing.size, candidatesSeen: cand.size, offsetSuspectsUnique: susList.length, offsetSuspectsMeasured: sus.length, controlPairs: ctl.length },
    holdByReason,
    control: vecStats(ctl),
    suspects: vecStats(sus),
    suspectsShapeSimilar: vecStats(sus.filter((s) => s.sim)),
    suspectGeometry: { nearestBoundaryM: { p10: q(nearEdgeDist, .1), p50: q(nearEdgeDist, .5), p90: q(nearEdgeDist, .9) }, areaRatio: { p10: q(sizeRatio, .1), p50: q(sizeRatio, .5), p90: q(sizeRatio, .9) }, iouAfterCentroidAlign: { p10: q(iouAligned, .1), p50: q(iouAligned, .5), p90: q(iouAligned, .9) }, ...susDetail },
    regionalCells: { cellM: CELL, cellsWithGe5Suspects: cellRows.length, rows: cellRows.slice(0, 40) },
    newCandidatesVsExisting: nd,
    transformCheck: { suspectsCompared: txN, maxVertexDeviationM: +txMax.toFixed(3), note: 'Overture生GeoJSONをtoWorld(znorth-neg-v1)で再投影した輪郭と、照合出力fpの頂点差' },
    notMeasured: ['区境近傍の層別(区ポリゴン未読込)', '道路との重なり(tran層未生成)', '高さ(候補は高さ不明)'],
  };
}

if (isMainModule(import.meta.url)) {
  const a = {}; for (let i = 2; i < process.argv.length; i += 2) a[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
  const out = analyze(path.resolve(a['work-root']), a['ward-code'] || '27103');
  if (a.out) { if (fs.existsSync(a.out)) throw new Error('--out は新規パスのみ'); fs.mkdirSync(path.dirname(a.out), { recursive: true }); fs.writeFileSync(a.out, JSON.stringify(out, null, 2)); }
  console.log(JSON.stringify(out, null, 2));
}
