#!/usr/bin/env node
// tools/supplement/screen-city-overlay.mjs [Issue #77 / 24区候補の道路重複・既存重複 最終検査]
//   node tools/supplement/screen-city-overlay.mjs --dir temp/city24/overlay-city --tran-dir temp/tran --existing temp/all.jsonl --out temp/screened
//        [--export-json <新規.json>] [--road-overlap 0.10] [--existing-overlap 0.05] [--cand-overlap 0.05] [--min-area 2] [--margin 150]
// 入力: city-overlay(manifest.json + tile_*.json) / PLATEAU 大阪市2025 tran GML(*_tran_6697_op.gml 再帰探索) / mission36k JSONL(ファイル・ディレクトリ・カンマ区切り)
// 出力(--out 配下・新規のみ。上書き禁止・git追跡dir拒否):
//   overlay-city/  通過分のみ。元と同じ city-overlay 契約(manifest + tile_*.json)。publishable=false 固定・高さ不明のまま。
//   held.json      保留候補の id と理由(形状なし。temp限定)。
//   report.json    匿名の件数・閾値のみ。
// 座標: build-ward-road-layer と同じ convert-plateau-tran.js の latLonToZNorthNeg(config/areas/osaka-city.json の projection)。補正・一律移動なし。
// 保留の理由(優先順の主理由。flags には該当した全理由を別途数える):
//   invalid-geometry / road-mesh-unconfirmed / centroid-in-road / road-overlap / existing-overlap / candidate-duplicate
// 候補同士の重複は相手と双方を保留(どちらが正かを決めない)。保留は昇格しない。メモリは既存JSONLを候補近傍だけ保持するため低い。
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { isMainModule } from '../lib/paths.js';
import { checkOverlayDir } from '../lib/local-overlay.js';
import { meshRectWorld } from '../lib/plateau2025-jsonl-extract.js';
import { buildRoadFeatures, listGml, pip } from './build-ward-road-layer.mjs';
import { loadCityOverlay, verifyCityOverlay } from './city-overlay.mjs';

export const DEFAULTS = Object.freeze({ roadOverlap: 0.10, existingOverlap: 0.05, candOverlap: 0.05, minArea: 2, margin: 150, cell: 100 });
export const REASONS = ['invalid-geometry', 'road-mesh-unconfirmed', 'centroid-in-road', 'road-overlap', 'existing-overlap', 'candidate-duplicate'];

const fin = (v) => typeof v === 'number' && Number.isFinite(v);
export function ringArea(r) { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j][0] * r[i][1] - r[i][0] * r[j][1]; return a / 2; }
export function ringCentroid(r) {
  let a = 0, cx = 0, cz = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const f = r[j][0] * r[i][1] - r[i][0] * r[j][1]; a += f; cx += (r[j][0] + r[i][0]) * f; cz += (r[j][1] + r[i][1]) * f; }
  return Math.abs(a) < 1e-9 ? null : [cx / (3 * a), cz / (3 * a)];
}
const bboxOf = (r) => { let a = 1e18, b = -1e18, c = 1e18, d = -1e18; for (const [x, z] of r) { if (x < a) a = x; if (x > b) b = x; if (z < c) c = z; if (z > d) d = z; } return [a, b, c, d]; };
function segX(p, q, r, s) {
  const o = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const d1 = o(p, q, r), d2 = o(p, q, s), d3 = o(r, s, p), d4 = o(r, s, q);
  return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0)) && d1 !== 0 && d2 !== 0 && d3 !== 0 && d4 !== 0;
}
/** 自己交差(隣接しない辺どうしの交差)。頂点数は上限200(超過は不正扱い)。 */
export function selfIntersects(r) {
  const n = r.length; if (n > 200) return true;
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) { if (i === 0 && j === n - 1) continue; if (segX(r[i], r[(i + 1) % n], r[j], r[(j + 1) % n])) return true; }
  return false;
}
/** 候補の外周 ring を検査。問題なければ null、あれば理由文字列。 */
export function geometryProblem(fp, minArea) {
  if (!Array.isArray(fp) || fp.length < 3) return 'too-few-vertices';
  if (!fp.every((p) => Array.isArray(p) && fin(p[0]) && fin(p[1]))) return 'non-finite';
  if (Math.abs(ringArea(fp)) < minArea) return 'area-too-small';
  if (selfIntersects(fp)) return 'self-intersection';
  return null;
}

/** 候補 ring 内の標本点(bbox格子∩内部)。面積比の近似に使う。決定的。 */
export function samplePoints(fp) {
  const [a, b, c, d] = bboxOf(fp), n = Math.max(6, Math.min(16, Math.ceil(Math.max(b - a, d - c) / 2)));
  const pts = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const x = a + ((i + 0.5) / n) * (b - a), z = c + ((j + 0.5) / n) * (d - c); if (pip(x, z, fp)) pts.push([x, z]); }
  return pts;
}

/** 多角形(穴つき)群の格子索引。covers(x,z) で点が内側か。 */
export class PolyIndex {
  constructor(cell = DEFAULTS.cell) { this.cell = cell; this.grid = new Map(); this.n = 0; }
  add(outer, holes = [], id = null) {
    const bb = bboxOf(outer), p = { outer, holes, bb, id }, c = this.cell; this.n++;
    for (let i = Math.floor(bb[0] / c); i <= Math.floor(bb[1] / c); i++) for (let j = Math.floor(bb[2] / c); j <= Math.floor(bb[3] / c); j++) { const k = i + '_' + j; (this.grid.get(k) || this.grid.set(k, []).get(k)).push(p); }
  }
  at(x, z) { return this.grid.get(Math.floor(x / this.cell) + '_' + Math.floor(z / this.cell)) || []; }
  covers(x, z, skipId = null) { return this.at(x, z).some((p) => (skipId == null || p.id !== skipId) && x >= p.bb[0] && x <= p.bb[1] && z >= p.bb[2] && z <= p.bb[3] && pip(x, z, p.outer) && !p.holes.some((h) => pip(x, z, h))); }
  /** 標本点のうち内側の割合。 */
  coverFraction(pts, skipId = null) { if (!pts.length) return 0; let h = 0; for (const [x, z] of pts) if (this.covers(x, z, skipId)) h++; return h / pts.length; }
}

/** tran GML のファイル名先頭8桁(3次メッシュ)。 */
export const meshOfTranFile = (f) => { const m = path.basename(f).match(/^(\d{8})_tran/); return m ? m[1] : null; };
/** 候補の全頂点が、tran が存在するメッシュの和集合に入るか(1頂点でも外なら未確認)。 */
export function roadMeshConfirmed(fp, rects) { return fp.every(([x, z]) => rects.some((r) => x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ)); }

/**
 * 検査本体(I/O なし)。
 * @param {{buildings:object[]}[]} tiles  overlay タイル(tx,tz,buildings[{id,sourceId,fp,...}])
 * @param {{roads:PolyIndex, roadMeshRects:object[]|null, existing:PolyIndex}} ctx
 */
export function screenBuildings(items, ctx, th = DEFAULTS) {
  const res = new Map(); // id -> {reasons:Set}
  const mark = (id, r) => (res.get(id) || res.set(id, new Set()).get(id)).add(r);
  const cand = new PolyIndex(th.cell), samples = new Map();
  items.forEach((b, i) => { b._i = i; });
  for (const b of items) {
    const id = b._i, prob = geometryProblem(b.fp, th.minArea);
    if (prob) { mark(id, 'invalid-geometry'); continue; }
    cand.add(b.fp, [], id);
    const pts = samplePoints(b.fp); samples.set(id, pts);
    if (!ctx.roadMeshRects || !roadMeshConfirmed(b.fp, ctx.roadMeshRects)) mark(id, 'road-mesh-unconfirmed');
    else {
      const c = ringCentroid(b.fp);
      if (c && ctx.roads.covers(c[0], c[1])) mark(id, 'centroid-in-road');
      if (ctx.roads.coverFraction(pts) >= th.roadOverlap) mark(id, 'road-overlap');
    }
    const c2 = ringCentroid(b.fp);
    if ((c2 && ctx.existing.covers(c2[0], c2[1])) || ctx.existing.coverFraction(pts) >= th.existingOverlap) mark(id, 'existing-overlap');
  }
  // 候補同士: 自分の標本点が他候補に入る割合(片方向でも閾値超なら双方保留)
  const byId = new Map(); for (const list of cand.grid.values()) for (const p of list) byId.set(p.id, p);
  for (const [id, pts] of samples) {
    const near = new Set();
    for (const [x, z] of pts) for (const p of cand.at(x, z)) if (p.id !== id) near.add(p.id);
    for (const oid of near) {
      const o = byId.get(oid); let h = 0;
      for (const [x, z] of pts) if (x >= o.bb[0] && x <= o.bb[1] && z >= o.bb[2] && z <= o.bb[3] && pip(x, z, o.outer)) h++;
      if (pts.length && h / pts.length >= th.candOverlap) { mark(id, 'candidate-duplicate'); mark(oid, 'candidate-duplicate'); }
    }
  }
  return res;
}

export function summarize(items, res) {
  const primary = Object.fromEntries(REASONS.map((r) => [r, 0])), flagged = Object.fromEntries(REASONS.map((r) => [r, 0]));
  let held = 0;
  for (const b of items) { const s = res.get(b._i); if (!s) continue; held++; for (const r of s) flagged[r]++; primary[REASONS.find((r) => s.has(r))]++; }
  return { candidates: items.length, passed: items.length - held, held, heldByPrimaryReason: primary, heldFlaggedAnyReason: flagged };
}

/** 通過分のみを、元と同じ city-overlay 契約(manifest + tile_*.json)へ再構成(メモリ上)。 */
export function rebuildOverlay(manifest, tiles, res) {
  const out = {}, list = [];
  for (const t of manifest.tiles || []) {
    const src = tiles[t.file]; if (!src) continue;
    const keep = (src.buildings || []).filter((b) => !res.has(b._i)); if (!keep.length) continue;
    const f = `tile_${t.tx}_${t.tz}.json`;
    out[f] = { ...src, count: keep.length, buildings: keep.map(({ _i, ...rest }) => rest) };
    list.push({ tx: t.tx, tz: t.tz, file: f, count: keep.length });
  }
  const total = list.reduce((n, t) => n + t.count, 0);
  return { manifest: { ...manifest, tiles: list, counts: { ...(manifest.counts || {}), buildings: total, tiles: list.length }, screened: true, publishable: false,
    note: '非公開ローカル専用(道路重複・既存重複の最終検査通過分)。高さ不明・未確認候補のまま。Git/Preview/公開へ置かない。' }, tiles: out };
}

async function streamExisting(files, wanted, idx) {
  // 候補の拡張bboxに触れる既存建物だけ保持(メモリ抑制)。
  let read = 0, kept = 0, bad = 0;
  const near = (bb) => wanted.some((w) => bb[1] >= w[0] && bb[0] <= w[1] && bb[3] >= w[2] && bb[2] <= w[3]);
  for (const f of files) {
    const rl = readline.createInterface({ input: fs.createReadStream(f, 'utf8'), crlfDelay: Infinity });
    for await (const line of rl) {
      if (!line.trim()) continue; let r; try { r = JSON.parse(line); } catch { bad++; continue; }
      read++; const fp = r.fp; if (!Array.isArray(fp) || fp.length < 3 || !fp.every((p) => fin(p?.[0]) && fin(p?.[1]))) { bad++; continue; }
      if (!near(bboxOf(fp))) continue;
      idx.add(fp, (r.rings || []).slice(1).filter((h) => Array.isArray(h) && h.length >= 3), String(r.id ?? kept)); kept++;
    }
  }
  return { read, kept, unparsable: bad };
}
function listJsonl(spec) {
  const o = [];
  for (const s of String(spec).split(',').map((x) => x.trim()).filter(Boolean)) {
    if (!fs.existsSync(s)) throw new Error('--existing が存在しない: ' + path.basename(s));
    const walk = (p) => { if (fs.statSync(p).isDirectory()) for (const e of fs.readdirSync(p)) walk(path.join(p, e)); else if (/\.jsonl$/i.test(p)) o.push(p); };
    walk(s);
  }
  return o.sort();
}

/** 24区まとめて実行する I/O 込みの本体。 */
export async function screenCityOverlay({ dir, tranDir, existing, out, exportJson = null, thresholds = {}, cwd = process.cwd(), projection = null }) {
  const th = { ...DEFAULTS, ...thresholds };
  if (!dir || !tranDir || !existing || !out) throw new Error('--dir --tran-dir --existing --out が必要');
  const outAbs = path.resolve(cwd, out); checkOverlayDir(outAbs, cwd);
  if (fs.existsSync(outAbs) && fs.readdirSync(outAbs).length) throw new Error('出力先が空ではありません(上書き禁止)');
  if (exportJson) { checkOverlayDir(path.dirname(path.resolve(cwd, exportJson)), cwd); if (fs.existsSync(exportJson)) throw new Error('--export-json の出力先が既に存在(上書き禁止)'); }
  const ov = loadCityOverlay(path.resolve(cwd, dir)); if (!ov) throw new Error('overlay に manifest.json が無い');
  const v0 = verifyCityOverlay(ov); if (!v0.ok) throw Object.assign(new Error('入力overlayの契約検証に失敗: ' + v0.errors.join(',')), { verify: v0 });
  if (ov.manifest.publishable !== false) throw new Error('publishable=false 以外のoverlayは受理しない');
  const items = []; for (const t of ov.manifest.tiles) for (const b of ov.tiles[t.file].buildings) items.push(b);
  // 候補全体の bbox (+margin) = 道路抽出範囲。
  let bb = [1e18, -1e18, 1e18, -1e18]; for (const b of items) if (Array.isArray(b.fp)) for (const [x, z] of b.fp) if (fin(x) && fin(z)) { bb = [Math.min(bb[0], x), Math.max(bb[1], x), Math.min(bb[2], z), Math.max(bb[3], z)]; }
  const box = { minX: bb[0] - th.margin, maxX: bb[1] + th.margin, minZ: bb[2] - th.margin, maxZ: bb[3] + th.margin };
  const proj = projection || JSON.parse(fs.readFileSync(path.resolve(cwd, 'config/areas/osaka-city.json'), 'utf8')).projection;
  const gmls = listGml(path.resolve(cwd, tranDir));
  const meshes = [...new Set(gmls.map(meshOfTranFile).filter(Boolean))];
  const roadMeshRects = meshes.length ? meshes.map(meshRectWorld) : null;
  const roads = new PolyIndex(th.cell); let roadStats = { gmlFiles: 0, features: 0 };
  if (gmls.length) { const r = buildRoadFeatures(gmls, proj, box); for (const f of r.features) roads.add(f.p, f.h || [], f.id); roadStats = { gmlFiles: gmls.length, tranRoads: r.stats.tranRoads, features: r.features.length, rejected: r.stats.rejected }; }
  // 既存: 候補 bbox を個別に少し広げた範囲(重複判定用 = 候補の bbox そのもの+5m)。
  const wanted = items.filter((b) => Array.isArray(b.fp) && b.fp.length >= 3).map((b) => { const q = bboxOf(b.fp); return [q[0] - 5, q[1] + 5, q[2] - 5, q[3] + 5]; });
  const existingIdx = new PolyIndex(th.cell);
  const files = listJsonl(existing);
  const ex = await streamExisting(files, wanted, existingIdx);
  const res = screenBuildings(items, { roads, roadMeshRects, existing: existingIdx }, th);
  const summary = summarize(items, res);
  const rb = rebuildOverlay(ov.manifest, ov.tiles, res);
  const v1 = verifyCityOverlay({ manifest: rb.manifest, tiles: rb.tiles });
  const report = { schema: 'livecity-city-overlay-screen-v1', generatedAt: new Date().toISOString(), coordinateConvention: 'znorth-neg-v1', publishable: false, adopted: 0, thresholds: th,
    input: { buildings: items.length, tiles: ov.manifest.tiles.length }, tran: { ...roadStats, meshesCovered: meshes.length, roadMeshCheck: roadMeshRects ? 'enabled' : 'disabled-all-unconfirmed' },
    existing: { files: files.length, jsonlLinesRead: ex.read, keptNearCandidates: ex.kept, unparsable: ex.unparsable }, ...summary, verifyPassed: v1, note: '高さ推定・未確認候補扱いを維持。保留は昇格しない。座標補正なし。' };
  fs.mkdirSync(path.join(outAbs, 'overlay-city'), { recursive: true });
  fs.writeFileSync(path.join(outAbs, 'overlay-city', 'manifest.json'), JSON.stringify(rb.manifest));
  for (const [f, o] of Object.entries(rb.tiles)) fs.writeFileSync(path.join(outAbs, 'overlay-city', f), JSON.stringify(o));
  fs.writeFileSync(path.join(outAbs, 'held.json'), JSON.stringify(items.filter((b) => res.has(b._i)).map((b) => ({ id: b.id ?? b.sourceId, reasons: REASONS.filter((r) => res.get(b._i).has(r)) }))));
  fs.writeFileSync(path.join(outAbs, 'report.json'), JSON.stringify(report, null, 1));
  if (exportJson && v1.ok) fs.writeFileSync(path.resolve(cwd, exportJson), JSON.stringify({ schema: 'livecity-supplement-export-v1', publishable: false, manifest: rb.manifest, tiles: rb.tiles, verify: v1 }));
  return report;
}

if (isMainModule(import.meta.url)) {
  const a = process.argv.slice(2), g = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
  const num = (k, d) => (g(k) != null ? Number(g(k)) : d);
  screenCityOverlay({ dir: g('dir'), tranDir: g('tran-dir'), existing: g('existing'), out: g('out'), exportJson: g('export-json') || null,
    thresholds: { roadOverlap: num('road-overlap', DEFAULTS.roadOverlap), existingOverlap: num('existing-overlap', DEFAULTS.existingOverlap), candOverlap: num('cand-overlap', DEFAULTS.candOverlap), minArea: num('min-area', DEFAULTS.minArea), margin: num('margin', DEFAULTS.margin) } })
    .then((r) => { console.log(JSON.stringify({ input: r.input, passed: r.passed, held: r.held, heldByPrimaryReason: r.heldByPrimaryReason, heldFlaggedAnyReason: r.heldFlaggedAnyReason, tran: { gmlFiles: r.tran.gmlFiles, meshesCovered: r.tran.meshesCovered, roadFeatures: r.tran.features }, existing: r.existing, verifyOk: r.verifyPassed.ok, publishable: false })); process.exit(r.verifyPassed.ok ? 0 : 1); })
    .catch((e) => { console.error(e.message); process.exit(2); });
}
