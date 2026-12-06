// A/B 計測: 従来(legacy)/ 新方式(shared, shared-coarse)。同一端末・同一視点・同一Cesium・同一ブラウザ設定。
// 試行単位: --trials-dir <dir> で 1 試行ごとに JSON 逐次保存(--resume で既存の有効試行をスキップ)、--trial-timeout-ms で試行単位 timeout。--sha で対象SHA記録(既定 git HEAD)。
// 使い方: node tools/shared-city/ab-bench.mjs --cesium /tmp/cesium-x/package/Build/Cesium --runs 5 --out docs/shared-city-foundation/results/ab-headless.json [--chrome /usr/bin/chromium] [--glb-gzip] [--legacy-cache vercel|long] [--gpu]
// 既定は headless + SwiftShader(ソフトウェアGPU)。--gpu で実GPU向け引数(ユーザーPC・headed推奨)。結果 JSON の env.gpuClass で区別する。
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn } from 'node:child_process';
import { createServer } from './serve.mjs';
import { pct, med, saveTrial, loadTrials, hasTrial, aggregate, fairnessReport, leafSet } from './bench-lib.mjs';
import { execSync } from 'node:child_process';
const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; }, has = (k) => a.includes('--' + k);
const RUNS = +opt('runs', 5), CHROME = opt('chrome', '/usr/bin/chromium'), OUT = opt('out', null), CES = path.resolve(opt('cesium', '/tmp/cesium-x/package/Build/Cesium'));
const FRAMES = +opt('frames', 180), HARD_MS = +opt('timeout-ms', 600000); setTimeout(() => { process.stderr.write('HARD TIMEOUT\n'); try { ch.kill('SIGKILL'); } catch {} process.exit(2); }, HARD_MS).unref();
const TRIALS_DIR = opt('trials-dir', null), RESUME = has('resume'), TRIAL_MS = +opt('trial-timeout-ms', 120000), ONLY = opt('only', null);
let TARGET_SHA = opt('sha', null); if (!TARGET_SHA) { try { TARGET_SHA = execSync('git rev-parse HEAD').toString().trim(); } catch { TARGET_SHA = 'unknown'; } }
const MODES = opt('modes', 'legacy,shared,shared-coarse').split(',');
const { srv } = createServer({ cesiumDir: CES, glbGzip: has('glb-gzip'), legacyCache: opt('legacy-cache', 'vercel') });
await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const BASE = 'http://127.0.0.1:' + srv.address().port;
const cdpPort = 9400 + Math.floor(Math.random() * 400), prof = fs.mkdtempSync(path.join(os.tmpdir(), 'scb-'));
const gpuArgs = has('gpu') ? ['--ignore-gpu-blocklist'] : ['--headless=new', '--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const ch = spawn(CHROME, [...gpuArgs, '--no-sandbox', '--disable-gpu-sandbox', '--window-size=1000,700', '--enable-precise-memory-info', '--remote-debugging-port=' + cdpPort, '--user-data-dir=' + prof, 'about:blank'], { stdio: 'ignore' });
let targets; for (let i = 0; i < 60; i++) { try { targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json(); if (targets.some((t) => t.type === 'page')) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }
if (!targets) throw new Error('chrome に接続できません');
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
let id = 0; const pend = new Map(); let onEvent = () => {};
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { const { res, rej } = pend.get(d.id); pend.delete(d.id); d.error ? rej(new Error(d.error.message)) : res(d.result); } else onEvent(d); };
const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result.value; };
await send('Network.enable'); await send('Page.enable'); await send('Performance.enable'); await send('Emulation.setDeviceMetricsOverride', { width: 1000, height: 700, deviceScaleFactor: 1, mobile: false });

let SEL = ''; const SELMODE = opt('sel-mode', 'forced'); // forced=shared に legacy の可視リーフを強制(描画経路比較) / auto=shared 自身の選択方針(実運用相当。リーフ集合は異なり得る)
const GPU_CLASS = has('gpu') ? 'real-gpu-or-chrome-default (user PC)' : 'headless-swiftshader';
async function oneRun(mode, cold) {
  let to; const guard = new Promise((_, rej) => { to = setTimeout(() => rej(new Error('TRIAL TIMEOUT ' + TRIAL_MS + 'ms')), TRIAL_MS); });
  try { return await Promise.race([oneRunInner(mode, cold), guard]); } finally { clearTimeout(to); }
}
async function oneRunInner(mode, cold) {
  const reqs = new Map(); const url = `${BASE}/shared-city-pilot/index.html?mode=${mode}${mode !== 'legacy' && SEL && SELMODE === 'forced' ? '&sel=' + SEL : ''}`;
  onEvent = (d) => {
    const p = d.params; if (!p) return;
    if (d.method === 'Network.requestWillBeSent') reqs.set(p.requestId, { url: p.request.url, bytes: 0, status: 0, cache: false });
    if (d.method === 'Network.responseReceived' && reqs.has(p.requestId)) { const r = reqs.get(p.requestId); r.status = p.response.status; r.cache = !!p.response.fromDiskCache || !!p.response.fromPrefetchCache; r.enc = p.response.headers['content-encoding'] || p.response.headers['Content-Encoding'] || null; }
    if (d.method === 'Network.loadingFinished' && reqs.has(p.requestId)) reqs.get(p.requestId).bytes = p.encodedDataLength;
  };
  if (cold) { await send('Network.clearBrowserCache'); }
  await send('Network.setCacheDisabled', { cacheDisabled: false });
  await send('Page.navigate', { url: 'about:blank' }); await new Promise((r) => setTimeout(r, 300)); reqs.clear();
  const tNav = Date.now(); await send('Page.navigate', { url });
  let st = null; for (let i = 0; i < 240; i++) { await new Promise((r) => setTimeout(r, 250)); try { st = await ev('window.__scApi && window.__scApi.state()'); } catch { st = null; } if (st && (st.marks.detailStable || st.errors.length)) break; }
  const wall = Date.now() - tNav; await new Promise((r) => setTimeout(r, 800));
  const netApp = [...reqs.values()].filter((r) => !r.url.includes('/__cesium/')), netLib = [...reqs.values()].filter((r) => r.url.includes('/__cesium/'));
  const sum = (arr) => arr.reduce((s, r) => s + (r.bytes || 0), 0);
  const heapAfterLoad = (await send('Performance.getMetrics')).metrics.find((m) => m.name === 'JSHeapUsedSize').value;
  // 比較条件の記録(固定視点・orbit 前): 実描画対象と 35 点格子 pick
  const selected = await ev('window.__scApi.selected()'); const pickGrid = await ev('window.__scApi.pickGrid()');
  // 操作: 180 フレーム orbit。その間のフレーム時間
  const frames = await ev('window.__scApi.orbit(' + FRAMES + ')');
  // クリック: 画面内格子で pick。ヒットした点の応答時間中央値
  const picks = await ev(`(async()=>{const o=[];for(const fx of [.3,.4,.5,.6,.7])for(const fy of [.4,.5,.6]){o.push(window.__scApi.pick(innerWidth*fx,innerHeight*fy));}return o;})()`);
  const hits = picks.filter((p) => p.hit);
  const heapAfterOp = (await send('Performance.getMetrics')).metrics.find((m) => m.name === 'JSHeapUsedSize').value;
  const fin = await ev('window.__scApi.state()');
  const shot = (await send('Page.captureScreenshot', { format: 'png' })).data;
  const m = fin.marks;
  return { mode, cold, wallMs: wall, marks: m, appRequests: netApp.length, appNetworkRequests: netApp.filter((r) => !r.cache && r.status !== 304 && r.bytes > 0).length, appCacheOr304: netApp.filter((r) => r.cache || r.status === 304).length, appBytes: sum(netApp), libBytes: sum(netLib), libRequests: netLib.length,
    longTasks: fin.longtasks.length, longTaskMs: fin.longtasks.reduce((s, t) => s + t.d, 0), frameMsP50: pct(frames, 0.5), frameMsP95: pct(frames, 0.95), fpsMedian: frames.length ? +(1000 / pct(frames, 0.5)).toFixed(1) : null, frameCount: frames.length,
    pickHits: hits.length, pickMsMedian: med(hits.map((h) => h.ms)), pickCid: hits.filter((h) => h.cid).length, heapMBLoad: +(heapAfterLoad / 1048576).toFixed(1), heapMBAfterOp: +(heapAfterOp / 1048576).toFixed(1),
    selected, pickGrid, tileRequests: netApp.filter((r) => /\/(tiles|lod)\//.test(r.url)).map((r) => r.url.split('/').slice(-2).join('/').split('?')[0]).sort(), leaves: fin.leaves, loaded: fin.loaded.map((l) => l.src), errors: fin.errors, fallbacks: fin.fallbacks, _shot: shot };
}
const rows = []; const shots = {}; const prior = TRIALS_DIR && RESUME ? loadTrials(TRIALS_DIR, { sha: TARGET_SHA }) : []; rows.push(...prior);
// 従来方式の可視リーフ集合を先に取得 → 新方式の選択範囲を同一集合に固定(同一データ範囲の A/B)。再開時は leaves.json を再利用
const leavesFile = TRIALS_DIR ? path.join(TRIALS_DIR, 'leaves.json') : null;
if (RESUME && leavesFile && fs.existsSync(leavesFile)) SEL = JSON.parse(fs.readFileSync(leavesFile, 'utf8')).sel;
else { const probe = await oneRun('legacy', true); delete probe._shot; const finalLeaves = leafSet(probe.selected); if (!finalLeaves.length) throw new Error('legacy の最終描画リーフが取得できない: ' + JSON.stringify(probe.errors)); SEL = finalLeaves.join(','); /* 累積の tileVisible 履歴(読み込み中に一瞬可視になった葉を含む)ではなく、詳細安定後に実際に選択・描画されているリーフを基準にする */ if (leavesFile) { fs.mkdirSync(TRIALS_DIR, { recursive: true }); fs.writeFileSync(leavesFile, JSON.stringify({ sel: SEL, targetSha: TARGET_SHA })); } }
process.stderr.write('legacy leaves=' + SEL + ' sha=' + TARGET_SHA + ' resumed=' + prior.length + '\n');
for (const mode of MODES) {
  for (const cold of [true, false]) {
    if (ONLY && ONLY !== `${mode}/${cold ? 'cold' : 'warm'}`) continue;
    // warm の前に 1 回 cold 相当で温める(キャッシュ生成)。warm 計測は RUNS 回(既に全て揃っていれば省略)
    if (!cold && Array.from({ length: RUNS }, (_, i) => i + 1).some((n) => !hasTrial(rows, mode, false, n))) { try { await oneRun(mode, true); } catch (e) { process.stderr.write('warmup failed: ' + e.message + '\n'); } }
    for (let i = 1; i <= RUNS; i++) {
      if (hasTrial(rows, mode, cold, i)) { process.stderr.write(`${mode} ${cold ? 'cold' : 'warm'} #${i}: skip(既存)\n`); continue; }
      let r; const t0 = Date.now();
      try { r = await oneRun(mode, cold); shots[mode] = shots[mode] || r._shot; delete r._shot; r.timedOut = false; }
      catch (e) { r = { mode, cold, wallMs: Date.now() - t0, marks: {}, errors: [String(e.message)], timedOut: /TIMEOUT/.test(e.message), loaded: [], leaves: [] }; }
      Object.assign(r, { comparison: SELMODE === 'forced' ? 'forced-same-leaves' : 'realistic-auto', trial: i, targetSha: TARGET_SHA, gpuClass: GPU_CLASS, savedAt: new Date().toISOString() });
      if (TRIALS_DIR) saveTrial(TRIALS_DIR, r); rows.push(r);
      process.stderr.write(`${mode} ${cold ? 'cold' : 'warm'} #${i}: first=${r.marks.firstBuilding} stable=${r.marks.detailStable} bytes=${r.appBytes} p95=${r.frameMsP95}${r.timedOut ? ' TIMEOUT' : ''}\n`);
    }
  }
}
const agg = aggregate(rows, MODES);
const fairness = fairnessReport(rows, MODES);
const result = { comparison: SELMODE, fairness, targetSha: TARGET_SHA, env: { when: new Date().toISOString(), gpuClass: has('gpu') ? 'real-gpu-or-chrome-default (user PC)' : 'headless-swiftshader (software GL: FPS/frame time は実GPUの値ではない)', chrome: opt('chrome', '/usr/bin/chromium'), cpus: os.cpus().length, cpuModel: os.cpus()[0].model, node: process.version, viewport: '1000x700', runsPerCell: RUNS, glbGzip: has('glb-gzip'), legacyCache: opt('legacy-cache', 'vercel'), cesium: '1.121.1 (localhost 配信。両方式共通。appBytes から除外)', server: 'localhost loopback(帯域/RTT 無制限 → 転送時間差は過小評価)' }, agg, legacyLeaves: SEL.split(','), leafSetEqual: Object.fromEntries(MODES.filter((m) => m !== 'legacy').map((m) => [m, rows.filter((r) => r.mode === m && !r.timedOut && r.loaded.length).every((r) => JSON.stringify(r.loaded.filter((x) => /^tiles\//.test(x)).map((x) => x.split('/').pop()).sort()) === JSON.stringify([...SEL.split(',')].sort()))])), rows };
if (OUT) { fs.mkdirSync(path.dirname(OUT), { recursive: true }); fs.writeFileSync(OUT, JSON.stringify(result, null, 1)); for (const [m, s] of Object.entries(shots)) fs.writeFileSync(OUT.replace(/\.json$/, `-${m}.png`), Buffer.from(s, 'base64')); }
console.log(JSON.stringify({ agg, fairness }, null, 1));
ch.kill('SIGKILL'); srv.close(); process.exit(0);
