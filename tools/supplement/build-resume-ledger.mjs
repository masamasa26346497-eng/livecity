#!/usr/bin/env node
// Issue #77: 24区の「差分取得・再開台帳」。区ごとに次の3種を**別セクション**として記録し、混ぜない。
//   measuredThisRun : 今回のCI実行で再生成して測った集計(docs/supplement/regen-0228/<code>-aggregate.json)
//   pastRecord      : 過去に保存された匿名集計(docs/supplement/wards/<code>.json 等。生成日時つき。再測定ではない)
//   ciFilesNow      : このCIジョブ内で今ディスクに在る作業ファイル(temp/ward-run)。ジョブ終了後は消える(persistsAfterCi=false)
// resume: 次回に何を取得/再実行すべきか(差分)と再開コマンド。lock外(未判定)は取得できないものとして分離し、他チャンクの処理を止めない。
// 出力に ID・座標・形状・絶対パスは含めない。
//   node tools/supplement/build-resume-ledger.mjs --out <新規.json> [--md <新規.md>]
import fs from 'node:fs';
import path from 'node:path';
import { WARD_CODES } from './run-all-wards.mjs';
import { coverage } from './ward-lock-coverage.mjs';

/** 判定ロジック版更新(c597990)の日付。これより前の集計は再集計推奨。 */
export const JUDGE_VERSION_DATE = '2026-12-19';
const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };

/** 過去記録(匿名集計)から、チャンク状態の要約を取る。 */
export function summarizePast(agg) {
  if (!agg) return null;
  return {
    generatedAt: agg.generatedAt || null,
    provenance: agg.provenance || 'measured-in-ci(過去run)',
    chunksTotal: agg.chunksTotal ?? null, chunksDone: agg.chunksDone ?? null,
    chunksNotJudgeable: agg.chunksNotJudgeable ?? 0, chunksBlockedConverterSkip: agg.chunksBlockedConverterSkip ?? 0,
    chunksFailed: agg.chunksFailed ?? 0, chunksSkippedBudget: agg.chunksSkippedBudget ?? 0, chunksNotRun: agg.chunksNotRun ?? 0,
    unionMeshes: agg.unionMeshes ?? agg.meshes ?? null, unionMB: agg.unionMB ?? agg.fetchedMB ?? null,
    uniqueNew: agg.uniqueInWardOutsideRegressionBbox?.new ?? agg.inWardUnique?.new ?? null,
    uniqueHold: agg.uniqueInWardOutsideRegressionBbox?.hold ?? agg.inWardUnique?.hold ?? null,
    overlayBuildings: agg.mergedOverlayCounts?.buildings ?? agg.mergedOverlay?.buildings ?? null,
    measuredWithFixedKeys: agg.mergedOverlayCounts?.measuredWithFixedKeys ?? null,
  };
}

/** 再開の分類。判定不能(lock外)は取得で解けないので「再実行対象」に数えない。 */
export function classifyResume({ past, lockOutside }) {
  if (!past) return { state: 'no-record', action: 'run', reason: '過去記録なし' };
  const redo = (past.chunksFailed || 0) + (past.chunksSkippedBudget || 0) + (past.chunksNotRun || 0) + (past.chunksBlockedConverterSkip || 0);
  const nj = past.chunksNotJudgeable || 0;
  const done = past.chunksDone || 0, total = past.chunksTotal || 0;
  if (!(total > 0)) return { state: 'no-record', action: 'run', reason: 'チャンク総数なし' };
  if (redo > 0) return { state: 'needs-rerun', action: 'run', reason: `失敗/予算skip/未実行/converter-skip停止 ${redo} チャンク`, redoChunks: redo, notJudgeable: nj };
  if (nj > 0) return { state: 'partial-lock-gap', action: 'none-fetchable', reason: `残 ${nj} チャンクは lock外(原本に無い)の未判定。取得では解けない`, notJudgeable: nj };
  if (done === total) return { state: 'complete-chunks', action: 'none', reason: '補完チャンクは全完了(他ゲートは別)', notJudgeable: 0 };
  return { state: 'inconsistent', action: 'run', reason: `done ${done} != total ${total}` };
}

/** CIジョブ内の作業ファイル有無(匿名: 件数とMBのみ)。ジョブ終了後は消える。 */
export function ciFilesNow(code, root = 'temp/ward-run') {
  const w = path.join(root, 'ward-' + code);
  const st = readJson(path.join(w, 'state.json'));
  let gml = 0, mb = 0;
  const cache = path.join(w, 'cache-bldg');
  if (fs.existsSync(cache)) for (const n of fs.readdirSync(cache)) { if (n.endsWith('.gml')) { gml++; mb += fs.statSync(path.join(cache, n)).size / 1048576; } }
  return { present: !!st, stateJson: !!st, cacheGmlFiles: gml, cacheMB: Math.round(mb * 10) / 10, persistsAfterCi: false };
}

export function buildLedger({ codes = WARD_CODES, lockCov, loadPast, loadThisRun, files, konohanaHold = 2 }) {
  const cov = new Map(lockCov.map((c) => [c.wardCode, c]));
  const rows = codes.map((code) => {
    const past = summarizePast(loadPast(code));
    const run = summarizePast(loadThisRun(code));
    const lc = cov.get(code) || null;
    const basis = run || past; // 再開判定は最新の記録を使う(実測が有ればそれ)
    const r = classifyResume({ past: basis, lockOutside: lc?.outsideLock });
    const row = {
      wardCode: code, ward: lc?.ward || null,
      lockCoverage: lc ? { wardMeshes: lc.wardMeshes, inLock: lc.inLock, outsideLock: lc.outsideLock } : null,
      measuredThisRun: run ? { ...run, source: 'ci-regeneration-0228' } : null,
      pastRecord: past ? { ...past, source: 'repo-committed-aggregate(再測定ではない)' } : null,
      ciFilesNow: files(code),
      resume: { ...r, basis: run ? 'measuredThisRun' : (past ? 'pastRecord' : 'none'),
        command: r.action === 'run' ? `node tools/supplement/run-all-wards.mjs --wards ${code} --quarantine-self-intersections --max-total-mb 2000` : null },
    };
    // 判定ロジック版(2026-12-19 c597990)より前の過去記録は、同一入力でも件数が変わり得る(淀川: 一意の暫定新規 467→814 を今回実測)。実測が無い区は再集計推奨。
    const stamp = past && past.generatedAt;
    row.resume.recountRecommended = !run && (!stamp || String(stamp) < JUDGE_VERSION_DATE);
    if (code === '27120') row.resume.ledgerOnly = true; // 住吉は台帳のみ(今回は再実行しない)
    if (code === '27104') row.hold = { konohanaPlateauAbsentOvertureHeldBuildings: konohanaHold, rule: 'PLATEAU原本に無いメッシュ内のOverture建物。新規確定せず保留・publishable=false・overlayに入れない' };
    return row;
  });
  const by = rows.reduce((a, r) => (a[r.resume.state] = (a[r.resume.state] || 0) + 1, a), {});
  return { schema: 'livecity.ward24-resume-ledger/1', generatedAt: new Date().toISOString(), publishable: false, adopted: 0,
    note: '匿名集計のみ(ID・座標・形状・パスなし)。measuredThisRun=今回CI再生成の実測 / pastRecord=過去の保存記録 / ciFilesNow=このジョブ内の作業ファイル(終了後に消える)。3者を混ぜない。',
    totals: { wards: rows.length, byResumeState: by, recountRecommended: rows.filter((r) => r.resume.recountRecommended).map((r) => r.wardCode) }, wards: rows };
}

export function toMarkdown(l) {
  const L = ['# 24区 差分取得・再開台帳', '', l.note, '', `状態別: ${JSON.stringify(l.totals.byResumeState)}`, '',
    '| 区 | lock外/区メッシュ | 今回実測 done/total | 過去記録 done/total | 再開状態 | 再開コマンド |', '|---|---|---|---|---|---|'];
  for (const r of l.wards) {
    const f = (x) => (x ? `${x.chunksDone}/${x.chunksTotal}(未判定${x.chunksNotJudgeable})` : '—');
    L.push(`| ${r.wardCode} ${r.ward || ''}${r.resume.ledgerOnly ? ' (台帳のみ)' : ''} | ${r.lockCoverage ? r.lockCoverage.outsideLock + '/' + r.lockCoverage.wardMeshes : '—'} | ${f(r.measuredThisRun)} | ${f(r.pastRecord)} | ${r.resume.state} | ${r.resume.command ? '`' + r.resume.command + '`' : '—'} |`);
  }
  return L.join('\n') + '\n';
}

if (process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
  const a = process.argv.slice(2), opt = (k) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : null; };
  const out = opt('out'); if (!out) { console.error('usage: --out <new.json> [--md <new.md>]'); process.exit(2); }
  if (fs.existsSync(out)) { console.error('出力先が既に在る(上書きしない)'); process.exit(2); }
  const reg = readJson('config/wards/registry.json');
  const lockCov = coverage({ boundary: readJson('data/processed/osaka-city/boundaries/administrative-boundaries.json'), lock: readJson('data/reports/mission79/source-lock.json'), wards: reg.wards });
  const loadPast = (c) => readJson(`docs/supplement/wards/${c}.json`) || readJson(`docs/supplement/ward-${c}-aggregate.json`);
  const loadThisRun = (c) => readJson(`docs/supplement/regen-0228/${c}-aggregate.json`);
  const led = buildLedger({ lockCov, loadPast, loadThisRun, files: ciFilesNow });
  fs.writeFileSync(out, JSON.stringify(led, null, 1));
  if (opt('md')) fs.writeFileSync(opt('md'), toMarkdown(led));
  console.log(JSON.stringify(led.totals));
}
