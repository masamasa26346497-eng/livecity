#!/usr/bin/env node
// 本体 ?osaka24=1 の 24区 起動/拡大/クリック/全域復帰 実測。集計のみ保存（座標・建物ID・画像は保存しない）。
//   node tools/shared-city/osaka24-main-check.mjs --out <新規json> [--legacy-url-suffix "&x=1"] [--boot-wait 150] [--ward-wait 25] [--back-wait 120]
import fs from 'node:fs'; import http from 'node:http'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { launchBrowser } from '../lib/cdp-browser.js';
const a = process.argv.slice(2); const opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const pub = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public');
const out = opt('out'); if (!out || fs.existsSync(out)) { console.error('need new --out'); process.exit(2); }
const query = opt('query', '?osaka24=1');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css' };
const srv = http.createServer((q, r) => { let u; try { u = decodeURIComponent(new URL(q.url, 'http://x').pathname); } catch { r.writeHead(400); return r.end(); }
  const f = path.resolve(pub, '.' + u);
  if (!f.startsWith(pub + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }); fs.createReadStream(f).pipe(r); });
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${srv.address().port}/mission37g-osaka-24ward-mvp.html${query}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const R = { when: new Date().toISOString(), query, gpuClass: 'headless-swiftshader(実GPU未検証)', jsErrors: 0, errTexts: [], steps: {}, wards: [] };
const b = await launchBrowser({ width: 1280, height: 800 }); const page = b.page;
page.on('Runtime.exceptionThrown', (e) => { R.jsErrors++; if (R.errTexts.length < 5) R.errTexts.push(JSON.stringify(e).slice(0, 200)); });
const ev = (js) => page.evaluate(js);
const nsel = (c) => ev(`(()=>{const t=window.__osaka24&&window.__osaka24.tsets['${c}'];return t?(t.statistics.numberOfFeaturesSelected||0):-1})()`);
const nvis = () => ev(`(()=>{const T=window.__osaka24.tsets;let w=0,f=0;for(const c in T){const n=T[c].statistics.numberOfFeaturesSelected||0;if(n>0)w++;f+=n;}return {wards:w,features:f}})()`);
const netClasses = () => ev(`(()=>{const o={};for(const e of performance.getEntriesByType('resource')){let c;try{const u=new URL(e.name);c=u.origin===location.origin?('same:'+u.pathname.split('/').slice(1,2).join('/').replace(/[0-9]{3,}/g,'N')):('ext:'+u.hostname)}catch(_){c='other'}o[c]=(o[c]||0)+1}return o})()`);
const oldReq = () => ev(`performance.getEntriesByType('resource').filter(e=>/ext-3dtiles|map-data\\/osaka-city\\/buildings|_lod0|wardgroups/.test(e.name)).length`);
try {
  const t0 = Date.now(); await page.send('Page.navigate', { url });
  for (let i = 0; i < 90 && !(await ev('!!window.__osaka24').catch(() => false)); i++) await sleep(1000);
  R.steps.apiReadyMs = Date.now() - t0; R.steps.mode = await ev('window.__lcOsaka24Mode||null').catch(() => null);
  const bootWait = Number(opt('boot-wait', 150)); let tl = [];
  for (let s = 0; s < bootWait; s += 5) { await sleep(5000); const v = await nvis(); tl.push([Date.now() - t0, v.wards, v.features]); if (v.wards >= 24) break; }
  R.steps.bootTimeline = tl; R.steps.bootVisibleWards = tl[tl.length - 1][1]; R.steps.boot24Ms = tl[tl.length - 1][1] >= 24 ? tl[tl.length - 1][0] : null;
  R.steps.oldBuildingRequestsAtBoot = await oldReq();
  R.steps.sameOriginDataPaths = await ev(`[...new Set(performance.getEntriesByType('resource').map(e=>{try{const u=new URL(e.name);return u.origin===location.origin&&!/\\.js$/.test(u.pathname)?u.pathname.replace(/[0-9]{5,}/g,'N'):null}catch(_){return null}}).filter(Boolean))]`);
  R.steps.heapMBAtBoot = await ev('Math.round((performance.memory&&performance.memory.usedJSHeapSize||0)/1048576)');
  R.steps.oldTilesetsInScene = await ev(`(window.viewer||window.__osaka24.viewer).scene.primitives._primitives.filter(p=>p.tilesLoaded!==undefined&&!p._lcOsaka24).length`);
  const only = opt('only', ''); const codes = (await ev('Object.keys(window.__osaka24.tsets)')).filter((c) => !only || only.split(',').includes(c));
  const wait = Number(opt('ward-wait', 25));
  for (const c of codes) {
    const w = { code: c, zoomSelected: 0, hitFound: false, clickOk: false };
    await ev(`(()=>{const o=window.__osaka24,t=o.tsets['${c}'],C=o.viewer.camera;C.lookAt(t.boundingSphere.center,new Cesium.HeadingPitchRange(0,Cesium.Math.toRadians(-45),2500));C.lookAtTransform(Cesium.Matrix4.IDENTITY);o.viewer.scene.requestRender();})()`);
    for (let s = 0; s < wait; s++) { await sleep(1000); w.zoomSelected = await nsel(c); if (w.zoomSelected > 0) break; }
    w.state = await ev(`(()=>{const s=window.__osaka24.state['${c}'];return s?{status:s.status,failed:s.failed,everVisible:s.everVisible,err:s.err||null}:null})()`);
    if (w.zoomSelected > 0) {
      await sleep(1500);
      const hit = await ev(`(()=>{const s=window.__osaka24.viewer.scene,W=s.canvas.clientWidth,H=s.canvas.clientHeight;for(let y=H*0.3;y<H*0.9;y+=20)for(let x=W*0.25;x<W*0.85;x+=20){const rc=s.canvas.getBoundingClientRect();const el=document.elementFromPoint(x+rc.left,y+rc.top);if(!el||el!==s.canvas)continue;const p=s.pick(new Cesium.Cartesian2(x,y));if(p&&p.tileset&&p.tileset._lcOsaka24&&p.tileset===window.__osaka24.tsets['${c}'])return {x:x+rc.left,y:y+rc.top};}return null})()`);
      w.hitFound = !!hit;
      if (hit) { for (const ty of ['mouseMoved', 'mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type: ty, x: hit.x, y: hit.y, button: ty === 'mouseMoved' ? 'none' : 'left', clickCount: ty === 'mouseMoved' ? 0 : 1 }); for (let k = 0; k < 20 && !w.clickOk; k++) { await sleep(500); w.clickOk = await ev('!!(window.__lastOsaka24Pick&&window.__lastOsaka24Pick.id)'); } await ev('window.__lastOsaka24Pick=null'); }
    }
    R.wards.push(w);
  }
  R.steps.zoomSelected24 = R.wards.filter((w) => w.zoomSelected > 0).length; R.steps.clickOk24 = R.wards.filter((w) => w.clickOk).length;
  R.steps.hirano = R.wards.find((w) => w.code === '27126') ?? null; R.steps.chuo = R.wards.find((w) => w.code === '27128') ?? null;
  // 全域復帰
  await ev('window.__osaka24.homeOblique()'); const tb = Date.now(); let bl = [];
  for (let s = 0; s < Number(opt('back-wait', 120)); s += 5) { await sleep(5000); const v = await nvis(); bl.push([Date.now() - tb, v.wards, v.features]); if (v.wards >= 24) break; }
  R.steps.backTimeline = bl; R.steps.backVisibleWards = bl[bl.length - 1][1]; R.steps.back24Ms = bl[bl.length - 1][1] >= 24 ? bl[bl.length - 1][0] : null;
  R.steps.oldBuildingRequestsEnd = await oldReq(); R.steps.netClasses = await netClasses();
  R.steps.heapMBEnd = await ev('Math.round((performance.memory&&performance.memory.usedJSHeapSize||0)/1048576)');
  R.steps.lastError = await ev('window.__lcOsaka24Mode&&window.__lcOsaka24Mode.error||null');
  R.pass = { boot24: R.steps.bootVisibleWards >= 24, zoom24: R.steps.zoomSelected24 === 24, click24: R.steps.clickOk24 === 24, back24: R.steps.backVisibleWards >= 24, oldRequests0: R.steps.oldBuildingRequestsEnd === 0, js0: R.jsErrors === 0 };
  R.ok = Object.values(R.pass).every(Boolean);
} catch (e) { R.fatal = String(e && e.message || e); R.ok = false; }
fs.writeFileSync(out, JSON.stringify(R, null, 1)); console.log(JSON.stringify({ ok: R.ok, pass: R.pass, steps: { ...R.steps, bootTimeline: undefined, backTimeline: undefined }, js: R.jsErrors, fatal: R.fatal }));
try { await b.close?.(); } catch {} srv.close(); process.exit(0);
