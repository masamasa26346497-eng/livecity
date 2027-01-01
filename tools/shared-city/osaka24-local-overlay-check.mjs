#!/usr/bin/env node
// ?osaka24=1[&fast=1] の「補完候補を開く」(osaka24-local-overlay.js)の実ブラウザ検証。合成JSON(架空座標・実データなし)を temp に生成して使う。
// 集計のみ保存(座標・ID・画像なし)。Cesium 1.121.1 はローカルコピーに差替え。外部送信なし(loopback)。
//   node tools/shared-city/osaka24-local-overlay-check.mjs --cesium /tmp/cesium-x/package/Build/Cesium --out <新規json> [--n 20000] [--fast 1] [--bin temp/syn.bin]
import fs from 'node:fs'; import http from 'node:http'; import path from 'node:path'; import os from 'node:os'; import { fileURLToPath } from 'node:url';
import { launchBrowser } from '../lib/cdp-browser.js';
const a = process.argv.slice(2); const opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const pub = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public');
const DOC = opt('doc'); const out = opt('out'), CES = opt('cesium'), N = DOC ? JSON.parse(fs.readFileSync(DOC, 'utf8')).manifest.counts.buildings : Number(opt('n', 20000)), FAST = opt('fast', '1') === '1', BIN = opt('bin');
if (!out || fs.existsSync(out) || !CES) { console.error('need new --out and --cesium'); process.exit(2); }
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'o24lo-'));
const PROJ = { clat: 34.604208, clon: 135.525020, mpd: 111320 };
// ---- 合成JSON(架空): 格子状の矩形。区分は 4 種を循環、1 割に内周(穴)。z は北=負。
function makeDoc(n, { bad = null } = {}) {
  const tiles = {}, TS = 200, cols = Math.ceil(Math.sqrt(n)); let k = 0; const list = [];
  for (let i = 0; i < n; i++) {
    const gx = (i % cols) * 14 - (cols * 14) / 2, gz = Math.floor(i / cols) * 14 - 9000;   // 中心(0,0)付近から北へ
    const fp = [[gx, gz], [gx + 9, gz], [gx + 9, gz + 9], [gx, gz + 9]], c = i % 4;
    const b = { id: 'syn_' + i, sourceId: 'S' + i, z0: 0 };
    if (c === 0) Object.assign(b, { h: 9.5, heightEstimated: false, heightSource: 'synthetic-measured' });
    else if (c === 1) Object.assign(b, { h: 7, heightEstimated: true, heightSource: 'synthetic-estimate' });
    else if (c === 2) Object.assign(b, { h: 5, heightSource: 'synthetic-unverified' });
    b.polys = i % 10 === 5 ? [[fp, [[gx + 3, gz + 3], [gx + 6, gz + 3], [gx + 6, gz + 6], [gx + 3, gz + 6]]]] : [[fp]];
    const tx = Math.floor(gx / TS), tz = Math.floor(gz / TS), key = `tile_${tx}_${tz}.json`;
    (tiles[key] ||= { tx, tz, tileSize: TS, layer: 'supplement', count: 0, buildings: [] }).buildings.push(b); tiles[key].count++;
  }
  for (const [f, t] of Object.entries(tiles)) list.push({ tx: t.tx, tz: t.tz, file: f, count: t.count });
  const manifest = { schema: 'livecity-supplement-layer-v1', coordinateConvention: 'znorth-neg-v1', tileSize: TS, layer: 'supplement', counts: { buildings: n, tiles: list.length }, tiles: list, publishable: false };
  const d = { schema: 'livecity-supplement-export-v1', publishable: false, manifest, tiles };
  if (bad) bad(d); return d;
}
const w = (name, d) => { const p = path.join(tmp, name); fs.writeFileSync(p, typeof d === 'string' ? d : JSON.stringify(d)); return p; };
const okFile = DOC ? path.resolve(DOC) : w('ok.json', makeDoc(N));
const badFiles = {
  notJson: w('bad1.json', '{not json'),
  wrongSchema: w('bad2.json', (() => { const d = makeDoc(50); d.schema = 'other'; return d; })()),
  publishable: w('bad3.json', (() => { const d = makeDoc(50); d.publishable = true; return d; })()),
  axis: w('bad4.json', (() => { const d = makeDoc(50); d.manifest.coordinateConvention = 'znorth-pos'; return d; })()),
  tooMany: w('bad5.json', (() => { const d = makeDoc(50); d.manifest.counts.buildings = 99999; return d; })()),
  countMismatch: w('bad6.json', (() => { const d = makeDoc(50); d.manifest.counts.buildings = 49; return d; })()),
  farCoord: w('bad7.json', (() => { const d = makeDoc(50); for (const t of Object.values(d.tiles)) for (const b of t.buildings) b.polys = [[[[1e7, 0], [1e7 + 5, 0], [1e7 + 5, 5]]]]; return d; })()),
};
const SINGLE = 'livecity-osaka24-single.html'; const reqs = { external: 0, other: 0, bin: 0 };
const mime = { '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm' };
const srv = http.createServer((q, r) => { const p = decodeURIComponent(new URL(q.url, 'http://x').pathname);
  if (p === '/' + SINGLE) { const h = fs.readFileSync(path.join(pub, SINGLE), 'utf8').split('https://cdn.jsdelivr.net/npm/cesium@1.121.1/Build/Cesium/').join('/cesium/'); r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return r.end(h); }
  if (p === '/osaka24.bin' && BIN && fs.existsSync(BIN)) { reqs.bin++; r.writeHead(200, { 'content-type': 'application/octet-stream' }); return fs.createReadStream(BIN).pipe(r); }
  if (p.startsWith('/cesium/')) { const f = path.join(CES, p.slice(8)); if (!f.startsWith(path.resolve(CES)) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': mime[path.extname(f)] || 'application/octet-stream' }); return fs.createReadStream(f).pipe(r); }
  reqs.other++; r.writeHead(404); r.end(); });
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${srv.address().port}/${SINGLE}?osaka24=1${FAST ? '&fast=1' : ''}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const R = { when: new Date().toISOString(), gpuClass: 'headless-swiftshader(実GPU未検証)', synthetic: true, doc: !!DOC, fast: FAST, n: N, jsErrors: 0, errTexts: [], steps: {} };
const b = await launchBrowser({ width: 1280, height: 800, extraArgs: ['--enable-unsafe-swiftshader'] }); const page = b.page;
page.on('Runtime.exceptionThrown', (e) => { R.jsErrors++; if (R.errTexts.length < 5) R.errTexts.push(JSON.stringify(e).slice(0, 300)); });
const sent = []; page.on('Network.requestWillBeSent', (e) => { const r = e.request || {}; if (r.method && r.method !== 'GET') sent.push(r.method); if (r.postData) sent.push('postData'); });
try { await page.send('Network.enable'); } catch {}
const ev = (js) => page.evaluate(js);
const setFile = async (file) => { const doc = await page.send('DOM.getDocument'); const n = await page.send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '#o24lfile' }); await page.send('DOM.setFileInputFiles', { files: [file], nodeId: n.nodeId }); };
try {
  await page.send('Page.navigate', { url });
  let up = false; for (let i = 0; i < 240 && !up; i++) { await sleep(500); up = await ev(`!!window.__osaka24LocalOverlay && !!window.__osaka24`).catch(() => false); }
  R.steps.mounted = up; R.steps.mode = await ev('window.__lcOsaka24Mode||null'); await sleep(FAST ? 4000 : 1500);
  R.steps.buttonVisible = await ev(`(()=>{const b=document.getElementById('o24lopen');if(!b)return false;const r=b.getBoundingClientRect();return r.width>0&&r.height>0&&getComputedStyle(b).visibility!=='hidden'})()`);
  R.steps.otherUiKept = await ev(`!!document.getElementById('o24bar')`);
  // 1) 不正ファイルは既存地図を壊さない(何も追加されない)
  R.steps.bad = {};
  const base = await ev(`scene=window.__osaka24.viewer.scene,scene.primitives.length`);
  for (const [k, f] of Object.entries(badFiles)) { await setFile(f); await sleep(500); R.steps.bad[k] = await ev(`({err:window.__osaka24LocalOverlay.state.error,loaded:window.__osaka24LocalOverlay.state.loaded,prims:window.__osaka24.viewer.scene.primitives.length,ovPrims:Object.values(window.__osaka24LocalOverlay.prims).reduce((n,a)=>n+a.length,0),msg:document.getElementById('o24lmsg').textContent.slice(0,60)})`); R.steps.bad[k].rejected = !!R.steps.bad[k].err && R.steps.bad[k].loaded === 0 && R.steps.bad[k].ovPrims === 0; }
  // 2) 正常ファイル
  const tLoad = Date.now(); await setFile(okFile);
  let st = null; for (let i = 0; i < 600; i++) { await sleep(300); st = await ev(`JSON.parse(JSON.stringify(window.__osaka24LocalOverlay.state))`); if (st.state === 'ready') break; }
  R.steps.loadToReadyMs = Date.now() - tLoad; R.steps.state = st;
  // 生成中の操作性: ロード中に長いタスクが無いかは別途。ここでは ready 後のフレーム進行を確認
  R.steps.counts = await ev(`(()=>{const o=window.__osaka24LocalOverlay;const c={};for(const k of Object.keys(o.prims))c[k]=o.prims[k].length;return {prims:c,records:o.records().length}})()`);
  // 3) 原点・軸: 先頭建物(合成の既知位置)の地表座標を、投影式の逆から期待値と照合
  R.steps.origin = await ev(`(()=>{const o=window.__osaka24LocalOverlay, r=o.records()[0], p=r.polys[0][0][0];const P=${JSON.stringify(PROJ)},cos=Math.cos(P.clat*Math.PI/180);const lon=P.clon+p[0]/(cos*P.mpd),lat=P.clat-p[1]/P.mpd;return {x:p[0],z:p[1],lon,lat,northIsNegZ:lat>P.clat===(p[1]<0)}})()`);
  // 4) 候補へ移動→実クリック
  await ev(`document.getElementById('o24lgo').click()`); await sleep(3500);
  const pts = await ev(`(()=>{const v=window.__osaka24.viewer,s=v.scene,W=s.canvas.clientWidth,H=s.canvas.clientHeight,res={};for(let y=H*.2;y<H*.95;y+=16)for(let x=W*.15;x<W*.75;x+=16){{const rc=s.canvas.getBoundingClientRect();if(document.elementFromPoint(x+rc.left,y+rc.top)!==s.canvas)continue;}const f=s.pick(new Cesium.Cartesian2(x,y));if(f&&f.id&&f.id.layer==='supplement-local'){const rec=window.__osaka24LocalOverlay.records()[f.primitive._lcIdx[f.id.idx]];if(!res[rec.cls]){const rc=s.canvas.getBoundingClientRect();res[rec.cls]={x:x+rc.left,y:y+rc.top,cx:x,cy:y,id:rec.id}}}}return res})()`);
  R.steps.pickable = Object.fromEntries(Object.entries(pts).map(([k, v]) => [k, true]));
  R.steps.click = {};
  for (const [cls, pt] of Object.entries(pts)) { await ev('window.__lastLocalOverlayPick=null'); for (const ty of ['mouseMoved', 'mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type: ty, x: pt.x, y: pt.y, button: ty === 'mouseMoved' ? 'none' : 'left', buttons: ty === 'mousePressed' ? 1 : 0, clickCount: 1 }); await sleep(400);
    const diag = await ev(`(()=>{const s=window.__osaka24.viewer.scene,f=s.pick(new Cesium.Cartesian2(${pt.cx},${pt.cy}));return {again:!!(f&&f.id&&f.id.layer),top:document.elementFromPoint(${pt.x},${pt.y}).tagName,mode:(window.__osaka24fast&&window.__osaka24fast.state.mode)||null,clicks:window.__osaka24LocalOverlay.state.clicks||0,lastPick:window.__osaka24LocalOverlay.state.lastPick||null,pickErr:window.__osaka24LocalOverlay.state.pickErr||null}})()`); (R.steps.clickDiag ||= {})[cls] = diag;
    const got = await ev(`window.__lastLocalOverlayPick||null`); R.steps.click[cls] = { ok: !!got && got.id === pt.id && got.cls === cls, panel: await ev(`document.getElementById('o24linfo').style.display==='block'&&document.getElementById('o24linfo').textContent.includes('未採用')`), estimatedLabeled: cls === 'estimated' ? await ev(`document.getElementById('o24linfo').textContent.includes('推定')`) : null }; }
  // 5) 非表示/再表示/件数
  R.steps.toggle = {};
  for (const k of ['measured', 'estimated', 'unverified', 'unknown']) { await ev(`window.__osaka24LocalOverlay.setVisible('${k}',false)`); const hidden = await ev(`window.__osaka24LocalOverlay.prims['${k}'].every(p=>!p.show)`); await ev(`window.__osaka24LocalOverlay.setVisible('${k}',true)`); const shown = await ev(`window.__osaka24LocalOverlay.prims['${k}'].every(p=>p.show)`); R.steps.toggle[k] = hidden && shown; }
  R.steps.countsUi = await ev(`Object.fromEntries(['measured','estimated','unverified','unknown'].map(k=>[k,Number(document.querySelector('[data-n="'+k+'"]').textContent)]))`);
  // 6) 全体→詳細(ズーム)→全域復帰でも重なりが保たれる
  await ev(`window.__osaka24.homeOblique()`); await sleep(2500); R.steps.afterHome = await ev(`({shown:Object.values(window.__osaka24LocalOverlay.prims).flat().filter(p=>p.show).length,total:Object.values(window.__osaka24LocalOverlay.prims).flat().length,h:Math.round(window.__osaka24.viewer.camera.positionCartographic.height)})`);
  await ev(`document.getElementById('o24lgo').click()`); await sleep(3000);
  await ev(`(()=>{const v=window.__osaka24.viewer;v.camera.setView({destination:Cesium.Cartesian3.fromDegrees(${PROJ.clon}, ${PROJ.clat + 9000 / PROJ.mpd * -1 + 0}, 900),orientation:{heading:0,pitch:Cesium.Math.toRadians(-60),roll:0}})})()`); await sleep(2500);
  R.steps.afterZoom = await ev(`({shown:Object.values(window.__osaka24LocalOverlay.prims).flat().filter(p=>p.show).length,fastMode:(window.__osaka24fast&&window.__osaka24fast.state.mode)||null,h:Math.round(window.__osaka24.viewer.camera.positionCartographic.height)})`);
  // 7) フレーム応答(生成後)
  R.steps.frames = await ev(`new Promise(r=>{const s=window.__osaka24.viewer.scene;const f0=s.frameState.frameNumber,t0=performance.now();setTimeout(()=>r({frames:s.frameState.frameNumber-f0,ms:Math.round(performance.now()-t0)}),2000)})`);
  // 7b) 操作中フレーム(候補へ移動→全域→候補を往復する飛行中のrAF間隔)と、同時表示(同一画面で補完と既存の両方がpickされる)
  R.steps.opFrames = await ev(`new Promise(r=>{const v=window.__osaka24.viewer,ds=[];let last=performance.now(),run=true;const tick=(t)=>{if(!run)return;ds.push(t-last);last=t;requestAnimationFrame(tick)};requestAnimationFrame(tick);document.getElementById('o24lgo').click();setTimeout(()=>{window.__osaka24.homeOblique()},2500);setTimeout(()=>{document.getElementById('o24lgo').click()},5000);setTimeout(()=>{run=false;ds.shift();ds.sort((a,b)=>a-b);const q=p=>ds.length?Math.round(ds[Math.min(ds.length-1,Math.floor(ds.length*p))]*10)/10:null;r({n:ds.length,p50:q(.5),p95:q(.95),max:q(1),over100:ds.filter(x=>x>100).length,fpsMean:ds.length?Math.round(1000/(ds.reduce((a,b)=>a+b,0)/ds.length)*10)/10:null})},8000)})`);
  await sleep(1500);
  R.steps.coexist = await ev(`(()=>{const v=window.__osaka24.viewer,s=v.scene,W=s.canvas.clientWidth,H=s.canvas.clientHeight;let ov=0,other=0,none=0;for(let y=H*.15;y<H*.95;y+=12)for(let x=W*.1;x<W*.9;x+=12){const f=s.pick(new Cesium.Cartesian2(x,y));if(!f)none++;else if(f.id&&f.id.layer)ov++;else other++}return {overlayHits:ov,otherHits:other,none,simultaneous:ov>0&&other>0}})()`);
  // 8) 解除
  await ev(`document.getElementById('o24lclear').click()`); await sleep(500);
  R.steps.cleared = await ev(`({loaded:window.__osaka24LocalOverlay.state.loaded,prims:window.__osaka24.viewer.scene.primitives.length,storageKeys:localStorage.length,panel:document.getElementById('o24linfo').style.display})`);
  R.steps.cleared.baseRestored = R.steps.cleared.prims <= base + 0;
  R.steps.sentNonGet = sent.length; R.steps.otherReqs = reqs.other;
  const bads = Object.values(R.steps.bad);
  R.pass = { mounted: !!R.steps.mounted, button: !!R.steps.buttonVisible, otherUiKept: !!R.steps.otherUiKept, badAllRejected: bads.length === 7 && bads.every((x) => x.rejected), ready: st && st.state === 'ready' && st.loaded === N,
    classesAll: R.steps.counts && (DOC ? Object.values(R.steps.counts.prims).some((n) => n > 0) : Object.values(R.steps.counts.prims).every((n) => n > 0)), originAxis: !!(R.steps.origin && R.steps.origin.northIsNegZ),
    clickAll: Object.keys(pts).length > 0 && Object.keys(pts).every((k) => R.steps.click[k] && R.steps.click[k].ok && R.steps.click[k].panel), estimatedLabeled: DOC && !R.steps.click.estimated ? true : !!(R.steps.click.estimated && R.steps.click.estimated.estimatedLabeled),
    toggleAll: Object.values(R.steps.toggle).every(Boolean), countsUi: R.steps.countsUi && Object.values(R.steps.countsUi).reduce((s, v) => s + v, 0) === N,
    keptAtHome: R.steps.afterHome.shown === R.steps.afterHome.total, keptAtZoom: R.steps.afterZoom.shown > 0, cleared: R.steps.cleared.loaded === 0 && R.steps.cleared.storageKeys === 0, noSend: sent.length === 0, js0: R.jsErrors === 0 };
  R.ok = Object.values(R.pass).every(Boolean);
} catch (e) { R.fatal = String(e && e.message || e); R.ok = false; }
fs.writeFileSync(out, JSON.stringify(R, null, 1)); console.log(JSON.stringify({ ok: R.ok, pass: R.pass, loadToReadyMs: R.steps.loadToReadyMs, state: R.steps.state && { loaded: R.steps.state.loaded, batches: R.steps.state.batches, loadMs: R.steps.state.loadMs, readyMs: R.steps.state.readyMs }, frames: R.steps.frames, fatal: R.fatal, jsErrors: R.jsErrors, errTexts: R.errTexts.slice(0, 2) }));
try { await b.close?.(); } catch {} srv.close(); fs.rmSync(tmp, { recursive: true, force: true }); process.exit(0);
