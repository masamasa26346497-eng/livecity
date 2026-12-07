// 連続 pan/zoom の描画品質・競合安全性ハーネス(shared のみ)。時間基準のカメラ経路を連続移動させ、毎フレーム
// 「可視計画が要求する内容が実際に show 中か」を画面 15x10 格子の地面交点で判定する(単なる枚数でなく可視範囲): ok / degraded(親LODで代替) / blank(空白)。
// 併せて frame p50/p95、blank/degraded 時間(フレーム間隔を加算)、leaf→親LOD への後退(ちらつき)回数、取消し/破棄/LRU を記録する。
// 条件: --throttle 0(制限なし) | <Mbps>(例 3)。--only path|discard で分割実行。
// 使い方: node tools/shared-city/pan-path.mjs --cesium <dir> --out <json> [--throttle 3] [--only path|discard] [--timeout-ms 300000]
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn } from 'node:child_process';
import { createServer } from './serve.mjs';
const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const CES = path.resolve(opt('cesium', '/tmp/cesium-x/package/Build/Cesium')), OUT = opt('out', null); let ch;
setTimeout(() => { process.stderr.write('HARD TIMEOUT\n'); try { ch.kill('SIGKILL'); } catch {} process.exit(2); }, +opt('timeout-ms', 420000)).unref();
const { srv } = createServer({ cesiumDir: CES, glbGzip: false, legacyCache: 'vercel' });
await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const BASE = 'http://127.0.0.1:' + srv.address().port;
const port = 9300 + Math.floor(Math.random() * 300), prof = fs.mkdtempSync(path.join(os.tmpdir(), 'scs-'));
ch = spawn(opt('chrome', '/usr/bin/chromium'), ['--headless=new', '--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--disable-gpu-sandbox', '--window-size=1000,700', '--remote-debugging-port=' + port, '--user-data-dir=' + prof, 'about:blank'], { stdio: 'ignore' });
let t; for (let i = 0; i < 60; i++) { try { t = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (t.some((x) => x.type === 'page')) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }
const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
let id = 0; const pend = new Map(), reqs = new Map(), NET = { bytes: 0, glbBytes: 0, requests: 0, bootBytes: null }; ws.onmessage = (m) => { const d = JSON.parse(m.data);
  if (d.method === 'Network.requestWillBeSent') reqs.set(d.params.requestId, d.params.request.url); if (d.method === 'Network.loadingFinished') { const u = reqs.get(d.params.requestId) || ''; if (/shared-city-pilot\//.test(u) || /mission37c/.test(u)) { NET.bytes += d.params.encodedDataLength; NET.requests++; if (/\.glb|\/a\/.*[0-9a-f]{8}/.test(u)) NET.glbBytes += d.params.encodedDataLength; } } if (d.id && pend.has(d.id)) { const { res, rej } = pend.get(d.id); pend.delete(d.id); d.error ? rej(new Error(d.error.message)) : res(d.result); } };
const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result.value; };
await send('Page.enable'); await send('Emulation.setDeviceMetricsOverride', { width: 1000, height: 700, deviceScaleFactor: 1, mobile: false });
const THR = +opt('throttle', 0), ONLY = opt('only', 'all'), result = { when: new Date().toISOString(), gpuClass: 'headless-swiftshader', throttleMbps: THR, sha: opt('sha', null) };
const pct = (arr, p) => { if (!arr.length) return null; const s = [...arr].sort((x, y) => x - y); return +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(1); };
const PFQ = opt('pf', 'dyn') === 'off' ? '&pf=off' : (opt('pf', 'dyn') === 'dyn' ? '&pf=dyn' : '&pf=' + opt('pf')), EXTRA = opt('qs', '');
const boot = async (qs) => { await send('Network.enable'); await send('Network.setCacheDisabled', { cacheDisabled: true });
  if (THR > 0) await send('Network.emulateNetworkConditions', { offline: false, latency: 120, downloadThroughput: THR * 1024 * 1024 / 8, uploadThroughput: 1024 * 1024, connectionType: 'cellular4g' }); else await send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await send('Page.navigate', { url: 'about:blank' }); await new Promise((r) => setTimeout(r, 300)); await send('Page.navigate', { url: `${BASE}/shared-city-pilot/index.html?mode=shared${PFQ}${EXTRA}${qs || ''}` });
  let st; for (let i = 0; i < 480; i++) { await new Promise((r) => setTimeout(r, 250)); try { st = await ev('window.__scApi && window.__scApi.state()'); } catch { st = null; } if (st && (st.marks.detailStable || st.errors.length)) break; } return st; };
// 経路: 東へパン → ズームイン → 北西へパン+回転 → ズームアウト(各 3 秒)
export const KEYS = [{ t: 0, x: -2250, z: -750, range: 500, heading: 0 }, { t: 3000, x: -1500, z: -750, range: 500, heading: 0 }, { t: 6000, x: -1500, z: -750, range: 250, heading: 0 }, { t: 9000, x: -3000, z: -1500, range: 250, heading: 30 }, { t: 12000, x: -2250, z: -750, range: 800, heading: 0 }];
if (ONLY === 'all' || ONLY === 'path') {
  const st0 = await boot(''); result.bootErrors = st0 && st0.errors;
  NET.bootBytes = NET.bytes; const c0 = await ev('window.__scApi.counters()'), frames = await ev(`window.__scApi.runPath(${JSON.stringify(KEYS)}, 4000)`), c1 = await ev('window.__scApi.counters()');
  const dts = frames.slice(1).map((f, i) => f.t - frames[i].t); let blankMs = 0, degMs = 0, run = 0, maxRun = 0, backslide = 0, blankFrames = 0; const prevT = {};
  frames.forEach((f, i) => { const dt = i < frames.length - 1 ? frames[i + 1].t - f.t : 0; if (f.blank > 0) { blankMs += dt; blankFrames++; run += dt; maxRun = Math.max(maxRun, run); } else run = 0; if (f.degraded > 0) degMs += dt;
    for (const [k, v] of Object.entries(f.tiles)) { if (prevT[k] === 'ok' && v !== 'ok') backslide++; prevT[k] = v; } });
  const tail = frames.filter((f) => f.t > KEYS[KEYS.length - 1].t), settled = tail.find((f, i) => tail.slice(i).every((g) => g.blank === 0 && g.degraded === 0));
  result.path = { frames: frames.length, frameDtMs: { p50: pct(dts, 0.5), p95: pct(dts, 0.95), max: pct(dts, 1) }, blankMs: Math.round(blankMs), blankAreaTimeMs: Math.round(frames.reduce((x, f, i) => x + (f.n && i < frames.length - 1 ? f.blank / f.n * (frames[i + 1].t - f.t) : 0), 0)), blankFrames, maxBlankRunMs: Math.round(maxRun), degradedMs: Math.round(degMs), leafBackslideEvents: backslide,
    minCoveredOkRatio: +Math.min(...frames.filter((f) => f.n).map((f) => f.ok / f.n)).toFixed(3), tailFullyRestoredAtMs: settled ? settled.t - KEYS[KEYS.length - 1].t : null, counters: { before: c0, after: c1 }, shownMin: Math.min(...frames.map((f) => f.shown)), shownMax: Math.max(...frames.map((f) => f.shown)) };
  const fin = await ev('window.__scApi.waitIdle(40000)'), plan = await ev('window.__scApi.plan()'), want = [...plan.vis.leaves, ...plan.vis.lods].sort();
  result.path.net = { bootBytes: NET.bootBytes, totalBytes: NET.bytes, pathBytes: NET.bytes - NET.bootBytes, requests: NET.requests }; result.path.pf = (await ev('window.__scApi.counters()')).pf; result.pfMode = opt('pf', 'dyn'); result.path.stateMarks = st0 && st0.marks;
  result.path.final = { shown: fin, plan: want, matches: JSON.stringify(fin) === JSON.stringify(want), live: (await ev('window.__scApi.counters()')).live, errors: (await ev('window.__scApi.state()')).errors };
  result.path.series = frames.map((f) => [f.t, f.n, f.ok, f.degraded, f.blank, f.shown, f.inflight]);
  process.stderr.write('path: ' + JSON.stringify({ ...result.path, series: undefined }) + '\n');
}
// discard: 決定論的な遅延注入。(A) 取得完了後に不要→結果破棄 (B) 取消し後に同一タイルが再要求→旧要求が新計画へ混入しない (C) モデル生成後に不要→destroy
if (ONLY === 'all' || ONLY === 'discard') {
  await boot('&pre=0&maxlive=0'); const A = 'tiles/t_-4_-2.glb', away = { x: 2000, z: 2000, range: 500, heading: 0 }, home = { x: -2250, z: -750, range: 500, heading: 0 }, east = { x: -1500, z: -750, range: 500, heading: 0 };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms)), D = {}; await ev('window.__scApi.moveTo(' + JSON.stringify(away) + ')'); await ev('window.__scApi.waitIdle(30000)');
  const snap = async () => ({ ...(await ev('window.__scApi.counters()')), live: await ev('window.__scApi.live()'), shown: await ev('window.__scApi.shown()'), prims: await ev('window.__scApi.primCount()') });
  D.base = await snap();
  // (A) 取得完了後 1500ms 遅延 → 到着後(待機中)に視点を外へ → 破棄され、live にも primitives にも残らない
  await ev(`window.__scApi.setDelay({ ['fetch:${A}']: [1500] })`); await ev('window.__scApi.moveTo(' + JSON.stringify(home) + ')'); await wait(1200); await ev('window.__scApi.moveTo(' + JSON.stringify(away) + ')'); await ev('window.__scApi.waitIdle(30000)'); await wait(1800); await ev('window.__scApi.waitIdle(30000)');
  D.A = await snap(); D.A.pass = D.A.lateDropped >= 1 && !D.A.live.includes(A) && D.A.prims === D.base.prims;
  // (B) 同一タイルを「遅延付き要求 → 不要で取消し → 再要求(遅延無し)」: 旧要求は破棄され、最終的に live に A が 1 個だけ(primitives 増分 = live 増分)
  await ev(`window.__scApi.setDelay({ ['fetch:${A}']: [2500] })`); await ev('window.__scApi.moveTo(' + JSON.stringify(home) + ')'); await wait(1000); await ev('window.__scApi.moveTo(' + JSON.stringify(away) + ')'); await wait(400); await ev('window.__scApi.moveTo(' + JSON.stringify(home) + ')');
  await ev('window.__scApi.waitIdle(40000)'); await wait(3000); await ev('window.__scApi.waitIdle(40000)'); D.B = await snap(); const planB = await ev('window.__scApi.plan()'), wantB = [...planB.vis.leaves, ...planB.vis.lods].sort();
  D.B.pass = JSON.stringify(D.B.shown) === JSON.stringify(wantB) && D.B.live.filter((k) => k === A).length === 1 && D.B.prims - D.base.prims === D.B.live.length - D.base.live.length && D.B.errors === 0; D.B.want = wantB;
  // (C) モデル生成後の遅延(model フェーズ)中に不要へ → destroy
  await ev('window.__scApi.moveTo(' + JSON.stringify(away) + ')'); await ev('window.__scApi.waitIdle(30000)'); const before = await snap();
  await ev(`window.__scApi.setDelay({ ['model:${A}']: [1500] })`); await ev('window.__scApi.moveTo(' + JSON.stringify(east) + ')'); await wait(900); await ev('window.__scApi.moveTo(' + JSON.stringify(away) + ')'); await ev('window.__scApi.waitIdle(30000)'); await wait(2200); await ev('window.__scApi.waitIdle(30000)');
  D.C = await snap(); D.C.pass = D.C.lateDropped > before.lateDropped && D.C.prims === before.prims && !D.C.live.includes(A) && D.C.errors === 0;
  result.discard = D; result.discardVerdict = D.A.pass && D.B.pass && D.C.pass ? 'PASS' : 'FAIL'; process.stderr.write('discard: ' + JSON.stringify(D) + '\n');
}
if (OUT) { fs.mkdirSync(path.dirname(OUT), { recursive: true }); fs.writeFileSync(OUT, JSON.stringify(result, null, 1)); }
console.log(JSON.stringify({ ...result, path: result.path && { ...result.path, series: undefined } }, null, 1)); ch.kill('SIGKILL'); srv.close(); process.exit(0);
