// Issue #77: チャンク単位バッチのクリック検査集計(純粋関数・匿名)。同一 chunkId は最新1件だけを採用し重複計上しない。
// 母数(overlay全候補)・検査済・未検査・失敗を明示する。ID/座標/形状は扱わない。
export function pickPerChunk(batch) { return (batch && Array.isArray(batch.perChunk)) ? batch.perChunk : []; }
export function aggregateBatches(batches, { population, chunkIds, chunkCandidates = null, assignedTotal = null }) {
  const latest = new Map();
  batches.forEach((b, order) => { if (b && b.fatal) return; const only = b && b.batch && Array.isArray(b.batch.onlyChunkIds) ? new Set(b.batch.onlyChunkIds) : null; for (const c of pickPerChunk(b)) { if (!c.chunkId) continue; if (only && !only.has(String(c.chunkId))) continue; if (!(c.sampled > 0) && !(c.candidates > 0)) { if (!latest.has(c.chunkId)) latest.set(c.chunkId, { ...c, order, completeBatch: false }); continue; }
    // 全候補検査(sampled===candidates)のバッチのみ「完了」。部分標本は後続の完了バッチで置換される。
    const complete = c.sampled === c.candidates; const prev = latest.get(c.chunkId); if (!prev || order >= prev.order) latest.set(c.chunkId, { ...c, order, completeBatch: complete }); } });
  // 候補区間バッチ(range=[from,to))は同一チャンクで和集合を取り、全区間が [0,candidates) を覆ったときだけ完了にする(重複区間は二重計上しない)。
  const rangedBy = new Map();
  batches.forEach((b, order) => { if (b && b.fatal) return; for (const c of pickPerChunk(b)) { if (!c.chunkId || !Array.isArray(c.range)) continue; const m = rangedBy.get(c.chunkId) || new Map(); m.set(c.range.join('-'), { ...c, order }); rangedBy.set(c.chunkId, m); } });
  for (const [cid, m] of rangedBy) {
    const parts = [...m.values()].sort((x, y) => x.range[0] - y.range[0]); const total = parts[0].candidates; let cover = 0, ok = true; const used = [];
    for (const p of parts) { if (p.range[0] > cover) { ok = false; } if (p.range[1] > cover) { used.push(p); cover = p.range[1]; } }
    const plain = latest.get(cid); if (plain && plain.completeBatch && !plain.range) continue; // 通常の全件バッチが完了済みならそちらを優先
    const sumU = (f) => used.reduce((s, r) => s + (r[f] || 0), 0); const done = ok && cover >= total;
    latest.set(cid, { chunkId: cid, candidates: total, sampled: Math.min(cover, sumU('sampled')), clicked: sumU('clicked'), pickedAsSupplement: sumU('pickedAsSupplement'), idMatch: sumU('idMatch'), panelLabelOk: sumU('panelLabelOk'), order: 0, completeBatch: done && used.reduce((s, r) => s + r.sampled, 0) === total });
  }
  // バッチ未実行のチャンクの候補数も母数に入れる(従来は行が無いチャンクの候補が「未割当」に化けていた)。未実行行は未完了(full:false)。
  if (chunkCandidates && chunkIds) for (const id of chunkIds) if (!latest.has(id)) latest.set(id, { chunkId: id, candidates: chunkCandidates[id] || 0, sampled: 0, clicked: 0, pickedAsSupplement: 0, idMatch: 0, panelLabelOk: 0, order: -1, completeBatch: false, notRun: true });
  const rows = [...latest.values()];
  const sum = (f) => rows.reduce((s, r) => s + f(r), 0);
  const tested = sum((r) => r.clicked || 0), idMatch = sum((r) => r.idMatch || 0), pick = sum((r) => r.pickedAsSupplement || 0), panel = sum((r) => r.panelLabelOk || 0);
  const candidatesInChunks = sum((r) => r.candidates || 0), sampled = sum((r) => r.sampled || 0);
  const done = chunkIds ? chunkIds.filter((id) => latest.get(id) && latest.get(id).completeBatch) : rows.filter((r) => r.completeBatch).map((r) => r.chunkId);
  const pending = chunkIds ? chunkIds.filter((id) => !(latest.get(id) && latest.get(id).completeBatch)) : [];
  return {
    population: population ?? null, candidatesAssignedToChunks: assignedTotal ?? candidatesInChunks, unassignedToChunks: population == null ? null : population - (assignedTotal ?? candidatesInChunks),
    chunksTotal: chunkIds ? chunkIds.length : null, chunksFullyChecked: done.length, chunksPending: pending, // 次回再開点
    sampled, clicked: tested, pickedAsSupplement: pick, idMatch, panelLabelOk: panel,
    failed: { notClicked: sampled - tested, pickMiss: sampled - pick, idMismatch: tested - idMatch },
    untestedCandidates: population == null ? null : population - sampled,
    chunksNotRun: rows.filter((r) => r.notRun).length,
    perChunk: rows.map((r) => ({ chunkId: r.chunkId, candidates: r.candidates, sampled: r.sampled, clicked: r.clicked, pickedAsSupplement: r.pickedAsSupplement, idMatch: r.idMatch, panelLabelOk: r.panelLabelOk, full: r.completeBatch })).sort((a, b) => String(a.chunkId).localeCompare(String(b.chunkId))),
    allCandidatesChecked: population != null && sampled === population && chunkIds != null && pending.length === 0 && idMatch === sampled && pick === sampled,
  };
}
