#!/usr/bin/env node
// 大阪市24区 全域プレビュー(public/osaka24-official-preview.html)の実ブラウザ検証。集計のみ出力（座標・画像は保存しない）。
//   node tools/shared-city/osaka24-preview-check.mjs --out <新規json> [--serve-only --port 8765]
// 127.0.0.1 限定の静的サーバ(public/ のうち当該 HTML のみ)。外部通信は Cesium(jsDelivr) と PLATEAU 公式配信(GET のみ)。
import fs from 'node:fs'; import http from 'node:http'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { launchBrowser } from '../lib/cdp-browser.js';
const a = process.argv.slice(2); const opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const pub = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public');
const file = path.join(pub, 'osaka24-official-preview.html');
const srv = http.createServer((q, r) => {
  const u = new URL(q.url, 'http://x').pathname;
  if (u === '/' || u === '/osaka24-official-preview.html') { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); return r.end(fs.readFileSync(file)); }
  r.writeHead(404); r.end();
});
await new Promise((r) => srv.listen(Number(opt('port', 0)), '127.0.0.1', r));
const port = srv.address().port, url = `http://127.0.0.1:${port}/osaka24-official-preview.html`;
if (a.includes('--serve-only')) { console.log('open: ' + url); await new Promise(() => {}); }
const out = opt('out'); if (!out || fs.existsSync(out)) { console.error('need new --out'); process.exit(2); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const R = { when: new Date().toISOString(), gpuClass: 'headless-swiftshader(実GPU未検証)', data: 'PLATEAU 大阪市 2025 建築物モデル LOD1 公式配信(直接ストリーム)', jsErrors: 0, steps: {}, wards: null };
const b = await launchBrowser({ width: 1280, height: 800 }); const page = b.page;
page.on('Runtime.exceptionThrown', () => { R.jsErrors++; });
const ev = (js) => page.evaluate(js);
try {
  const t0 = Date.now();
  await page.send('Page.navigate', { url });
  for (let i = 0; i < 90 && !(await ev('!!window.__osaka24').catch(() => false)); i++) await sleep(1000);
  R.steps.viewerStartMs = Date.now() - t0;
  let fb = null; for (let i = 0; i < 150; i++) { fb = await ev('window.__firstBuilding ?? null'); if (fb != null) break; await sleep(500); }
  R.steps.firstBuildingMs = fb; R.steps.firstBuildingWall = Date.now() - t0;
  for (let i = 0; i < 60; i++) { const s = await ev('window.__osaka24.stats()'); if (s.allRootsMs) break; await sleep(1000); }
  await sleep(Number(opt('overview-wait', 40000))); // 全域で読込が進む時間
  const snap = async (k) => { const s = await ev('window.__osaka24.stats()'); R.steps[k] = { loaded: s.wards.filter((w) => w.loaded).length, withTiles: s.wards.filter((w) => w.firstMs != null).length, error: s.wards.filter((w) => w.status === 'error').length, failedTiles: s.wards.reduce((x, w) => x + w.failed, 0) }; return s; };
  const sAll = await snap('overview');
  const sel = await ev(`(()=>{const o={};const T=window.__osaka24.tsets;for(const c in T)o[c]=T[c].statistics.numberOfFeaturesSelected||0;return o})()`);
  R.wards = sAll.wards.map((w) => ({ code: w.code, status: w.status, hasBuildings: w.firstMs != null, loaded: w.loaded, failed: w.failed, featuresSelectedAtOverview: sel[w.code] || 0 }));
  R.steps.overviewWardsWithFeatures = R.wards.filter((w) => w.featuresSelectedAtOverview > 0).length;
  // 全域で描画された primitive 数（ward 毎 tileset の可視タイル/建物数）
  R.steps.overviewVisible = await ev(`(()=>{let t=0,f=0;const T=window.__osaka24.tsets;for(const c in T){t+=T[c].statistics.numberOfTilesWithContentReady||0;f+=T[c].statistics.numberOfFeaturesSelected||0;}return {tilesReady:t,features:f,nTilesets:Object.keys(T).length}})()`);
  // 拡大 → 隣区移動 → 全域復帰（flyTo 無しの setView。区を切り替えず連続移動）
  const view = (lon, lat, h, p) => ev(`(()=>{const v=window.__osaka24.viewer;v.camera.setView({destination:Cesium.Cartesian3.fromDegrees(${lon},${lat},${h}),orientation:{heading:0,pitch:Cesium.Math.toRadians(${p}),roll:0}});v.scene.requestRender();})()`);
  const vis = () => ev(`(()=>{let f=0;const T=window.__osaka24.tsets;for(const c in T)f+=T[c].statistics.numberOfFeaturesSelected||0;return f})()`);
  await view(135.4875, 34.6560, 2500, -45); await sleep(15000); R.steps.zoomKita_features = await vis();
  // クリック（画面中央付近を走査して pick→実マウス）
  const hit = await ev(`(()=>{const v=window.__osaka24.viewer,s=v.scene;const W=s.canvas.clientWidth,H=s.canvas.clientHeight;for(let y=H*0.35;y<H*0.85;y+=25)for(let x=W*0.3;x<W*0.85;x+=25){const p=s.pick(new Cesium.Cartesian2(x,y));if(p&&p.getProperty&&p.getProperty('gml_id'))return {x,y};}return null})()`);
  R.steps.clickFound = !!hit;
  if (hit) { for (const ty of ['mouseMoved', 'mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type: ty, x: hit.x, y: hit.y, button: ty === 'mouseMoved' ? 'none' : 'left', clickCount: ty === 'mouseMoved' ? 0 : 1 }); await sleep(800); const lp = await ev('window.__lastPick'); R.steps.clickPanel = !!(lp && lp.id && lp.city); const txt = await ev('document.getElementById("info").textContent'); R.steps.clickPanelHasSource = /PLATEAU 2025/.test(txt); }
  await view(135.5150, 34.6300, 2500, -45); await sleep(15000); R.steps.zoomNeighbor_features = await vis();
  await view(135.5400, 34.6100, 2500, -45); await sleep(12000); R.steps.zoomHirano_features = await vis();
  await ev('window.__osaka24.homeOblique()'); await sleep(8000); R.steps.returnOverview_features = await vis();
  await snap('afterReturn');
  // 24区それぞれへ区切替なしで setView(連続移動) → その区の tileset に実建物が選択されるまでの時間
  const BB = await ev('window.__osaka24.tsets ? Object.fromEntries(Object.entries(window.__osaka24.tsets).map(([c,t])=>{const r=t.boundingSphere.center;const g=Cesium.Cartographic.fromCartesian(r);return [c,[Cesium.Math.toDegrees(g.longitude),Cesium.Math.toDegrees(g.latitude)]]})) : {}');
  R.perWard = {};
  for (const c of Object.keys(BB)) {
    const [lo, la] = BB[c]; const t1 = Date.now(); let n = 0;
    await ev(`(()=>{const v=window.__osaka24.viewer;const t=window.__osaka24.tsets['${c}'];v.camera.lookAt(t.boundingSphere.center,new Cesium.HeadingPitchRange(0,Cesium.Math.toRadians(-55),5000));v.camera.lookAtTransform(Cesium.Matrix4.IDENTITY);v.scene.requestRender();})()`);
    for (let i = 0; i < 45; i++) { await sleep(1000); n = await ev(`window.__osaka24.tsets['${c}'].statistics.numberOfFeaturesSelected||0`); if (n > 200) break; }
    R.perWard[c] = { features: n, ms: n > 0 ? Date.now() - t1 : null };
  }
  R.steps.perWardWithBuildings = Object.values(R.perWard).filter((w) => w.features > 0).length;
  await ev('window.__osaka24.homeOblique()'); await sleep(10000); R.steps.finalReturn_features = await vis();
  R.ok = R.jsErrors === 0 && R.steps.overview.withTiles > 0;
} catch (e) { R.fatal = String(e && e.message || e); R.ok = false; }
fs.writeFileSync(out, JSON.stringify(R, null, 1)); console.log(JSON.stringify({ ok: R.ok, steps: R.steps, jsErrors: R.jsErrors, fatal: R.fatal }, null, 1));
await b.close?.(); srv.close(); process.exit(0);
