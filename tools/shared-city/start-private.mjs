#!/usr/bin/env node
// Issue #75: ZIP展開後に start-livecity-private.cmd をダブルクリックするだけで、非公開ローカル表示まで進める起動入口。
//   前提チェック(node/uvx) → overlay が無ければ案内のうえ生成(中断しても再実行で resume) → preflight → 127.0.0.1 のみで起動 → ブラウザを開く。
// 安全: 127.0.0.1 固定・外部送信なし・管理者権限不要・OS設定変更なし。overlay は temp/ 配下(git追跡外)のみ。publishable=false(ライセンス/ODbL未確定)。
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import readline from 'node:readline'; import { spawn, spawnSync } from 'node:child_process'; import { fileURLToPath, pathToFileURL } from 'node:url';
import { preflight } from './local-preview.mjs'; import { inventoryRoots, defaultRoots } from './inventory-local.mjs'; import { createMainServer } from './serve-main.mjs';
import { discoverLocalWards, anonymize, toServerWards } from './local-wards.mjs';
import { diagnose } from '../supplement/diagnose-local-alignment.mjs';

export const DEFAULT_OVERLAY = path.join('temp', 'ward-run', 'sumiyoshi', 'overlay-merged');
export function checkPrereqs({ needUvx = true, nodeVersion = process.versions.node, has = (cmd) => !spawnSync(cmd, ['--version'], { stdio: 'ignore' }).error } = {}) {
  const issues = []; const major = Number(String(nodeVersion).split('.')[0]);
  if (!(major >= 18)) issues.push(`Node.js 18 以上が必要です(検出: ${nodeVersion})。https://nodejs.org/ から LTS を入れてください。`);
  if (needUvx && !has('uvx')) issues.push('uvx が見つかりません。PowerShell で `pip install uv` を実行してから、もう一度ダブルクリックしてください。');
  return issues;
}
export function openCommand(url, platform = process.platform) {
  if (platform === 'win32') return ['rundll32', ['url.dll,FileProtocolHandler', url]];
  if (platform === 'darwin') return ['open', [url]];
  return ['xdg-open', [url]];
}
// ---- ログ(logs/ はgit追跡外・ローカルのみ。外部送信しない)。位置特定につながり得る小数座標/長い16進ID/ユーザー名は伏せる ----
export function redact(text, { home = os.homedir(), user = os.userInfo().username } = {}) {
  let t = String(text);
  if (home) t = t.split(home).join('<HOME>');
  if (user && user.length > 2) t = t.split(user).join('<USER>');
  return t.replace(/-?\d{1,3}\.\d{5,}/g, '<num>').replace(/\b[0-9a-f]{16,}\b/gi, '<id>');
}
let LOG_DIR = null, TAIL = [];
export function initLog(repoRoot) {
  LOG_DIR = path.join(repoRoot, 'logs'); fs.mkdirSync(LOG_DIR, { recursive: true });
  fs.writeFileSync(path.join(LOG_DIR, 'start-private-last.log'), redact(`# start-private ${new Date().toISOString()} node=${process.version} platform=${process.platform}/${process.arch} cwd=${repoRoot}\n`));
  return LOG_DIR;
}
export function logLine(line, { stream = 'out' } = {}) {
  const t = redact(line); TAIL.push(t); if (TAIL.length > 40) TAIL.shift();
  (stream === 'err' ? console.error : console.log)(t);
  if (LOG_DIR) try { fs.appendFileSync(path.join(LOG_DIR, 'start-private-last.log'), t + '\n'); } catch {}
}
export function writeLastError(reason, extra = []) {
  const body = ['===== Live City private preview: ERROR =====', redact(reason), '', ...extra.map(redact), '', '--- last output ---', ...TAIL, '', 'この画面(またはこのファイル)の写真を1枚送ってください。外部には自動送信されません。'].join('\n') + '\n';
  if (LOG_DIR) try { fs.writeFileSync(path.join(LOG_DIR, 'LAST-ERROR.txt'), body); } catch {}
  return body;
}
// stdin が閉じていても(ダブルクリック以外の起動)プロセスが黙って終わらないよう、close で既定値を返す
const ask = (q) => new Promise((res) => { const rl = readline.createInterface({ input: process.stdin, output: process.stdout }); let done = false; const fin = (x) => { if (!done) { done = true; res(x); } };
  rl.on('close', () => fin('')); rl.question(q, (x) => { fin(x); rl.close(); }); });

// ---- 旧フォルダ(旧ZIP展開先)の取得済みキャッシュ/生成途中データの安全なローカル移行(コピーのみ・外部送信なし) ----
const WORK = path.join('temp', 'ward-run', 'sumiyoshi');
export function findOldWorkdirs(repoRoot, { maxEntries = 400 } = {}) {
  const found = []; const self = path.resolve(repoRoot); let n = 0;
  const kids = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.join(d, e.name)); } catch { return []; } };
  const bases = [path.dirname(self), path.dirname(path.dirname(self))];
  const cand = new Set();
  for (const b of bases) for (const c of kids(b)) { if (++n > maxEntries) break; cand.add(c); for (const g of kids(c)) { if (++n > maxEntries) break; cand.add(g); } }
  for (const c of cand) { if (path.resolve(c) === self) continue; const w = path.join(c, WORK); if (fs.existsSync(path.join(w, 'state.json')) || fs.existsSync(path.join(w, 'overlay-merged', 'manifest.json')) || fs.existsSync(path.join(w, 'cache-bldg'))) found.push(w); }
  return found;
}
export function importWorkdir(from, repoRoot) {
  const to = path.join(repoRoot, WORK); fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.cpSync(from, to, { recursive: true, force: false, errorOnExist: false, dereference: true });
  return to;
}
// 子プロセス(run-ward-chunks)の出力をそのまま表示しつつログへ。失敗しても理由が残る
function runChild(args) {
  return new Promise((res) => {
    const c = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const pipe = (st, name) => { let buf = ''; st.on('data', (d) => { buf += d; const ls = buf.split(/\r?\n|\r/); buf = ls.pop(); for (const l of ls) if (l.trim()) logLine(l, { stream: name }); }); st.on('end', () => { if (buf.trim()) logLine(buf, { stream: name }); }); };
    pipe(c.stdout, 'out'); pipe(c.stderr, 'err');
    c.on('error', (e) => { logLine('spawn error: ' + e.message, { stream: 'err' }); res(1); });
    c.on('close', (code, sig) => res(code === null ? 1 : code));
  });
}
// 24区の既存ローカル成果物(%LOCALAPPDATA% 既知3フォルダ)を読み取り専用で自動棚卸し。失敗しても起動は止めない。
// 出力は匿名(<TILES_ROOT> ラベル・件数のみ)。logs/ はローカルのみ。外部送信・移動・書換えなし。
export function autoInventory(repoRoot, roots = defaultRoots()) {
  try {
    const r = inventoryRoots(roots);
    fs.mkdirSync(path.join(repoRoot, 'logs'), { recursive: true });
    fs.writeFileSync(path.join(repoRoot, 'logs', 'ward24-inventory.json'), JSON.stringify(r, null, 1) + '\n');
    const t = r.totals;
    logLine(`[inventory] 24区の既存ローカル成果物: 3D Tiles ${t.wardsWithTiles}/24区 ${t.buildingsInTilesets}棟 / 道路等 ${t.wardsWithLayers}区 / LOD0 ${t.wardsWithLod0}区 (読取専用・logs/ward24-inventory.json)`);
    for (const g of r.gaps) logLine('[inventory] ' + g);
    return r;
  } catch (e) { logLine('[inventory] スキップ: ' + e.message, { stream: 'err' }); return null; }
}
// Issue #77: 区ごとに source/build-report/tileset の件数整合を検証し、通った区だけ本体の ext45 経路へ読み取り専用で自動採用する。
// 失敗しても起動は止めない。匿名結果は logs/ward24-local-wards.json(ローカルのみ)。ユーザーの追加操作は不要。
export function autoAdoptLocalWards(repoRoot, roots = defaultRoots()) {
  try {
    const registry = JSON.parse(fs.readFileSync(path.join(repoRoot, 'config', 'wards', 'registry.json'), 'utf8'));
    const d = discoverLocalWards({ tilesRoot: roots.tiles, layersRoot: roots.layers, registry });
    fs.mkdirSync(path.join(repoRoot, 'logs'), { recursive: true }); fs.writeFileSync(path.join(repoRoot, 'logs', 'ward24-local-wards.json'), JSON.stringify(anonymize(d), null, 1) + '\n');
    const t = d.totals; logLine(`[local-wards] 採用 ${t.wardsAdopted}区(${t.adoptedBuildings}棟) / 不整合 ${t.wardsRejected}区 / 未確認 ${t.wardsUnconfirmed}区 / 見つからない ${t.wardsNotFound}区 (読取専用・コピーなし)`);
    for (const w of d.wards) if (w.status === 'rejected' || w.status === 'unconfirmed') logLine(`[local-wards] ${w.ward}: ${w.status} (${w.reasons.join(',')}) → 本体では未配信のまま(偽建物は出しません)`);
    return { d, localWards: toServerWards(d) };
  } catch (e) { logLine('[local-wards] スキップ: ' + e.message, { stream: 'err' }); return { d: null, localWards: [] }; }
}
// Issue #77 P0: 採用した区ごとに、PC の建物タイルと 45I 道路/河川/鉄道の相対位置・frame・region高さを読み取り専用で自動診断する。
// 匿名集計のみ logs/ward24-alignment.json(ローカル。自動送信なし)。失敗しても起動は止めない。補正・書換えはしない。層が無い区は layers-missing(合格にしない)。
export const ALIGNMENT_PRIORITY = ['fukushima', '27103', 'nishi', '27106'];
function alignmentOrder(wards) {
  const rank = (w) => { const i = ALIGNMENT_PRIORITY.findIndex((k) => String(w.ward) === k || String(w.code) === k); return i < 0 ? 99 : Math.floor(i / 2); };
  return wards.map((w, i) => [w, i]).sort((x, y) => rank(x[0]) - rank(y[0]) || x[1] - y[1]).map((x) => x[0]);
}
// 住吉は位置診断の対象外(Issue #77 指示)。診断対象の判定は ward id/code で行い、除外は 'excluded' として記録する。
const ALIGN_EXCLUDED = new Set(['sumiyoshi', '27120']);
export function autoDiagnoseAlignment(repoRoot, d, { diag = diagnose, now = () => Date.now(), log = (m, o) => logLine(m, o) } = {}) {
  try {
    if (!d || !Array.isArray(d.wards)) return null;
    const logsDir = path.join(repoRoot, 'logs'); fs.mkdirSync(logsDir, { recursive: true });
    const partialPath = path.join(logsDir, 'ward24-alignment.partial.json');
    const writeAtomic = (file, obj) => { const tmp = file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(obj, null, 1) + '\n'); fs.renameSync(tmp, file); };
    const ordered = alignmentOrder(d.wards);
    const todo = ordered.filter((w) => w.status === 'adopted' && w.layersDir && !ALIGN_EXCLUDED.has(String(w.ward)) && !ALIGN_EXCLUDED.has(String(w.code))).length;
    const t0 = now(); const rows = []; let done = 0;
    log(`[alignment] 位置診断を開始します: 対象 ${todo}区(福島・西を先頭、住吉は対象外)。区ごとに数十秒かかることがあります。止まっているように見えても処理中です。`);
    const save = (final) => writeAtomic(partialPath, { schema: 'livecity.ward24-alignment-partial/1', readOnly: true, noUpload: true, complete: !!final, doneWards: done, totalTargets: todo, elapsedMs: now() - t0, wards: rows });
    for (const w of ordered) {
      if (ALIGN_EXCLUDED.has(String(w.ward)) || ALIGN_EXCLUDED.has(String(w.code))) { rows.push({ ward: w.ward, status: 'excluded' }); continue; }
      if (w.status !== 'adopted') { rows.push({ ward: w.ward, status: 'not-adopted' }); continue; }
      if (!w.layersDir) { rows.push({ ward: w.ward, status: 'layers-missing' }); continue; }
      const k = done + 1, ts = now();
      log(`[alignment] (${k}/${todo}) ${w.ward}: 診断開始`);
      let row;
      try { const r = diag({ wardDir: w.dir, layersDir: w.layersDir, ward: w.ward }); row = { ward: w.ward, status: 'measured', ...r }; }
      catch (e) { row = { ward: w.ward, status: 'error', error: String(e.message).slice(0, 120) }; }
      row.elapsedMs = now() - ts; rows.push(row); done++;
      if (row.status === 'measured') { const v = row.verdict || {}; log(`[alignment] (${k}/${todo}) ${w.ward}: 完了 ${(row.elapsedMs / 1000).toFixed(1)}秒 frame=${v.frameConsistent} 相対ずれ無し=${v.roadOffsetNone} region膨張=${v.regionInflated}`); }
      else log(`[alignment] (${k}/${todo}) ${w.ward}: ${row.status} ${row.error || ''} (${(row.elapsedMs / 1000).toFixed(1)}秒)`, row.status === 'error' ? { stream: 'err' } : undefined);
      try { save(false); } catch (e) { log('[alignment] 途中結果の保存に失敗(続行): ' + e.message, { stream: 'err' }); }
    }
    const m = rows.filter((r) => r.status === 'measured');
    const summary = { schema: 'livecity.ward24-alignment/1', readOnly: true, noUpload: true, wards: rows,
      totals: { measured: m.length, layersMissing: rows.filter((r) => r.status === 'layers-missing').length, notAdopted: rows.filter((r) => r.status === 'not-adopted').length, excluded: rows.filter((r) => r.status === 'excluded').length,
        frameInconsistent: m.filter((r) => r.verdict.frameConsistent === false).length, roadOffsetDetected: m.filter((r) => r.verdict.roadOffsetNone === false).length, regionInflated: m.filter((r) => r.verdict.regionInflated).length },
      elapsedMs: now() - t0 };
    try { save(true); } catch {}
    writeAtomic(path.join(logsDir, 'ward24-alignment.json'), summary);
    const t = summary.totals; log(`[alignment] 診断完了 ${(summary.elapsedMs / 1000).toFixed(1)}秒: ${t.measured}区 / 道路層なし ${t.layersMissing}区 / frame不一致 ${t.frameInconsistent} / 道路との相対ずれ検出 ${t.roadOffsetDetected} / region膨張 ${t.regionInflated} (読取専用・logs/ward24-alignment.json・補正なし)`);
    return summary;
  } catch (e) { log('[alignment] スキップ: ' + e.message, { stream: 'err' }); return null; }
}
// Issue #77: 既定ポートが使用中(EADDRINUSE)なら 127.0.0.1 の次のポートを有限個だけ試す。他プロセスは停止しない。
// EADDRINUSE 以外のエラーは隠さず即座に投げる。strict(明示 --port)のときは自動変更しない。host は常に 127.0.0.1(loopback限定)。
export const DEFAULT_PORT = 8790, PORT_FALLBACK_TRIES = 10;
export async function listenWithFallback(srv, { port = DEFAULT_PORT, strict = false, tries = PORT_FALLBACK_TRIES, host = '127.0.0.1', log = () => {} } = {}) {
  const attempts = strict ? [port] : Array.from({ length: Math.max(1, tries) }, (_, i) => port + i);
  const busy = [];
  for (const p of attempts) {
    try {
      await new Promise((res, rej) => { const onErr = (e) => rej(e); srv.once('error', onErr); srv.listen(p, host, () => { srv.removeListener('error', onErr); res(); }); });
      const actual = srv.address().port;
      if (busy.length) log(`[port] ${busy.join(', ')} は他のプログラムが使用中のため、空いている ${actual} で起動しました(使用中のプログラムは停止していません)。`);
      return actual;
    } catch (e) {
      if (e && e.code === 'EADDRINUSE') { busy.push(p); log(`[port] 127.0.0.1:${p} は使用中です。` + (strict ? '' : '次のポートを試します。')); continue; }
      throw e;
    }
  }
  const err = new Error(strict ? `指定ポート ${port} は使用中です(--port を明示したため自動変更しません。別の番号を指定するか --port を外してください)` : `127.0.0.1 の ${attempts[0]}-${attempts[attempts.length - 1]} がすべて使用中です`);
  err.code = 'EADDRINUSE'; err.busyPorts = busy; throw err;
}
function fail(reason, extra) { const body = writeLastError(reason, extra); console.error('\n' + body); return 1; }

export async function main(argv, repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')) {
  const yes = argv.includes('--yes'), noOpen = argv.includes('--no-open'), check = argv.includes('--check-only');
  const pi = argv.indexOf('--port'); const explicitPort = pi >= 0; const port = explicitPort ? Number(argv[pi + 1]) : DEFAULT_PORT;
  if (explicitPort && !(Number.isInteger(port) && port >= 0 && port <= 65535)) return fail('--port の値が不正です: ' + argv[pi + 1]);
  process.chdir(repoRoot); initLog(repoRoot);
  logLine(`[start] node ${process.version} / ${process.platform}`);
  autoInventory(repoRoot);
  const { d: lwd, localWards } = autoAdoptLocalWards(repoRoot);
  autoDiagnoseAlignment(repoRoot, lwd);
  let pf = preflight(DEFAULT_OVERLAY);
  const pre = checkPrereqs({ needUvx: !pf.info.schema }); if (pre.length) return fail('前提が足りません', pre.map((m) => '[NG] ' + m));
  if (!pf.info.schema) {
    const olds = check ? [] : findOldWorkdirs(repoRoot);
    if (olds.length) {
      logLine('以前に展開した別フォルダに、取得済みデータ(キャッシュ/生成途中)が見つかりました。コピーすると再ダウンロードを省けます(元は変更しません。外部送信なし)。');
      if (yes || /^y/i.test(await ask('コピーして再利用しますか? (y/N): '))) { try { importWorkdir(olds[0], repoRoot); logLine('[OK] 取得済みデータをコピーしました。'); pf = preflight(DEFAULT_OVERLAY); } catch (e) { logLine('[WARN] コピーに失敗(続行します): ' + e.message, { stream: 'err' }); } }
    }
  }
  if (!pf.info.schema) {
    logLine('補完候補(overlay)がまだありません。初回のみ、無償の公開データ(PLATEAU 2025 + Overture 2026-11-18.0)を約1.2GB取得して作ります(数十分)。');
    logLine('途中で閉じても、もう一度ダブルクリックすれば続きから再開します。データはこのフォルダの temp\\ 配下だけに置かれ、外部へ送られません。');
    if (check) return fail('overlay 未生成(--check-only)');
    if (!yes && !/^y/i.test(await ask('生成を開始しますか? (y/N): '))) return fail('生成が中止されました(y が入力されませんでした)。もう一度ダブルクリックして y を入力してください。');
    const code = await runChild([path.join('tools', 'supplement', 'run-ward-chunks.mjs'), '--release', '2026-11-18.0', '--work-root', WORK, '--include-regression']);
    if (code !== 0) return fail(`生成が途中で止まりました(exit ${code})。もう一度ダブルクリックすると続きから再開します。`, ['state: ' + path.join(WORK, 'state.json')]);
    pf = preflight(DEFAULT_OVERLAY);
  }
  logLine('[preflight] ' + JSON.stringify(pf.info));
  if (!pf.ok) return fail('起動前診断に失敗しました。生成が不完全な可能性があります。もう一度実行すると再開します。', pf.issues.map((m) => '[NG] ' + m));
  if (check) { logLine('[OK] 起動前診断に合格(--check-only)'); return 0; }
  const { srv } = createMainServer({ capture: true, overlay: { manifest: pf.manifest, tiles: pf.tiles }, deriveMeta: true, localWards });
  let actualPort; try { actualPort = await listenWithFallback(srv, { port, strict: explicitPort, log: (m) => logLine(m) }); } catch (e) { return fail('サーバを起動できません: ' + e.message + (e.code === 'EADDRINUSE' && !explicitPort ? ' (他のプログラムは停止していません。--port <番号> を付けて再実行してください)' : '')); }
  const url = `http://127.0.0.1:${actualPort}/mission37g-osaka-24ward-mvp.html?ext45=1&wardgroups=1&supplement=1`;
  logLine('\n起動しました(この PC のみ。閉じるにはこのウィンドウで Ctrl+C):\n  ' + url + '\n住吉グループ(south)を選ぶと既存建物が出ます。補完候補は publishable=false の非公開確認用です。');
  if (!noOpen) { const [c, a] = openCommand(url); try { spawn(c, a, { stdio: 'ignore', detached: true }).on('error', () => console.log('ブラウザを自動で開けませんでした。上のURLを貼り付けてください。')).unref(); } catch {} }
  return new Promise(() => {});
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main(process.argv.slice(2)).then((c) => { if (c) process.exitCode = c; }, (e) => { try { if (!LOG_DIR) initLog(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')); } catch {} fail('予期しないエラー: ' + (e && (e.stack || e.message))); process.exitCode = 1; });
