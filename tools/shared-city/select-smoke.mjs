// 動的選択の複数視点 smoke: 同一視点で legacy(3D Tiles) と shared(動的選択) の「実描画リーフ/親LOD」「画面端まで含む pick」を比較し、
// 視点移動(pan/zoom/rotate)時の取消し・破棄・LRU・空白(show 中モデル数の最小値)を記録する。品質ゲート: legacy が描画する leaf/LOD を shared が欠落させないこと。
// 使い方: node tools/shared-city/select-smoke.mjs --cesium <dir> --out <json> [--timeout-ms 420000]
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn } from 'node:child_process';
import { createServer } from './serve.mjs';
const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const CES = path.resolve(opt('cesium', '/tmp/cesium-x/package/Build/Cesium')), OUT = opt('out', null); let ch;
setTimeout(() => { process.stderr.write('HARD TIMEOUT\n'); try { ch.kill('SIGKILL'); } catch {} process.exit(2); }, +opt('timeout-ms', 420000)).unref();
export const VIEWS = [
  { name: 'center', x: -2250, z: -750, range: 500, heading: 0 }, { name: 'rot90', x: -2250, z: -750, range: 500, heading: 90 },
  { name: 'pan-east', x: -1500, z: -750, range: 500, heading: 0 }, { name: 'pan-nw', x: -3000, z: -1500, range: 500, heading: 0 },
  { name: 'zoom-out', x: -2250, z: -750, range: 1600, heading: 0 }, { name: 'zoom-in', x: -2250, z: -750, range: 200, heading: 0 },
  { name: 'outside', x: 2000, z: 2000, range: 500, heading: 0 }, { name: 'back-center', x: -2250, z: -750, range: 500, heading: 0 },
];
const { srv } = createServer({ cesiumDir: CES, glbGzip: false, legacyCache: 'vercel' });
await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const BASE = 'http://127.0.0.1:' + srv.address().port;
const port = 9300 + Math.floor(Math.random() * 300), prof = fs.mkdtempSync(path.join(os.tmpdir(), 'scs-'));
ch = spawn(opt('chrome', '/usr/bin/chromium'), [...(a.includes('--gpu') ? ['--ignore-gpu-blocklist'] : ['--headless=new', '--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']), '--no-sandbox', '--disable-gpu-sandbox', '--window-size=1000,700', '--remote-debugging-port=' + port, '--user-data-dir=' + prof, 'about:blank'], { stdio: 'ignore' });
let t; for (let i = 0; i < 60; i++) { try { t = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (t.some((x) => x.type === 'page')) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }
const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
let id = 0; const pend = new Map(); ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { const { res, rej } = pend.get(d.id); pend.delete(d.id); d.error ? rej(new Error(d.error.message)) : res(d.result); } };
const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result.value; };
await send('Page.enable'); await send('Emulation.setDeviceMetricsOverride', { width: 1000, height: 700, deviceScaleFactor: 1, mobile: false });
const split = (arr) => ({ leaves: arr.filter((u) => /^tiles\/t_/.test(u)).map((u) => u.replace('tiles/', '')).sort(), lods: arr.filter((u) => /^lod\//.test(u)).map((u) => u.replace('lod/', '')).sort() });
const result = { when: new Date().toISOString(), gpuClass: a.includes('--gpu') ? 'real-gpu-or-chrome-default (user PC)' : 'headless-swiftshader', modes: { legacy: {}, shared: {} } };
for (const mode of (a.includes('--churn-only') ? [] : ['legacy', 'shared'])) {
  await send('Page.navigate', { url: 'about:blank' }); await new Promise((r) => setTimeout(r, 300));
  await send('Page.navigate', { url: `${BASE}/shared-city-pilot/index.html?mode=${mode}` });
  let st; for (let i = 0; i < 240; i++) { await new Promise((r) => setTimeout(r, 250)); try { st = await ev('window.__scApi && window.__scApi.state()'); } catch { st = null; } if (st && (st.marks.detailStable || st.errors.length)) break; }
  for (const v of VIEWS) {
    const before = await ev('window.__scApi.counters()');
    await ev(`window.__scApi.moveTo(${JSON.stringify({ x: v.x, z: v.z, range: v.range, heading: v.heading })})`);
    // 移動直後〜安定までの「空白」検査: 3 秒間 150ms 間隔で show 中モデル(shared)/選択タイル(legacy)の数を取る
    const minShown = []; for (let i = 0; i < 20; i++) { await new Promise((r) => setTimeout(r, 150)); minShown.push(await ev(mode === 'legacy' ? 'window.__scApi.selected().length' : 'window.__scApi.shown().length')); }
    const shown = await ev('window.__scApi.waitIdle(30000)'); const sel = await ev('window.__scApi.selected()');
    const grid = await ev('window.__scApi.pickEdge()'); const legacyLv = mode === 'shared' && result.modes.legacy[v.name] ? result.modes.legacy[v.name].leaves : []; const onScreen = legacyLv.length ? await ev(`window.__scApi.onScreen(${JSON.stringify(legacyLv)})`) : null; const after = await ev('window.__scApi.counters()');
    result.modes[mode][v.name] = { ...split(mode === 'legacy' ? sel : shown), minShownDuringMove: Math.min(...minShown), pick: grid, legacyLeavesOnScreen: onScreen, counters: after, countersDelta: { aborted: after.aborted - before.aborted, discarded: after.discarded - before.discarded, evicted: after.evicted - before.evicted } };
    process.stderr.write(`${mode} ${v.name}: ${JSON.stringify(split(mode === 'legacy' ? sel : shown))} hits=${grid.filter((g) => g.hit).length}\n`);
  }
  result.modes[mode].errors = (await ev('window.__scApi.state()')).errors;
}
// churn: 取消し/結果破棄/LRU 解放の検証(shared のみ)。maxlive=4・先読み無しで、キャッシュ無効のまま遠い視点を素早く往復し、最後に安定させる
{
  await send('Network.enable'); await send('Network.setCacheDisabled', { cacheDisabled: true }); if (!a.includes('--no-throttle')) await send('Network.emulateNetworkConditions', { offline: false, latency: 120, downloadThroughput: 3 * 1024 * 1024 / 8, uploadThroughput: 1024 * 1024, connectionType: 'cellular4g' }); /* 3 Mbps 相当に絞り、読み込み中の取消し/破棄経路を実際に通す */ await send('Page.navigate', { url: 'about:blank' }); await new Promise((r) => setTimeout(r, 300));
  await send('Page.navigate', { url: `${BASE}/shared-city-pilot/index.html?mode=shared&maxlive=4&pre=0` });
  let st; for (let i = 0; i < 240; i++) { await new Promise((r) => setTimeout(r, 250)); try { st = await ev('window.__scApi && window.__scApi.state()'); } catch { st = null; } if (st && (st.marks.detailStable || st.errors.length)) break; }
  const path2 = [{ x: -1500, z: -750 }, { x: -3000, z: -1500 }, { x: -2250, z: -300 }, { x: -3000, z: -750 }, { x: -1500, z: -1500 }, { x: -2250, z: -750 }];
  for (let r = 0; r < 2; r++) for (const p of path2) { await ev(`window.__scApi.moveTo(${JSON.stringify({ ...p, range: 500, heading: 0 })})`); await new Promise((res) => setTimeout(res, 220)); }
  const shown = await ev('window.__scApi.waitIdle(40000)'), plan = await ev('window.__scApi.plan()'), c = await ev('window.__scApi.counters()');
  const want = [...plan.vis.leaves, ...plan.vis.lods].sort();
  result.churn = { throttled3Mbps: !a.includes('--no-throttle'), maxlive: 4, counters: c, finalShown: shown, finalPlan: want, finalMatchesPlan: JSON.stringify(shown) === JSON.stringify(want), liveWithinBound: c.live <= 4 + want.length, errors: (await ev('window.__scApi.state()')).errors };
  process.stderr.write('churn: ' + JSON.stringify(result.churn) + '\n');
}
if (a.includes('--churn-only')) { if (OUT) fs.writeFileSync(OUT, JSON.stringify({ churn: result.churn }, null, 1)); ch.kill('SIGKILL'); srv.close(); process.exit(0); }
// 比較
result.compare = {}; let allPass = true;
for (const v of VIEWS) {
  const L = result.modes.legacy[v.name], S = result.modes.shared[v.name];
  const missLeaves = L.leaves.filter((x) => !S.leaves.includes(x)), missLods = L.lods.filter((x) => !S.lods.includes(x) && !S.leaves.some(() => false));
  const extraLeaves = S.leaves.filter((x) => !L.leaves.includes(x)), extraLods = S.lods.filter((x) => !L.lods.includes(x));
  const both = L.pick.map((p, i) => [p, S.pick[i]]), hitMiss = both.filter(([l, s]) => l.hit && !s.hit).length, hitExtra = both.filter(([l, s]) => !l.hit && s.hit).length, cidMismatch = both.filter(([l, s]) => l.hit && s.hit && l.cid && s.cid && l.cid !== s.cid).length;
  const pass = !missLeaves.length && !missLods.length && hitMiss === 0 && cidMismatch === 0;
  allPass = allPass && pass;
  result.compare[v.name] = { missOnScreen: Object.fromEntries(missLeaves.map((m) => [m, S.legacyLeavesOnScreen && S.legacyLeavesOnScreen[m]])), pass, missLeaves, missLods, extraLeaves, extraLods, pickGridHits: { legacy: L.pick.filter((p) => p.hit).length, shared: S.pick.filter((p) => p.hit).length, hitMiss, hitExtra, cidMismatch, both: both.filter(([l, s]) => l.hit && s.hit).length } };
}
result.verdict = allPass ? 'PASS' : 'FAIL(leaf-set)'; result.coverageVerdict = Object.values(result.compare).every((c) => c.pickGridHits.hitMiss === 0 && c.pickGridHits.cidMismatch === 0) ? 'PASS(pick coverage 150pt)' : 'FAIL'; result.churnVerdict = result.churn.finalMatchesPlan && result.churn.counters.errors === 0 && (result.churn.counters.evicted > 0) ? 'PASS' : 'CHECK';
if (OUT) { fs.mkdirSync(path.dirname(OUT), { recursive: true }); fs.writeFileSync(OUT, JSON.stringify(result, null, 1)); }
console.log(JSON.stringify({ verdict: result.verdict, coverageVerdict: result.coverageVerdict, churn: result.churn, churnVerdict: result.churnVerdict, compare: result.compare }, null, 1));
ch.kill('SIGKILL'); srv.close(); process.exit(0);
