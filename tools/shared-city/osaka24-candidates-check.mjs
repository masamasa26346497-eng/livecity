#!/usr/bin/env node
// Mission 262: ローカル補完候補(livecity-supplement-export-v1) × 実BIN のオフライン照合。読み取り専用・外部通信なし・依存なし(Node18+)。
//   node tools/shared-city/osaka24-candidates-check.mjs --bin osaka24.bin --candidates Osaka24-Candidates.json --out report.json [--polys ward-polys.json] [--ids-out ids.jsonl] [--with-geometry]
// 既定出力は集計とハッシュのみ(geometryなし)。--ids-out は id と分類のみ、--with-geometry を付けた時だけ輪郭を含む(ローカルprivate専用)。
// 分類(候補→BIN, 輪郭の重なり面積/候補面積。BINは回転矩形で実輪郭より大きくなりやすい点を考慮):
//   duplicate(単一BINと>=50%) / overlap-ambiguous(10-50% または複数BIN) / near(重ならず5m以内) / novel(近傍BINなし) / micro(<1㎡, 判定不能)
// novel は「BINに無い」だけで採用可を意味しない。license/status は書き換えない(unknown/hold のまま)。道路・水域・2025との照合は未入力なら未検証。
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { fileURLToPath } from 'node:url';
import { WARD_CODES, makeWardLocator } from './osaka24-fast-pack.mjs';
import { decodeRects, area, clipArea, buildGrid, candidates, rectPoly, CELL } from './osaka24-reconcile.mjs';
const fin = (v) => typeof v === 'number' && isFinite(v);
export function heightClass(b) {   // public/osaka24-local-overlay.js と同じ区分 + heightSource==='unknown' は輪郭のみ(unknown)
  if (!fin(b.h) || b.h <= 0 || b.heightSource === 'unknown') return 'unknown';
  if (b.heightEstimated === false && b.heightSource && String(b.heightSource).indexOf('unverified') < 0) return 'measured';
  if (b.heightEstimated === true) return 'estimated';
  return 'unverified';
}
const outerRing = (b) => { const p = Array.isArray(b.polys) && b.polys[0] ? b.polys[0][0] : b.fp; return Array.isArray(p) && p.length >= 3 ? p : null; };
const inc = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; };
export function check(rects, doc, locate, opt = {}) {
  const near = opt.nearM ?? 5, g = buildGrid(rects), polys = rects.map(rectPoly);
  const T = { candidates: 0, invalidGeometry: 0, duplicateId: 0, classes: {}, heightClass: {}, idMismatch: 0 };
  const byWard = {}, bySource = {}, byVersion = {}, byDataset = {}, byHeightSource = {}, byLicense = {}, byStatus = {}; const seen = new Set(); const ids = []; const idHash = crypto.createHash('sha256'); const rows = [];
  const W = (c) => byWard[c] || (byWard[c] = { candidates: 0, duplicate: 0, 'overlap-ambiguous': 0, near: 0, novel: 0, micro: 0, boundary: 0, wardFieldMismatch: 0 });
  for (const t of Object.values(doc.tiles || {})) for (const b of (t.buildings || [])) {
    T.candidates++; const fp = outerRing(b); if (!fp || !fp.every((p) => Array.isArray(p) && fin(p[0]) && fin(p[1]))) { T.invalidGeometry++; continue; }
    const id = String(b.id ?? b.sourceId); if (seen.has(id)) { T.duplicateId++; continue; } seen.add(id);
    const A = area(fp); let cx = 0, cz = 0, mnx = 1e18, mxx = -1e18, mnz = 1e18, mxz = -1e18; for (const p of fp) { cx += p[0]; cz += p[1]; mnx = Math.min(mnx, p[0]); mxx = Math.max(mxx, p[0]); mnz = Math.min(mnz, p[1]); mxz = Math.max(mxz, p[1]); } cx /= fp.length; cz /= fp.length;
    const k = locate ? locate(cx, cz) : -1; const ward = k >= 0 ? WARD_CODES[k] : 'outside'; const w = W(ward); w.candidates++;
    if (locate) { let edge = false; for (const [dx, dz] of [[10, 0], [-10, 0], [0, 10], [0, -10]]) if (locate(cx + dx, cz + dz) !== k) edge = true; if (edge) w.boundary++; }
    let cls;
    if (!(A >= 1)) cls = 'micro'; else {
      let tot = 0, hits = 0, nearHit = false;
      for (const i of candidates(g, mnx - near, mxx + near, mnz - near, mxz + near)) { const a = clipArea(fp, polys[i]); if (a > 0.05) { tot += a; hits++; } else if (Math.hypot(rects[i].x - cx, rects[i].z - cz) <= near + Math.hypot(rects[i].w, rects[i].d) / 2) nearHit = true; }
      const r = Math.min(1, tot / A);
      cls = hits === 1 && r >= 0.5 ? 'duplicate' : (hits >= 1 && r >= 0.1) ? 'overlap-ambiguous' : (hits >= 1 || nearHit) ? 'near' : 'novel';
    }
    w[cls]++; inc(T.classes, cls); const hc = heightClass(b); inc(T.heightClass, hc);
    if (Array.isArray(b.matchedExistingIds) && b.matchedExistingIds.length && cls === 'novel') T.idMismatch++;   // 候補側は既存一致と記録しているのにBINに無い
    inc(bySource, b.source || '(none)'); inc(byVersion, b.sourceVersion || '(none)'); inc(byLicense, b.license || '(none)'); inc(byStatus, b.status || '(none)'); inc(byHeightSource, b.heightSource || '(none)');
    for (const d of (Array.isArray(b.sourceDatasets) ? b.sourceDatasets : [b.sourceDatasets || '(none)'])) inc(byDataset, typeof d === 'string' ? d : JSON.stringify(d));
    const wc = b.ward ?? b.wardCode; if (wc != null && k >= 0 && String(wc) !== ward) w.wardFieldMismatch++;
    ids.push(id); idHash.update(id + '\n'); if (opt.collect) rows.push({ id, ward, cls, heightClass: hc, ...(opt.geometry ? { fp } : {}) });
  }
  const sumW = Object.values(byWard).reduce((s, v) => { for (const k in v) s[k] = (s[k] || 0) + v[k]; return s; }, {});
  return { totals: T, wards: byWard, wardTotals: sumW, bySource, bySourceVersion: byVersion, bySourceDatasets: byDataset, byHeightSource, byLicense, byStatus, idSha256: idHash.digest('hex'), rows };
}
function main() {
  const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
  const bin = opt('bin'), cand = opt('candidates'), out = opt('out');
  if (!bin || !cand || !out) { console.error('usage: --bin <osaka24.bin> --candidates <export.json> --out <report.json> [--polys <json>] [--ids-out <jsonl>] [--with-geometry]'); process.exit(2); }
  if (!fs.existsSync(bin) || !fs.existsSync(cand)) { console.error('必須入力がありません(bin / candidates)。合成では代用しません'); process.exit(2); }
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'); const pp = opt('polys', path.join(root, 'data/processed/osaka-city/boundaries/ward-classification-polygons.json'));
  const locate = fs.existsSync(pp) ? makeWardLocator(JSON.parse(fs.readFileSync(pp, 'utf8'))) : null;
  const candBuf = fs.readFileSync(cand), doc = JSON.parse(candBuf.toString('utf8')); const binBuf = fs.readFileSync(bin);
  if (doc.schema !== 'livecity-supplement-export-v1') { console.error('schema 不一致'); process.exit(2); }
  const { header, rects } = decodeRects(binBuf); const idsOut = opt('ids-out'); const geo = a.includes('--with-geometry');
  const r = check(rects, doc, locate, { collect: !!idsOut, geometry: geo });
  if (idsOut) fs.writeFileSync(idsOut, r.rows.map((x) => JSON.stringify(x)).join('\n'));
  const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
  const rep = { schema: 'livecity.osaka24.candidates-check/1', binCount: header.count, binSha256: sha(binBuf), candidatesSha256: sha(candBuf), declared: { publishable: doc.publishable, verify: doc.verify?.ok ?? null, counts: doc.manifest?.counts ?? null },
    ...{ totals: r.totals, wards: r.wards, wardTotals: r.wardTotals, bySource: r.bySource, bySourceVersion: r.bySourceVersion, bySourceDatasets: r.bySourceDatasets, byHeightSource: r.byHeightSource, byLicense: r.byLicense, byStatus: r.byStatus, idSha256: r.idSha256 },
    wardLocator: !!locate, unverified: ['道路/水域との照合(未入力)', '2025公式LOD1との照合(未入力)', '実描画(未確認)'],
    caveat: 'BINは回転矩形で実輪郭より大きくなり得るため duplicate/overlap-ambiguous は保守的。novel=BINに無いだけで採用可ではない。license/statusは変更しない(unknown/hold維持)。geometryは既定で出力しない。' };
  fs.writeFileSync(out, JSON.stringify(rep, null, 1)); console.log(JSON.stringify({ out, totals: r.totals, wardTotals: r.wardTotals }));
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
