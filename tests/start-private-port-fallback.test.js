// Issue #77: 8790 占有時の loopback ポート自動フォールバック(fixture。実PCではない)
import test from 'node:test'; import assert from 'node:assert/strict'; import net from 'node:net'; import http from 'node:http';
import { listenWithFallback } from '../tools/shared-city/start-private.mjs';
const hold = (port) => new Promise((res, rej) => { const s = net.createServer(); s.once('error', rej); s.listen(port, '127.0.0.1', () => res(s)); });
const freePort = async () => { const s = await hold(0); const p = s.address().port; await new Promise((r) => s.close(r)); return p; };
const get = (port) => new Promise((res, rej) => http.get({ host: '127.0.0.1', port, path: '/' }, (r) => { let b = ''; r.on('data', (c) => (b += c)); r.on('end', () => res(b)); }).on('error', rej));
const mkSrv = () => http.createServer((q, r) => r.end('ok'));
test('占有→次ポートへ自動フォールバックし接続成功、占有側は無傷、loopbackのみ', async () => {
  const base = await freePort(); const blocker = await hold(base); const srv = mkSrv(); const logs = [];
  try { const p = await listenWithFallback(srv, { port: base, log: (m) => logs.push(m) });
    assert.equal(p, base + 1); assert.equal(await get(p), 'ok'); assert.equal(srv.address().address, '127.0.0.1');
    assert.ok(logs.some((l) => l.includes(String(base + 1)) && l.includes('停止していません'))); assert.ok(blocker.listening);
  } finally { srv.close(); blocker.close(); }
});
test('連続占有でも空きまで進む', async () => {
  const base = await freePort(); const b = [await hold(base), await hold(base + 1)]; const srv = mkSrv();
  try { assert.equal(await listenWithFallback(srv, { port: base }), base + 2); } finally { srv.close(); b.forEach((x) => x.close()); }
});
test('全て占有→有限回で EADDRINUSE', async () => {
  const base = await freePort(); const b = [await hold(base), await hold(base + 1), await hold(base + 2)];
  try { await assert.rejects(listenWithFallback(mkSrv(), { port: base, tries: 3 }), (e) => e.code === 'EADDRINUSE' && e.busyPorts.length === 3); } finally { b.forEach((x) => x.close()); }
});
test('明示 --port(strict)は自動変更せず明示エラー', async () => {
  const base = await freePort(); const b = await hold(base);
  try { await assert.rejects(listenWithFallback(mkSrv(), { port: base, strict: true }), (e) => e.code === 'EADDRINUSE' && /自動変更しません/.test(e.message)); } finally { b.close(); }
});
test('EADDRINUSE 以外のエラー(不正ホスト)は隠さず即座に投げる', async () => {
  await assert.rejects(listenWithFallback(mkSrv(), { port: await freePort(), host: '203.0.113.1' }), (e) => e.code !== 'EADDRINUSE');
});
