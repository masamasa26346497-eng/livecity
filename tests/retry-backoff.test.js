import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRetryAfter, nextDelayMs, isRateLimited, withBackoff } from '../tools/lib/retry-backoff.js';
test('Retry-After 秒/日付/不正', () => {
  assert.equal(parseRetryAfter('7'), 7000); assert.equal(parseRetryAfter('x'), null);
  assert.equal(parseRetryAfter(new Date(10000).toUTCString(), 4000), 6000);
});
test('バックオフは指数かつ上限、Retry-After優先', () => {
  assert.equal(nextDelayMs(0), 5000); assert.equal(nextDelayMs(2), 20000); assert.equal(nextDelayMs(9), 120000);
  assert.equal(nextDelayMs(0, { retryAfterMs: 30000 }), 30000); assert.equal(nextDelayMs(0, { retryAfterMs: 9e6 }), 120000);
});
test('429のみ有限回再試行、他の失敗は即返す', async () => {
  let n = 0; const waits = [];
  const r = await withBackoff(() => (++n < 3 ? { ok: false, output: 'HTTP 429 Too Many Requests' } : { ok: true, output: '' }), { sleep: async (ms) => waits.push(ms) });
  assert.equal(r.ok, true); assert.equal(r.attempts, 3); assert.equal(waits.length, 2);
  n = 0; const f = await withBackoff(() => (n++, { ok: false, output: 'boom' }), { sleep: async () => {} });
  assert.equal(f.attempts, 1); assert.equal(f.rateLimited, false);
  n = 0; const g = await withBackoff(() => (n++, { ok: false, output: '429' }), { maxRetries: 2, sleep: async () => {} });
  assert.equal(n, 3); assert.equal(g.rateLimited, true);
});
test('isRateLimited', () => { assert.ok(isRateLimited('Error 429')); assert.ok(!isRateLimited('exit 1')); });
