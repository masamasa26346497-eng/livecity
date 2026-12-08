// 配信安全化後のブラウザ回帰: 安全化済み serve.mjs(localhost)で pilot を起動し、全 HTTP 応答(status/MIME/encoding/長さ)、loadingFailed、
// console error/warn、pageerror を記録。併せて HTTP 直叩きで HEAD/Range/ETag(304)/圧縮/拒否(403/400/405)の整合を検査する。
// 使い方: node tools/shared-city/serve-regress.mjs --cesium <dir> --out <json> [--timeout-ms 240000]
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import http from 'node:http'; import { spawn } from 'node:child_process';
import { createServer } from './serve.mjs';
const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const CES = path.resolve(opt('cesium', '/tmp/cesium-x/package/Build/Cesium')), OUT = opt('out', null); let ch;
setTimeout(() => { process.stderr.write('HARD TIMEOUT\n'); try { ch.kill('SIGKILL'); } catch {} process.exit(2); }, +opt('timeout-ms', 240000)).unref();
const { srv, stats } = createServer({ cesiumDir: CES, glbGzip: false, legacyCache: 'vercel' });
await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const PORT = srv.address().port, BASE = 'http://127.0.0.1:' + PORT;
const raw = (method, p, headers = {}) => new Promise((res) => { const q = http.request({ host: '127.0.0.1', port: PORT, method, path: p, headers }, (r) => { const c = []; r.on('data', (d) => c.push(d)); r.on('end', () => res({ status: r.statusCode, h: r.headers, len: Buffer.concat(c).length })); }); q.on('error', (e) => res({ status: 0, err: String(e) })); q.end(); });
const port = 9300 + Math.floor(Math.random() * 300), prof = fs.mkdtempSync(path.join(os.tmpdir(), 'srg-'));
ch = spawn(opt('chrome', '/usr/bin/chromium'), ['--headless=new', '--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--disable-gpu-sandbox', '--window-size=1000,700', '--remote-debugging-port=' + port, '--user-data-dir=' + prof, 'about:blank'], { stdio: 'ignore' });
let t; for (let i = 0; i < 60; i++) { try { t = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (t.some((x) => x.type === 'page')) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }
const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
let id = 0; const pend = new Map(); let ev1 = null; ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { const { res, rej } = pend.get(d.id); pend.delete(d.id); d.error ? rej(new Error(d.error.message)) : res(d.result); } else if (d.method && ev1) ev1(d); };
const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result.value; };
await send('Page.enable'); await send('Network.enable'); await send('Runtime.enable'); await send('Log.enable'); await send('Network.setCacheDisabled', { cacheDisabled: true });
const result = { when: new Date().toISOString(), gpuClass: 'headless-swiftshader', browser: {}, http: {} };
for (const mode of ['legacy', 'shared']) {
  const resp = [], failed = [], logs = [], reqs = new Map();
  ev1 = (d) => { const p = d.params;
    if (d.method === 'Network.requestWillBeSent') reqs.set(p.requestId, p.request.url);
    else if (d.method === 'Network.responseReceived') resp.push({ url: p.response.url.replace(BASE, ''), status: p.response.status, mime: p.response.mimeType, enc: p.response.headers['Content-Encoding'] || p.response.headers['content-encoding'] || null, type: p.type });
    else if (d.method === 'Network.loadingFailed') failed.push({ url: (reqs.get(p.requestId) || '').replace(BASE, ''), err: p.errorText, canceled: !!p.canceled });
    else if (d.method === 'Runtime.consoleAPICalled' && /error|warning|assert/.test(p.type)) logs.push({ kind: p.type, text: p.args.map((x) => x.value ?? x.description ?? '').join(' ').slice(0, 300) });
    else if (d.method === 'Runtime.exceptionThrown') logs.push({ kind: 'pageerror', text: (p.exceptionDetails.exception?.description || p.exceptionDetails.text || '').slice(0, 300) });
    else if (d.method === 'Log.entryAdded' && /error|warning/.test(p.entry.level)) logs.push({ kind: 'log-' + p.entry.level, text: (p.entry.text + ' ' + (p.entry.url || '')).replace(BASE, '').slice(0, 300) }); };
  await send('Page.navigate', { url: 'about:blank' }); await new Promise((r) => setTimeout(r, 300));
  await send('Page.navigate', { url: `${BASE}/shared-city-pilot/index.html?mode=${mode}` });
  let st; for (let i = 0; i < 400; i++) { await new Promise((r) => setTimeout(r, 250)); try { st = await ev('window.__scApi && window.__scApi.state()'); } catch { st = null; } if (st && (st.marks.detailStable || st.errors.length)) break; }
  await new Promise((r) => setTimeout(r, 1500));
  const by = {}; for (const r of resp) { const k = (r.url.match(/\.[a-z0-9]+(?=$|\?)/i) || ['(none)'])[0].toLowerCase() + ' ' + r.status + ' ' + r.mime + (r.enc ? ' ' + r.enc : ''); by[k] = (by[k] || 0) + 1; }
  result.browser[mode] = { detailStable: !!(st && st.marks.detailStable), appErrors: st ? st.errors : ['no-state'], responses: resp.length, non2xx: resp.filter((r) => r.status >= 400), failed: failed.filter((f) => !f.canceled), canceled: failed.filter((f) => f.canceled).length, console: logs, byExtStatusMime: by, workerRequests: resp.filter((r) => /Workers|Worker/.test(r.url)).length, glb: resp.filter((r) => /\.glb/.test(r.url)).map((r) => r.status + ' ' + r.mime) };
  process.stderr.write(`${mode}: responses=${resp.length} non2xx=${result.browser[mode].non2xx.length} failed=${result.browser[mode].failed.length} console=${logs.length}\n`);
}
ev1 = null;
// HTTP 直叩き
const glb = Object.keys(JSON.parse(fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), '../../public/shared-city-pilot/manifest.json'), 'utf8')).tiles || {}).length;
const H = {}; const man = JSON.parse(fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), '../../public/shared-city-pilot/manifest.json'), 'utf8'));
const aurl = '/shared-city-pilot/' + man.assets.find((x) => x.kind.startsWith('glb') && !/coarse/.test(x.kind)).url;
H.overviewSvg = await raw('GET', '/shared-city-pilot/' + man.overview.url, {}).then((r) => ({ status: r.status, ct: r.h['content-type'] }));
H.sampleGlbUrl = aurl;
if (aurl) { const u = aurl.startsWith('/') ? aurl : '/' + aurl; const g = await raw('GET', u, {}); H.glb200 = { status: g.status, ct: g.h['content-type'], cc: g.h['cache-control'], etag: g.h.etag, len: g.len, acceptRanges: g.h['accept-ranges'] };
  H.glbHead = await raw('HEAD', u, {}).then((r) => ({ status: r.status, len: r.len, clen: r.h['content-length'], same: r.h['content-length'] === String(g.len) && r.h.etag === g.h.etag }));
  const r1 = await raw('GET', u, { Range: 'bytes=0-99' }); H.glbRange = { status: r1.status, cr: r1.h['content-range'], len: r1.len }; H.glbRangeBad = (await raw('GET', u, { Range: 'bytes=99999999999-' })).status;
  H.glb304 = (await raw('GET', u, { 'If-None-Match': g.h.etag })).status; }
const asset = async (p) => { const r = await raw('GET', p, {}); return { status: r.status, ct: r.h['content-type'] }; };
H.cesiumJs = await asset('/__cesium/Cesium.js'); H.cesiumWorker = await asset('/__cesium/Workers/createVerticesFromQuantizedTerrainMesh.js'); H.cesiumCss = await asset('/__cesium/Widgets/widgets.css');
H.cesiumGz = await raw('GET', '/__cesium/Cesium.js', { 'Accept-Encoding': 'gzip' }).then((r) => ({ enc: r.h['content-encoding'], len: r.len, vary: r.h.vary }));
H.cesiumRangeGzip = await raw('GET', '/__cesium/Cesium.js', { 'Accept-Encoding': 'gzip', Range: 'bytes=0-9' }).then((r) => ({ status: r.status, enc: r.h['content-encoding'], cr: r.h['content-range'] }));
H.deny = {}; for (const p of ['/shared-city-pilot/../../package.json', '/%2e%2e/%2e%2e/etc/passwd', '/.env', '/shared-city-pilot/.git/config', '/__cesium/../../package.json', '/shared-city-pilot/select.js.map']) H.deny[p] = (await raw('GET', p, {})).status;
H.badPercent = (await raw('GET', '/%E0%A4%A', {})).status; H.post = (await raw('POST', '/', {})).status; H.statsRequests = stats.requests; H.zcache = stats.zcache();
result.http = H;
if (OUT) { fs.mkdirSync(path.dirname(OUT), { recursive: true }); fs.writeFileSync(OUT, JSON.stringify(result, null, 1)); }
console.log(JSON.stringify(result, null, 1).slice(0, 6000));
ch.kill('SIGKILL'); srv.close(); process.exit(0);
