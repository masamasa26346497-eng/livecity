// pilot の実 pointer/click 検証(CDP Input.dispatchMouseEvent による実イベント。__scApi.pick 直叩きとは別)。
// 検証: ①実クリック→canonicalId/属性表示(API pick と一致) ②ドラッグ後の誤クリック無視 ③miss で表示クリア ④連打で最新のみ反映 ⑤視点往復後の復元 ⑥range250/220 境界視点の 150 点格子 pick(legacy と canonicalId 比較) ⑦Cesium worker 取得の有無
// 使い方: node tools/shared-city/click-test.mjs --cesium <dir> --out <json> [--timeout-ms 600000]
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn } from 'node:child_process';
import { createServer } from './serve.mjs';
const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const CES = path.resolve(opt('cesium', '/tmp/cesium-x/package/Build/Cesium')), OUT = opt('out', null); let ch;
setTimeout(() => { process.stderr.write('HARD TIMEOUT\n'); try { ch.kill('SIGKILL'); } catch {} process.exit(2); }, +opt('timeout-ms', 600000)).unref();
const reqs = []; const { srv } = createServer({ cesiumDir: CES, glbGzip: false, legacyCache: 'vercel', onRequest: (u) => reqs.push(u) });
await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const BASE = 'http://127.0.0.1:' + srv.address().port;
const port = 9600 + Math.floor(Math.random() * 300), prof = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-'));
ch = spawn(opt('chrome', '/usr/bin/chromium'), [...(a.includes('--gpu') ? ['--ignore-gpu-blocklist'] : ['--headless=new', '--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']), '--no-sandbox', '--disable-gpu-sandbox', '--window-size=1000,700', '--remote-debugging-port=' + port, '--user-data-dir=' + prof, 'about:blank'], { stdio: 'ignore' });
let t; for (let i = 0; i < 60; i++) { try { t = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (t.some((x) => x.type === 'page')) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }
const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
let id = 0; const pend = new Map(); ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { const { res, rej } = pend.get(d.id); pend.delete(d.id); d.error ? rej(new Error(d.error.message)) : res(d.result); } };
const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result.value; };
await send('Page.enable'); await send('Emulation.setDeviceMetricsOverride', { width: 1000, height: 700, deviceScaleFactor: 1, mobile: false });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mouse = (type, x, y, extra = {}) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...extra });
const click = async (x, y) => { await mouse('mouseMoved', x, y, { button: 'none', buttons: 0 }); await mouse('mousePressed', x, y); await mouse('mouseReleased', x, y); };
const drag = async (x, y, dx, dy) => { await mouse('mouseMoved', x, y, { button: 'none', buttons: 0 }); await mouse('mousePressed', x, y); for (let i = 1; i <= 5; i++) await mouse('mouseMoved', x + dx * i / 5, y + dy * i / 5); await mouse('mouseReleased', x + dx, y + dy); };
async function boot(mode, qs = '') { await send('Page.navigate', { url: 'about:blank' }); await sleep(300); await send('Page.navigate', { url: `${BASE}/shared-city-pilot/index.html?mode=${mode}${qs}` });
  let st; for (let i = 0; i < 240; i++) { await sleep(250); try { st = await ev('window.__scApi && window.__scApi.state()'); } catch { st = null; } if (st && (st.marks.detailStable || st.errors.length)) break; } await ev('window.__scApi.waitIdle(20000)'); await sleep(800); }
const res = { when: new Date().toISOString(), gpuClass: a.includes('--gpu') ? 'real-gpu-or-chrome-default (user PC)' : 'headless-swiftshader', note: 'realGPU 未検証。pointer は CDP Input.dispatchMouseEvent の実イベント', checks: {} };
const save = () => { if (OUT) { fs.mkdirSync(path.dirname(OUT), { recursive: true }); fs.writeFileSync(OUT, JSON.stringify(res, null, 1)); } };
// ---- shared: 実クリック ----
await boot('shared'); const grid = await ev('window.__scApi.pickGrid()'); const hits = grid.filter((g) => g.hit && g.cid), miss = grid.filter((g) => !g.hit);
const px = (g) => [Math.round(1000 * g.fx), Math.round(700 * g.fy)]; const C = res.checks;
const h1 = hits[0], h2 = hits.find((g) => g.cid !== h1.cid) || hits[1];
let [x, y] = px(h1); await click(x, y); await sleep(600); let s = await ev('window.__scApi.click()');
C.realClickHit = { pass: s.last && s.last.cid === h1.cid && /建物 bldg_/.test(s.info) && s.shown >= 1, apiCid: h1.cid, clickCid: s.last && s.last.cid, info: s.info, attrs: { h: s.last && s.last.h, usage: s.last && s.last.usage } };
// ドラッグ(回転)後は誤クリックにならない
const before = await ev('window.__scApi.click()'); [x, y] = px(h2); await drag(x, y, 60, 20); await sleep(400); s = await ev('window.__scApi.click()');
C.dragIgnored = { pass: s.n === before.n && s.ignoredDrag === before.ignoredDrag + 1, clicksBefore: before.n, clicksAfter: s.n, ignoredDrag: s.ignoredDrag };
// ドラッグでカメラが動いたので視点を戻して、miss(空/範囲外)
await ev('window.__scApi.resetView()'); await sleep(500); await ev('window.__scApi.waitIdle(20000)');
await click(500, 350); await sleep(500); await ev(`window.__scApi.moveTo({x:2000,z:2000,range:500,heading:0})`); await ev('window.__scApi.waitIdle(20000)'); await sleep(400); // 直前に建物を選択済み→建物の無い視点(範囲外)で中央を押す=miss
await click(500, 350); await sleep(500); s = await ev('window.__scApi.click()');
C.missClears = { pass: s.last && s.last.cid === null && s.info === '' && s.miss >= 1, miss: s.miss, info: s.info };
await ev('window.__scApi.moveTo({x:-2250,z:-750,range:500,heading:0})'); await ev('window.__scApi.waitIdle(30000)'); await sleep(400);
// 連打: 異なる建物を 5 回続けて押し、最終的に表示は最後のクリックの建物になる(古い属性取得の結果で上書きされない)
const g5 = hits.filter((g, i, ar) => ar.findIndex((z) => z.cid === g.cid) === i).slice(0, 5); const n0 = (await ev('window.__scApi.click()')).n;
for (const g of g5) { const [cx, cy] = px(g); await click(cx, cy); } await sleep(900); s = await ev('window.__scApi.click()'); const lastG = g5[g5.length - 1];
C.rapidClicks = { pass: s.n - n0 === g5.length && s.last && s.last.cid === lastG.cid && s.info.includes(lastG.cid), clicks: s.n - n0, distinct: g5.length, expectLast: lastG.cid, shownLast: s.last && s.last.cid, stale: s.stale };
// 復元: 視点を外へ移動(タイル破棄/取消し)→戻す→同じ画素で同じ建物
await ev(`window.__scApi.moveTo({x:2000,z:2000,range:500,heading:0})`); await ev('window.__scApi.waitIdle(20000)'); await ev('window.__scApi.moveTo({x:-2250,z:-750,range:500,heading:0})'); await ev('window.__scApi.waitIdle(30000)'); await sleep(500);
[x, y] = px(h1); await click(x, y); await sleep(700); s = await ev('window.__scApi.click()'); const ctr = await ev('window.__scApi.counters()');
C.restoreAfterMove = { pass: s.last && s.last.cid === h1.cid, expect: h1.cid, got: s.last && s.last.cid, counters: { evicted: ctr.evicted, aborted: ctr.aborted, errors: ctr.errors } };
C.apiVsClickDistinct = { note: 'realClickHit/rapid/restore は実 pointer 経由。pickGrid は API 直叩きで画素の期待値を得るためだけに使用' };
const wk = reqs.filter((u) => /Workers\/|\.worker\.js|ThirdParty\/Workers/i.test(u)); C.cesiumWorkerRequests = { count: wk.length, sample: wk.slice(0, 5), verdict: wk.length ? 'worker 資産の取得が発生(200 で配信)' : 'この経路では worker 取得が発生せず=未検証' };
save();
// ---- 境界視点 range250/220: shared と legacy を 150 点格子で比較 ----
const views = [{ name: 'range250', x: -2250, z: -750, range: 250, heading: 0 }, { name: 'range220', x: -2250, z: -750, range: 220, heading: 0 }]; const gridRes = {};
for (const mode of ['shared', 'legacy']) { await boot(mode); gridRes[mode] = {}; for (const v of views) { await ev(`window.__scApi.moveTo(${JSON.stringify(v)})`); await ev('window.__scApi.waitIdle(30000)'); await sleep(500); gridRes[mode][v.name] = await ev('window.__scApi.pickEdge(15,10)'); } save(); }
C.boundaryPick = {}; for (const v of views) { const A = gridRes.legacy[v.name], B = gridRes.shared[v.name]; let both = 0, same = 0, hitDiff = 0; A.forEach((p, i) => { const q = B[i]; if (p.hit !== q.hit) hitDiff++; if (p.hit && q.hit) { both++; if (p.cid === q.cid) same++; } }); C.boundaryPick[v.name] = { pass: hitDiff === 0 && both === same, points: A.length, bothHit: both, sameCid: same, hitDiff, legacyHits: A.filter((p) => p.hit).length, sharedHits: B.filter((p) => p.hit).length }; }
res.allPass = Object.values(C).every((c) => c.pass === undefined || c.pass) && Object.values(C.boundaryPick).every((b) => b.pass); save(); console.log(JSON.stringify({ allPass: res.allPass, checks: Object.fromEntries(Object.entries(C).map(([k, v]) => [k, v.pass ?? v.verdict ?? v.note])), boundary: C.boundaryPick }, null, 1));
ch.kill('SIGKILL'); srv.close(); process.exit(0);
