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

// ---- 公平性判定(純粋ロジック) ----
// 実描画対象(selected())から詳細リーフと LOD 親を分ける
export const leafSet = (sel) => [...new Set((sel || []).filter((x) => /(^|\/)t_-?\d+_-?\d+\.glb$/.test(x)).map((x) => x.split('/').pop()))].sort();
export const lodSet = (sel) => [...new Set((sel || []).filter((x) => /(^|\/)lod\//.test(x) || /(^|\/)g_-?\d+_-?\d+\.glb$/.test(x)).map((x) => x.split('/').pop()))].sort();
// 2 つの 35 点格子の canonicalId 比較: 両方 hit の点で cid 一致数、hit 食い違い数
export function compareGrids(ref, other) {
  const r = { points: 0, bothHit: 0, cidMatch: 0, cidMismatch: 0, hitMismatch: 0 };
  if (!ref || !other || ref.length !== other.length) return { ...r, invalid: true };
  for (let i = 0; i < ref.length; i++) { r.points++; if (ref[i].hit !== other[i].hit) r.hitMismatch++; else if (ref[i].hit) { r.bothHit++; if (ref[i].cid && ref[i].cid === other[i].cid) r.cidMatch++; else r.cidMismatch++; } }
  return r;
}
// 方式間の公平性: legacy の最頻「実描画リーフ集合」を基準に、他方式の各試行が (1)同一リーフ集合 (2) 同一 LOD 条件 (3) 35点格子一致 を満たすか。
export function fairnessReport(rows, modes, { requireSameLod = true } = {}) {
  const ok = rows.filter((r) => !r.timedOut && r.selected && r.pickGrid);
  const leg = ok.filter((r) => r.mode === 'legacy' && r.cold); const out = { reference: null, perMode: {}, verdict: 'fair', reasons: [] };
  if (!leg.length) { out.verdict = 'NOT-FAIR'; out.reasons.push('legacy の有効試行(selected/pickGrid 付き)がない'); return out; }
  const freq = {}; for (const r of leg) { const k = JSON.stringify([leafSet(r.selected), lodSet(r.selected)]); freq[k] = (freq[k] || 0) + 1; }
  const [refKey] = Object.entries(freq).sort((a, b) => b[1] - a[1])[0]; const [refLeaves, refLods] = JSON.parse(refKey);
  const refGrid = leg.find((r) => JSON.stringify([leafSet(r.selected), lodSet(r.selected)]) === refKey).pickGrid;
  out.reference = { leaves: refLeaves, lodParents: refLods, legacyTrialsWithRef: freq[refKey], legacyTrials: leg.length };
  for (const m of modes) {
    const rs = ok.filter((r) => r.mode === m && r.cold); const o = { n: rs.length, leafEqual: 0, lodEqual: 0, gridHitMismatch: 0, gridCidMismatch: 0, gridBothHit: 0, gridCidMatch: 0 };
    for (const r of rs) { if (JSON.stringify(leafSet(r.selected)) === JSON.stringify(refLeaves)) o.leafEqual++; if (JSON.stringify(lodSet(r.selected)) === JSON.stringify(refLods)) o.lodEqual++; const g = compareGrids(refGrid, r.pickGrid); o.gridHitMismatch += g.hitMismatch; o.gridCidMismatch += g.cidMismatch; o.gridBothHit += g.bothHit; o.gridCidMatch += g.cidMatch; }
    out.perMode[m] = o;
    if (m === 'legacy') { if (o.leafEqual !== o.n) out.reasons.push(`legacy 自身の実描画リーフが試行間で不一致(${o.leafEqual}/${o.n})`); continue; }
    if (!o.n) { out.reasons.push(`${m}: 有効試行なし`); continue; }
    if (o.leafEqual !== o.n) out.reasons.push(`${m}: 実描画リーフ集合が legacy 基準と不一致(${o.leafEqual}/${o.n} 試行のみ一致)`);
    if (requireSameLod && o.lodEqual !== o.n) out.reasons.push(`${m}: LOD 親の描画条件が legacy と不一致(${o.lodEqual}/${o.n}。legacy=${JSON.stringify(refLods)})`);
    if (o.gridHitMismatch || o.gridCidMismatch) out.reasons.push(`${m}: 35点格子で hit 食い違い ${o.gridHitMismatch} / cid 不一致 ${o.gridCidMismatch}`);
  }
  if (out.reasons.length) out.verdict = 'NOT-FAIR'; return out;
}
