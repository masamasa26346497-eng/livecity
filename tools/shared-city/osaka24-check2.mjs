#!/usr/bin/env node
// 24区全域表示の実ブラウザ計測（時間制限つき。集計のみ。画像・座標は保存しない）。
//   node tools/shared-city/osaka24-check2.mjs --mode file|http|main --out <新規json> [--wait 60] [--click]
import fs from 'node:fs'; import http from 'node:http'; import path from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchBrowser } from '../lib/cdp-browser.js';
const a = process.argv.slice(2); const opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const pub = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public');
const mode = opt('mode', 'http'), out = opt('out'); if (!out || fs.existsSync(out)) { console.error('need new --out'); process.exit(2); }
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css' };
let srv = null, url;
if (mode === 'file') url = pathToFileURL(path.join(pub, 'osaka24-official-preview.html')).href;
else {
  srv = http.createServer((q, r) => { const u = decodeURIComponent(new URL(q.url, 'http://x').pathname); const f = path.resolve(pub, '.' + u);
    if (!f.startsWith(pub + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }); fs.createReadStream(f).pipe(r); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const p = srv.address().port;
  url = `http://127.0.0.1:${p}/` + (mode === 'main' ? 'mission37g-osaka-24ward-mvp.html?osaka24=1' : 'osaka24-official-preview.html');
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const R = { when: new Date().toISOString(), mode, gpuClass: 'headless-swiftshader(実GPU未検証)', jsErrors: 0, errTexts: [], tl: [], steps: {} };
const b = await launchBrowser({ width: 1280, height: 800 }); const page = b.page;
page.on('Runtime.exceptionThrown', (e) => { R.jsErrors++; if (R.errTexts.length < 5) R.errTexts.push(JSON.stringify(e).slice(0, 200)); });
const ev = (js) => page.evaluate(js);
const vis = () => ev(`(()=>{const T=window.__osaka24&&window.__osaka24.tsets;if(!T)return null;let w=0,f=0;for(const c in T){const n=T[c].statistics.numberOfFeaturesSelected||0;if(n>0)w++;f+=n;}return {wards:w,features:f,nTilesets:Object.keys(T).length}})()`).catch(() => null);
try {
  const t0 = Date.now(); await page.send('Page.navigate', { url });
  for (let i = 0; i < 60 && !(await ev('!!window.__osaka24').catch(() => false)); i++) await sleep(1000);
  R.steps.apiReadyMs = Date.now() - t0; R.steps.mainMode = await ev('window.__lcOsaka24Mode||null').catch(() => null);
  const wait = Number(opt('wait', 60));
  for (let s = 0; s < wait; s += 5) { await sleep(5000); const v = await vis(); R.tl.push({ t: Date.now() - t0, ...v }); }
  const st = await ev('window.__osaka24.stats()'); R.wards = st.wards; R.steps.visibleWards = st.visibleWards; R.steps.failedTiles = st.wards.reduce((x, w) => x + w.failed, 0);
  R.steps.status = await ev('document.getElementById("o24bar").textContent');
  R.steps.firstVisibleMs = Math.min(...st.wards.map((w) => w.firstMs ?? 1e12)); R.steps.everVisibleWards = st.wards.filter((w) => w.everVisible).length;
  R.steps.heapMB = await ev('Math.round((performance.memory&&performance.memory.usedJSHeapSize||0)/1048576)');
  // 拡大 → 復帰
  const view = (lon, lat, h, p) => ev(`window.__osaka24.view(${lon},${lat},${h},${p})`);
  await view(135.4875, 34.6560, 2500, -45); await sleep(15000); R.steps.zoomed = await vis();
  if (a.includes('--click')) {
    const hit = await ev(`(()=>{const s=window.__osaka24.viewer.scene,W=s.canvas.clientWidth,H=s.canvas.clientHeight;for(let y=H*0.3;y<H*0.9;y+=25)for(let x=W*0.3;x<W*0.9;x+=25){const p=s.pick(new Cesium.Cartesian2(x,y));if(p&&p.getProperty&&p.getProperty('gml_id'))return {x,y};}return null})()`);
    R.steps.clickFound = !!hit;
    if (hit) { for (const ty of ['mouseMoved', 'mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type: ty, x: hit.x, y: hit.y, button: ty === 'mouseMoved' ? 'none' : 'left', clickCount: ty === 'mouseMoved' ? 0 : 1 }); await sleep(800); const lp = await ev('window.__lastOsaka24Pick'); R.steps.clickPanel = !!(lp && lp.id && lp.city); }
  }
  await ev('window.__osaka24.homeOblique()'); await sleep(Number(opt('back-wait', 20)) * 1000); R.steps.returned = await vis();
  R.ok = R.jsErrors === 0;
} catch (e) { R.fatal = String(e && e.message || e); R.ok = false; }
fs.writeFileSync(out, JSON.stringify(R, null, 1)); console.log(JSON.stringify({ ok: R.ok, steps: R.steps, tl: R.tl, js: R.jsErrors, fatal: R.fatal }));
await b.close?.(); srv?.close(); process.exit(0);
