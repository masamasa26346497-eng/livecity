#!/usr/bin/env node
// tools/supplement/verify-webgl-fallback-browser.mjs  [Issue #77 / CesiumWidget 初期化失敗の再現と診断・フォールバックの実Chrome検証。loopback のみ]
//   node tools/supplement/verify-webgl-fallback-browser.mjs
// 本体 public/mission37g-osaka-24ward-mvp.html を 127.0.0.1 で配信し、(A) WebGL有効 (B) --disable-3d-apis(WebGL無効) の2条件で開く。
// 外部通信は Cesium の jsDelivr CDN のみ。出力は集計のみ。GPU/ブラウザ原因かアプリ原因かの断定はしない（条件別の事実だけを出す）。
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchBrowser } from '../lib/cdp-browser.js';

const pub = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.css': 'text/css' };
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const p = path.resolve(pub, '.' + u);
  if (!p.startsWith(pub + path.sep) || !fs.existsSync(p) || !fs.statSync(p).isFile()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const port = srv.address().port;
const URLQ = `http://127.0.0.1:${port}/mission37g-osaka-24ward-mvp.html?nobuiltin=1&wardgroups=1`;

async function run(label, extraArgs) {
  const R = { label, browser: null, jsExceptions: 0, viewerCreated: null, fallbackShown: null, failure: null, cesiumDialog: null };
  let b;
  try {
    b = await launchBrowser({ width: 1280, height: 800, extraArgs }); R.browser = b.version;
    b.page.on('Runtime.exceptionThrown', () => { R.jsExceptions++; });
    await b.page.send('Page.navigate', { url: URLQ });
    for (let i = 0; i < 40; i++) {
      await sleep(1000);
      const s = await b.page.evaluate("JSON.stringify({ m: !!window.__mission37g, f: !!document.getElementById('lc-webgl-fallback'), c: !!document.querySelector('.cesium-widget canvas'), d: !!document.querySelector('.cesium-widget-errorPanel'), w: !!window.__lcWebglFailure })").catch(() => null);
      if (!s) continue;
      const o = JSON.parse(s);
      if (o.f || o.c) { R.fallbackShown = o.f; R.viewerCreated = o.c && !o.f; R.cesiumDialog = o.d; break; }
    }
    const f = await b.page.evaluate('JSON.stringify(window.__lcWebglFailure ? { webgl2: window.__lcWebglFailure.probe.webgl2, webgl1: window.__lcWebglFailure.probe.webgl1, tried: window.__lcWebglFailure.tried, err: window.__lcWebglFailure.error.slice(0,120) } : null)').catch(() => null);
    R.failure = f ? JSON.parse(f) : null;
    R.appKeptRunning = await b.page.evaluate("!!window.__mission37g").catch(() => null);
  } catch (e) { R.fatal = String(e && e.message || e); } finally { if (b) await b.close().catch(() => {}); }
  return R;
}
const out = [await run('A:webgl-enabled', []), await run('B:webgl-disabled(--disable-3d-apis)', ['--disable-3d-apis', '--disable-gpu'])];
srv.close();
console.log(JSON.stringify(out, null, 1));
const A = out[0], B = out[1];
const ok = A.viewerCreated === true && A.fallbackShown === false && B.fallbackShown === true && !B.fatal && !A.fatal;
console.log(ok ? 'RESULT ok' : 'RESULT NOT-OK');
process.exit(ok ? 0 : 1);
