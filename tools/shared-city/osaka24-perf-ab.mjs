#!/usr/bin/env node
// 第40段階: ?osaka24=1&fast=1 の「fast 単独」vs「fast + 補完overlay(合成N棟)」の描画性能A/B。
// 同一ブラウザ/カメラ経路/viewport。各 run = 新規ブラウザ(cold) → 同一ブラウザで再読込(warm)。合成データ(架空座標)のみ、集計のみ保存。
//   node tools/shared-city/osaka24-perf-ab.mjs --cesium <Build/Cesium> --bin temp/syn.bin --out <新規json> --mode fast|overlay [--runs 3] [--n 20000] [--sample-ms 6000] [--batch 400(参考)]
// frame: rAF間隔 p50/p95 と 実測FPS = frames(scene.frameState.frameNumber差)/elapsed。p95からFPSは換算しない。実GPUではなくSwiftShaderの値。
import fs from 'node:fs'; import http from 'node:http'; import path from 'node:path'; import os from 'node:os'; import { fileURLToPath } from 'node:url';
import { launchBrowser } from '../lib/cdp-browser.js';
const a = process.argv.slice(2); const opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const pub = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public');
const out = opt('out'), CES = opt('cesium'), BIN = opt('bin'), MODE = opt('mode', 'overlay'), RUNS = Number(opt('runs', 3)), N = Number(opt('n', 20000)), SAMPLE = Number(opt('sample-ms', 6000));
const QS = opt('qs', ''); const SHOTS = opt('shots-dir'); const PHASES = new Set(opt('phases', 'overview,near').split(','));   // 第41段階: mid/back を足すと 中景(壁つきLOD帯)・遠景復帰(解放)も測る
import { execSync } from 'node:child_process';
const rssNow = () => { try { return execSync("ps -eo rss=,args= | grep -i chrom | grep -v grep | awk '{s+=$1} END{print s+0}'", { encoding: 'utf8' }).trim() * 1 / 1024; } catch { return null; } };   // 全chromiumプロセスRSS合計[MB]   // 追加クエリ(例 &ovbatch=...)
if (!out || fs.existsSync(out) || !CES || !BIN) { console.error('need new --out, --cesium, --bin'); process.exit(2); }
const PROJ = { clat: 34.604208, clon: 135.525020, mpd: 111320 };
function makeDoc(n) {
  const tiles = {}, TS = 200, cols = Math.ceil(Math.sqrt(n)); const list = [];
  for (let i = 0; i < n; i++) {
    const gx = (i % cols) * 14 - (cols * 14) / 2, gz = Math.floor(i / cols) * 14 - 9000;
    const fp = [[gx, gz], [gx + 9, gz], [gx + 9, gz + 9], [gx, gz + 9]], c = i % 4; const b = { id: 'syn_' + i, sourceId: 'S' + i, z0: 0 };
    if (c === 0) Object.assign(b, { h: 9.5, heightEstimated: false, heightSource: 'synthetic-measured' }); else if (c === 1) Object.assign(b, { h: 7, heightEstimated: true, heightSource: 'synthetic-estimate' }); else if (c === 2) Object.assign(b, { h: 5, heightSource: 'synthetic-unverified' });
    b.polys = [[fp]]; const tx = Math.floor(gx / TS), tz = Math.floor(gz / TS), key = `tile_${tx}_${tz}.json`;
    (tiles[key] ||= { tx, tz, tileSize: TS, layer: 'supplement', count: 0, buildings: [] }).buildings.push(b); tiles[key].count++;
  }
  for (const [f, t] of Object.entries(tiles)) list.push({ tx: t.tx, tz: t.tz, file: f, count: t.count });
  return { schema: 'livecity-supplement-export-v1', publishable: false, manifest: { schema: 'livecity-supplement-layer-v1', coordinateConvention: 'znorth-neg-v1', tileSize: TS, layer: 'supplement', counts: { buildings: n, tiles: list.length }, tiles: list, publishable: false }, tiles };
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'o24perf-')); const okFile = path.join(tmp, 'ok.json'); if (MODE === 'overlay') fs.writeFileSync(okFile, JSON.stringify(makeDoc(N)));
const SINGLE = 'livecity-osaka24-single.html'; const net = { reqs: 0, bytes: 0, local: 0, bin: 0 };
const mime = { '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm' };
const srv = http.createServer((q, r) => { const p = decodeURIComponent(new URL(q.url, 'http://x').pathname);
  if (p === '/' + SINGLE) { const h = fs.readFileSync(path.join(pub, SINGLE), 'utf8').split('https://cdn.jsdelivr.net/npm/cesium@1.121.1/Build/Cesium/').join('/cesium/'); r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return r.end(h); }
  if (p === '/osaka24.bin') { net.bin++; r.writeHead(200, { 'content-type': 'application/octet-stream' }); return fs.createReadStream(BIN).pipe(r); }
  if (p.startsWith('/cesium/')) { const f = path.join(CES, p.slice(8)); if (!f.startsWith(path.resolve(CES)) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': mime[path.extname(f)] || 'application/octet-stream', 'cache-control': 'max-age=3600' }); return fs.createReadStream(f).pipe(r); }
  r.writeHead(404); r.end(); });
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${srv.address().port}/${SINGLE}?osaka24=1&fast=1${QS}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const INIT = `(()=>{const G=window.__gpuBuf={live:0,peak:0,total:0,n:0};const sz=new WeakMap(),bound={};
 for(const C of [window.WebGL2RenderingContext,window.WebGLRenderingContext]){if(!C)continue;const P=C.prototype;const bb=P.bindBuffer,bd=P.bufferData,db=P.deleteBuffer;
  P.bindBuffer=function(t,b){bound[t]=b;return bb.call(this,t,b)};
  P.bufferData=function(t,d,u){const b=bound[t];const n=(typeof d==='number')?d:(d&&d.byteLength)||0;if(b){G.live-=(sz.get(b)||0);sz.set(b,n);G.live+=n;G.total+=n;G.n++;if(G.live>G.peak)G.peak=G.live}return bd.apply(this,arguments)};
  P.deleteBuffer=function(b){if(b&&sz.has(b)){G.live-=sz.get(b);sz.delete(b)}return db.call(this,b)}}
 window.__heapPeak=0;setInterval(()=>{const m=performance.memory&&performance.memory.usedJSHeapSize;if(m>window.__heapPeak)window.__heapPeak=m},40)})()`;
const HOOK = `window.__perf=(function(){const P={ds:[],lt:[],cmd:[],f0:0,t0:0,on:false};
 try{new PerformanceObserver(l=>{if(P.on)for(const e of l.getEntries())P.lt.push(e.duration)}).observe({entryTypes:['longtask']})}catch(e){}
 const v=window.__osaka24.viewer,s=v.scene;let last=0;const tick=t=>{if(P.on){P.ds.push(t-last)}last=t;requestAnimationFrame(tick)};requestAnimationFrame(tick);
 s.postRender.addEventListener(()=>{if(P.on)P.cmd.push(s.frameState.commandList.length)});
 return {start(){P.ds=[];P.lt=[];P.cmd=[];P.f0=s.frameState.frameNumber;P.t0=performance.now();P.on=true},
  stop(){P.on=false;const el=performance.now()-P.t0,fr=s.frameState.frameNumber-P.f0;const q=(a,p)=>{if(!a.length)return null;const b=a.slice().sort((x,y)=>x-y);return b[Math.min(b.length-1,Math.floor(p*b.length))]};
   const cm=P.cmd.slice().sort((x,y)=>x-y);return {elapsedMs:Math.round(el),frames:fr,fps:+(fr/(el/1000)).toFixed(2),rafN:P.ds.length,p50:q(P.ds,.5)&&+q(P.ds,.5).toFixed(1),p95:q(P.ds,.95)&&+q(P.ds,.95).toFixed(1),max:P.ds.length?+Math.max(...P.ds).toFixed(1):null,longTasks:P.lt.length,longTaskMs:Math.round(P.lt.reduce((x,y)=>x+y,0)),cmdMedian:cm.length?cm[cm.length>>1]:null,cmdMax:cm.length?cm[cm.length-1]:null}}}})()`;
const POSE = { mid: `(()=>{const v=window.__osaka24.viewer;v.camera.setView({destination:Cesium.Cartesian3.fromDegrees(${PROJ.clon},${PROJ.clat + 9000 / PROJ.mpd},9000),orientation:{heading:0,pitch:Cesium.Math.toRadians(-60),roll:0}})})()`, near: `(()=>{const v=window.__osaka24.viewer;v.camera.setView({destination:Cesium.Cartesian3.fromDegrees(${PROJ.clon},${PROJ.clat + 7600 / PROJ.mpd},700),orientation:{heading:0,pitch:Cesium.Math.toRadians(-60),roll:0}})})()` };
async function oneLoad(b, page, label, first) {
  const ev = (js) => page.evaluate(js); const R = { label, steps: {} }; const n0 = { ...net };
  if (first) { await page.send('Page.enable').catch(() => {}); await page.send('Page.addScriptToEvaluateOnNewDocument', { source: INIT }); }
  let rssPeak = 0; const rssT = setInterval(() => { const v = rssNow(); if (v > rssPeak) rssPeak = v; }, 700);
  const t0 = Date.now(); await page.send('Page.navigate', { url });
  let up = false; for (let i = 0; i < 400 && !up; i++) { await sleep(500); up = await ev(`!!window.__osaka24LocalOverlay && !!window.__osaka24`).catch(() => false); }
  R.steps.mountedMs = Date.now() - t0; if (!up) { R.fail = 'not mounted'; return R; }
  // fast 層(bin→Primitive)の構築完了を待ってから測る(構築中の long task を「描画コスト」と混同しない)。構築中の値は fastBuild に別記。
  let fs2 = null; for (let i = 0; i < 600; i++) { fs2 = await ev(`window.__osaka24fast?JSON.parse(JSON.stringify(window.__osaka24fast.state)):null`).catch(() => null); if (fs2 && (fs2.state === 'ready' || fs2.state === 'error')) break; await sleep(500); }
  R.steps.fastBuild = fs2 && { state: fs2.state, count: fs2.count, prims: fs2.prims, roofPrims: fs2.roofPrims || 0, buildMs: fs2.buildMs, readyMs: fs2.readyMs, fetchMs: fs2.fetchMs };
  R.steps.buildPeak = { heapPeakMB: await ev('Math.round(window.__heapPeak/1048576)').catch(() => null), gpuBufLiveMB: await ev('+(window.__gpuBuf.live/1048576).toFixed(1)').catch(() => null), gpuBufPeakMB: await ev('+(window.__gpuBuf.peak/1048576).toFixed(1)').catch(() => null), gpuBufTotalMB: await ev('+(window.__gpuBuf.total/1048576).toFixed(1)').catch(() => null), rssPeakMB: Math.round(rssPeak) };
  clearInterval(rssT);
  await ev(HOOK); await sleep(3000);
  const shot = async (name) => { if (!SHOTS) return; const r = await page.send('Page.captureScreenshot', { format: 'png' }); fs.mkdirSync(SHOTS, { recursive: true }); fs.writeFileSync(path.join(SHOTS, `${name}.png`), Buffer.from(r.data, 'base64')); };
  const snap = async (name, ms) => { await ev('window.__perf.start()'); await sleep(ms); R.steps[name] = await ev('window.__perf.stop()'); R.steps[name].prims = await ev(`window.__osaka24.viewer.scene.primitives.length`); R.steps[name].heapMB = await ev(`performance.memory?Math.round(performance.memory.usedJSHeapSize/1048576):null`); };
  // 全域(初期)。fast単独の読込中/安定後は同じ窓で測る(全24区 tileset が徐々に来る)
  await ev('window.__osaka24.homeOblique()'); await sleep(1500);
  await snap('overview_pre', SAMPLE); await shot(`${label}-overview`);
  R.steps.afterOverview = { gpuBufLiveMB: await ev('+(window.__gpuBuf.live/1048576).toFixed(1)'), heapMB: await ev('Math.round(performance.memory.usedJSHeapSize/1048576)') };
  if (MODE === 'overlay') {
    const doc = await page.send('DOM.getDocument'); const nd = await page.send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '#o24lfile' });
    await ev('window.__perf.start()'); const tl = Date.now(); await page.send('DOM.setFileInputFiles', { files: [okFile], nodeId: nd.nodeId });
    let st = null; for (let i = 0; i < 900; i++) { await sleep(200); st = await ev(`JSON.parse(JSON.stringify(window.__osaka24LocalOverlay.state))`); if (st.state === 'ready') break; }
    R.steps.generation = await ev('window.__perf.stop()'); R.steps.generation.toReadyMs = Date.now() - tl; R.steps.generation.state = { state: st.state, loaded: st.loaded, batches: st.batches, loadMs: st.loadMs, readyMs: st.readyMs };
    R.steps.generation.prims = await ev(`window.__osaka24.viewer.scene.primitives.length`);
    await sleep(1500); await snap('overview_post', SAMPLE);
  }
  if (PHASES.has('mid')) {   // 中景(壁つきLOD帯 5.5〜12km): 壁の生成(lazy時)が終わるまでの時間と描画
    await ev(POSE.mid); const tm = Date.now(); let w = null; for (let i = 0; i < 300; i++) { await sleep(200); w = await ev(`JSON.parse(JSON.stringify({b:window.__osaka24fast.state.wallsBuilt||0,p:window.__osaka24fast.prims.length,far:window.__osaka24fast.state.farLod}))`); if (i > 5 && w.b === R._lw) break; R._lw = w.b; }
    R.steps.midSettleMs = Date.now() - tm - 1000; R.steps.midWalls = w; await sleep(1500); await snap('mid', SAMPLE); await shot(`${label}-mid`);
    R.steps.afterMid = { gpuBufLiveMB: await ev('+(window.__gpuBuf.live/1048576).toFixed(1)'), heapMB: await ev('Math.round(performance.memory.usedJSHeapSize/1048576)') }; delete R._lw;
    if (PHASES.has('back')) { await ev('window.__osaka24.homeOblique()'); await sleep((Number(opt('release-wait', 20))) * 1000); R.steps.afterBack = { gpuBufLiveMB: await ev('+(window.__gpuBuf.live/1048576).toFixed(1)'), heapMB: await ev('Math.round(performance.memory.usedJSHeapSize/1048576)'), state: await ev('JSON.parse(JSON.stringify(window.__osaka24fast.state))') }; await snap('overview_back', SAMPLE); await shot(`${label}-overview-back`); }
  }
  if (!PHASES.has('near')) { R.steps.net = { reqs: net.reqs - n0.reqs, bytes: net.bytes - n0.bytes }; return R; }
  await ev(POSE.near); await sleep(3500); await snap('near_stable', SAMPLE);
  // クリック誤選択: 近景で、overlay 各標本の屋根点(投影)→ scene.pick → 期待IDと一致するか
  if (MODE === 'overlay') R.steps.click = await ev(`(()=>{const o=window.__osaka24LocalOverlay,v=window.__osaka24.viewer,s=v.scene,P=${JSON.stringify(PROJ)},cos=Math.cos(P.clat*Math.PI/180);const recs=o.records();let tested=0,match=0,otherLayer=0,none=0,wrongId=0;const byCls={},front={};let occludedButUnderneath=0;const W=s.canvas.clientWidth,H=s.canvas.clientHeight;
    for(let i=0;i<recs.length&&tested<120;i+=Math.max(1,Math.floor(recs.length/4000))){const r=recs[i],p=r.polys[0][0];const cx=(p[0][0]+p[2][0])/2,cz=(p[0][1]+p[2][1])/2;const lon=P.clon+cx/(cos*P.mpd),lat=P.clat-cz/P.mpd;const hh=r.cls==='unknown'?r.z0+2.2:r.z0+r.h;
      const w=Cesium.SceneTransforms.worldToWindowCoordinates(s,Cesium.Cartesian3.fromDegrees(lon,lat,hh));if(!w||w.x<5||w.y<5||w.x>W-5||w.y>H-5)continue;tested++;const bc=byCls[r.cls]||(byCls[r.cls]={t:0,ok:0});bc.t++;const f=s.pick(new Cesium.Cartesian2(w.x,w.y));
      if(!f||!f.id){none++;const k=!f?'nothing':(f.primitive&&f.primitive.constructor&&f.primitive.constructor.name)||(f.constructor&&f.constructor.name)||'?';front[k]=(front[k]||0)+1;try{const d=s.drillPick(new Cesium.Cartesian2(w.x,w.y),8);if(d.some(x=>x&&x.id&&x.id.layer==='supplement-local'&&x.primitive&&x.primitive._lcIdx&&recs[x.primitive._lcIdx[x.id.idx]]&&recs[x.primitive._lcIdx[x.id.idx]].id===r.id))occludedButUnderneath++}catch(e){}continue}if(f.id.layer!=='supplement-local'){otherLayer++;continue}const idx=f.primitive&&f.primitive._lcIdx?f.primitive._lcIdx[f.id.idx]:null;const rr=idx!=null?recs[idx]:null;if(rr&&rr.id===r.id){match++;bc.ok++}else wrongId++}
    return {tested,match,wrongId,otherLayerFront:otherLayer,none,byCls,frontOfNone:front,noneButOverlayUnderneath:occludedButUnderneath}})()`);
  R.steps.net = { reqs: net.reqs - n0.reqs, bytes: net.bytes - n0.bytes };
  return R;
}
const R = { when: new Date().toISOString(), gpuClass: 'headless-swiftshader(実GPU未検証)', synthetic: true, mode: MODE, n: MODE === 'overlay' ? N : 0, sampleMs: SAMPLE, qs: QS, runs: [] };
for (let k = 1; k <= RUNS; k++) {
  const b = await launchBrowser({ width: 1280, height: 800, extraArgs: ['--enable-unsafe-swiftshader', '--enable-precise-memory-info'] }); const page = b.page; let js = 0;
  page.on('Runtime.exceptionThrown', () => { js++; });
  try { await page.send('Network.enable'); } catch {}
  page.on('Network.requestWillBeSent', () => { net.reqs++; }); page.on('Network.loadingFinished', (e) => { net.bytes += e.encodedDataLength || 0; });
  const run = { run: k };
  try { run.cold = await oneLoad(b, page, 'cold', true); run.warm = await oneLoad(b, page, 'warm', false); } catch (e) { run.fatal = String(e && e.message || e); }
  run.jsErrors = js; R.runs.push(run); fs.writeFileSync(out + '.partial', JSON.stringify(R)); try { await b.close?.(); } catch {}
  console.log('run', k, run.fatal || 'ok', 'js', js);
}
fs.writeFileSync(out, JSON.stringify(R, null, 1)); fs.rmSync(out + '.partial', { force: true });
srv.close(); fs.rmSync(tmp, { recursive: true, force: true }); process.exit(0);
