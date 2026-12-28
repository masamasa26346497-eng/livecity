#!/usr/bin/env node
// tools/supplement/run-all-wards.mjs [Issue #77 / 24区の補完チャンク処理を区ごとに逐次実行し、匿名集計だけを docs/supplement/wards/<code>.json に保存]
//   node tools/supplement/run-all-wards.mjs --wards 27102,27103 [--budget-min 120] [--max-total-mb 2000] [--keep-cache]
// 再開可能: 集計(docs/supplement/wards/<code>.json)がある区はスキップ。時間予算(--budget-min)超過で新しい区を開始しない。
// 安全: ID・座標・形状は出力しない(ward-summary の集計項目のみ)。形状は temp/ 配下のみ。区の処理後に取得GMLキャッシュを削除して容量を節約。publishable=false 固定。
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { isMainModule } from '../lib/paths.js';
import { JUDGE_VERSION } from './run-ward-chunks.mjs';

/** 区の処理が「完了」か。失敗/予算スキップ/未実行が残る区は完了扱いにせず再開で再実行する。判定不能・converter-skipは記録済みの最終状態。 */
/** 完了=全チャンクが done。判定不能(lock外)・converter-skip停止・失敗・予算スキップ・未実行・実行中が1つでもあれば完了扱いにしない(=再開時に再評価対象)。 */
export function isWardComplete(agg) {
  if (!agg || !(agg.chunksTotal > 0)) return false;
  const cs = agg.chunkStatus || {};
  return (agg.chunksFailed || 0) === 0 && (agg.chunksSkippedBudget || 0) === 0 && (agg.chunksNotRun || 0) === 0
    && (agg.chunksNotJudgeable || 0) === 0 && (agg.chunksBlockedConverterSkip || 0) === 0
    && !cs.failed && !cs['skipped-budget'] && !cs.running && !cs['not-judgeable'] && !cs['blocked-converter-skip']
    && agg.chunksDone === agg.chunksTotal;
}
export const WARD_CODES = ['27102','27103','27104','27106','27107','27108','27109','27111','27113','27114','27115','27116','27117','27118','27119','27120','27121','27122','27123','27124','27125','27126','27127','27128'];
const KEEP = ['ward','boundary','chunksTotal','unionMeshes','unionMB','chunksDone','chunksFailed','chunksNotJudgeable','chunksBlockedConverterSkip','chunksSkippedBudget','chunksNotRun','cacheMB','cacheMeshes','uniqueInWardOutsideRegressionBbox','inWardTotals','seconds'];
/** ward-summary → 匿名集計(許可キーのみ。chunks配列はIDを含まない集計のみ)。 */
export function anonymize(code, summary, state) {
  const o = { schema: 'ward-supplement-aggregate-v1', wardCode: code, generatedAt: new Date().toISOString(), inputs: { plateau: 'PLATEAU Osaka 2025 (source-lock)', overture: '2026-11-18.0', boundary: 'N03 2026-01-01' }, environment: 'GitHub Actions (CI). 実GPUではない', adopted: 0, publishable: false, judgeVersion: JUDGE_VERSION };
  for (const k of KEEP) if (k in summary) o[k] = summary[k];
  // 区bbox・入れ子の mergedOverlay(パス/タイル座標を含み得る) は出さず、件数のみをフラットに出す。boundary は出典と基準日のみ。
  if (o.boundary) o.boundary = { source: o.boundary.source, referenceDate: o.boundary.referenceDate, kind: o.boundary.kind };
  const mo = summary.mergedOverlay || {};
  o.mergedOverlayCounts = { buildings: mo.buildings ?? 0, outsideWardCentroid: mo.outsideWardCentroid ?? mo.outsideWard ?? 0, duplicateIds: mo.duplicateIds ?? mo.duplicates ?? 0, heldByCrossChunkClass: mo.heldByCrossChunkClass ?? 0, notClassifiedExcluded: mo.notClassifiedExcluded ?? 0, heldByExistingOverlapGt5SourceIds: mo.heldByExistingOverlapGt5SourceIds ?? null, overlapCheckMissingExistingChunks: mo.overlapCheckMissingExistingChunks ?? null, reconcile: mo.reconcile || null, measuredWithFixedKeys: 'notClassifiedExcluded' in mo };
  const ch = Object.values(state?.chunks || {});
  o.chunkStatus = ch.reduce((a, c) => (a[c.status] = (a[c.status] || 0) + 1, a), {});
  o.notJudgeableReasons = ch.filter((c) => c.status === 'not-judgeable').map((c) => c.reason);
  o.quarantineTotals = ch.reduce((a, c) => { if (c.quarantine) { a.buildings += c.quarantine.buildings || 0; a.tiles += c.quarantine.tiles || 0; } return a; }, { buildings: 0, tiles: 0 });
  o.blockedSkipTotals = ch.filter((c) => c.status === 'blocked-converter-skip').reduce((a, c) => { for (const [k, v] of Object.entries(c.skippedByReason || {})) a[k] = (a[k] || 0) + v; return a; }, {});
  o.failures = ch.filter((c) => c.status === 'failed').map((c) => String(c.error).replace(/\d{8}/g, '<mesh>'));
  return o;
}
if (isMainModule(import.meta.url)) {
  const args = process.argv.slice(2), get = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
  const wards = (get('wards', WARD_CODES.join(','))).split(','), budgetMs = Number(get('budget-min', 120)) * 60000, maxMb = get('max-total-mb', '2000'), t0 = Date.now();
  const outDir = 'docs/supplement/wards'; fs.mkdirSync(outDir, { recursive: true });
  for (const code of wards) {
    const f = path.join(outDir, code + '.json');
    if (fs.existsSync(f)) {
      const prev = JSON.parse(fs.readFileSync(f, 'utf8'));
      // --recount-unfixed: 旧anonymize誤キー集計(measuredWithFixedKeys無し)は無効なので、完了済みでも再実行する。
      const stale = process.argv.includes('--recount-unfixed') && !('notClassifiedExcluded' in (prev.mergedOverlayCounts || {}));
      // --recount-judge: 判定ロジック版(JUDGE_VERSION)が現行と異なる/記録なし、または重なり除外の集計キーが無い旧記録は完了済みでも再実行(旧値は .before-judge.json に退避)。--force: 無条件に再実行。
      const judgeStale = (process.argv.includes('--recount-judge') && (prev.judgeVersion !== JUDGE_VERSION || !('heldByExistingOverlapGt5SourceIds' in (prev.mergedOverlayCounts || {})))) || process.argv.includes('--force');
      if (!stale && !judgeStale && isWardComplete(prev)) { console.log(code, 'skip(done)'); continue; }
      if (stale) fs.copyFileSync(f, path.join(outDir, code + '.before-recount2.json'));
      else if (judgeStale) fs.copyFileSync(f, path.join(outDir, code + '.before-judge.json'));
    }
    if (Date.now() - t0 > budgetMs) { console.log(code, 'skip(time budget)'); continue; }
    const r = spawnSync(process.execPath, ['tools/supplement/run-ward-chunks.mjs', '--ward-code', code, '--release', '2026-11-18.0', '--max-total-mb', maxMb, ...(process.argv.includes('--quarantine-self-intersections') ? ['--quarantine-self-intersections'] : [])], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'inherit'] });
    const work = path.join('temp', 'ward-run', 'ward-' + code);
    try {
      const sum = JSON.parse(fs.readFileSync(path.join(work, 'ward-summary.json'), 'utf8')), st = JSON.parse(fs.readFileSync(path.join(work, 'state.json'), 'utf8'));
      fs.writeFileSync(f, JSON.stringify(anonymize(code, sum, st), null, 1)); console.log(code, 'exit', r.status, 'done', sum.chunksDone + '/' + sum.chunksTotal, 'new', sum.inWardTotals?.provisionalNew);
    } catch (e) { console.log(code, 'no-summary exit', r.status, String(r.stdout).slice(-300)); }
    if (!args.includes('--keep-cache')) { fs.rmSync(path.join(work, 'cache-bldg'), { recursive: true, force: true }); for (const d of fs.existsSync(work) ? fs.readdirSync(work) : []) if (d.startsWith('chunk-')) { fs.rmSync(path.join(work, d, 'gml'), { recursive: true, force: true }); fs.rmSync(path.join(work, d, 'existing-2025.jsonl'), { force: true }); } }
  }
}
