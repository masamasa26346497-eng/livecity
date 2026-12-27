#!/usr/bin/env node
// Issue #77 位置ずれ: 建物(PC 2024由来タイル等)と 45I 道路の相対位置を「広域・局所ゾーン別」に測り、平行移動/縮尺/回転を切り分ける(読取専用・補正なし・匿名集計のみ)。
//   node tools/supplement/fit-local-transform.mjs --ward-dir <区dir> --layers-dir <layers dir> [--ward <id>] [--out <新規json>] [--range 120] [--step 6]
// 既存 offsetScan(±40m, halfW6m) の問題: ①探索端が最良で浅い下がり(36%→31%)でも「ずれ検出」になる(密集区では halfW=6m で飽和し、動かせば単調に下がるだけ)。
//   本ツールは(1)判別力の高い halfW(既定2.5m)(2)探索範囲を広げる(3)「内部の局所的な谷」だけを検出とみなす(端の最良・浅い谷は inconclusive)(4)ゾーン別の谷位置から相似変換(t,縮尺,回転)を当てはめる。
// 出力の数値は診断用で、補正値には使わない(本体・タイル・レイヤーは一切書き換えない)。
import fs from 'node:fs';
import path from 'node:path';
import { loadBuildingPoints, makeLineIndex } from './diagnose-local-alignment.mjs';
import { isMainModule } from '../lib/paths.js';

const r1 = (v) => Math.round(v * 10) / 10;
const r3 = (v) => Math.round(v * 1000) / 1000;

/** 道路を (dx,dz) 動かしたときの「重心が中心線 halfW 以内」件数の格子。 */
export function hitGrid(points, roadIdx, { range = 120, step = 6, halfW = 2.5 } = {}) {
  const cells = [];
  for (let dx = -range; dx <= range; dx += step) for (let dz = -range; dz <= range; dz += step) {
    let hit = 0; for (const [x, z] of points) { const d = roadIdx.dist(x - dx, z - dz, halfW + 0.5); if (d !== null && d <= halfW) hit++; }
    cells.push({ dx, dz, hit });
  }
  return cells;
}

/** 格子から判定。内部の局所的な谷(端でない・平均より十分低い・(0,0)より十分低い)のみ「検出」。 */
export function classifyGrid(cells, { range = 120, step = 6 } = {}) {
  const at0 = cells.find((c) => c.dx === 0 && c.dz === 0) || cells[0];
  const best = cells.reduce((m, c) => (c.hit < m.hit || (c.hit === m.hit && Math.hypot(c.dx, c.dz) < Math.hypot(m.dx, m.dz)) ? c : m), cells[0]); // 同値は(0,0)に近い方(周期的な道路格子の折返し対策)
  const mean = cells.reduce((s, c) => s + c.hit, 0) / cells.length;
  const onEdge = Math.abs(best.dx) >= range - step || Math.abs(best.dz) >= range - step;
  const dip = mean > 0 ? 1 - best.hit / mean : 0;            // 全体平均に対する谷の深さ
  const gain = at0.hit > 0 ? 1 - best.hit / at0.hit : 0;      // (0,0)からの改善
  const zeroIsLow = at0.hit <= best.hit * 1.1 + 2;
  let verdict;
  if (zeroIsLow) verdict = 'aligned';
  else if (onEdge) verdict = 'inconclusive-edge';             // 探索端が最良 = 谷が範囲外、または平坦。ずれの証拠にしない
  else if (dip >= 0.3 && gain >= 0.25) verdict = 'translation-detected';
  else verdict = 'inconclusive-shallow';
  return { verdict, atZero: at0.hit, best: { dx: best.dx, dz: best.dz, hit: best.hit }, meanHit: r1(mean), dip: r3(dip), gainFromZero: r3(gain), bestOnEdge: onEdge, distM: r1(Math.hypot(best.dx, best.dz)) };
}

/** ゾーン別に格子判定し、検出ゾーンの (中心r, オフセット) から 相似変換 d = t + k*r + th*perp(r) を最小二乗で当てはめる。 */
export function fitSimilarity(zones) {
  const Z = zones.filter((z) => z.verdict === 'translation-detected');
  if (Z.length < 4) return { fitted: false, reason: 'need>=4 detected zones', detectedZones: Z.length };
  // 未知数 [tx,tz,k,th]: dx = tx + k*x - th*z ; dz = tz + k*z + th*x   (r は区中心でなく投影原点基準)
  const A = [], b = [];
  for (const z of Z) { A.push([1, 0, z.cx, -z.cz]); b.push(z.best.dx); A.push([0, 1, z.cz, z.cx]); b.push(z.best.dz); }
  const n = 4, M = Array.from({ length: n }, () => new Array(n + 1).fill(0));
  for (let r = 0; r < A.length; r++) for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) M[i][j] += A[r][i] * A[r][j]; M[i][n] += A[r][i] * b[r]; }
  for (let i = 0; i < n; i++) { let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r; [M[i], M[p]] = [M[p], M[i]]; if (Math.abs(M[i][i]) < 1e-9) return { fitted: false, reason: 'degenerate geometry', detectedZones: Z.length };
    for (let r = 0; r < n; r++) if (r !== i) { const f = M[r][i] / M[i][i]; for (let c = i; c <= n; c++) M[r][c] -= f * M[i][c]; } }
  const [tx, tz, k, th] = M.map((row, i) => row[n] / row[i]);
  let ss = 0; for (let r = 0; r < A.length; r++) { const p = A[r][0] * tx + A[r][1] * tz + A[r][2] * k + A[r][3] * th; ss += (p - b[r]) ** 2; }
  const rms = Math.sqrt(ss / A.length);
  return { fitted: true, detectedZones: Z.length, tx: r1(tx), tz: r1(tz), scalePpm: r1(k * 1e6), rotationMrad: r3(th * 1e3), rmsResidualM: r1(rms), note: '診断のみ。補正値として使用しない(元データ差と区別できない)' };
}

export function scanZones(points, roadIdx, { zoneSize = 1500, minPts = 150, perZone = 1200, ...gridOpt } = {}) {
  const by = new Map();
  for (const p of points) { const k = Math.floor(p[0] / zoneSize) + '_' + Math.floor(p[1] / zoneSize); (by.get(k) || by.set(k, []).get(k)).push(p); }
  const out = [];
  for (const [k, arr] of by) {
    if (arr.length < minPts) continue;
    const P = arr.length > perZone ? arr.filter((_, i) => i % Math.ceil(arr.length / perZone) === 0) : arr;
    const [ix, iz] = k.split('_').map(Number);
    const cells = hitGrid(P, roadIdx, gridOpt), c = classifyGrid(cells, gridOpt);
    out.push({ zone: k, cx: (ix + 0.5) * zoneSize, cz: (iz + 0.5) * zoneSize, points: arr.length, sampled: P.length, ...c });
  }
  return out;
}

/** 独立基準(N03 区ポリゴン, znorth-neg-v1 のローカル座標)に対する建物の内側率が (0,0) で最大か。道路に依存しない補助指標。 */
export function boundaryInsideShift(points, rings, { range = 60, step = 10, maxPts = 4000 } = {}) {
  const inRing = (x, z, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a[1] > z) !== (b[1] > z) && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
  const P = points.length > maxPts ? points.filter((_, i) => i % Math.ceil(points.length / maxPts) === 0) : points;
  let best = null, at0 = null;
  for (let dx = -range; dx <= range; dx += step) for (let dz = -range; dz <= range; dz += step) {
    let n = 0; for (const [x, z] of P) if (rings.some((r) => inRing(x + dx, z + dz, r))) n++;
    const c = { dx, dz, n }; if (dx === 0 && dz === 0) at0 = c; if (!best || n > best.n) best = c;
  }
  return { sampled: P.length, atZeroPct: r1(at0.n / P.length * 100), best: { dx: best.dx, dz: best.dz, pct: r1(best.n / P.length * 100) }, zeroIsMax: at0.n >= best.n, note: '区境付近の建物のみが効く弱い指標。補助' };
}

export function fitLocalTransform({ wardDir, layersDir, ward = null, polyRings = null, range = 120, step = 6, halfW = 2.5 }) {
  const b = loadBuildingPoints(wardDir); const j = (() => { try { return JSON.parse(fs.readFileSync(path.join(layersDir, 'roads.json'), 'utf8')); } catch { return null; } })();
  const out = { schema: 'livecity.local-transform-fit/1', readOnly: true, noCorrectionApplied: true, ward, params: { range, step, halfW }, buildings: b.pts.length };
  if (!b.pts.length) return { ...out, status: 'no-buildings' };
  if (!j || !Array.isArray(j.features) || !j.features.length) return { ...out, status: 'no-roads' };
  const idx = makeLineIndex(j.features);
  const sub = b.pts.length > 4000 ? b.pts.filter((_, i) => i % Math.ceil(b.pts.length / 4000) === 0) : b.pts;
  out.global = classifyGrid(hitGrid(sub, idx, { range, step, halfW }), { range, step });
  // 参考: 旧指標(halfW=6)の飽和度。halfW=6 のゼロ値が大きいほど「密集で飽和」しやすい
  out.legacyMetricAtZeroPct = r1(sub.filter(([x, z]) => { const d = idx.dist(x, z, 7); return d !== null && d <= 6; }).length / sub.length * 100);
  out.discriminativeAtZeroPct = r1(sub.filter(([x, z]) => { const d = idx.dist(x, z, halfW + 0.5); return d !== null && d <= halfW; }).length / sub.length * 100);
  const zones = scanZones(b.pts, idx, { range, step, halfW });
  out.zones = zones.map(({ cx, cz, ...z }) => ({ ...z, cxKm: r1(cx / 1000), czKm: r1(cz / 1000) }));
  const counts = {}; for (const z of zones) counts[z.verdict] = (counts[z.verdict] || 0) + 1;
  out.zoneVerdictCounts = counts;
  out.similarityFit = fitSimilarity(zones);
  if (polyRings) out.boundaryReference = boundaryInsideShift(b.pts, polyRings);
  out.status = 'measured';
  out.conclusion = out.global.verdict === 'translation-detected' || out.similarityFit.fitted ? 'offset-candidate (診断のみ・補正せず)' : out.global.verdict === 'aligned' ? 'no-offset-detected' : 'inconclusive (谷が範囲外/浅い: ずれの証拠ではない)';
  return out;
}

if (isMainModule(import.meta.url)) {
  const a = process.argv.slice(2), opt = (k, d = null) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
  const wardDir = opt('ward-dir'), layersDir = opt('layers-dir'); if (!wardDir || !layersDir) { console.error('usage: --ward-dir <dir> --layers-dir <dir> [--ward id] [--out new.json]'); process.exit(2); }
  const ward = opt('ward'); let rings = null;
  try { const p = JSON.parse(fs.readFileSync('data/processed/osaka-city/boundaries/ward-classification-polygons.json', 'utf8')); const w = ward && p.wards.find((x) => x.wardId === ward); if (w) rings = w.polygons.map((q) => q.outer); } catch { /* optional */ }
  const res = fitLocalTransform({ wardDir, layersDir, ward, polyRings: rings, range: +(opt('range') || 120), step: +(opt('step') || 6) });
  const txt = JSON.stringify(res, null, 1) + '\n'; const out = opt('out');
  if (out) { fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true }); fs.writeFileSync(out, txt); }
  console.log(`[fit-local-transform] ${ward || ''} status=${res.status} global=${res.global && res.global.verdict} zones=${JSON.stringify(res.zoneVerdictCounts || {})} fit=${res.similarityFit && res.similarityFit.fitted} => ${res.conclusion || ''}`);
  if (!out) process.stdout.write(txt);
}
