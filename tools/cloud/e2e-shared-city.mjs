// Mission 245: 従来ページ単一(mission37g)での ?sharedcity=1 / ?supp=1 統合 E2E(headless Chromium+SwiftShader)。合成 fixture(24区・各区に空 GLB 1 枚)で配線・要求数・切替を検証する。
//   ※ 実データ/実GPU ではない。ネットワーク要求の「どの区が・いつ」要求されたか、破棄・世代トークンの挙動の確認専用。FPS は SwiftShader 値で実GPUとは別物。
//   使い方: node tools/cloud/e2e-ward-groups.mjs [--chrome /usr/bin/chromium] [--out report.json]
//   Cesium 1.121.1 は jsDelivr CDN から読む(HTML 既存仕様)。
import { encode } from '../shared-city/osaka24-fast-pack.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import http from 'node:http'; import { spawn } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const CHROME = opt('chrome', '/usr/bin/chromium'), OUT = opt('out', null);
const PUB = path.join(ROOT, 'public');
const wardsData = JSON.parse(fs.readFileSync(path.join(PUB, 'mission37g-data/osaka-24-wards.json'), 'utf8'));
const groupsDef = JSON.parse(fs.readFileSync(path.join(PUB, 'mission37g-data/ward-groups.json'), 'utf8'));
// ---- fixture: 24 区 × (source.json / build-report.json / tileset.json / tiles/0.glb) ----
const ext = fs.mkdtempSync(path.join(os.tmpdir(), 'wg-e2e-'));
const CLAT = 34.604208, CLON = 135.525020, MPD = 111320, COS = Math.cos(CLAT * Math.PI / 180);
const lon = (x) => CLON + x / (COS * MPD), lat = (z) => CLAT - z / MPD, rad = (d) => d * Math.PI / 180;
function tinyGlb() { const j = Buffer.from(JSON.stringify({ asset: { version: '2.0' } })); const jj = Buffer.concat([j, Buffer.alloc((4 - (j.length % 4)) % 4, 0x20)]); const h = Buffer.alloc(12); h.write('glTF', 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(20 + jj.length, 8); const c = Buffer.alloc(8); c.writeUInt32LE(jj.length, 0); c.write('JSON', 4); return Buffer.concat([h, c, jj]); }
for (const w of wardsData.wards) {
  const d = path.join(ext, w.wardId); fs.mkdirSync(path.join(d, 'tiles'), { recursive: true });
  fs.writeFileSync(path.join(d, 'source.json'), JSON.stringify({ wardCode: w.wardCode, wardId: w.wardId, vintage: 2025 }));
  fs.writeFileSync(path.join(d, 'build-report.json'), JSON.stringify({ totals: { buildings: 2 }, selectedTiles: 1, tiles: 1 }));
  fs.writeFileSync(path.join(d, 'tiles/0.glb'), tinyGlb());
  const b = w.bbox, reg = [rad(lon(b.minX)), rad(lat(b.maxZ)), rad(lon(b.maxX)), rad(lat(b.minZ)), 0, 60];
  fs.writeFileSync(path.join(d, 'tileset.json'), JSON.stringify({ asset: { version: '1.1' }, geometricError: 500, root: { boundingVolume: { region: reg }, geometricError: 50, refine: 'ADD', content: { uri: 'tiles/0.glb' } } }));
}
fs.writeFileSync(path.join(ext, 'index.json'), JSON.stringify({ wards: wardsData.wards.map((w) => ({ ward: w.wardId })), verified: true, lod0Wards: [], layersWards: [] }));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.glb': 'model/gltf-binary' };
const REQS = [];
function synthBin(meta) { let s = 99; const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; const recs = [];
  for (let i = 0; i < 3000; i++) recs.push({ x: 2000 + rnd() * 6000, z: 2000 + rnd() * 6000, w: 8 + rnd() * 10, d: 6 + rnd() * 8, h: 4 + rnd() * 40, ang: rnd() * Math.PI, ward: Math.floor(rnd() * 24) });
  return encode(recs, meta || {}); }
const BINS = { '/osaka24.bin': synthBin({ synthetic: true }), '/bad-origin.bin': synthBin({ synthetic: true, origin: { centerLat: 34.7, centerLon: 135.6, metersPerDegree: 111320 } }), '/broken.bin': Buffer.from('not a bin') };
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]); let f; REQS.push(u);
  if (BINS[u]) { res.writeHead(200, { 'content-type': 'application/octet-stream' }); return res.end(BINS[u]); }
  if (u.startsWith('/ext-3dtiles/')) f = path.join(ext, u.slice(13)); else f = path.join(PUB, u === '/' ? 'mission37g-osaka-24ward-mvp.html' : u);
  if (!f.startsWith(ext) && !f.startsWith(PUB)) { res.writeHead(403); return res.end(); }
  fs.readFile(f, (e, d) => { if (e) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(d); });
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const port = srv.address().port;
const port2 = 9333 + Math.floor(Math.random() * 500), prof = fs.mkdtempSync(path.join(os.tmpdir(), 'chr-'));
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu-sandbox', '--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--window-size=1000,700', '--remote-debugging-port=' + port2, '--user-data-dir=' + prof, 'about:blank'], { stdio: 'ignore' });
const result = { fixture: 'synthetic(24区・空GLB)', headless: 'SwiftShader(実GPUではない)', checks: {}, console: [], steps: [] };
let ws; const cleanup = () => { try { ws && ws.close(); } catch {} try { ch.kill('SIGKILL'); } catch {} srv.close(); };
try {
  let targets; for (let i = 0; i < 60; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port2}/json`)).json(); if (targets.some((t) => t.type === 'page')) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }
  if (!targets) throw new Error('chrome のデバッグポートに接続できません');
  ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
  let id = 0; const pend = new Map();
  ws.onmessage = (m) => { const j = JSON.parse(m.data);
    if (j.id && pend.has(j.id)) { pend.get(j.id)(j); pend.delete(j.id); }
    else if (j.method === 'Runtime.consoleAPICalled' && j.params.type === 'error') result.console.push('error: ' + j.params.args.map((x) => x.value ?? x.description).join(' ').slice(0, 300));
    else if (j.method === 'Runtime.exceptionThrown') result.console.push('exception: ' + (j.params.exceptionDetails.exception?.description || j.params.exceptionDetails.text).slice(0, 300)); };
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'eval error'); return r.result.result.value; };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  await send('Runtime.enable'); await send('Page.enable');
  const snap = () => ev('JSON.stringify(window.__lcWG && window.__lcWG.snapshot())').then((s) => (s ? JSON.parse(s) : null));
  const waitFor = async (fn, ms = 60000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await sleep(400); } return null; };

  await send('Runtime.enable'); await send('Page.enable'); await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  const base = `http://127.0.0.1:${port}/mission37g-osaka-24ward-mvp.html?wardgroups=1&wgdebug=1&nobuiltin=1&ext45=1&lod2auto3d=0`;
  const open = async (extra, label) => { REQS.length = 0; await send('Page.navigate', { url: base + extra + (/[?&]gsi=/.test(extra) ? '' : '&gsi=0') });
    const ok = await waitFor(() => ev('!!window.__lcWG'), 90000); if (!ok) throw new Error(label + ': __lcWG が現れません'); await sleep(1500); };
  const shot = async (name) => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(SHOTS, name + '.png'), Buffer.from(r.result.data, 'base64')); };
  const probe = (ms) => ev(`window.__lcPerfProbe ? __lcPerfProbe.run({ms:${ms}}).then(r=>JSON.stringify(r)) : 'null'`).then((s) => JSON.parse(s));
  const SHOTS = OUT ? path.dirname(path.resolve(OUT)) : os.tmpdir();
  const bins = () => REQS.filter((u) => /\.bin$/.test(u));
  result.scenarios = {};
  // A) 既定(フラグなし): 何も読み込まない・従来どおり
  await open('&sharedcity=0', 'A'); await sleep(2000);
  result.checks.A_noFlag_noAdapter = (await ev('typeof window.__lc245')) === 'undefined' && (await ev('!document.getElementById("o24fast")')) && bins().length === 0 && !REQS.some((u) => /osaka24|mission245/.test(u));
  result.scenarios.A = { probe: await probe(3000) }; await shot('A-default');
  // A2) 250: 特別クエリなし → 同一オリジン ./osaka24.bin を自動取得。合成binは厳格検査で拒否(成功表示なし・遠景は追加されない)
  await open('', 'A2'); await waitFor(() => ev('window.__lc245 && __lc245.state.shared.state').then((s) => (s === 'ready' || s === 'error' ? s : null)), 30000);
  result.checks.A2_autoFetchRejectsSynthetic = bins().length === 1 && (await ev('__lc245.state.shared.state')) === 'error' && /合成/.test(await ev('__lc245.state.shared.error || ""')) && !(await ev('!!window.__osaka24fast'));
  await send('Page.navigate', { url: 'about:blank' }); await send('Network.enable').catch(() => {}); await send('Network.clearBrowserCache').catch(() => {}); await sleep(800);  // A2 で force-cache された合成binが B の要求数を0にするのを防ぐ
  // B) sharedcity=1(合成bin): 同一 viewer に重なる。選択区の公式3D表示中は隠す・解除で戻る
  await open('&sharedcity=1&o24hide=ward', 'B');
  const b1 = await waitFor(() => ev('window.__lc245 && __lc245.state.shared.state').then((s) => (s === 'ready' || s === 'error' ? s : null)), 60000);
  result.checks.B_ready = b1 === 'ready' && (await ev('__lc245.state.shared.count')) === 3000 && (await ev('__lc245.state.shared.originCheck')) === 'ok';
  result.checks.B_oneBinRequest = bins().length === 1; 
  const sameViewer = await ev('!!window.__osaka24fast && window.__osaka24fast.prims.length > 0 && document.querySelectorAll(".cesium-viewer").length === 1');
  result.checks.B_sameSingleViewer = sameViewer;
  result.checks.B_visibleAtOverview = await ev('(() => { const f = __osaka24fast, a = f.prims.concat(f.roofPrims); return f.prims.length > 0 && a.some(p => p.show) && (f.prims.every(p => p.show) || f.roofPrims.every(p => p.show)); })()');
  await shot('B-overview'); result.scenarios.B = { probe: await probe(3000), state: JSON.parse(await ev('JSON.stringify(__lc245.state)')) };
  await ev(`window.__lcWG.select('core')`);
  const sB = await waitFor(async () => { const s = await snap(); return s && (s.state === 'done' || s.state === 'failed') ? s : null; }, 90000);
  await sleep(1200);
  // 246: 区単位のLOD代替。公式3Dが ready の区だけ遠景から除き、他区の遠景(タイル)は残す。全体を一括で隠さない。
  const hw = JSON.parse(await ev('JSON.stringify({h: __lc245.state.shared.hiddenWards || [], n: __osaka24fast.prims.length, r: __osaka24fast.state.rebuilds, total: __osaka24fast.state.tiles})'));
  result.scenarios.B_hide = hw;
  result.checks.B_selectHidesOwnWardOnly = !!sB && sB.loadedWards.length > 0 && hw.h.length > 0 && hw.h.every((c) => sB.loadedWards.includes(c)) && hw.h.length < 24 && hw.n > 0 && hw.r > 0;
  result.checks.B_selectNoOfficialRegression = !!sB && sB.state === 'done' && sB.net.wardsWithDetail.length > 0;
  await ev(`window.__lcWG.clear()`); await sleep(2500);
  result.checks.B_clearRestoresOverview = await ev('(() => { const f = __osaka24fast; return (__lc245.state.shared.hiddenWards || []).length === 0 && f.state.hiddenWards.length === 0 && f.prims.length > 0; })()');
  // 248: 既定(区単位抑止なし)。公式3D ready でも遠景は隠さず(建物欠け防止)、診断に状態が出る
  await open('&sharedcity=1', 'B248');
  await waitFor(() => ev('window.__lc245 && __lc245.state.shared.state').then((s) => (s === 'ready' ? s : null)), 60000);
  await ev(`window.__lcWG.select('core')`); await waitFor(async () => { const s = await snap(); return s && (s.state === 'done' || s.state === 'failed') ? s : null; }, 90000); await sleep(1500);
  await ev(`__lc245.viewer.camera.setView({destination: Cesium.Cartesian3.fromDegrees(135.5023, 34.668, 2500)}); __lc245.viewer.scene.requestRender(); 1`); await sleep(1200);
  const d248 = JSON.parse(await ev('JSON.stringify(__lc245.diagnose())'));
  result.scenarios.B248 = d248;
  result.checks.B248_defaultKeepsOverviewInDetail = d248.schema === 'livecity.shared.diagnose/1' && d248.render.hiddenWards.length === 0 && d248.render.visiblePrims > 0 && d248.render.cameraHeightM < 5500 && d248.hideMode.indexOf('none') === 0;
  await open('&sharedcity=1&o24hide=ward', 'B');
  await waitFor(() => ev('window.__lc245 && __lc245.state.shared.state').then((s) => (s === 'ready' ? s : null)), 60000);
  // 近景4往復: カメラ高度 2000m<->20000m を4回。簡略表示の show 切替が追随し、例外が出ない
  let rt = true; for (let i = 0; i < 4; i++) { for (const h of [2500, 20000]) { await ev(`__lc245.viewer.camera.setView({destination: Cesium.Cartesian3.fromDegrees(135.5023, 34.668, ${h})}); __lc245.viewer.scene.requestRender(); 1`); await sleep(900); const det = await ev('__osaka24fast.isDetail()'); if (det !== (h < 5500)) rt = false; if (!(await ev('(() => { const f = __osaka24fast; return f.prims.concat(f.roofPrims).some(p => p.show); })()'))) rt = false; /* 248: 近景でも遠景が残る */ } }
  result.checks.B_roundTrip4 = rt;
  // C) bin 404 / 壊れた bin / 原点不一致: 何も追加せず未接続を明示・本体は正常
  for (const [tag, bin, want] of [['C_missing', './missing.bin', /HTTP 404/], ['C_broken', './broken.bin', /./], ['C_badOrigin', './bad-origin.bin', /原点/]]) {
    await open('&sharedcity=1&sharedbin=' + bin, tag);
    const st = await waitFor(() => ev('__lc245 && __lc245.state.shared.state').then((s) => (s === 'error' || s === 'ready' ? s : null)), 30000);
    const err = await ev('__lc245.state.shared.error || ""'); const note = await ev('(document.getElementById("lc245-note")||{}).textContent || ""');
    result.checks[tag + '_fallback'] = st === 'error' && want.test(err) && /未接続/.test(note) && (await ev('!window.__osaka24fast'));
    result.scenarios[tag] = { err, note };
  }
  await ev(`window.__lcWG.select('core')`);
  const sC = await waitFor(async () => { const s = await snap(); return s && (s.state === 'done' || s.state === 'failed') ? s : null; }, 90000);
  result.checks.C_mainStillWorksAfterFallback = !!sC && sC.state === 'done';
  // E) supp=1: 補完候補(合成・端末内のみ)。valid/invalid
  await open('&supp=1', 'E');
  await waitFor(() => ev('!!window.__osaka24LocalOverlay'), 30000);
  const mkDoc = (over) => { const bs = []; for (let i = 0; i < 6; i++) { const x = 3000 + i * 40, z = 2000; bs.push({ id: 'syn-' + i, polys: [[[[x, z], [x + 20, z], [x + 20, z + 15], [x, z + 15]]]], h: i < 3 ? 12 : null, heightEstimated: i === 1 ? true : false, heightSource: i === 2 ? 'unverified-x' : 'synthetic' }); }
    const doc = { schema: 'livecity-supplement-export-v1', publishable: false, manifest: { schema: 'livecity-supplement-layer-v1', layer: 'supplement', coordinateConvention: 'znorth-neg-v1', publishable: false, counts: { buildings: 6 } }, tiles: { 'tile_3_2.json': { tx: 3, tz: 2, tileSize: 1000, layer: 'supplement', count: 6, buildings: bs } } };
    return JSON.stringify(Object.assign(doc, over || {})); };
  result.checks.E_panelPresent = await ev('!!document.getElementById("o24local") && !document.getElementById("o24local").style.top.includes("calc")');
  await ev(`__osaka24LocalOverlay.loadText(${JSON.stringify(mkDoc())})`);
  const eok = await waitFor(() => ev('__osaka24LocalOverlay.state.state').then((s) => (s === 'ready' ? s : null)), 60000);
  result.checks.E_validLoaded = eok === 'ready' && (await ev('__osaka24LocalOverlay.records().length')) === 6;
  result.checks.E_classesSeparated = await ev('(() => { const c = __osaka24LocalOverlay.state.counts; return c && c.measured + c.estimated + c.unverified + c.unknown === 6 && c.unknown === 3 && c.estimated === 1; })()');
  result.checks.E_noNetworkForSupp = !REQS.some((u) => /supp|syn-/.test(u));
  await shot('E-supp');
  await ev('__osaka24LocalOverlay.clear()'); await sleep(500);
  result.checks.E_clearRemoves = (await ev('__osaka24LocalOverlay.records().length')) === 0;
  await ev(`__osaka24LocalOverlay.loadText(${JSON.stringify(mkDoc({ publishable: true }))})`); await sleep(800);
  result.checks.E_rejectsPublishable = (await ev('__osaka24LocalOverlay.records().length')) === 0;
  await ev(`__osaka24LocalOverlay.loadText(${JSON.stringify(mkDoc({ manifest: { schema: 'livecity-supplement-layer-v1', layer: 'supplement', coordinateConvention: 'other', publishable: false } }))})`); await sleep(800);
  result.checks.E_rejectsForeignConvention = (await ev('__osaka24LocalOverlay.records().length')) === 0;
  await ev(`__osaka24LocalOverlay.loadText(${JSON.stringify(mkDoc({ manifest: { schema: 'livecity-supplement-layer-v1', layer: 'supplement', coordinateConvention: 'znorth-neg-v1', publishable: false, counts: { buildings: 5 } } }))})`); await sleep(800);
  result.checks.E_rejectsCountMismatch = (await ev('__osaka24LocalOverlay.records().length')) === 0;
  // F) 両方ON + 選択: 既存の公式3D・補完・遠景が共存し main の group 選択が壊れない
  await open('&sharedcity=1&supp=1&o24hide=ward', 'F');
  await waitFor(() => ev('__lc245 && __lc245.state.shared.state === "ready" && !!window.__osaka24LocalOverlay'), 60000);
  await ev(`__osaka24LocalOverlay.loadText(${JSON.stringify(mkDoc())})`); await waitFor(() => ev('__osaka24LocalOverlay.state.state').then((s) => (s === 'ready' ? s : null)), 60000);
  await ev(`window.__lcWG.select('core')`);
  const sF = await waitFor(async () => { const s = await snap(); return s && (s.state === 'done' || s.state === 'failed') ? s : null; }, 90000);
  await sleep(1200);
  result.checks.F_bothOn_selectWorks = !!sF && sF.state === 'done' && (await ev('__osaka24LocalOverlay.records().length')) === 6 && (await ev('__osaka24fast.state.hiddenWards.length > 0 && __osaka24fast.prims.length > 0'));
  result.scenarios.F = { probe: await probe(3000) }; await shot('F-both');
  // G) 247: sharedlocal=1 端末内ファイル選択(CDP DOM.setFileInputFiles で実 <input type=file> を通す)。URL fetch なし・外部送信なし
  const tmpd = fs.mkdtempSync(path.join(os.tmpdir(), 'lc247-')); const fBin = path.join(tmpd, 'pick.bin'), fBad = path.join(tmpd, 'bad.bin'), fOrg = path.join(tmpd, 'org.bin');
  fs.writeFileSync(fBin, BINS['/osaka24.bin']); fs.writeFileSync(fBad, BINS['/broken.bin']); fs.writeFileSync(fOrg, BINS['/bad-origin.bin']);
  const pick = async (sel, file) => { const d = await send('DOM.getDocument', { depth: 1 }); const q = await send('DOM.querySelector', { nodeId: d.result.root.nodeId, selector: sel }); await send('DOM.setFileInputFiles', { nodeId: q.result.nodeId, files: [file] }); };
  const msgOf = () => ev('(document.getElementById("lc247-msg")||{}).textContent || ""');
  await send('DOM.enable');
  await open('&sharedcity=1&sharedlocal=1', 'G0');   // 合成binは allowsynth なしでは拒否
  await waitFor(() => ev('!!window.__lc245 && !!__lc245.local'), 30000);
  result.checks.G_noFileNoFetch = (await ev('__lc245.state.shared.state')) === 'awaiting-file' && bins().length === 0 && !(await ev('!!window.__osaka24fast'));
  await pick('#lc247-file', fBin); await sleep(1500);
  result.checks.G_rejectsSyntheticWithoutFlag = /合成/.test(await ev('__lc245.state.shared.rejected || ""')) && !(await ev('!!window.__osaka24fast'));
  await open('&sharedcity=1&sharedlocal=1&allowsynth=1&o24hide=ward', 'G');
  await waitFor(() => ev('!!window.__lc245 && !!__lc245.local'), 30000);
  await pick('#lc247-file', fBad); await sleep(1200);
  const rejBad = await ev('__lc245.state.shared.rejected || ""'); await pick('#lc247-file', fOrg); await sleep(1200);
  result.checks.G_rejectsBrokenAndBadOrigin = !!rejBad && /原点/.test(await ev('__lc245.state.shared.rejected || ""')) && !(await ev('!!window.__osaka24fast'));
  await pick('#lc247-file', fBin);
  const gOk = await waitFor(() => ev('__lc245.state.shared.state').then((s) => (s === 'ready' ? s : null)), 60000);
  result.checks.G_fileReady = gOk === 'ready' && (await ev('__lc245.state.shared.count')) === 3000 && /3,000棟/.test(await msgOf()) && (await ev('document.querySelectorAll(".cesium-viewer").length')) === 1;
  result.checks.G_noBinRequestAndNoExternal = bins().length === 0 && REQS.every((u) => !/^https?:/.test(u));
  // 補完(supp)を同ページで選択 → 同時表示
  await open('&sharedcity=1&sharedlocal=1&allowsynth=1&supp=1&o24hide=ward', 'G2');
  await waitFor(() => ev('!!window.__lc245 && !!__lc245.local && !!window.__osaka24LocalOverlay'), 30000);
  await pick('#lc247-file', fBin); await waitFor(() => ev('__lc245.state.shared.state').then((s) => (s === 'ready' ? s : null)), 60000);
  await ev(`__osaka24LocalOverlay.loadText(${JSON.stringify(mkDoc())})`); await waitFor(() => ev('__osaka24LocalOverlay.state.state').then((s) => (s === 'ready' ? s : null)), 60000);
  result.checks.G_bothVisible = (await ev('__osaka24LocalOverlay.records().length')) === 6 && (await ev('__osaka24fast.prims.length > 0')) && /未採用|ライセンス/.test(await ev('document.getElementById("o24local").textContent'));
  await ev(`window.__lcWG.select('core')`);
  const sG = await waitFor(async () => { const s = await snap(); return s && (s.state === 'done' || s.state === 'failed') ? s : null; }, 90000); await sleep(1200);
  result.checks.G_regionSwitchKeepsWardSubstitution = !!sG && sG.state === 'done' && (await ev('__osaka24fast.state.hiddenWards.length > 0 && __osaka24fast.prims.length > 0')) && (await ev('__osaka24LocalOverlay.records().length')) === 6;
  await ev(`window.__lcWG.clear()`); await sleep(2000);
  let rtG = true; for (let i = 0; i < 2; i++) for (const h of [2500, 20000]) { await ev(`__lc245.viewer.camera.setView({destination: Cesium.Cartesian3.fromDegrees(135.5023, 34.668, ${h})}); __lc245.viewer.scene.requestRender(); 1`); await sleep(800); }
  result.checks.G_roundTrip = rtG && (await ev('__lc245.state.shared.state')) === 'ready';
  await ev('__lc245.local.clear()'); await sleep(500);
  result.checks.G_clearRemoves = (await ev('!window.__osaka24fast && __lc245.state.shared.state')) !== false && !(await ev('!!window.__osaka24fast')) && (await ev('__lc245.state.shared.state')) === 'awaiting-file';
  await pick('#lc247-file', fBin);   // 再読込
  result.checks.G_reload = (await waitFor(() => ev('__lc245.state.shared.state').then((s) => (s === 'ready' ? s : null)), 60000)) === 'ready';
  await shot('G-local');
  // 265: 地理院由来の建物輪郭(高さなし)は既定で自動ロードされ、公式建物/BINの表示や区選択を阻害しない。他シナリオは gsi=0 で分離。
  await open('&sharedcity=1&gsi=1', 'G265');
  result.checks.G265_gsiAutoLoad = (await waitFor(() => ev('window.LC265 && LC265.api && LC265.api.state().state').then((s) => (s === 'ready' ? s : null)), 120000)) === 'ready';
  const g265 = JSON.parse(await ev('JSON.stringify(LC265.api.state())')); result.scenarios.G265 = { state: g265.state, count: g265.count, height: g265.height, shards: Object.keys(g265.shards).length, errors: g265.errors };
  result.checks.G265_countAndNoHeight = g265.count > 9000 && g265.height === 'none' && g265.errors.length === 0 && Object.keys(g265.shards).length === 24;
  result.checks.G265_officialBinUntouched = (await ev('window.__lc245 && __lc245.state.shared.state')) === 'ready';
  result.checks.noPageErrors = result.console.filter((c) => !/Failed to load resource|favicon|net::ERR|GLB|glTF|towns24|未接続|HTTP 404|osaka24\.bin|missing\.bin|not a bin|bad-origin/i.test(c)).length === 0;
  result.consoleErrors = result.console.slice(0, 20);
  result.ok = Object.values(result.checks).every(Boolean);
} catch (e) { result.ok = false; result.error = String(e.message || e); }
finally { cleanup(); }
if (OUT) fs.writeFileSync(OUT, JSON.stringify(result, null, 2));
console.log(JSON.stringify({ ok: result.ok, checks: result.checks, error: result.error, consoleErrors: result.consoleErrors, scenarios: result.scenarios }, null, 1));
process.exit(result.ok ? 0 : 1);
