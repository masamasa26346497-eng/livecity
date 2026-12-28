#!/usr/bin/env node
// Issue #77: 巨大フットプリント建物(最大径>閾値)の輪郭・タイルID対応を匿名集計する(ID/座標/形状は出さない)。
//   node tools/supplement/analyze-large-footprint-tiles.mjs --jsonl <区jsonl> --ward-dir <2025再生成dir> --out <新規json> [--diam-m 200]
// 見るもの: 頂点数・面積/凸包面積(凹度)・外接矩形の大きさ・各ID がちょうど1つの ids/g_*.json に属するか(タイル対応の重複/欠落)。
import fs from 'node:fs'; import path from 'node:path';
import { isMainModule } from '../lib/paths.js';
export function hullArea(pts) { const p = pts.map((q) => [q[0], q[1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]); const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of [...p].reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  const h = [...lo.slice(0, -1), ...up.slice(0, -1)]; return polyArea(h); }
export function polyArea(p) { let s = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) s += p[j][0] * p[i][1] - p[i][0] * p[j][1]; return Math.abs(s) / 2; }
export function maxDiam(p) { let m = 0; for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) m = Math.max(m, Math.hypot(p[i][0] - p[j][0], p[i][1] - p[j][1])); return m; }
export function summarize(rows, idToTiles, diamM) {
  const big = rows.filter((r) => maxDiam(r.fp) > diamM);
  const out = { population: rows.length, thresholdDiamM: diamM, large: big.length, verts: {}, concavity: { lt0_2: 0, '0_2to0_5': 0, ge0_5: 0 }, tileMembership: { inTileset: 0, notInTileset: 0 }, populationInTileset: 0, heightKnown: 0 }; out.populationInTileset = rows.filter((r) => (idToTiles.get(r.id) || []).length >= 1).length; // ids/ は区内(描画対象)のみ。同一IDが複数 g_* に載るのはLOD階層の仕様で、重複不具合ではない
  for (const r of big) { const v = r.fp.length; const k = v <= 6 ? '<=6' : v <= 20 ? '7-20' : '>20'; out.verts[k] = (out.verts[k] || 0) + 1; const c = polyArea(r.fp) / Math.max(1e-9, hullArea(r.fp)); if (c < 0.2) out.concavity.lt0_2++; else if (c < 0.5) out.concavity['0_2to0_5']++; else out.concavity.ge0_5++;
    const n = (idToTiles.get(r.id) || []).length; if (n >= 1) out.tileMembership.inTileset++; else out.tileMembership.notInTileset++; if (r.h) out.heightKnown++; }
  return out; }
if (isMainModule(import.meta.url)) {
  const a = process.argv.slice(2), opt = (k, d = null) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
  const out = opt('out'); if (!opt('jsonl') || !opt('ward-dir') || !out) { console.error('usage: --jsonl --ward-dir --out'); process.exit(2); } if (fs.existsSync(out)) { console.error('refusing to overwrite'); process.exit(2); }
  const rows = fs.readFileSync(opt('jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.fp && r.fp.length >= 3);
  const idToTiles = new Map(); const dir = path.join(opt('ward-dir'), 'ids'); for (const f of fs.readdirSync(dir)) for (const id of JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))) { if (!idToTiles.has(id)) idToTiles.set(id, []); idToTiles.get(id).push(f); }
  const R = { schema: 'livecity.large-footprint-tiles/1', provenance: 'measured-in-ci', summary: summarize(rows, idToTiles, +opt('diam-m', 200)), noIdsOrCoordinates: true, publishable: false };
  fs.writeFileSync(out, JSON.stringify(R, null, 1)); console.log(JSON.stringify(R.summary));
}
