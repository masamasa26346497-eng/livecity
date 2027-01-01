#!/usr/bin/env node
// 第42段階: ?osaka24=1&fast=1&atlas=1 (Canvas atlas 遠景) の実ブラウザ計測。合成bin(架空座標)のみ・集計のみ保存。headless SwiftShader(実GPU未検証)。
//   node tools/shared-city/osaka24-atlas-check.mjs --cesium <Build/Cesium> --bin /tmp/syn600k.bin --out <新規json> [--qs '&atlas=1'] [--drag-ms 6000]
import fs from 'node:fs'; import http from 'node:http'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { launchBrowser } from '../lib/cdp-browser.js';
const a = process.argv.slice(2); const opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const pub = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public');
const out = opt('out'), CES = opt('cesium'), BIN = opt('bin'), QS = opt('qs', '&atlas=1'), DRAG = Number(opt('drag-ms', 6000));
if (!out || fs.existsSync(out) || !CES || !BIN) { console.error('need new --out, --cesium, --bin'); process.exit(2); }
const SINGLE = 'livecity-osaka24-single.html'; const reqs = { plateau: 0 };
const mime = { '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm' };
const srv = http.createServer((q, r) => { const p = decodeURIComponent(new URL(q.url, 'http://x').pathname);
  if (p === '/' + SINGLE) { const h = fs.readFileSync(path.join(pub, SINGLE), 'utf8').split('https://cdn.jsdelivr.net/npm/cesium@1.121.1/Build/Cesium/').join('/cesium/'); r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return r.end(h); }
  if (p === '/osaka24.bin') { r.writeHead(200, { 'content-type': 'application/octet-stream' }); return fs.createReadStream(BIN).pipe(r); }
  if (p.startsWith('/cesium/')) { const f = path.join(CES, p.slice(8)); if (!f.startsWith(path.resolve(CES)) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': mime[path.extname(f)] || 'application/octet-stream' }); return fs.createReadStream(f).pipe(r); }
  r.writeHead(404); r.end(); });
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${srv.address().port}/${SINGLE}?osaka24=1&fast=1${QS}`; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const R = { when: new Date().toISOString(), gpuClass: 'headless-swiftshader(実GPU未検証)', synthetic: true, qs: QS, jsErrors: 0, errTexts: [], steps: {} };
const b = await launchBrowser({ width: 1280, height: 800, extraArgs: ['--enable-unsafe-swiftshader'] }); const page = b.page;
page.on('Runtime.exceptionThrown', (e) => { R.jsErrors++; if (R.errTexts.length < 5) R.errTexts.push(JSON.stringify(e).slice(0, 300)); });
page.on('Network.requestWillBeSent', (e) => { if (/plateau\.reearth\.io/.test((e.request && e.request.url) || '')) reqs.plateau++; });
try { await page.send('Network.enable'); } catch {}
const ev = (js) => page.evaluate(js);
const HOOK = `window.__perf=(function(){const P={ds:[],lt:[],on:false,f0:0,t0:0};try{new PerformanceObserver(l=>{if(P.on)for(const e of l.getEntries())P.lt.push(e.duration)}).observe({entryTypes:['longtask']})}catch(e){}
 const s=window.__osaka24.viewer.scene;let last=0;const tick=t=>{if(P.on)P.ds.push(t-last);last=t;requestAnimationFrame(tick)};requestAnimationFrame(tick);
 return {start(){P.ds=[];P.lt=[];P.f0=s.frameState.frameNumber;P.t0=performance.now();P.on=true},stop(){P.on=false;const el=performance.now()-P.t0,fr=s.frameState.frameNumber-P.f0;const q=(p)=>{if(!P.ds.length)return null;const b=P.ds.slice().sort((x,y)=>x-y);return +b[Math.min(b.length-1,Math.floor(p*b.length))].toFixed(1)};
  return {elapsedMs:Math.round(el),frames:fr,fps:+(fr/(el/1000)).toFixed(2),p50:q(.5),p95:q(.95),longTasks:P.lt.length,longTaskMs:Math.round(P.lt.reduce((x,y)=>x+y,0))}}}})()`;
const snap = async (name, ms) => { await ev('window.__perf.start()'); await sleep(ms); R.steps[name] = await ev('window.__perf.stop()'); };
const mouse = (type, x, y, extra = {}) => page.send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', buttons: type === 'mouseReleased' || type === 'mouseMoved' ? 0 : 1, clickCount: 1, ...extra });
try {
  const t0 = Date.now(); await page.send('Page.navigate', { url });
  let fs2 = null; for (let i = 0; i < 900; i++) { await sleep(400); fs2 = await ev(`window.__osaka24fast?JSON.parse(JSON.stringify(window.__osaka24fast.state)):null`).catch(() => null); if (fs2 && (fs2.state === 'ready' || fs2.state === 'error')) break; }
  R.steps.readyWallMs = Date.now() - t0; R.steps.fast = fs2;
  // atlas 追加後、最初に画面へ反映(globe.tilesLoaded かつフレーム進行)されるまで
  { const tg = Date.now(); let done = false; for (let i = 0; i < 300 && !done; i++) { done = await ev(`(()=>{const s=window.__osaka24.viewer.scene;s.requestRender();return s.globe.tilesLoaded})()`).catch(() => false); if (!done) await sleep(500); } R.steps.globeTilesLoadedAfterReadyMs = done ? Date.now() - tg : null; }
  await ev(HOOK); await sleep(2500);
  await ev('window.__osaka24.homeOblique()'); await sleep(2000);
  R.steps.plateauReqsOverview = reqs.plateau;
  R.steps.layers = await ev(`(()=>{const s=window.__osaka24.viewer.scene;return {imagery:s.imageryLayers.length,prims:s.primitives.length,fastPrims:window.__osaka24fast.prims.length}})()`);
  await snap('overview_static', 4000);
  // 全域ドラッグ(実マウス): 中央から往復。操作中のフレームを計測
  await ev('window.__perf.start()'); const td = Date.now(); let k = 0;
  await mouse('mouseMoved', 640, 400); await mouse('mousePressed', 640, 400);
  while (Date.now() - td < DRAG) { const ph = k++ * 0.35; await mouse('mouseMoved', 640 + Math.round(180 * Math.sin(ph)), 400 + Math.round(120 * Math.cos(ph))); await sleep(40); }
  await mouse('mouseReleased', 640, 400); R.steps.drag = await ev('window.__perf.stop()'); R.steps.drag.moves = k;
  await ev('window.__osaka24.homeOblique()'); await sleep(1500);
  // ホイールズーム(全域内)
  await ev('window.__perf.start()'); for (let i = 0; i < 6; i++) { await page.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 640, y: 400, deltaX: 0, deltaY: -240 }); await sleep(300); } await sleep(1000); R.steps.wheel = await ev('window.__perf.stop()');
  await ev('window.__osaka24.homeOblique()'); await sleep(2000);
  // 簡略クリック(属性)
  const pt = await ev(`(()=>{const v=window.__osaka24.viewer,s=v.scene,W=s.canvas.clientWidth,H=s.canvas.clientHeight,f=window.__osaka24fast;for(let y=H*.3;y<H*.9;y+=10)for(let x=W*.2;x<W*.85;x+=10){if(f.pickBuilding(new Cesium.Cartesian2(x,y)))return {x,y}}return null})()`);
  if (pt) { await ev(`window.__ck=0;window.__osaka24.viewer.scene.canvas.addEventListener('click',()=>{window.__ck++},true)`); await sleep(300); await mouse('mouseMoved', pt.x, pt.y); await sleep(100); await mouse('mousePressed', pt.x, pt.y); await sleep(60); await mouse('mouseReleased', pt.x, pt.y); await sleep(800); R.steps.clickEvents = await ev('window.__ck'); R.steps.clickDbg = await ev(`(()=>{const c=window.__osaka24.viewer.scene.canvas,r=c.getBoundingClientRect();return {rect:[r.left,r.top,r.width,r.height],client:[c.clientWidth,c.clientHeight],again:!!window.__osaka24fast.pickBuilding(new Cesium.Cartesian2(${pt.x},${pt.y})),last:!!window.__lastFastPick,infoDisplay:(document.getElementById('o24fastinfo')||{style:{}}).style.display}})()`); R.steps.click = { found: true, ok: await ev('!!(window.__lastFastPick&&window.__lastFastPick.height>0)'), topEl: await ev(`(()=>{const e=document.elementFromPoint(${pt.x},${pt.y});return e?e.tagName+'#'+e.id+'.'+String(e.className).slice(0,30):null})()`) }; } else R.steps.click = { found: false };
  // 拡大→詳細→読込中の遠景保持→戻り
  await ev(`window.__osaka24.viewer.camera.setView({destination:Cesium.Cartesian3.fromDegrees(135.5,34.69,2500),orientation:{heading:0,pitch:Cesium.Math.toRadians(-50),roll:0}})`);
  const seq = []; for (let i = 0; i < 6; i++) { await sleep(1000); seq.push(await ev(`(()=>{const f=window.__osaka24fast,L=f&&window.__osaka24fast;const al=window.__osaka24.viewer.scene.imageryLayers;let at=null;for(let i=0;i<al.length;i++)if(al.get(i)._lcOsaka24&&al.get(i)._lcHold!==undefined)at=al.get(i);return {mode:f.state.mode,atlasShow:at?at.show:null,detailWards:Object.keys(window.__osaka24.tsets).length}})()`)); }
  R.steps.detailSeq = seq; R.steps.plateauReqsAfterZoom = reqs.plateau;
  await ev('window.__osaka24.homeOblique()'); await sleep(3000);
  R.steps.back = await ev(`(()=>{const f=window.__osaka24fast;const al=window.__osaka24.viewer.scene.imageryLayers;let at=null;for(let i=0;i<al.length;i++)if(al.get(i)._lcHold!==undefined)at=al.get(i);return {mode:f.state.mode,switches:f.state.switches,atlasShow:at?at.show:null,atlasAlpha:at?at.alpha:null}})()`);
  R.steps.shot = opt('shot') ? (fs.writeFileSync(opt('shot'), Buffer.from((await page.send('Page.captureScreenshot', { format: 'png' })).data, 'base64')), 'saved(合成データ・非公開・git外)') : null;
} catch (e) { R.fatal = String(e && e.message || e); }
fs.writeFileSync(out, JSON.stringify(R, null, 1)); console.log(JSON.stringify({ fatal: R.fatal, ready: R.steps.fast && R.steps.fast.state, readyMs: R.steps.fast && R.steps.fast.readyMs, atlas: R.steps.fast && R.steps.fast.atlas, overview: R.steps.overview_static, drag: R.steps.drag, wheel: R.steps.wheel, click: R.steps.click, back: R.steps.back, js: R.jsErrors }));
try { await b.close?.(); } catch {} srv.close(); process.exit(0);
