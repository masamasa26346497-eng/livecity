#!/usr/bin/env node
// Issue #75: ZIP展開後に start-livecity-private.cmd をダブルクリックするだけで、非公開ローカル表示まで進める起動入口。
//   前提チェック(node/uvx) → overlay が無ければ案内のうえ生成(中断しても再実行で resume) → preflight → 127.0.0.1 のみで起動 → ブラウザを開く。
// 安全: 127.0.0.1 固定・外部送信なし・管理者権限不要・OS設定変更なし。overlay は temp/ 配下(git追跡外)のみ。publishable=false(ライセンス/ODbL未確定)。
import fs from 'node:fs'; import path from 'node:path'; import readline from 'node:readline'; import { spawn, spawnSync } from 'node:child_process'; import { fileURLToPath, pathToFileURL } from 'node:url';
import { preflight } from './local-preview.mjs'; import { createMainServer } from './serve-main.mjs';

export const DEFAULT_OVERLAY = path.join('temp', 'ward-run', 'sumiyoshi', 'overlay-merged');
export function checkPrereqs({ nodeVersion = process.versions.node, has = (cmd) => !spawnSync(cmd, ['--version'], { stdio: 'ignore' }).error } = {}) {
  const issues = []; const major = Number(String(nodeVersion).split('.')[0]);
  if (!(major >= 18)) issues.push(`Node.js 18 以上が必要です(検出: ${nodeVersion})。https://nodejs.org/ から LTS を入れてください。`);
  if (!has('uvx')) issues.push('uvx が見つかりません。PowerShell で `pip install uv` を実行してから、もう一度ダブルクリックしてください。');
  return issues;
}
export function openCommand(url, platform = process.platform) {
  if (platform === 'win32') return ['rundll32', ['url.dll,FileProtocolHandler', url]];
  if (platform === 'darwin') return ['open', [url]];
  return ['xdg-open', [url]];
}
const ask = (q) => new Promise((res) => { const rl = readline.createInterface({ input: process.stdin, output: process.stdout }); rl.question(q, (x) => { rl.close(); res(x); }); });

export async function main(argv, repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')) {
  const yes = argv.includes('--yes'), noOpen = argv.includes('--no-open'), check = argv.includes('--check-only');
  const pi = argv.indexOf('--port'); const port = pi >= 0 ? Number(argv[pi + 1]) : 8790;
  process.chdir(repoRoot);
  const pre = checkPrereqs(); if (pre.length) { for (const m of pre) console.error('[NG] ' + m); return 1; }
  let pf = preflight(DEFAULT_OVERLAY);
  if (!pf.info.schema) {
    console.log('補完候補(overlay)がまだありません。初回のみ、無償の公開データ(PLATEAU 2025 + Overture 2026-11-18.0)を約1.2GB取得して作ります(数十分)。');
    console.log('途中で閉じても、もう一度ダブルクリックすれば続きから再開します。データはこのフォルダの temp\\ 配下だけに置かれ、外部へ送られません。');
    if (check) { console.error('[NG] overlay 未生成(--check-only)'); return 1; }
    if (!yes && !/^y/i.test(await ask('生成を開始しますか? (y/N): '))) { console.log('中止しました。'); return 1; }
    const r = spawnSync(process.execPath, [path.join('tools', 'supplement', 'run-ward-chunks.mjs'), '--release', '2026-11-18.0', '--work-root', path.join('temp', 'ward-run', 'sumiyoshi'), '--include-regression'], { stdio: 'inherit' });
    if (r.status !== 0) { console.error('[NG] 生成が途中で止まりました。もう一度ダブルクリックすると続きから再開します。temp\\ward-run\\sumiyoshi\\state.json に状態があります。'); return 1; }
    pf = preflight(DEFAULT_OVERLAY);
  }
  console.log('[preflight] ' + JSON.stringify(pf.info));
  if (!pf.ok) { for (const m of pf.issues) console.error('[NG] ' + m); console.error('生成が不完全な可能性があります。もう一度実行すると再開します。'); return 1; }
  if (check) { console.log('[OK] 起動前診断に合格(--check-only)'); return 0; }
  const { srv } = createMainServer({ capture: true, overlay: { manifest: pf.manifest, tiles: pf.tiles }, deriveMeta: true });
  await new Promise((res, rej) => { srv.once('error', rej); srv.listen(port, '127.0.0.1', res); });
  const url = `http://127.0.0.1:${srv.address().port}/mission37g-osaka-24ward-mvp.html?ext45=1&wardgroups=1&supplement=1`;
  console.log('\n起動しました(この PC のみ。閉じるにはこのウィンドウで Ctrl+C):\n  ' + url + '\n住吉グループ(south)を選ぶと既存建物が出ます。補完候補は publishable=false の非公開確認用です。');
  if (!noOpen) { const [c, a] = openCommand(url); try { spawn(c, a, { stdio: 'ignore', detached: true }).on('error', () => console.log('ブラウザを自動で開けませんでした。上のURLを貼り付けてください。')).unref(); } catch {} }
  return new Promise(() => {});
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main(process.argv.slice(2)).then((c) => { if (c) process.exitCode = c; }, (e) => { console.error('[NG] ' + (e && e.message)); process.exitCode = 1; });
