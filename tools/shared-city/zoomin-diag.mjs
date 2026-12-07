import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn } from 'node:child_process';
import { createServer } from './serve.mjs';
const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const CES = path.resolve(opt('cesium', '/tmp/cesium-x/package/Build/Cesium')), OUT = opt('out', null); let ch;
setTimeout(() => { process.stderr.write("HARD TIMEOUT\n"); try { ch.kill("SIGKILL"); } catch {} process.exit(2); }, +opt("timeout-ms", 300000)).unref();
const { srv } = createServer({ cesiumDir: CES, glbGzip: false, legacyCache: 'vercel' });
await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const BASE = 'http://127.0.0.1:' + srv.address().port;
const port = 9300 + Math.floor(Math.random() * 300), prof = fs.mkdtempSync(path.join(os.tmpdir(), 'scs-'));
ch = spawn(opt('chrome', '/usr/bin/chromium'), ['--headless=new', '--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--disable-gpu-sandbox', '--window-size=1000,700', '--remote-debugging-port=' + port, '--user-data-dir=' + prof, 'about:blank'], { stdio: 'ignore' });
let t; for (let i = 0; i < 60; i++) { try { t = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (t.some((x) => x.type === 'page')) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }
const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
let id = 0; const pend = new Map(); ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { const { res, rej } = pend.get(d.id); pend.delete(d.id); d.error ? rej(new Error(d.error.message)) : res(d.result); } };
const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result.value; };
await send('Page.enable'); await send('Emulation.setDeviceMetricsOverride', { width: 1000, height: 700, deviceScaleFactor: 1, mobile: false });
const out = { when: new Date().toISOString(), gpuClass: 'headless-swiftshader', views: {} };
await send('Page.navigate', { url: `${BASE}/shared-city-pilot/index.html?mode=legacy` });
for (let i = 0; i < 240; i++) { await new Promise((r) => setTimeout(r, 250)); let st; try { st = await ev('window.__scApi && window.__scApi.state()'); } catch {} if (st && (st.marks.detailStable || st.errors.length)) break; }
const VS = [{ name: 'zoom-in', range: 200 }, { name: 'range250', range: 250 }, { name: 'range220', range: 220 }];
for (const v of VS) {
  await ev(`window.__scApi.moveTo({x:-2250,z:-750,range:${v.range},heading:0})`); await ev('window.__scApi.waitIdle(30000)');
  // Cesium 自身の可視判定: 親マスク INDETERMINATE から tile.visibility を再評価し、選択タイルと比較。画面右帯を密 pick して実画素に t_-4_-2 が出るか確認
  out.views[v.name] = await ev(`(() => { const ts = window.__ts, scene = ts._scene || null; const o = { selected: ts._selectedTiles.map(t => t.content._resource.url.split('/').pop().split('?')[0]).sort() };
    const find = (n) => { const st = [ts.root]; while (st.length) { const t = st.pop(); if (t.content && t.content._resource && t.content._resource.url.includes(n)) return t; (t.children||[]).forEach(c => st.push(c)); } };
    const t = find('t_-4_-2'); const fs = ts._frameStateForDiag || null;
    o.tile = t ? { isSelected: ts._selectedTiles.includes(t), visibilityPlaneMask: t._visibilityPlaneMask, distanceToCamera: t._distanceToCamera, boundingVolumeType: t.boundingVolume.constructor.name, screenSpaceError: t._screenSpaceError, parent: t.parent && t.parent.content ? t.parent.content._resource.url.split('/').pop().split('?')[0] : null, parentVisibilityPlaneMask: t.parent && t.parent._visibilityPlaneMask } : null;
    const viewer = window.viewer || null; return o; })()`);
  out.views[v.name].geom = await ev("window.__scApi.diagGeom('t_-4_-2')");
}
out.note = 'raw';
fs.mkdirSync(path.dirname(OUT), { recursive: true }); fs.writeFileSync(OUT, JSON.stringify(out, null, 1)); console.log(JSON.stringify(out, null, 1)); ch.kill('SIGKILL'); srv.close(); process.exit(0);
