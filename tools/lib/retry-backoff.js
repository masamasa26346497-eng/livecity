// 429/一時障害向けの有限バックオフ。Retry-After(秒 or HTTP日付)を尊重し、上限回数・上限待機を超えたら諦める(制限回避=並列化/ヘッダ偽装等はしない)。
export function parseRetryAfter(v, now = Date.now()) {
  if (v == null || v === '') return null;
  const n = Number(v); if (Number.isFinite(n) && n >= 0) return Math.round(n * 1000);
  const t = Date.parse(v); return Number.isFinite(t) ? Math.max(0, t - now) : null;
}
/** 次の待機ms。retryAfterMs が有れば優先(上限 maxWaitMs)。無ければ base*2^attempt(上限 maxWaitMs)。attempt は0始まり。 */
export function nextDelayMs(attempt, { retryAfterMs = null, baseMs = 5000, maxWaitMs = 120000 } = {}) {
  const d = retryAfterMs != null ? retryAfterMs : baseMs * 2 ** attempt;
  return Math.min(d, maxWaitMs);
}
/** 出力文字列がレート制限(429/Too Many Requests)を示すか。 */
export const isRateLimited = (text) => /\b429\b|too many requests|rate.?limit/i.test(String(text || ''));
export function extractRetryAfter(text) { const m = /retry-after\W+(\d+)/i.exec(String(text || '')); return m ? Number(m[1]) * 1000 : null; }
/** fn()→{ok,output}。429のみ最大 maxRetries 回(合計 maxRetries+1 試行)再試行。他の失敗は即返す。 */
export async function withBackoff(fn, { maxRetries = 4, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), ...opt } = {}) {
  const log = [];
  for (let i = 0; ; i++) {
    const r = await fn(i);
    if (r.ok || !isRateLimited(r.output) || i >= maxRetries) return { ...r, attempts: i + 1, waits: log, rateLimited: !r.ok && isRateLimited(r.output) };
    const w = nextDelayMs(i, { ...opt, retryAfterMs: extractRetryAfter(r.output) }); log.push(w); await sleep(w);
  }
}
