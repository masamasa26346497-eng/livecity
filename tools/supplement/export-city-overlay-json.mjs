#!/usr/bin/env node
// tools/supplement/export-city-overlay-json.mjs [Issue #77 / #75 連携]
//   node tools/supplement/export-city-overlay-json.mjs --dir <overlay-city> --out <新規.json>
// 全市(または区)overlay ディレクトリ(manifest.json + tile_*.json)を、ブラウザ(補完レイヤー)と同じ契約で検証し、単一JSONへ書き出す。
//   出力: { schema:'livecity-supplement-export-v1', manifest, tiles:{ 'tile_x_z.json': {...} }, verify }  = loadCityOverlay() の {manifest,tiles} と同形(__lcLocalPrivateSupplement 用)。
// 非公開: publishable=false の overlay のみ受理。自動採用なし。出力先が git 追跡配下/既存ファイルなら拒否。形状は temp 配下のみ。匿名集計(件数)だけ標準出力。
import fs from 'node:fs';
import path from 'node:path';
import { isMainModule } from '../lib/paths.js';
import { checkOverlayDir } from '../lib/local-overlay.js';
import { loadCityOverlay, verifyCityOverlay } from './city-overlay.mjs';

export function exportCityOverlayJson({ dir, out, cwd = process.cwd() }) {
  if (!dir || !out) throw new Error('--dir と --out が必要');
  const d = path.resolve(cwd, dir), o = path.resolve(cwd, out);
  checkOverlayDir(path.dirname(o), cwd);
  if (fs.existsSync(o)) throw new Error('出力先が既に存在(上書き禁止)');
  const ov = loadCityOverlay(d); if (!ov) throw new Error('manifest.json が無い');
  const verify = verifyCityOverlay(ov);
  if (!verify.ok) throw Object.assign(new Error('契約検証に失敗: ' + verify.errors.join(',')), { verify });
  fs.mkdirSync(path.dirname(o), { recursive: true });
  fs.writeFileSync(o, JSON.stringify({ schema: 'livecity-supplement-export-v1', publishable: false, manifest: ov.manifest, tiles: ov.tiles, verify }));
  return { out: path.basename(o), buildings: verify.buildings, tiles: verify.tiles, publishable: false };
}
if (isMainModule(import.meta.url)) {
  const g = (k) => { const i = process.argv.indexOf('--' + k); return i >= 0 ? process.argv[i + 1] : undefined; };
  try { console.log(JSON.stringify(exportCityOverlayJson({ dir: g('dir'), out: g('out') }))); } catch (e) { console.error(e.message); process.exit(2); }
}
