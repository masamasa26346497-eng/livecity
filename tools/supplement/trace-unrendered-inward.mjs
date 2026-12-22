#!/usr/bin/env node
// Issue #77: N03区内かつ道路面と重なるのに tileset に無い建物を、除外理由別に集計(匿名・ID/座標/形状は出さない)。
//   node tools/supplement/trace-unrendered-inward.mjs --ward-dir <dir> --jsonl <ward.jsonl> --roads <roads.json> --ward-id <fukushima> [--quarantine <json>] [--out <json>]
// 理由: duplicate-id / outside-classification-polygon(mission79 の ward-classification-polygons) / in-quarantine-bbox / rendered-elsewhere / no-reason-found
import fs from 'node:fs';
import path from 'node:path';
import { wardRings, pointInWard } from '../lib/ward-chunks.js';
import { inPolygons } from './build-ward-road-layer.mjs';
import { overlapPts, indexLayer } from './compare-gml-footprint-vs-layers.mjs';

/** mission79-build-ward-2025.cjs と同一の面積重心(分類に使われる点) */
export function areaCentroid(fp) {
  let a = 0, cx = 0, cz = 0;
  for (let i = 0, j = fp.length - 1; i < fp.length; j = i++) { const f = fp[j][0] * fp[i][1] - fp[i][0] * fp[j][1]; a += f; cx += (fp[j][0] + fp[i][0]) * f; cz += (fp[j][1] + fp[i][1]) * f; }
  if (Math.abs(a) < 1e-6) return [fp.reduce((s, p) => s + p[0], 0) / fp.length, fp.reduce((s, p) => s + p[1], 0) / fp.length];
  return [cx / (3 * a), cz / (3 * a)];
}
export function classifyUnrendered({ rows, renderedIds, n03Rings, clsWard, quarantine = [], overlapsRoad }) {
  const out = { inN03UnrenderedRoadOverlap: 0, reasons: {}, distanceToN03EdgeM: [] };
  const seen = new Map(); for (const r of rows) seen.set(r.id, (seen.get(r.id) || 0) + 1);
  const add = (k) => { out.reasons[k] = (out.reasons[k] || 0) + 1; };
  for (const r of rows) {
    if (!r.fp || r.fp.length < 3 || renderedIds.has(r.id) || !overlapsRoad(r.fp)) continue;
    const c = [r.fp.reduce((s, q) => s + q[0], 0) / r.fp.length, r.fp.reduce((s, q) => s + q[1], 0) / r.fp.length];
    if (!pointInWard(c, n03Rings)) continue;
    out.inN03UnrenderedRoadOverlap++;
    const rs = [];
    if (seen.get(r.id) > 1) rs.push('duplicate-id');
    if (clsWard && !inPolygons(clsWard.polygons, c[0], c[1])) rs.push('outside-classification-polygon(vertex-mean)');
    const ac = areaCentroid(r.fp); if (clsWard && !inPolygons(clsWard.polygons, ac[0], ac[1])) rs.push('outside-classification-polygon(area-centroid=build基準)');
    if (!pointInWard(ac, n03Rings)) rs.push('area-centroid-outside-N03');
    if (quarantine.some((q) => c[0] >= q.bbox[0] && c[0] <= q.bbox[2] && c[1] >= q.bbox[1] && c[1] <= q.bbox[3])) rs.push('in-quarantine-bbox');
    add(rs.length ? rs.join('+') : 'no-reason-found');
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv.slice(2), opt = (k, d = null) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
  const wardDir = opt('ward-dir'), jsonl = opt('jsonl'), roadsP = opt('roads'), wardId = opt('ward-id');
  if (!wardDir || !jsonl || !roadsP || !wardId) { console.error('usage: --ward-dir --jsonl --roads --ward-id [--quarantine] [--out]'); process.exit(2); }
  const src = JSON.parse(fs.readFileSync(path.join(wardDir, 'source.json'), 'utf8'));
  const n03 = wardRings(JSON.parse(fs.readFileSync('data/processed/osaka-city/boundaries/administrative-boundaries.json', 'utf8')), src.wardCode).rings;
  const cls = JSON.parse(fs.readFileSync('data/processed/osaka-city/boundaries/ward-classification-polygons.json', 'utf8')).wards.find((w) => w.wardId === wardId);
  const rows = fs.readFileSync(jsonl, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const ts = JSON.parse(fs.readFileSync(path.join(wardDir, 'tileset.json'), 'utf8'));
  const renderedIds = new Set();
  (function w(n) { if (n.content && n.extras && n.extras.idsUri) JSON.parse(fs.readFileSync(path.join(wardDir, n.extras.idsUri), 'utf8')).forEach((id) => renderedIds.add(id)); (n.children || []).forEach(w); })(ts.root);
  const roads = JSON.parse(fs.readFileSync(roadsP, 'utf8')).features;
  const idx = indexLayer(roads);
  const overlapsRoad = (fp) => { const l = idx.query(fp); return l.length > 0 && overlapPts(fp, l, 2).hit > 0; };
  const q = opt('quarantine') ? JSON.parse(fs.readFileSync(opt('quarantine'), 'utf8')).items : [];
  const res = { ward: wardId, rowsInJsonl: rows.length, renderedIds: renderedIds.size, ...classifyUnrendered({ rows, renderedIds, n03Rings: n03, clsWard: cls, quarantine: q, overlapsRoad }), note: 'ID/座標なし。道路面と重なる(格子2m、比較ツールと同一判定)建物を対象' };
  const js = JSON.stringify(res, null, 2); if (opt('out')) fs.writeFileSync(opt('out'), js + '\n'); else console.log(js);
}
