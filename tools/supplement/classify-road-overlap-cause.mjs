#!/usr/bin/env node
// Issue #77: 道路面と重なり>50%の輪郭(補完/既存を【同一指標・同一分類】)の匿名原因分類。
//   node tools/supplement/classify-road-overlap-cause.mjs --tran <tran GML dir> --overlay-dir <d> --existing-jsonl <jsonl> --out <新規.json> [--threshold 0.5] [--margin 200]
// tran GML(公式 PLATEAU 2025)から道路面を読み直し、構造区分(橋/高架/交差部…)・面の高さ(posList の h)・輪郭と面境界の位置関係・平行移動への感度で区別する。
// 出力は集計のみ(ID/座標/形状/パスなし)。補正・移動なし(平行移動は感度の測定であり、適用しない)。根拠が割れる場合は 'undetermined' のまま。
import fs from 'node:fs';
import path from 'node:path';
import { isMainModule } from '../lib/paths.js';
import { latLonToZNorthNeg, roadAttributesFromBlock } from '../convert-plateau-tran.js';
import { listGml, pip } from './build-ward-road-layer.mjs';

const CELL = 50;
const bboxOf = (r) => { let x0 = 1e18, z0 = 1e18, x1 = -1e18, z1 = -1e18; for (const [x, z] of r) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } return [x0, z0, x1, z1]; };
const med = (v) => { const s = v.filter(Number.isFinite).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
const r1 = (v) => (v == null ? null : Math.round(v * 10) / 10);

/** tran GML → 道路面(外周・穴・属性・面の平均高さ)。トンネルは除外(build-ward-road-layer と同じ)。 */
export function readRoadFaces(gmls, proj, readFile = (f) => fs.readFileSync(f, 'utf8'), lodTag = 'lod1MultiSurface') {
  const faces = [], seen = new Set();
  for (const f of gmls) {
    for (const rm of readFile(f).matchAll(/<tran:Road\b[\s\S]*?<\/tran:Road>/g)) {
      const at = roadAttributesFromBlock(rm[0]);
      if (at.surfaceKind === 'subsurface') continue;
      if (at.gmlId) { if (seen.has(at.gmlId)) continue; seen.add(at.gmlId); }
      const lms = [...rm[0].matchAll(new RegExp('<tran:' + lodTag + '>[\\s\\S]*?</tran:' + lodTag + '>', 'g'))]; if (!lms.length) continue;
      for (const pm of lms.flatMap((lm) => [...lm[0].matchAll(/<gml:Polygon\b[\s\S]*?<\/gml:Polygon>/g)])) {
        const ring = (frag) => { const m = frag.match(/<gml:posList[^>]*>([\s\S]*?)<\/gml:posList>/); if (!m) return null; const n = m[1].trim().split(/\s+/).map(Number); const p = [], hs = []; for (let i = 0; i + 2 < n.length; i += 3) { p.push(latLonToZNorthNeg(n[i], n[i + 1], proj)); hs.push(n[i + 2]); } return p.length >= 4 ? { p, h: hs.reduce((a, b) => a + b, 0) / hs.length } : null; };
        const ex = [...pm[0].matchAll(/<gml:exterior>[\s\S]*?<\/gml:exterior>/g)].map((m) => ring(m[0])).filter(Boolean)[0];
        if (!ex) continue;
        const holes = [...pm[0].matchAll(/<gml:interior>[\s\S]*?<\/gml:interior>/g)].map((m) => ring(m[0])).filter(Boolean).map((x) => x.p);
        faces.push({ p: ex.p, holes, h: ex.h, structure: at.structure, adminClass: at.adminClass, bb: bboxOf(ex.p) });
      }
    }
  }
  return faces;
}
export function indexFaces(faces) { const g = new Map(); faces.forEach((f, i) => { for (let cx = Math.floor(f.bb[0] / CELL); cx <= Math.floor(f.bb[2] / CELL); cx++) for (let cz = Math.floor(f.bb[1] / CELL); cz <= Math.floor(f.bb[3] / CELL); cz++) { const k = cx + ',' + cz; (g.get(k) || g.set(k, []).get(k)).push(i); } }); return { g, faces }; }
const facesAt = (ix, x, z) => { const o = []; for (const i of ix.g.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL)) || []) { const f = ix.faces[i]; if (x >= f.bb[0] && x <= f.bb[2] && z >= f.bb[1] && z <= f.bb[3] && pip(x, z, f.p) && !f.holes.some((h) => pip(x, z, h))) o.push(i); } return o; };
function distToRing(x, z, ring) { let d = 1e18; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [ax, az] = ring[j], [bx, bz] = ring[i]; const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz; let t = L ? ((x - ax) * dx + (z - az) * dz) / L : 0; t = Math.max(0, Math.min(1, t)); d = Math.min(d, Math.hypot(x - (ax + t * dx), z - (az + t * dz))); } return d; }

/** 1輪郭の測定。shift は道路面側を動かす代わりに点を逆方向へ動かす(適用はせず感度だけ測る)。 */
export function measureOutline(r, ix, shift = [0, 0]) {
  const [x0, z0, x1, z1] = bboxOf(r); let n = 0, h = 0; const hitFaces = new Map();
  for (let x = x0; x <= x1; x += 2) for (let z = z0; z <= z1; z += 2) if (pip(x, z, r)) { n++; const hs = facesAt(ix, x - shift[0], z - shift[1]); if (hs.length) { h++; for (const i of hs) hitFaces.set(i, (hitFaces.get(i) || 0) + 1); } }
  if (!n) { const cx = r.reduce((u, p) => u + p[0], 0) / r.length, cz = r.reduce((u, p) => u + p[1], 0) / r.length; n = 1; const hs = facesAt(ix, cx - shift[0], cz - shift[1]); h = hs.length ? 1 : 0; hs.forEach((i) => hitFaces.set(i, 1)); }
  return { frac: h / n, area: n * 4, hitFaces };
}

const SHIFTS = []; for (let dx = -12; dx <= 12; dx += 2) for (let dz = -12; dz <= 12; dz += 2) SHIFTS.push([dx, dz]);
const ELEV_REL_M = 4; // 近傍(300m)の面高さ中央値より4m超高い面は「高架・橋らしい」(構造区分が unknown の保険)

export function classifyOne(r, ix, thr, localMedianH) {
  const m = measureOutline(r, ix);
  if (m.frac <= thr) return { m, cat: null };
  const ranked = [...m.hitFaces.entries()].sort((a, b) => b[1] - a[1]); const dom = ix.faces[ranked[0][0]];
  const cx = r.reduce((u, p) => u + p[0], 0) / r.length, cz = r.reduce((u, p) => u + p[1], 0) / r.length;
  const edgeD = Math.min(distToRing(cx, cz, dom.p), ...dom.holes.map((hh) => distToRing(cx, cz, hh)));
  const relH = Number.isFinite(localMedianH) ? dom.h - localMedianH : null;
  const elevated = ['elevated', 'bridge'].includes(dom.structure) || (relH != null && relH > ELEV_REL_M);
  // 4m 以内の平行移動で 5% 以下に落ちる=縁に載った薄い重なり(感度が高い)。落ちない=面の内部に深く入っている
  const near = SHIFTS.filter(([a, b]) => Math.abs(a) <= 4 && Math.abs(b) <= 4 && (a || b)).map((s) => measureOutline(r, ix, s).frac);
  const sensitive = near.some((f) => f <= 0.05);
  let cat;
  if (elevated) cat = 'on-elevated-or-bridge-face';
  else if (dom.structure === 'intersection' || ranked.length >= 2) cat = 'junction-or-multi-face';
  else if (m.frac >= 0.95 && edgeD > 5 && !sensitive) cat = 'deep-inside-single-ground-face';
  else cat = 'edge-straddling-or-sensitive';
  return { m, cat, dom, edgeD, relH, sensitive, nFaces: ranked.length };
}

function summarize(rings, ix, thr, medH, name) {
  const rows = rings.map((r) => classifyOne(r, ix, thr, medH(r))); const sel = rows.map((x, i) => ({ ...x, r: rings[i] })).filter((x) => x.cat);
  const cnt = (f) => sel.reduce((o, x) => { const k = f(x); o[k] = (o[k] || 0) + 1; return o; }, {});
  // 部分集合全体の平行移動感度(適用はしない)
  const tot = SHIFTS.map(([a, b]) => ({ s: [a, b], v: sel.reduce((u, x) => u + measureOutline(x.r, ix, [a, b]).frac, 0) }));
  const best = tot.reduce((p, q) => (q.v < p.v ? q : p)); const zero = tot.find((t) => t.s[0] === 0 && t.s[1] === 0);
  return { set: name, outlines: rings.length, over50: sel.length, byCategory: cnt((x) => x.cat), byStructure: cnt((x) => x.dom.structure), byAdminClass: cnt((x) => x.dom.adminClass),
    faceCountDist: cnt((x) => String(Math.min(x.nFaces, 3)) + (x.nFaces >= 3 ? '+' : '')), elevatedByRelHeight: sel.filter((x) => x.relH != null && x.relH > ELEV_REL_M).length,
    edgeDistBins: cnt((x) => (x.edgeD < 2 ? '<2m' : x.edgeD < 5 ? '2-5m' : '>=5m')), sensitiveTo4mShift: sel.filter((x) => x.sensitive).length,
    medianAreaM2: med(sel.map((x) => x.m.area)), medianFrac: r1(med(sel.map((x) => x.m.frac)) * 100) / 100,
    shiftScan: { range: '±12m/2m刻み(測定のみ・適用なし)', sumFrac_at_0_0: r1(zero.v), minAt: best.s, minSumFrac: r1(best.v), zeroIsMinimum: best.s[0] === 0 && best.s[1] === 0 } };
}

if (isMainModule(import.meta.url)) {
  const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
  const tran = opt('tran'), ov = opt('overlay-dir'), ex = opt('existing-jsonl'), out = opt('out'), thr = Number(opt('threshold', 0.5)), M = Number(opt('margin', 200));
  if (!tran || !ov || !ex || !out) { console.error('usage'); process.exit(2); }
  if (fs.existsSync(out)) { console.error('out exists'); process.exit(2); }
  const proj = JSON.parse(fs.readFileSync('config/areas/osaka-city.json', 'utf8')).projection;
  const faces = readRoadFaces(listGml(tran), proj); const ix = indexFaces(faces);
  const rd = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
  const ovR = []; for (const f of fs.readdirSync(ov)) { if (!/^tile_/.test(f)) continue; for (const b of rd(path.join(ov, f)).buildings || []) { const r = b.polys?.[0]?.[0] || b.fp; if (r && r.length >= 3) ovR.push(r); } }
  const bb = ovR.map(bboxOf), W = [Math.min(...bb.map((b) => b[0])) - M, Math.min(...bb.map((b) => b[1])) - M, Math.max(...bb.map((b) => b[2])) + M, Math.max(...bb.map((b) => b[3])) + M];
  const exR = []; for (const l of fs.readFileSync(ex, 'utf8').split('\n')) { if (!l) continue; const r = JSON.parse(l).fp; if (!r || r.length < 3) continue; const b = bboxOf(r); if (b[0] < W[0] || b[2] > W[2] || b[1] < W[1] || b[3] > W[3]) continue; exR.push(r); }
  // 近傍(300m)の面高さ中央値(グリッド索引から)
  const medH = (r) => { const [x0, z0, x1, z1] = bboxOf(r); const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2; const hs = []; for (let i = -6; i <= 6; i++) for (let j = -6; j <= 6; j++) for (const k of ix.g.get(Math.floor(cx / CELL) + i + ',' + (Math.floor(cz / CELL) + j)) || []) hs.push(ix.faces[k].h); return med(hs); };
  const j = { schema: 'livecity.road-overlap-cause/1', provenance: 'measured-in-ci', coordinateConvention: 'znorth-neg-v1', source: 'PLATEAU 大阪市2025 tran lod1MultiSurface(公式 source-lock)',
    metric: `輪郭内2m格子点が道路面に入る率>${thr}`, roadFaces: faces.length, existingWindow: `overlay bbox+${M}m`,
    overlay: summarize(ovR, ix, thr, medH, 'supplement-overlay'), existing: summarize(exR, ix, thr, medH, 'existing-2025'),
    note: '分類は道路面の属性・高さ・輪郭と面縁の位置・平行移動感度のみに基づく。原因の確定ではなく、根拠が割れる場合は保留維持。補正・移動・昇格・削除なし。' };
  fs.writeFileSync(out, JSON.stringify(j, null, 1) + '\n'); console.log(JSON.stringify(j));
}
