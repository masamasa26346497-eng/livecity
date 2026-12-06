// ab-bench の純粋ロジック(ブラウザ不要・テスト可能): 試行ファイル名、逐次保存、再開判定、集計。
import fs from 'node:fs'; import path from 'node:path';
export const pct = (arr, p) => { if (!arr.length) return null; const s = [...arr].sort((x, y) => x - y); return +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(2); };
export const med = (arr) => pct(arr, 0.5);
// 試行ファイル: <dir>/trial-<mode>-<cold|warm>-<NN>.json
export const trialPath = (dir, mode, cold, idx) => path.join(dir, `trial-${mode}-${cold ? 'cold' : 'warm'}-${String(idx).padStart(2, '0')}.json`);
export const isValidTrial = (t) => !!(t && t.mode && typeof t.cold === 'boolean' && Number.isInteger(t.trial) && t.marks && Array.isArray(t.errors));
// 逐次保存: tmp に書いてから rename(中断しても壊れた JSON を残さない)
export function saveTrial(dir, rec) {
  fs.mkdirSync(dir, { recursive: true }); const p = trialPath(dir, rec.mode, rec.cold, rec.trial), tmp = p + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(rec, null, 1)); fs.renameSync(tmp, p); return p;
}
// 再開: 既存の有効な試行 JSON を読む(壊れた/不完全なものは無視=再実行対象)。sha 指定時は対象SHAが一致するものだけ。
export function loadTrials(dir, { sha } = {}) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const f of fs.readdirSync(dir).filter((x) => /^trial-.*\.json$/.test(x)).sort()) {
    try { const t = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); if (isValidTrial(t) && (!sha || t.targetSha === sha)) out.push(t); } catch { /* 壊れた試行は再実行 */ }
  }
  return out;
}
export const hasTrial = (trials, mode, cold, idx) => trials.some((t) => t.mode === mode && t.cold === cold && t.trial === idx);
export function aggregate(rows, modes) {
  const agg = {};
  for (const mode of modes) for (const c of ['cold', 'warm']) {
    const rs = rows.filter((r) => r.mode === mode && r.cold === (c === 'cold')); const g = (f) => rs.map(f).filter((v) => v !== null && v !== undefined);
    agg[`${mode}/${c}`] = { n: rs.length, overviewShownMs: med(g((r) => r.marks.overviewShown)), coarseShownMs: med(g((r) => r.marks.coarseShown)), firstFrameMs: med(g((r) => r.marks.firstFrame)), firstBuildingMs: med(g((r) => r.marks.firstBuilding)), detailStableMs: med(g((r) => r.marks.detailStable)), appBytes: med(g((r) => r.appBytes)), appRequests: med(g((r) => r.appRequests)), appNetworkRequests: med(g((r) => r.appNetworkRequests)), longTasks: med(g((r) => r.longTasks)), longTaskMs: med(g((r) => r.longTaskMs)), frameMsP50: med(g((r) => r.frameMsP50)), frameMsP95: med(g((r) => r.frameMsP95)), fpsMedian: med(g((r) => r.fpsMedian)), pickMsMedian: med(g((r) => r.pickMsMedian)), pickHits: med(g((r) => r.pickHits)), heapMBLoad: med(g((r) => r.heapMBLoad)), heapMBAfterOp: med(g((r) => r.heapMBAfterOp)), failures: rs.filter((r) => r.errors.length || !r.marks.detailStable || r.timedOut).length };
  }
  return agg;
}
