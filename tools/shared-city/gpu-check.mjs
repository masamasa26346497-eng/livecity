// 実GPU確認(Windows PC 想定)。pilot を headed Chrome/Edge で開き、WebGL の UNMASKED_RENDERER を記録する。SwiftShader/llvmpipe/Software なら exit 1(=実GPU計測として無効)。
// 使い方: node tools/shared-city/gpu-check.mjs --cesium <dir> --chrome "<chrome.exe>" --out docs/shared-city-foundation/results/gpu-win/gpu-check.json
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn } from 'node:child_process';
import { createServer } from './serve.mjs';
const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
export const isSoftware = (r) => /swiftshader|llvmpipe|software|softpipe|basic render|microsoft basic/i.test(String(r || ''));
export function verdict(info) { return { renderer: info.renderer, software: isSoftware(info.renderer), valid: !isSoftware(info.renderer) && !!info.renderer }; }
if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) {
  const { srv } = createServer({ cesiumDir: path.resolve(opt('cesium', '/tmp/cesium-x/package/Build/Cesium')) }); await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const BASE = 'http://127.0.0.1:' + srv.address().port;
  const port = 9900 + Math.floor(Math.random() * 90), prof = fs.mkdtempSync(path.join(os.tmpdir(), 'gc-'));
  const ch = spawn(opt('chrome', 'chrome'), [...(opt('extra', '') ? opt('extra').split(' ') : []), '--ignore-gpu-blocklist', '--no-first-run', '--no-sandbox', '--window-size=1000,700', '--remote-debugging-port=' + port, '--user-data-dir=' + prof, 'about:blank'], { stdio: 'ignore' });
  setTimeout(() => { try { ch.kill(); } catch {} process.exit(2); }, 120000).unref();
  let t; for (let i = 0; i < 60; i++) { try { t = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (t.some((x) => x.type === 'page')) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }
  const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r)); let id = 0; const pend = new Map(); ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { pend.get(d.id)(d.result); pend.delete(d.id); } };
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  await send('Page.navigate', { url: BASE + '/shared-city-pilot/index.html?mode=shared&auto=0' }); let info = null;
  for (let i = 0; i < 100 && !info; i++) { await new Promise((r) => setTimeout(r, 500)); const r = await send('Runtime.evaluate', { expression: 'window.__scApi && window.__scApi.scene() ? window.__scApi.glInfo() : null', returnByValue: true }); info = r && r.result && r.result.value; }
  const out = { when: new Date().toISOString(), info, ...(info ? verdict(info) : { valid: false, note: 'WebGL 初期化に失敗' }) }; if (opt('out', null)) { fs.mkdirSync(path.dirname(opt('out')), { recursive: true }); fs.writeFileSync(opt('out'), JSON.stringify(out, null, 1)); }
  console.log(JSON.stringify(out, null, 1)); try { ch.kill(); } catch {} srv.close(); process.exit(out.valid ? 0 : 1);
}
