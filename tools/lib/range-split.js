// Issue #77: 候補区間 [from,to) の未カバー区間計算と、失敗時の自動二分割(純粋関数・匿名)。
// 成功した区間の結果は保持し、失敗(ETIMEDOUT 等)区間だけを半分に分けて再試行する。最小幅で失敗したら失敗区間として残す。
export function uncoveredIntervals(coveredRanges, total) {
  const rs = coveredRanges.filter((r) => Array.isArray(r) && r[1] > r[0]).map((r) => [Math.max(0, r[0]), Math.min(total, r[1])]).sort((a, b) => a[0] - b[0]);
  const out = []; let cur = 0;
  for (const [s, e] of rs) { if (s > cur) out.push([cur, s]); if (e > cur) cur = e; }
  if (cur < total) out.push([cur, total]);
  return out;
}
export function chunkIntoSlices(interval, slice) {
  const out = []; for (let s = interval[0]; s < interval[1]; s += slice) out.push([s, Math.min(interval[1], s + slice)]); return out;
}
export function splitInHalf(r, minSize = 3) {
  const n = r[1] - r[0]; if (n <= minSize) return null;
  const mid = r[0] + Math.ceil(n / 2); return [[r[0], mid], [mid, r[1]]];
}
