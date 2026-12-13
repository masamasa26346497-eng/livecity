#!/usr/bin/env node
// Issue #75 第11段階: 既存実PLATEAU建物 + 非公開補完overlay を「自分のPCのブラウザだけ」で見るためのローカル専用起動入口。
//   node tools/shared-city/local-preview.mjs --overlay-dir <生成済みoverlayディレクトリ(git追跡外)> [--port 8790] [--check-only]
// 安全:
//   - 127.0.0.1 のみで待受(--host は受け付けない)。外部公開URL/Vercel/アップロードは一切行わない。
//   - overlay はメモリに読み込み、/__lc_data/ で loopback 配信するのみ。ディスクへ書かない・Git/artifact に出さない。
//   - 起動前診断: schema/tileSize/publishable=false/タイル数/建物数/overlay dir が git 追跡外/実3D Tiles の存在。1つでも不合格なら起動しない。
//   - 候補は publishable=false(ライセンス・ODbL 未確定)。見る目的の非公開確認専用で、正式採用ではない。
import fs from 'node:fs'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
import { createMainServer } from './serve-main.mjs';
import { checkOverlayDir } from '../lib/local-overlay.js';

export function preflight(dir, { cwd = process.cwd(), tilesetDir = 'public/mission37b-3dtiles/osaka-sumiyoshi-9tile', publicDir = 'public' } = {}) {
  const issues = [], info = {};
  try { checkOverlayDir(dir, cwd); } catch (e) { issues.push('overlay dir は git 追跡配下に置けません'); }
  const mf = path.resolve(cwd, dir, 'manifest.json');
  if (!fs.existsSync(mf)) return { ok: false, issues: [...issues, 'manifest.json が無い: overlay が未生成です(生成手順は docs/shared-city-foundation/LOCAL_PREVIEW.md)'], info };
  let manifest; try { manifest = JSON.parse(fs.readFileSync(mf, 'utf8')); } catch { return { ok: false, issues: [...issues, 'manifest.json が壊れています'], info }; }
  info.schema = manifest.schema; info.tileSize = manifest.tileSize; info.publishable = manifest.publishable; info.tiles = (manifest.tiles || []).length; info.manifestBuildings = manifest.counts && manifest.counts.buildings;
  if (manifest.schema !== 'livecity-supplement-layer-v1') issues.push('schema が livecity-supplement-layer-v1 ではありません');
  if (manifest.publishable !== false) issues.push('publishable=false ではない overlay は読み込みません');
  const tiles = {}; let nb = 0, missing = 0;
  for (const t of manifest.tiles || []) {
    const f = path.resolve(cwd, dir, t.file);
    if (path.relative(path.resolve(cwd, dir), f).startsWith('..') || !fs.existsSync(f)) { missing++; continue; }
    const o = JSON.parse(fs.readFileSync(f, 'utf8')); if (o.layer !== 'supplement') issues.push('tile.layer が supplement ではない: ' + t.file); tiles[t.file] = o; nb += (o.buildings || []).length;
  }
  info.loadedBuildings = nb; info.missingTiles = missing;
  if (missing) issues.push(`タイルファイル欠落 ${missing} 件`);
  if (info.manifestBuildings != null && info.manifestBuildings !== nb) issues.push(`manifest 件数(${info.manifestBuildings})と実読込(${nb})が不一致`);
  if (!fs.existsSync(path.resolve(cwd, tilesetDir, 'tileset.json'))) issues.push('実3D Tiles(住吉9tile) tileset.json が無い');
  if (!fs.existsSync(path.resolve(cwd, publicDir, 'mission37g-osaka-24ward-mvp.html'))) issues.push('本体HTMLが無い');
  return { ok: issues.length === 0, issues, info, manifest, tiles };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
  const dir = opt('overlay-dir');
  if (!dir) { console.error('usage: --overlay-dir <dir> [--port N] [--check-only]'); process.exit(2); }
  const pf = preflight(dir);
  console.log('[preflight] ' + JSON.stringify(pf.info));
  if (!pf.ok) { for (const m of pf.issues) console.error('[preflight NG] ' + m); process.exit(1); }
  console.log('[preflight] OK — 権利条件: publishable=false(ライセンス/ODbL未確定)。非公開のローカル確認専用。外部へ公開・アップロードしません。');
  if (a.includes('--check-only')) process.exit(0);
  const { srv } = createMainServer({ capture: true, overlay: { manifest: pf.manifest, tiles: pf.tiles }, deriveMeta: true });
  srv.listen(+opt('port', 8790), '127.0.0.1', () => {
    const base = 'http://127.0.0.1:' + srv.address().port + '/mission37g-osaka-24ward-mvp.html';
    console.log('ブラウザで開く(この PC のみ・Ctrl+C で停止):\n  ' + base + '?ext45=1&wardgroups=1&supplement=1\n住吉グループ(south)を選ぶと既存PLATEAU建物が出ます。補完候補は区別表示され、クリックで「補完レイヤー」詳細が出ます。');
  });
}
