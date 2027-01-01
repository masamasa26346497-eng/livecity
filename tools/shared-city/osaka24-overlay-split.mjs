#!/usr/bin/env node
// 全市overlay(#77 city-overlay契約: manifest.json + tile_*.json)を、ブラウザ読込上限(40,000棟/ファイル)以下の
// 複数の livecity-supplement-export-v1 へ安全に分割する。 [Issue #75 / #77 連携]
//   node tools/shared-city/osaka24-overlay-split.mjs --dir <overlay-city> --out-dir <新規dir> [--max 30000]
// 方針: タイル(tx,tz)を分割単位にし、建物を切らない。タイル順は (tx,tz) 昇順で決定的。1タイルが上限超なら分割不能としてエラー。
//       各partのmanifestは件数を再計算。全partの建物数合計 = 元の件数(不一致は失敗)。publishable=false・座標無補正。
//       出力先はgit追跡配下/既存非空なら拒否。匿名集計(件数のみ)を標準出力。
import fs from 'node:fs';
import path from 'node:path';
import { isMainModule } from '../lib/paths.js';
import { checkOverlayDir } from '../lib/local-overlay.js';
import { loadCityOverlay, verifyCityOverlay } from '../supplement/city-overlay.mjs';

export const BROWSER_LIMIT = 40000;

/** tiles: [{file,count}] -> parts: [[file...]]。上限超の単一タイルは throw。 */
export function planSplit(tiles, max) {
  const sorted = [...tiles].sort((a, b) => a.tx - b.tx || a.tz - b.tz);
  const parts = []; let cur = [], n = 0;
  for (const t of sorted) {
    if (t.count > max) throw new Error('単一タイルが上限超(分割不能): ' + t.count + ' > ' + max);
    if (n + t.count > max && cur.length) { parts.push(cur); cur = []; n = 0; }
    cur.push(t); n += t.count;
  }
  if (cur.length) parts.push(cur);
  return parts;
}

export function splitOverlay({ dir, outDir, max = 30000, cwd = process.cwd() }) {
  if (!dir || !outDir) throw new Error('--dir と --out-dir が必要');
  if (!(max > 0 && max <= BROWSER_LIMIT)) throw new Error('--max は 1〜' + BROWSER_LIMIT);
  const o = path.resolve(cwd, outDir); checkOverlayDir(o, cwd);
  if (fs.existsSync(o) && fs.readdirSync(o).length) throw new Error('出力先が空ではありません(上書き禁止)');
  const ov = loadCityOverlay(path.resolve(cwd, dir)); if (!ov) throw new Error('manifest.json が無い');
  const v = verifyCityOverlay(ov); if (!v.ok) throw Object.assign(new Error('契約検証に失敗: ' + v.errors.join(',')), { verify: v });
  const parts = planSplit(ov.manifest.tiles, max);
  fs.mkdirSync(o, { recursive: true });
  const files = []; let sum = 0;
  parts.forEach((ts, i) => {
    const tiles = {}, list = [];
    for (const t of ts) { tiles[t.file] = ov.tiles[t.file]; list.push({ ...t }); }
    const cnt = list.reduce((s, t) => s + t.count, 0); sum += cnt;
    const manifest = { ...ov.manifest, counts: { buildings: cnt, tiles: list.length }, tiles: list, split: { index: i + 1, of: parts.length } };
    const pv = verifyCityOverlay({ manifest, tiles }); if (!pv.ok) throw new Error('part検証失敗: ' + pv.errors.join(','));
    const name = `part-${String(i + 1).padStart(2, '0')}-of-${String(parts.length).padStart(2, '0')}.json`;
    fs.writeFileSync(path.join(o, name), JSON.stringify({ schema: 'livecity-supplement-export-v1', publishable: false, manifest, tiles, verify: pv }));
    files.push({ name, buildings: cnt, tiles: list.length });
  });
  if (sum !== v.buildings) throw new Error('分割後の件数合計が元と一致しない');
  return { parts: files, total: sum, source: v.buildings, limit: BROWSER_LIMIT, publishable: false };
}
if (isMainModule(import.meta.url)) {
  const g = (k) => { const i = process.argv.indexOf('--' + k); return i >= 0 ? process.argv[i + 1] : undefined; };
  try { console.log(JSON.stringify(splitOverlay({ dir: g('dir'), outDir: g('out-dir'), max: g('max') ? Number(g('max')) : 30000 }))); } catch (e) { console.error(e.message); process.exit(2); }
}
