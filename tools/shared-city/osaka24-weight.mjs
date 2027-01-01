#!/usr/bin/env node
// 本体(?osaka24=1 / 既定) と単独版の「重さ」を同条件で計測（集計のみ）。
//   node tools/shared-city/osaka24-weight.mjs --out <新規json> [--wait 40] [--cases main-osaka24,main-default,standalone]
import fs from 'node:fs'; import http from 'node:http'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { launchBrowser } from '../lib/cdp-browser.js';
const a = process.argv.slice(2); const opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const pub = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public');
const out = opt('out'); if (!out || fs.existsSync(out)) { console.error('need new --out'); process.exit(2); }
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json' };
const srv = http.createServer((q, r) => { let u; try { u = decodeURIComponent(new URL(q.url, 'http://x').pathname); } catch { r.writeHead(400); return r.end(); }
  const f = path.resolve(pub, '.' + u); if (!f.startsWith(pub + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }); fs.createReadStream(f).pipe(r); });
await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${srv.address().port}/`;
const CASES = { 'main-osaka24': 'mission37g-osaka-24ward-mvp.html?osaka24=1', 'main-default': 'mission37g-osaka-24ward-mvp.html', 'main-osaka24-lowui': 'mission37g-osaka-24ward-mvp.html?osaka24=1&panel=0', 'standalone-http': 'osaka24-official-preview.html' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); const res = {};
for (const name of opt('cases', 'main-osaka24,main-default,standalone-http').split(',')) {
  const b = await launchBrowser({ width: 1280, height: 800 }); const page = b.page; const R = { js: 0 };
  page.on('Runtime.exceptionThrown', () => { R.js++; });
  try {
    await page.send('Performance.enable'); await page.send('Page.navigate', { url: base + CASES[name] });
    await sleep(Number(opt('wait', 40)) * 1000);
    if (opt('rr', '')) await page.evaluate(`(()=>{const sc=window.__osaka24.viewer.scene;sc.requestRenderMode=${opt('rr')==='1'};sc.maximumRenderTimeChange=Infinity;sc.requestRender();})()`);
    if (opt('nopost', '')) R.postStages = await page.evaluate(`(()=>{const ps=window.__osaka24.viewer.scene.postProcessStages;const n=ps.length;for(let i=n-1;i>=0;i--){ps.get(i).enabled=false}; window.__osaka24.viewer.scene.requestRender(); return n})()`);
    R.rr = await page.evaluate(`window.__osaka24?window.__osaka24.viewer.scene.requestRenderMode:null`);
    const hide = opt('hide', ''); if (hide) await page.evaluate(`(()=>{const v=window.__osaka24.viewer;for(const p of v.scene.primitives._primitives){ if(${JSON.stringify(hide)}.includes('labels')&&p instanceof Cesium.LabelCollection)p.show=false; if(${JSON.stringify(hide)}.includes('poly')&&(p instanceof Cesium.PolylineCollection||p instanceof Cesium.PrimitiveCollection&&!(p.tilesLoaded!==undefined)))p.show=false;} if(${JSON.stringify(hide)}.includes('imagery'))v.imageryLayers.get(0).show=false; v.scene.requestRender();})()`); if (hide) await sleep(5000);
    const m0 = await page.send('Performance.getMetrics'); R.script0 = +((m0.metrics.find((x) => x.name === 'ScriptDuration') || {}).value || 0).toFixed(1); await sleep(10000);
    const m = await page.send('Performance.getMetrics'); const g = (k) => (m.metrics.find((x) => x.name === k) || {}).value;
    R.scriptSec = +(g('ScriptDuration') || 0).toFixed(1); R.scriptPer10s = +(R.scriptSec - R.script0).toFixed(1); R.taskSec = +(g('TaskDuration') || 0).toFixed(1); R.layoutSec = +(g('LayoutDuration') || 0).toFixed(1); R.jsHeapMB = Math.round((g('JSHeapUsedSize') || 0) / 1048576); R.domNodes = g('Nodes');
    R.raf = await page.evaluate(`new Promise(r=>{let n=0;const t=performance.now();const f=()=>{n++;if(performance.now()-t<5000)requestAnimationFrame(f);else r(+(n/5).toFixed(2))};requestAnimationFrame(f)})`);
    R.scene = await page.evaluate(`(()=>{const v=window.viewer||(window.__osaka24&&window.__osaka24.viewer);if(!v)return null;const P=v.scene.primitives._primitives||[];return {primitives:P.length,tilesets:P.filter(p=>p.tilesLoaded!==undefined).length,labelColl:P.filter(p=>p instanceof Cesium.LabelCollection).length,polyline:P.filter(p=>p instanceof Cesium.PolylineCollection).length,entities:v.entities.values.length,imagery:v.imageryLayers.length}})()`);
    R.intervals = await page.evaluate(`(()=>{let n=0;const o=window.setInterval;return null})()`);
  } catch (e) { R.err = String(e.message || e).slice(0, 150); }
  res[name] = R; try { await b.close?.(); } catch {}
}
fs.writeFileSync(out, JSON.stringify({ when: new Date().toISOString(), gpuClass: 'headless-swiftshader(実GPU未検証)', res }, null, 1)); console.log(JSON.stringify(res)); srv.close(); process.exit(0);
