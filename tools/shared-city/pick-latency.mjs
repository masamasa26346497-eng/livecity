// pick 応答差(legacy 3D Tiles vs shared 個別 Model)の切り分け。固定の画面座標(35点格子)で、詳細安定後・同一カメラ・同一 leaf 集合のまま
// 方式を交互に起動し(--rounds 回)、各方式で ① pick のみ(連続) ② render→pick ③ 全 primitive 非表示の基線 ④ draw 命令数 を記録する。
// 使い方: node tools/shared-city/pick-latency.mjs --cesium <dir> --out <json> [--rounds 3] [--reps 3] [--timeout-ms 420000]
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn } from 'node:child_process';
import { createServer } from './serve.mjs';
const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const CES = path.resolve(opt('cesium', '/tmp/cesium-x/package/Build/Cesium')), OUT = opt('out', null), ROUNDS = +opt('rounds', 3), REPS = +opt('reps', 3); let ch;
setTimeout(() => { process.stderr.write('HARD TIMEOUT\n'); try { ch.kill('SIGKILL'); } catch {} process.exit(2); }, +opt('timeout-ms', 420000)).unref();
const { srv } = createServer({ cesiumDir: CES, glbGzip: false, legacyCache: 'vercel' });
await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const BASE = 'http://127.0.0.1:' + srv.address().port;
const port = 9300 + Math.floor(Math.random() * 300), prof = fs.mkdtempSync(path.join(os.tmpdir(), 'spl-'));
ch = spawn(opt('chrome', '/usr/bin/chromium'), ['--headless=new', '--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--disable-gpu-sandbox', '--window-size=1000,700', '--remote-debugging-port=' + port, '--user-data-dir=' + prof, 'about:blank'], { stdio: 'ignore' });
let t; for (let i = 0; i < 60; i++) { try { t = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (t.some((x) => x.type === 'page')) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }
const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
let id = 0; const pend = new Map(); ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { const { res, rej } = pend.get(d.id); pend.delete(d.id); d.error ? rej(new Error(d.error.message)) : res(d.result); } };
const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result.value; };
await send('Page.enable'); await send('Emulation.setDeviceMetricsOverride', { width: 1000, height: 700, deviceScaleFactor: 1, mobile: false });
const med = (x) => { if (!x.length) return null; const s = [...x].sort((p, q) => p - q); return +s[Math.floor(s.length / 2)].toFixed(2); };
// ページ内で実行する測定本体(__scApi からは scene に届かないため、グローバルの viewer/scene を使う。無ければ __scApi.scene())
const MEASURE = opt('measure-file', null) ? fs.readFileSync(opt('measure-file'), 'utf8').replace(/\$\{REPS\}/g, String(REPS)) : `(async()=>{
  const sc = (window.__scApi.scene && window.__scApi.scene()) || null; if(!sc) return {err:'no-scene'};
  const W=innerWidth,H=innerHeight, pts=[]; for (const fy of [.3,.4,.5,.6,.7]) for (const fx of [.2,.3,.4,.5,.6,.7,.8]) pts.push([fx*W,fy*H]);
  const one=(p)=>{const r=window.__scApi.pick(p[0],p[1]); return {ms:r.ms, hit:r.hit};}; // __scApi.pick = アプリ経路(shared は pickScene で pick 光線に交差しない Model を除外)
  const frame=()=>new Promise(r=>requestAnimationFrame(r));
  const out={n:pts.length}; 
  one(pts[0]); one(pts[1]); // ウォームアップ(shader/framebuffer 初期化を除外)
  out.pickOnly=[]; out.renderThenPick=[]; out.renderMs=[];
  for(let k=0;k<${REPS};k++){ for(const p of pts){ out.pickOnly.push({...one(p),p}); } }
  for(const p of pts){ sc.requestRender(); await frame(); const t0=performance.now(); sc.render(); out.renderMs.push(performance.now()-t0); out.renderThenPick.push({...one(p),p}); }
  // 基線: 全 primitive を非表示にして pick(pick パス固定費)。tileset/Model とも show=false
  const prim=sc.primitives, items=[]; for(let i=0;i<prim.length;i++){const q=prim.get(i); if('show' in q){items.push([q,q.show]); q.show=false;}}
  out.baseline=[]; for(let k=0;k<${REPS};k++) for(const p of pts) out.baseline.push(one(p).ms); for(const [q,s] of items) q.show=s;
  sc.requestRender(); await frame();
  // 構成: primitive 数、show 中の Model/tileset 数、直近フレームの draw 命令数(取得できれば)
  const kinds={}; for(let i=0;i<prim.length;i++){const q=prim.get(i); const n=q.constructor&&q.constructor.name||'?'; kinds[n]=(kinds[n]||0)+(q.show===false?0:1);} out.primitiveKinds=kinds;
  try{ out.commandListLen = sc.frameState.commandList.length; }catch{}
  try{ out.drawCommandsFromModels = (()=>{let s=0; for(let i=0;i<prim.length;i++){const q=prim.get(i); if(q._sceneGraph&&q._sceneGraph._runtimeNodes) s+= q._sceneGraph._runtimeNodes.reduce((a,n)=>a+(n.runtimePrimitives?n.runtimePrimitives.length:0),0);} return s;})(); }catch{}
  return out; })()`;
const stat = (arr) => ({ n: arr.length, median: med(arr.map((x) => x.ms ?? x)), p95: (() => { const s = arr.map((x) => x.ms ?? x).sort((p, q) => p - q); return s.length ? +s[Math.min(s.length - 1, Math.floor(.95 * s.length))].toFixed(2) : null; })() });
const result = { when: new Date().toISOString(), gpuClass: 'headless-swiftshader', rounds: ROUNDS, reps: REPS, order: [], runs: [] };
for (let r = 0; r < ROUNDS; r++) {
  const order = r % 2 === 0 ? ['legacy', 'shared'] : ['shared', 'legacy']; result.order.push(order.join('>'));
  for (const mode of order) {
    await send('Page.navigate', { url: 'about:blank' }); await new Promise((x) => setTimeout(x, 300));
    await send('Page.navigate', { url: `${BASE}/shared-city-pilot/index.html?mode=${mode}${opt("qs", "")}` });
    let st; for (let i = 0; i < 240; i++) { await new Promise((x) => setTimeout(x, 250)); try { st = await ev('window.__scApi && window.__scApi.state()'); } catch { st = null; } if (st && (st.marks.detailStable || st.errors.length)) break; }
    await ev('window.__scApi.waitIdle ? window.__scApi.waitIdle(20000) : 0'); await new Promise((x) => setTimeout(x, 1500));
    const m = await ev(MEASURE);
    if (m.err) { result.runs.push({ round: r, mode, err: m.err }); continue; }
    if (opt('measure-file', null)) { result.runs.push({ round: r, mode, raw: m }); if (OUT) fs.writeFileSync(OUT, JSON.stringify(result, null, 1)); process.stderr.write(`${r} ${mode}: raw saved\n`); continue; }
    const hits = m.pickOnly.filter((x) => x.hit), miss = m.pickOnly.filter((x) => !x.hit), rh = m.renderThenPick.filter((x) => x.hit), rm = m.renderThenPick.filter((x) => !x.hit);
    const run = { round: r, mode, gridHits: m.pickOnly.slice(0, m.n).filter((x) => x.hit).length, pickOnlyHit: stat(hits), pickOnlyMiss: stat(miss), renderThenPickHit: stat(rh), renderThenPickMiss: stat(rm), baselineNoPrim: stat(m.baseline), renderMs: stat(m.renderMs), primitiveKinds: m.primitiveKinds, commandListLen: m.commandListLen, drawCommandsFromModels: m.drawCommandsFromModels };
    result.runs.push(run); process.stderr.write(`${r} ${mode}: hit ${run.pickOnlyHit.median} miss ${run.pickOnlyMiss.median} base ${run.baselineNoPrim.median} renderMs ${run.renderMs.median} kinds ${JSON.stringify(m.primitiveKinds)}\n`);
    if (OUT) { fs.mkdirSync(path.dirname(OUT), { recursive: true }); fs.writeFileSync(OUT, JSON.stringify(result, null, 1)); }
  }
}
const agg = {}; if (!opt('measure-file', null)) for (const mode of ['legacy', 'shared']) { const rs = result.runs.filter((x) => x.mode === mode && !x.err); agg[mode] = { runs: rs.length, hitMedianOfMedians: med(rs.map((x) => x.pickOnlyHit.median)), missMedianOfMedians: med(rs.map((x) => x.pickOnlyMiss.median)), renderThenPickHit: med(rs.map((x) => x.renderThenPickHit.median)), baseline: med(rs.map((x) => x.baselineNoPrim.median)), renderMs: med(rs.map((x) => x.renderMs.median)), gridHits: rs.map((x) => x.gridHits) }; }
result.agg = agg; if (OUT) fs.writeFileSync(OUT, JSON.stringify(result, null, 1)); console.log(JSON.stringify(agg, null, 1));
ch.kill('SIGKILL'); srv.close(); process.exit(0);
