#!/usr/bin/env node
// 全市モード(?osaka24=1)の補完候補接続を短く検証する。**合成fixture(架空・publishable=false)**で経路確認のみ。実データ(福島アーカイブ)は使わない。
// 集計のみ保存(座標・ID・画像なし)。loopback 限定。  node tools/shared-city/osaka24-supp-check.mjs --out <新規json> [--boot-wait 120]
import fs from 'node:fs'; import http from 'node:http';
import { launchBrowser } from '../lib/cdp-browser.js';
import { createMainServer } from './serve-main.mjs';
import { makeProjection } from '../../public/supplement-layer/projection.js';
const a = process.argv.slice(2); const opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const out = opt('out'); if (!out || fs.existsSync(out)) { console.error('need new --out'); process.exit(2); }
const P = makeProjection({ clat: 34.604208, clon: 135.525020, mpd: 111320 });
const C0 = { lon: 135.4983, lat: 34.7055 };   // 大阪駅周辺(北区)。公式LOD1建物の存在する市街地(合成候補の置き場所。実在建物ではない)
const c = P.toLocal(C0.lon, C0.lat), ts = 100, tiles = {}, ids = [];
for (let i = 0; i < 6; i++) { const X = c.x + (i % 3) * 60 - 60, Z = c.z + Math.floor(i / 3) * 60 - 30, hs = 9;
  const b = { id: 'SYNTH-' + (i + 1), sourceId: 'synthetic', polys: [[[[X - hs, Z - hs], [X + hs, Z - hs], [X + hs, Z + hs], [X - hs, Z + hs]]]], h: i % 2 ? 12 : null, heightEstimated: i % 2 === 1, heightSource: i % 2 ? 'synthetic' : null, sourceDataset: 'synthetic-fixture' };
  const tx = Math.floor(X / ts), tz = Math.floor(Z / ts), k = `tile_${tx}_${tz}.json`; (tiles[k] = tiles[k] || { layer: 'supplement', tx, tz, buildings: [] }).buildings.push(b); ids.push(b.id); }
const manifest = { schema: 'livecity-supplement-layer-v1', tileSize: ts, publishable: false, source: '合成データ（架空）', license: 'synthetic-test-only', attribution: null, tiles: Object.values(tiles).map((t) => ({ tx: t.tx, tz: t.tz, file: `tile_${t.tx}_${t.tz}.json`, count: t.buildings.length })), counts: { buildings: ids.length } };
const log = []; const { srv } = createMainServer({ wards: [], aliases: false, log, capture: true, overlay: { manifest, tiles } });
await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const port = srv.address().port;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const R = { when: new Date().toISOString(), overlayKind: 'synthetic-fictional(実データではない)', gpuClass: 'headless-swiftshader(実GPU未検証)', jsErrors: 0, errTexts: [], steps: {} };
const b = await launchBrowser({ width: 1280, height: 800 }); const page = b.page;
page.on('Runtime.exceptionThrown', (e) => { R.jsErrors++; if (R.errTexts.length < 5) R.errTexts.push(JSON.stringify(e).slice(0, 200)); });
const ev = (js) => page.evaluate(js);
const nvis = () => ev(`(()=>{const T=window.__osaka24.tsets;let w=0;for(const c in T){if((T[c].statistics.numberOfFeaturesSelected||0)>0)w++;}return w})()`);
const waitWards = async (max, tag) => { const t = Date.now(); let w = 0; for (let s = 0; s < max; s += 3) { await sleep(3000); w = await nvis().catch(() => -1); if (w >= 24) break; } R.steps[tag] = { visibleWards: w, ms: w >= 24 ? Date.now() - t : null }; return w >= 24; };
const click = async (x, y) => { for (const ty of ['mouseMoved', 'mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type: ty, x, y, button: ty === 'mouseMoved' ? 'none' : 'left', buttons: ty === 'mousePressed' ? 1 : 0, clickCount: ty === 'mouseMoved' ? 0 : 1 }); await sleep(800); };
try {
  const t0 = Date.now(); await page.send('Page.navigate', { url: `http://127.0.0.1:${port}/mission37g-osaka-24ward-mvp.html?osaka24=1` });
  for (let i = 0; i < 80 && !(await ev('!!window.__osaka24').catch(() => false)); i++) await sleep(500);
  R.steps.apiReadyMs = Date.now() - t0; await waitWards(Number(opt('boot-wait', 120)), 'boot');
  R.steps.hiddenOldUi = await ev(`['lc-search','lc-modes','btn-home','btn-panels','lc-left','lc-right'].every(i=>{const e=document.getElementById(i);return !e||getComputedStyle(e).display==='none'})`);
  for (let i = 0; i < 40 && !(await ev('(window.__lcOsaka24Mode.supplement||{}).state').catch(() => null)) ; i++) await sleep(500);
  R.steps.supState = await ev('window.__lcOsaka24Mode.supplement||null'); R.steps.supCheckboxEnabled = false;
  for (let i = 0; i < 6; i++) { R.steps.supCheckboxEnabled = await ev(`!document.getElementById('o24sup').disabled`); if (R.steps.supCheckboxEnabled) break; await sleep(1000); }
  // 候補上空へ(真上→斜視)。同じ地理座標が画面上でどう重なるか
  const geo = (h, p, d) => `(()=>{const v=window.__osaka24.viewer;v.camera.setView({destination:Cesium.Cartesian3.fromDegrees(${C0.lon},${C0.lat - d},${h}),orientation:{heading:0,pitch:Cesium.Math.toRadians(${p}),roll:0}});v.scene.requestRender();})()`;
  const cnt = `(()=>{const S=window.__lcSup;const g=S&&S.group;return {prims:window.__osaka24.viewer.scene.primitives.length}})()`;
  await ev(geo(700, -90, 0)); await sleep(9000);
  R.steps.topdown = await ev(`(()=>{const v=window.__osaka24.viewer,s=v.scene;const f=(lon,lat,h)=>{const p=Cesium.SceneTransforms.worldToWindowCoordinates?Cesium.SceneTransforms.worldToWindowCoordinates(s,Cesium.Cartesian3.fromDegrees(lon,lat,h)):Cesium.SceneTransforms.wgs84ToWindowCoordinates(s,Cesium.Cartesian3.fromDegrees(lon,lat,h));return p&&{x:p.x,y:p.y}};const g=f(${C0.lon},${C0.lat},0),t=f(${C0.lon},${C0.lat},30);return {groundPx:g,roof30mShiftPx:g&&t?Math.hypot(g.x-t.x,g.y-t.y):null}})()`);
  await ev(geo(500, -45, 0.0025)); await sleep(9000);
  R.steps.oblique = await ev(`(()=>{const v=window.__osaka24.viewer,s=v.scene;const f=(h)=>{const p=Cesium.SceneTransforms.worldToWindowCoordinates?Cesium.SceneTransforms.worldToWindowCoordinates(s,Cesium.Cartesian3.fromDegrees(${C0.lon},${C0.lat},h)):Cesium.SceneTransforms.wgs84ToWindowCoordinates(s,Cesium.Cartesian3.fromDegrees(${C0.lon},${C0.lat},h));return p};const g=f(0),t=f(30);return {roof30mShiftPx:g&&t?Math.hypot(g.x-t.x,g.y-t.y):null}})()`);
  // 補完候補のクリック選択(実マウス): 画面を走査して補完をpickできる点を探す(補完=id.layer==='supplement')
  const findSup = `(()=>{const s=window.__osaka24.viewer.scene,W=s.canvas.clientWidth,H=s.canvas.clientHeight,S=window.__lcSup;if(!S)return null;for(let y=H*0.2;y<H*0.95;y+=8)for(let x=W*0.1;x<W*0.9;x+=8){const f=s.pick(new Cesium.Cartesian2(x,y));if(f&&S.pickRecord(f)){const r=s.canvas.getBoundingClientRect();return {x:x+r.left,y:y+r.top}}}return null})()`;
  R.steps.supHit = await ev(findSup).then((h) => !!h); let h = await ev(findSup);
  if (!h) { await ev(geo(700, -90, 0)); await sleep(6000); h = await ev(findSup); R.steps.supHitTopdown = !!h; }
  R.steps.supClick = false; R.steps.supInfo = null;
  if (h) { await click(h.x, h.y); R.steps.supClick = await ev('!!(window.__lastOsaka24Pick&&window.__lastOsaka24Pick.supplement)'); R.steps.supInfo = await ev(`(document.getElementById('o24info')||{}).textContent||null`).then((t) => t && { hasUnadopted: /未採用/.test(t), hasHold: /保留/.test(t) }); }
  // 公式建物のクリック(補完接続後も維持)
  const findOff = `(()=>{const s=window.__osaka24.viewer.scene,W=s.canvas.clientWidth,H=s.canvas.clientHeight,S=window.__lcSup;for(let y=H*0.2;y<H*0.95;y+=8)for(let x=W*0.1;x<W*0.9;x+=8){const f=s.pick(new Cesium.Cartesian2(x,y));if(f&&f.tileset&&f.tileset._lcOsaka24&&!(S&&S.pickRecord(f))){const r=s.canvas.getBoundingClientRect();return {x:x+r.left,y:y+r.top}}}return null})()`;
  const o = await ev(findOff); R.steps.officialHit = !!o; R.steps.officialClick = false;
  if (o) { await ev('window.__lastOsaka24Pick=null'); await click(o.x, o.y); R.steps.officialClick = await ev('!!(window.__lastOsaka24Pick&&window.__lastOsaka24Pick.id&&!window.__lastOsaka24Pick.supplement)'); }
  // OFF→ON
  const pr = () => ev(`window.__osaka24.viewer.scene.primitives.length`);
  const n0 = await pr(); await ev(`(()=>{const c=document.getElementById('o24sup');c.checked=false;c.onchange()})()`); await sleep(1500); const nOff = await pr(); const offHit = await ev(findSup).then((x) => !!x);
  await ev(`(()=>{const c=document.getElementById('o24sup');c.checked=true;c.onchange()})()`); await sleep(6000); const onHit = await ev(findSup).then((x) => !!x);
  R.steps.toggle = { primsOn: n0, primsOff: nOff, pickableWhenOff: offHit, pickableAfterOn: onHit };
  // 全域復帰・道路切替
  await ev('window.__osaka24.homeOblique()'); await waitWards(Number(opt('boot-wait', 120)), 'back');
  R.steps.road = await ev(`(()=>{const A=window.__osaka24;A.roadToggle(true);const on=!!(A.roadLayer()&&A.roadLayer().show);A.roadToggle(false);const off=!!(A.roadLayer()&&A.roadLayer().show);return {on,off}})()`);
  const OLD = /^\/(map-data|ext-3dtiles|photos?|towns|mission37[a-z]-data)/;; R.steps.oldRequests = log.filter((e) => e.cls !== 'overlay' && e.cls !== 'overlay-404' && OLD.test(e.path)).length;
  R.steps.staticPaths = [...new Set(log.filter((e) => e.cls === 'static').map((e) => e.path.replace(/\d+/g, '#')))].slice(0, 20); R.steps.overlayRequests = log.filter((e) => e.cls === 'overlay').length;
  R.pass = { boot24: R.steps.boot.visibleWards >= 24, back24: R.steps.back.visibleWards >= 24, supConnected: !!R.steps.supState && R.steps.supState.state !== 'error', supClick: R.steps.supClick, officialClick: R.steps.officialClick, toggle: n0 > nOff && !offHit && onHit, road: R.steps.road.on && !R.steps.road.off, js0: R.jsErrors === 0, oldRequests0: R.steps.oldRequests === 0, uiHidden: R.steps.hiddenOldUi };
  R.ok = Object.values(R.pass).every(Boolean);
} catch (e) { R.fatal = String(e && e.message || e); R.ok = false; }
fs.writeFileSync(out, JSON.stringify(R, null, 1)); console.log(JSON.stringify({ ok: R.ok, pass: R.pass, steps: { boot: R.steps.boot, back: R.steps.back, sup: R.steps.supState, toggle: R.steps.toggle, top: R.steps.topdown, obl: R.steps.oblique, old: R.steps.oldRequests }, fatal: R.fatal }));
try { await b.close?.(); } catch {} srv.close(); process.exit(0);
