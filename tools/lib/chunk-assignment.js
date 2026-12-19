// Issue #77: 補完候補をチャンクの評価bbox(evalBbox)へ割り当てる純粋関数(匿名・ID/座標を出力しない)。
// 先に一致したチャンクが候補を「所有」する。範囲(candidate-offset/limit)指定の有無に関係なく、所有は全候補で決定的に確定する
// (従来は標本化された候補だけが所有済み扱いだったため、bbox重なり部の候補が後続チャンクにも重複計上され、区間実行で母数が変わり得た)。
export function assignCandidatesToChunks(cands, chunks, toLL) {
  const owner = new Map(); const perChunk = {}; let overlapMulti = 0;
  const entries = Object.entries(chunks);
  const ll = cands.map((k) => toLL(k.x, k.z));
  entries.forEach(([cid, c]) => { perChunk[cid] = []; });
  cands.forEach((k, i) => {
    let first = null, hits = 0;
    for (const [cid, c] of entries) { const bb = c.evalBbox; if (!bb) continue; const l = ll[i]; if (l.lon >= bb[0] && l.lon < bb[2] && l.lat >= bb[1] && l.lat < bb[3]) { hits++; if (first == null) first = cid; } }
    if (first != null) { owner.set(k, first); perChunk[first].push(k); if (hits > 1) overlapMulti++; }
  });
  return { owner, perChunk, assigned: owner.size, unassigned: cands.length - owner.size, overlapMulti };
}
