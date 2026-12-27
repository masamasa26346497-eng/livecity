#!/usr/bin/env node
// Issue #77: 道路面と重なり>50%で「面奥(deep-inside-single-ground-face)」と分類された候補を、輪郭属性・頂点数・面積・面側定義・LOD3有無で突合する(匿名集計のみ)。
//   node tools/supplement/trace-road-deep-cause.mjs --tran <tran GML dir> --overlay-dir <d> --existing-jsonl <jsonl> --out <新規.json> [--release 2026-11-18.0]
// 出力に ID・座標・形状・パスは含めない(行は序数のみ)。補正・移動・昇格・削除なし。LOD3 trafficArea が無い範囲は 'lod3-not-available'(未測定)。
import fs from 'node:fs';
import path from 'node:path';
import { isMainModule } from '../lib/paths.js';
import { listGml } from './build-ward-road-layer.mjs';
import { readRoadFaces, indexFaces, classifyOne, measureOutline } from './classify-road-overlap-cause.mjs';

const area = (r) => { let s = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += (r[j][0] * r[i][1]) - (r[i][0] * r[j][1]); return Math.abs(s) / 2; };
const bboxOf = (r) => { let x0 = 1e18, z0 = 1e18, x1 = -1e18, z1 = -1e18; for (const [x, z] of r) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } return [x0, z0, x1, z1]; };
const med = (v) => { const s = v.filter(Number.isFinite).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
const r1 = (v) => (v == null ? null : Math.round(v * 10) / 10);
const bboxHit = (a, b) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
const ringVerts = (r) => (r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? r.length - 1 : r.length);

/** 候補1件の突合行(匿名)。lod3Ix が null なら LOD3 は未測定。 */
export function traceOne(r, ix, lod3Ix, thr, medH) {
  const c = classifyOne(r, ix, thr, medH);
  if (!c.cat) return null;
  const dom = c.dom, b = bboxOf(r);
  const row = { category: c.cat, outlineVerts: ringVerts(r), outlineAreaM2: r1(area(r)), lod1Frac: r1(c.m.frac * 100) / 100,
    domFaceVerts: ringVerts(dom.p), domFaceHoles: dom.holes.length, domFaceAreaM2: r1(area(dom.p)), domFaceStructure: dom.structure, domFaceAdminClass: dom.adminClass, edgeDistM: r1(c.edgeD), sensitiveTo4mShift: c.sensitive };
  const lod3Near = lod3Ix ? lod3Ix.faces.filter((f) => bboxHit(f.bb, [b[0] - 20, b[1] - 20, b[2] + 20, b[3] + 20])).length : null;
  row.lod3 = !lod3Ix ? 'lod3-not-available' : lod3Near === 0 ? 'no-lod3-coverage-near' : 'lod3-near';
  if (lod3Near) row.lod3Frac = r1(measureOutline(r, lod3Ix).frac * 100) / 100;
  return row;
}

/** カテゴリ別・LOD3範囲内のみの LOD1/LOD3 同一指標(輪郭内格子点が道路面に入る率)比較。lod3Frac の無い行は未測定。 */
export function lod3Compare(rows) {
  const by = {};
  for (const x of rows) { const k = x.category; (by[k] ||= { rows: 0, lod3Measured: 0, lod3Lower: 0, lod3Same: 0, lod3Higher: 0, unmeasured: 0 }); const b = by[k]; b.rows++;
    if (x.lod3Frac == null) { b.unmeasured++; continue; } b.lod3Measured++; const d = x.lod3Frac - x.lod1Frac; if (d < -0.05) b.lod3Lower++; else if (d > 0.05) b.lod3Higher++; else b.lod3Same++; }
  return by;
}

export function traceSet(rings, ix, lod3Ix, thr, medH, only = 'deep-inside-single-ground-face', meta = null, exclude = null) {
  const rows = rings.map((r, i) => { const t = traceOne(r, ix, lod3Ix, thr, medH(r)); return t && meta ? { ...t, ...meta[i] } : t; }).filter(Boolean).filter((x) => !only || x.category === only).filter((x) => !exclude || x.category !== exclude);
  const cnt = (f) => rows.reduce((o, x) => { const k = f(x); o[k] = (o[k] || 0) + 1; return o; }, {});
  return { rows: rows.length, medianOutlineVerts: med(rows.map((x) => x.outlineVerts)), medianOutlineAreaM2: med(rows.map((x) => x.outlineAreaM2)), medianDomFaceAreaM2: med(rows.map((x) => x.domFaceAreaM2)),
    domFaceHolesDist: cnt((x) => String(Math.min(x.domFaceHoles, 3))), lod3: cnt((x) => x.lod3), byCategory: cnt((x) => x.category), lod3Compare: lod3Compare(rows), byStructure: cnt((x) => x.domFaceStructure), detail: rows };
}

if (isMainModule(import.meta.url)) {
  const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
  const tran = opt('tran'), ov = opt('overlay-dir'), ex = opt('existing-jsonl'), out = opt('out'), M = 200, EXCL = opt('exclude', null), ONLY = opt('only', 'deep-inside-single-ground-face') === 'all' ? null : opt('only', 'deep-inside-single-ground-face');
  if (!tran || !ov || !ex || !out) { console.error('usage'); process.exit(2); }
  if (fs.existsSync(out)) { console.error('out exists'); process.exit(2); }
  const proj = JSON.parse(fs.readFileSync('config/areas/osaka-city.json', 'utf8')).projection;
  const gmls = listGml(tran), faces = readRoadFaces(gmls, proj), ix = indexFaces(faces);
  const faces3 = readRoadFaces(gmls, proj, undefined, 'lod3MultiSurface'), lod3Ix = faces3.length ? indexFaces(faces3) : null;
  const rd = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
  const ovR = [], ovMeta = [], keys = new Set(); let provenance = {};
  for (const f of fs.readdirSync(ov)) { if (!/^tile_/.test(f)) continue; for (const b of rd(path.join(ov, f)).buildings || []) { const r = b.polys?.[0]?.[0] || b.fp; if (r && r.length >= 3) { ovR.push(r); ovMeta.push({ heightSource: b.heightSource ?? null, heightEstimated: b.heightEstimated ?? null, status: b.status ?? null, decisionReason: b.decisionReason ?? null, sourceVersion: b.sourceVersion ?? null, sourceDatasets: Array.isArray(b.sourceDatasets) ? b.sourceDatasets.join('+') : (b.sourceDatasets ?? null), surveyDate: b.surveyDate ?? null }); } Object.keys(b).forEach((k) => keys.add(k)); } }
  try { const m = rd(path.join(ov, 'manifest.json')); provenance = { release: m.release || m.overtureRelease || null, sources: m.sources || m.source || null, generatedAt: m.generatedAt || null }; } catch { /* manifest 無し */ }
  const bb = ovR.map(bboxOf), W = [Math.min(...bb.map((b) => b[0])) - M, Math.min(...bb.map((b) => b[1])) - M, Math.max(...bb.map((b) => b[2])) + M, Math.max(...bb.map((b) => b[3])) + M];
  const exR = []; for (const l of fs.readFileSync(ex, 'utf8').split('\n')) { if (!l) continue; const r = JSON.parse(l).fp; if (!r || r.length < 3) continue; const b = bboxOf(r); if (b[0] < W[0] || b[2] > W[2] || b[1] < W[1] || b[3] > W[3]) continue; exR.push(r); }
  const CELL = 50, medH = (r) => { const [x0, z0, x1, z1] = bboxOf(r); const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2; const hs = []; for (let i = -6; i <= 6; i++) for (let j = -6; j <= 6; j++) for (const k of ix.g.get(Math.floor(cx / CELL) + i + ',' + (Math.floor(cz / CELL) + j)) || []) hs.push(ix.faces[k].h); return med(hs); };
  const j = { schema: 'livecity.road-deep-trace/1', provenance: 'measured-in-ci', coordinateConvention: 'znorth-neg-v1', source: 'PLATEAU 大阪市2025 tran(lod1 / lod3 TrafficArea)', roadFacesLod1: faces.length, roadFacesLod3: faces3.length,
    lod3Availability: faces3.length ? 'present-in-subset' : 'absent', overlayRecordKeys: [...keys].sort(), overlayProvenance: provenance,
    overlay: traceSet(ovR, ix, lod3Ix, 0.5, medH, ONLY, ovMeta, EXCL), existing: traceSet(exR, ix, lod3Ix, 0.5, medH, ONLY, null, EXCL),
    only: ONLY || 'all', exclude: EXCL,
    note: '行は序数なし・ID/座標なし。分類は属性・頂点数・面積・面側定義・LOD3有無のみ。根拠不足は保留維持。補正・移動・昇格・削除なし。' };
  fs.writeFileSync(out, JSON.stringify(j, null, 1) + '\n'); console.log(JSON.stringify({ ...j, overlay: { ...j.overlay, detail: undefined }, existing: { ...j.existing, detail: undefined } }));
}
