#!/usr/bin/env node
// tools/supplement/run-sumiyoshi-local-map.mjs  [Issue #65 / 非公開ローカル重ね表示 1コマンド入口]
//   node tools/supplement/run-sumiyoshi-local-map.mjs --pr74-root <PR74 checkout> [--release 2026-11-18.0] [--port 8765]
// 流れ: (1) 住吉 評価bbox(run #6と同一)で 2025取得→Overture取得→照合→元GML再照合（run-local-compare を再利用）
//       (2) 再照合後も残った候補だけを非公開overlayへ書出し  (3) localhost 限定サーバで PR74 住吉区ビューアに重ねて表示。
// 固定入力: bbox / 4メッシュ / source-lock(PR74) / Overture release。公開設定・権利状態は変更しない（publishable=false のまま、loopbackでのみ表示）。
// 生成物は temp/local-map/<ts>/（.gitignore済み・public外）。--reuse-run <dir> で再生成せず既存の照合出力から overlay を作れる。
// メインマージ・外部デプロイ・有料APIなし。ネットワークは PR74 の取得ツール(2025 公式メッシュ4つ)と uvx overturemaps(1回)のみ。
import path from 'node:path';
import fs from 'node:fs';
import { isMainModule } from '../lib/paths.js';
import { SupplementInputError } from '../lib/supplement-pipeline.js';
import { exportOverlay, checkOverlayDir } from '../lib/local-overlay.js';
import { main as compare, parseArgs } from './run-local-compare.mjs';
import { createOverlayServer } from './local-overlay-server.mjs';

export const SUMIYOSHI_EVAL_BBOX = '135.4928,34.6047,135.4972,34.6083';
export const DEFAULT_RELEASE = '2026-11-18.0'; // run #6 で使用した Overture release（CANDIDATE_LICENSE_REVIEW.md）。公式一覧での実在照合は未了

const BOOL = new Set(['offline', 'no-serve']);
export function parseLocalArgs(argv) { const a = {}; for (let i = 0; i < argv.length; i++) { const k = argv[i].replace(/^--/, ''); if (BOOL.has(k)) a[k] = true; else a[k] = argv[++i]; } return a; }

export async function run(argv, { cwd = process.cwd(), log = console.error } = {}) {
  const a = parseLocalArgs(argv);
  const root = a['out-root'] || path.join('temp', 'local-map', new Date().toISOString().replace(/[:.]/g, '-'));
  checkOverlayDir(root, cwd);
  const runDir = a['reuse-run'] ? path.resolve(cwd, a['reuse-run']) : path.join(root, 'compare');
  const overlayDir = path.join(root, 'overlay');
  let summary = null;
  if (!a['reuse-run']) {
    if (!a['pr74-root'] && !a.jsonl) throw new SupplementInputError('missing-arg', '--pr74-root（PR74 checkout）が必要（準備済みなら --offline --jsonl --candidates）');
    const cargs = ['--eval-bbox', SUMIYOSHI_EVAL_BBOX, '--out-dir', runDir, '--candidates-source-version', a.release || DEFAULT_RELEASE];
    if (a.offline) cargs.push('--offline');
    else if (!a.candidates) cargs.push('--fetch-candidates');
    for (const k of ['pr74-root', 'jsonl', 'converter-report', 'candidates', 'gml-dir', 'max-mb']) if (a[k]) cargs.push('--' + k, a[k]);
    // --license-verified / --attribution は意図的に渡さない（権利状態を変更しない）
    summary = await compare(cargs, { cwd });
  }
  const ov = exportOverlay({ runDir, outDir: overlayDir, cwd });
  log(`[overlay] 再照合後の候補 ${ov.buildings} 棟 / ${ov.tiles} タイル（再照合で除外 ${ov.droppedByRecheck}）→ ${overlayDir}`);
  const report = { overlayBuildings: ov.buildings, overlayTiles: ov.tiles, droppedByRecheck: ov.droppedByRecheck, overlayDir, summaryProvenance: summary && summary.candidateProvenance, note: '描画できた棟数はブラウザ側の state/stats（built）で確認。ここの値は書出し件数であり描画実測ではない' };
  if (a['no-serve']) return report;
  if (!a['pr74-root']) throw new SupplementInputError('missing-arg', '表示には --pr74-root（PR74 の public/ を配信）が必要');
  const pub = path.join(path.resolve(cwd, a['pr74-root']), 'public');
  if (!fs.existsSync(path.join(pub, 'mission37g-osaka-24ward-mvp.html'))) throw new SupplementInputError('no-pr74-html', 'PR74 の public/mission37g-osaka-24ward-mvp.html が無い', { pub });
  const srv = createOverlayServer({ pr74Public: pub, overlayDir, evalBbox: SUMIYOSHI_EVAL_BBOX.split(',').map(Number) });
  const port = await srv.listen(a.port ? Number(a.port) : 8765);
  report.url = `http://127.0.0.1:${port}/`;
  log(`[serve] ${report.url}  localhost限定・非公開。左下パネルの「ON/OFF」→「候補へ移動」。Ctrl+C で停止`);
  return report;
}

if (isMainModule(import.meta.url)) {
  try { console.log(JSON.stringify(await run(process.argv.slice(2)), null, 1)); }
  catch (e) { if (e instanceof SupplementInputError) { console.error(JSON.stringify({ error: { code: e.code, message: e.message, detail: e.detail } })); process.exit(2); } throw e; }
}
