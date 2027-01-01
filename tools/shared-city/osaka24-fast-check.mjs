#!/usr/bin/env node
// ?osaka24=1&fast=1 の実ブラウザ検証。単一HTML + ./osaka24.bin(合成 or 実) を loopback から配信し、Cesium 1.121.1 はローカルコピーに差替え。
// 集計のみ保存(座標・ID・画像なし)。実データは git に置かない。
//   node tools/shared-city/osaka24-fast-check.mjs --cesium /tmp/cesium-x/package/Build/Cesium --bin temp/osaka24.bin --out <新規json> [--no-bin]
import fs from 'node:fs'; import http from 'node:http'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { launchBrowser } from '../lib/cdp-browser.js';
const a = process.argv.slice(2); const opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const pub = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public');
const out = opt('out'); const CES = opt('cesium'); const BIN = opt('bin', 'temp/osaka24.bin'); const noBin = a.includes('--no-bin');
if (!out || fs.existsSync(out) || !CES) { console.error('need new --out and --cesium'); process.exit(2); }
const SINGLE = 'livecity-osaka24-single.html'; const reqs = { plateau: 0, bin: 0, other: 0 };
const mime = { '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm' };
const srv = http.createServer((q, r) => { const p = decodeURIComponent(new URL(q.url, 'http://x').pathname);
  if (p === '/' + SINGLE) { let h = fs.readFileSync(path.join(pub, SINGLE), 'utf8').split('https://cdn.jsdelivr.net/npm/cesium@1.121.1/Build/Cesium/').join('/cesium/'); r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return r.end(h); }
  if (p === '/osaka24.bin') { reqs.bin++; if (noBin || !fs.existsSync(BIN)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': 'application/octet-stream' }); return fs.createReadStream(BIN).pipe(r); }
  if (p.startsWith('/cesium/')) { const f = path.join(CES, p.slice(8)); if (!f.startsWith(path.resolve(CES)) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': mime[path.extname(f)] || 'application/octet-stream' }); return fs.createReadStream(f).pipe(r); }
  reqs.other++; r.writeHead(404); r.end(); });
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${srv.address().port}/${SINGLE}?osaka24=1&fast=1`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const R = { when: new Date().toISOString(), gpuClass: 'headless-swiftshader(実GPU未検証)', binSynthetic: null, jsErrors: 0, errTexts: [], steps: {} };
const b = await launchBrowser({ width: 1280, height: 800, extraArgs: ['--enable-unsafe-swiftshader'] }); const page = b.page;
page.on('Runtime.exceptionThrown', (e) => { R.jsErrors++; if (R.errTexts.length < 5) R.errTexts.push(JSON.stringify(e).slice(0, 300)); });
page.on('Network.requestWillBeSent', (e) => { const u = e.request && e.request.url || ''; if (/plateau\.reearth\.io/.test(u)) reqs.plateau++; });
R.console = [];
const cons = (e) => { if (R.console.length < 6 && /error|warn/i.test(e.type || (e.entry && e.entry.level) || '')) R.console.push(JSON.stringify(e.args ? e.args.map((x) => x.value || x.description) : e.entry).slice(0, 400)); };
page.on('Runtime.consoleAPICalled', cons); page.on('Log.entryAdded', cons);
try { await page.send('Network.enable'); await page.send('Log.enable'); } catch {}
const ev = (js) => page.evaluate(js);
try {
  const t0 = Date.now(); await page.send('Page.navigate', { url });
  let ready = false; for (let i = 0; i < 240 && !ready; i++) { await sleep(500); ready = await ev(`(window.__osaka24fast&&window.__osaka24fast.state.state)||((window.__lcOsaka24Mode||{}).fast==='fallback'?'fallback':null)`).catch(() => null); if (ready === 'ready' || ready === 'error' || ready === 'fallback') break; ready = false; }
  R.steps.readyMs = Date.now() - t0; R.steps.fastState = await ev(`window.__osaka24fast?JSON.parse(JSON.stringify(window.__osaka24fast.state)):null`); R.steps.mode = await ev('window.__lcOsaka24Mode||null');
  R.steps.plateauReqsInOverview = reqs.plateau;
  if (R.steps.fastState && R.steps.fastState.state === 'ready') {
    await sleep(2500);
    R.steps.overview = await ev(`(()=>{const f=window.__osaka24fast,s=window.__osaka24.viewer.scene;return {count:f.state.count,tiles:f.state.tiles,prims:f.prims.length,shown:f.prims.filter(p=>p.show).length,frame:s.frameState.frameNumber,height:Math.round(window.__osaka24.viewer.camera.positionCartographic.height)}})()`);
    if (opt('shot')) { const sh = await page.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(opt('shot'), Buffer.from(sh.data, 'base64')); }
    // 全域が欠けず中央: 画面4隅と中央の地表交点が存在するか(視野に地表がある)
    R.steps.cameraCover = await ev(`(()=>{const v=window.__osaka24.viewer,s=v.scene,W=s.canvas.clientWidth,H=s.canvas.clientHeight;const r=[[W*.5,H*.5],[W*.1,H*.5],[W*.9,H*.5],[W*.5,H*.15],[W*.5,H*.9]].map(([x,y])=>{const ray=v.camera.getPickRay(new Cesium.Cartesian2(x,y));const g=ray&&s.globe.pick(ray,s);return !!g});return r})()`);
    R.steps.click = await (async () => { const pt = await ev(`(()=>{const v=window.__osaka24.viewer,s=v.scene,W=s.canvas.clientWidth,H=s.canvas.clientHeight,f=window.__osaka24fast;for(let y=H*.3;y<H*.9;y+=12)for(let x=W*.2;x<W*.85;x+=12){if(f.pickBuilding(new Cesium.Cartesian2(x,y))){const rc=s.canvas.getBoundingClientRect();return {x:x+rc.left,y:y+rc.top,cx:x,cy:y,off:[rc.left,rc.top]}}}return null})()`);
      if (!pt) return { found: false }; for (const ty of ['mouseMoved', 'mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type: ty, x: pt.x, y: pt.y, button: ty === 'mouseMoved' ? 'none' : 'left', buttons: ty === 'mousePressed' ? 1 : 0, clickCount: 1 });
      await sleep(400); return { found: true, canvasOffset: pt.off, ok: !!(await ev('!!(window.__lastFastPick&&window.__lastFastPick.height>0)')) }; })();
    // 拡大 → 詳細(公式)に切替
    await ev(`(()=>{const f=window.__osaka24fast,v=window.__osaka24.viewer;v.camera.setView({destination:Cesium.Cartesian3.fromDegrees(135.5,34.69,2500),orientation:{heading:0,pitch:Cesium.Math.toRadians(-50),roll:0}});})()`);
    await sleep(3000); R.steps.zoom = await ev(`(()=>{const f=window.__osaka24fast;return {mode:f.state.mode,shownFast:f.prims.filter(p=>p.show).length,detailWards:Object.keys(window.__osaka24.tsets).length}})()`);
    R.steps.plateauReqsAfterZoom = reqs.plateau;
    // 戻す
    await ev('window.__osaka24.homeOblique()'); await sleep(3000); R.steps.back = await ev(`(()=>{const f=window.__osaka24fast;return {mode:f.state.mode,shownFast:f.prims.filter(p=>p.show).length,officialShown:Object.values(window.__osaka24.tsets).filter(t=>t.show).length,switches:f.state.switches}})()`);
  }
  R.steps.lastError = await ev('window.__lcOsaka24Mode&&window.__lcOsaka24Mode.error||null'); R.reqs = reqs;
  const fs2 = R.steps.fastState, fb = !!(R.steps.mode && R.steps.mode.fast === 'fallback');
  R.pass = noBin ? { fallback: fb, fallbackLoadsOfficial: reqs.plateau > 0, js0: R.jsErrors === 0 }
    : { ready: !!fs2 && fs2.state === 'ready', noPlateauInOverview: R.steps.plateauReqsInOverview === 0, allTilesShown: R.steps.overview && R.steps.overview.shown === R.steps.overview.prims, clickOk: !!(R.steps.click && R.steps.click.ok), zoomDetail: R.steps.zoom && R.steps.zoom.mode === 'detail' && R.steps.zoom.shownFast === 0, backOverview: R.steps.back && R.steps.back.mode === 'overview' && R.steps.back.shownFast === R.steps.overview.prims && R.steps.back.officialShown === 0, js0: R.jsErrors === 0 };
  R.ok = Object.values(R.pass).every(Boolean);
} catch (e) { R.fatal = String(e && e.message || e); R.ok = false; }
fs.writeFileSync(out, JSON.stringify(R, null, 1)); console.log(JSON.stringify({ ok: R.ok, pass: R.pass, readyMs: R.steps.readyMs, fast: R.steps.fastState && { n: R.steps.fastState.count, prims: R.steps.fastState.prims, buildMs: R.steps.fastState.buildMs, fetchMs: R.steps.fastState.fetchMs, state: R.steps.fastState.state, err: R.steps.fastState.error }, fatal: R.fatal, jsErrors: R.jsErrors, errTexts: R.errTexts.slice(0, 2) }));
try { await b.close?.(); } catch {} srv.close(); process.exit(0);
