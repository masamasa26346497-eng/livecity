#!/usr/bin/env node
// 合成(架空座標・実データなし)の全市overlayを #77 の city-overlay 契約で生成する。実 #77 の mergeCity/verify/exportCityOverlayJson を通す。
//   node tools/shared-city/osaka24-synth-city-overlay.mjs --out-dir <新規dir> [--n 20000] [--export <新規.json>] [--heights none|mixed]
// 建物は #77 実出力と同じ形(id/sourceId/fp のみ、高さ不明)が既定(--heights none)。mixed は高さ区分を循環(ブラウザ側区分の確認用)。
import fs from 'node:fs';
import path from 'node:path';
import { mergeCity, verifyCityOverlay } from '../supplement/city-overlay.mjs';
import { exportCityOverlayJson } from '../supplement/export-city-overlay-json.mjs';
import { isMainModule } from '../lib/paths.js';

export function synthWards(n, heights = 'none', wards = 6) {
  const TS = 200, cols = Math.ceil(Math.sqrt(n)), per = {};
  const out = [];
  for (let w = 0; w < wards; w++) out.push({ code: String(27101 + w), manifest: { schema: 'livecity-supplement-layer-v1', coordinateConvention: 'znorth-neg-v1', tileSize: TS, layer: 'supplement', publishable: false }, tiles: [] });
  const tmap = new Map();
  for (let i = 0; i < n; i++) {
    const gx = (i % cols) * 14 - (cols * 14) / 2, gz = Math.floor(i / cols) * 14 - 9000;
    const b = { id: 'supp:syn:' + i, sourceId: 'S' + i, fp: [[gx, gz], [gx + 9, gz], [gx + 9, gz + 9], [gx, gz + 9]] };
    if (heights === 'mixed') { const c = i % 4; if (c === 0) Object.assign(b, { h: 9.5, heightEstimated: false, heightSource: 'synthetic-measured', z0: 0 }); else if (c === 1) Object.assign(b, { h: 7, heightEstimated: true, heightSource: 'synthetic-estimate', z0: 0 }); else if (c === 2) Object.assign(b, { h: 5, heightSource: 'synthetic-unverified', z0: 0 }); }
    const tx = Math.floor(gx / TS), tz = Math.floor(gz / TS), w = Math.abs(tx) % wards, k = w + ':' + tx + '_' + tz;
    let t = tmap.get(k); if (!t) { t = { tx, tz, buildings: [] }; tmap.set(k, t); out[w].tiles.push(t); }
    t.buildings.push(b);
  }
  // 区境の重複を1組だけ混ぜる(mergeCity が除外することの確認)
  const a = out[0].tiles[0].buildings[0]; out[1].tiles[0].buildings.push({ ...a });
  return out;
}
export function buildSynthOverlay({ outDir, n = 20000, heights = 'none', exportPath = null, cwd = process.cwd() }) {
  const m = mergeCity(synthWards(n, heights));
  const d = path.resolve(cwd, outDir); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'manifest.json'), JSON.stringify(m.manifest));
  for (const [f, o] of Object.entries(m.tiles)) fs.writeFileSync(path.join(d, f), JSON.stringify(o));
  const v = verifyCityOverlay({ manifest: m.manifest, tiles: m.tiles });
  const r = { merged: m.totals, verify: v, rejected: m.rejected, dupRemoved: Object.values(m.perWard).reduce((s, p) => s + p.dupId + p.dupSource, 0) };
  if (exportPath) r.export = exportCityOverlayJson({ dir: outDir, out: exportPath, cwd });
  return r;
}
if (isMainModule(import.meta.url)) {
  const g = (k, d) => { const i = process.argv.indexOf('--' + k); return i >= 0 ? process.argv[i + 1] : d; };
  try { const r = buildSynthOverlay({ outDir: g('out-dir'), n: Number(g('n', 20000)), heights: g('heights', 'none'), exportPath: g('export') }); console.log(JSON.stringify(r)); process.exit(r.verify.ok ? 0 : 1); } catch (e) { console.error(e.message); process.exit(2); }
}
