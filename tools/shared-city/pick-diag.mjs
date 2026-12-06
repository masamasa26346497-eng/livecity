// クリック同等性の診断: 同一 viewport/視点/詳細安定後に、同じ画面格子で pick し対象 primitive/タイル/feature を記録する。
// 使い方: node tools/shared-city/pick-diag.mjs --cesium <dir> --out <json> [--sel t_a.glb,...] [--timeout-ms 240000]
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn } from 'node:child_process';
import { createServer } from './serve.mjs';
const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const CES = path.resolve(opt('cesium', '/tmp/cesium-x/package/Build/Cesium')), OUT = opt('out', null), SEL = opt('sel', 't_-4_-2.glb,t_-4_-3.glb,t_-5_-2.glb,t_-6_-2.glb,t_-5_-3.glb,t_-6_-3.glb,t_-5_-1.glb,t_-4_-1.glb');
let ch; setTimeout(() => { process.stderr.write('HARD TIMEOUT\n'); try { ch.kill('SIGKILL'); } catch {} process.exit(2); }, +opt('timeout-ms', 240000)).unref();
const { srv } = createServer({ cesiumDir: CES, glbGzip: false, legacyCache: 'vercel' });
await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const BASE = 'http://127.0.0.1:' + srv.address().port;
const port = 9800 + Math.floor(Math.random() * 300), prof = fs.mkdtempSync(path.join(os.tmpdir(), 'scd-'));
ch = spawn(opt('chrome', '/usr/bin/chromium'), ['--headless=new', '--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--disable-gpu-sandbox', '--window-size=1000,700', '--remote-debugging-port=' + port, '--user-data-dir=' + prof, 'about:blank'], { stdio: 'ignore' });
let t; for (let i = 0; i < 60; i++) { try { t = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (t.some((x) => x.type === 'page')) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }
const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
let id = 0; const pend = new Map(); ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { const { res, rej } = pend.get(d.id); pend.delete(d.id); d.error ? rej(new Error(d.error.message)) : res(d.result); } };
const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result.value; };
await send('Page.enable'); await send('Emulation.setDeviceMetricsOverride', { width: 1000, height: 700, deviceScaleFactor: 1, mobile: false });
const result = { when: new Date().toISOString(), gpuClass: 'headless-swiftshader', sel: SEL, modes: {} };
for (const mode of ['legacy', 'shared']) {
  await send('Network.enable'); await send('Network.clearBrowserCache'); await send('Page.navigate', { url: 'about:blank' }); await new Promise((r) => setTimeout(r, 300));
  await send('Page.navigate', { url: `${BASE}/shared-city-pilot/index.html?mode=${mode}${mode !== 'legacy' ? '&sel=' + SEL : ''}` });
  let st; for (let i = 0; i < 240; i++) { await new Promise((r) => setTimeout(r, 250)); try { st = await ev('window.__scApi && window.__scApi.state()'); } catch { st = null; } if (st && (st.marks.detailStable || st.errors.length)) break; }
  await new Promise((r) => setTimeout(r, 1500)); // 詳細安定後(固定視点・orbit 前)
  const pts = []; for (const fy of [.3, .4, .5, .6, .7]) for (const fx of [.2, .3, .4, .5, .6, .7, .8]) pts.push([fx, fy]);
  const picks = await ev(`(()=>{const o=[];for(const [fx,fy] of ${JSON.stringify(pts)}){const r=window.__scApi.pickDetail(innerWidth*fx,innerHeight*fy);r.fx=fx;r.fy=fy;o.push(r);}return o;})()`);
  const cam = await ev('(()=>{const c=window.__v.camera,g=Cesium.Cartographic.fromCartesian(c.position);return {lon:Cesium.Math.toDegrees(g.longitude),lat:Cesium.Math.toDegrees(g.latitude),h:g.height,heading:c.heading,pitch:c.pitch,fov:c.frustum.fov,aspect:c.frustum.aspectRatio,dir:[window.__v.camera.direction.x,window.__v.camera.direction.y,window.__v.camera.direction.z].map(v=>+v.toFixed(4)),up:[window.__v.camera.up.x,window.__v.camera.up.y,window.__v.camera.up.z].map(v=>+v.toFixed(4)),pos:[window.__v.camera.position.x,window.__v.camera.position.y,window.__v.camera.position.z].map(v=>+v.toFixed(1)),ssp:window.__v.scene.canvas.width+"x"+window.__v.scene.canvas.height,dpr:devicePixelRatio,tilesetRoot:window.__ts?window.__ts.boundingSphere.radius:null}})()'); const bounds = await ev('window.__scApi.bounds()'); const vis = await ev('window.__scApi.visibleContents()'); const fin = await ev('window.__scApi.state()');
  const shot = (await send('Page.captureScreenshot', { format: 'png' })).data;
  result.modes[mode] = { camera: cam, bounds, marks: fin.marks, errors: fin.errors, visibleContents: vis, loaded: fin.loaded.map((l) => l.src), hits: picks.filter((p) => p.hit).length, bySrc: picks.filter((p) => p.hit).reduce((o, p) => ((o[p.src || p.kind] = (o[p.src || p.kind] || 0) + 1), o), {}), withCid: picks.filter((p) => p.cid).length, picks };
  if (OUT) fs.writeFileSync(OUT.replace(/\.json$/, `-${mode}.png`), Buffer.from(shot, 'base64'));
  process.stderr.write(`${mode}: hits=${result.modes[mode].hits} bySrc=${JSON.stringify(result.modes[mode].bySrc)} vis=${vis.length}\n`);
}
if (OUT) { fs.mkdirSync(path.dirname(OUT), { recursive: true }); fs.writeFileSync(OUT, JSON.stringify(result, null, 1)); }
ch.kill('SIGKILL'); srv.close(); process.exit(0);
