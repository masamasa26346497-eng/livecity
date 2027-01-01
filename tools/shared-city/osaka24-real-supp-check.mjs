#!/usr/bin/env node
// 全市モード(?osaka24=1)へ「ローカル専用の福島実データ補完(324棟, 非公開・未採用)」を接続して実測する。**実データ版**(合成fixtureではない)。
// overlay はディスクから読んでメモリ上のみで 127.0.0.1 に配信(git/artifact/ログへ出さない)。保存は匿名集計のみ(座標・ID・形状・画像なし)。
//   node tools/shared-city/osaka24-real-supp-check.mjs --overlay-dir temp/ward-run/fukushima27103/overlay-merged --out <新規json> [--samples 16] [--skip-boot 1]
import fs from 'node:fs'; import path from 'node:path';
import { launchBrowser } from '../lib/cdp-browser.js';
import { createMainServer } from './serve-main.mjs';
import { makeProjection } from '../../public/supplement-layer/projection.js';
const a = process.argv.slice(2); const opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const out = opt('out'), od = opt('overlay-dir'); if (!out || fs.existsSync(out) || !od) { console.error('need new --out and --overlay-dir'); process.exit(2); }
const manifest = JSON.parse(fs.readFileSync(path.join(od, 'manifest.json'), 'utf8')); const tiles = {};
for (const t of manifest.tiles) tiles[t.file] = JSON.parse(fs.readFileSync(path.join(od, t.file), 'utf8'));
const P = makeProjection({ clat: 34.604208, clon: 135.525020, mpd: 111320 });
// 候補の代表点(ハーネス内のみ。保存しない): 各建物の外輪郭頂点平均
const cands = []; for (const k in tiles) for (const b of tiles[k].buildings) { const r = b.polys && b.polys[0] && b.polys[0][0]; if (!r || !r.length) continue; let x = 0, z = 0; for (const p of r) { x += p[0]; z += p[1]; } x /= r.length; z /= r.length; cands.push({ lon: P.toLon(x), lat: P.toLat(z), h: b.h == null ? null : b.h }); }
cands.sort((p, q) => p.lon - q.lon); const N = Number(opt('samples', 16)); const sample = []; for (let i = 0; i < N; i++) sample.push(cands[Math.floor((i + 0.5) * cands.length / N)]);
const log = []; const { srv } = createMainServer({ wards: [], aliases: false, log, capture: true, overlay: { manifest, tiles } });
await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const port = srv.address().port;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const R = { when: new Date().toISOString(), overlayKind: 'REAL Fukushima 27103 (PLATEAU2025 lock + Overture 2026-11-18.0) 非公開・未採用・publishable=false', manifest: { schema: manifest.schema, tileSize: manifest.tileSize, publishable: manifest.publishable, tiles: manifest.tiles.length, buildings: manifest.counts && manifest.counts.buildings, loadedFromDisk: cands.length }, gpuClass: 'headless-swiftshader(実GPU未検証)', jsErrors: 0, errTexts: [], steps: {} };
const b = await launchBrowser({ width: 1280, height: 800 }); const page = b.page;
page.on('Runtime.exceptionThrown', (e) => { R.jsErrors++; if (R.errTexts.length < 5) R.errTexts.push(JSON.stringify(e).slice(0, 200)); });
const ev = (js) => page.evaluate(js);
const click = async (x, y) => { for (const ty of ['mouseMoved', 'mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type: ty, x, y, button: ty === 'mouseMoved' ? 'none' : 'left', buttons: ty === 'mousePressed' ? 1 : 0, clickCount: ty === 'mouseMoved' ? 0 : 1 }); await sleep(900); };
const view = (c, h, pitch, d) => `(()=>{const v=window.__osaka24.viewer;v.camera.setView({destination:Cesium.Cartesian3.fromDegrees(${c.lon},${c.lat - d},${h}),orientation:{heading:0,pitch:Cesium.Math.toRadians(${pitch}),roll:0}});v.scene.requestRender();})()`;
const settle = async (max) => { const t = Date.now(); let ok = false; for (let i = 0; i < max; i++) { await sleep(1000); ok = await ev(`(()=>{const T=window.__osaka24.tsets;const t=T['27103'];return !!t&&t.tilesLoaded===true})()`).catch(() => false); if (ok && i >= 2) break; } return { ms: Date.now() - t, tilesLoaded: ok }; };
// 候補の地表+3m(高さ不明の補完は輪郭を持ち上げ表示)の画面位置を pick して分類
const classify = (c) => `(()=>{const A=window.__osaka24,s=A.viewer.scene,S=window.__lcSup;const p=Cesium.SceneTransforms.worldToWindowCoordinates(s,Cesium.Cartesian3.fromDegrees(${c.lon},${c.lat},3));if(!p)return {cls:'offscreen'};
 const one=(x,y)=>{const f=s.pick(new Cesium.Cartesian2(x,y));if(!f)return 'none';if(S&&S.pickRecord(f))return 'supplement';if(f.tileset&&f.tileset._lcOsaka24)return 'official';return 'other'};
 const ex=one(p.x,p.y);let any3=ex==='supplement';const seen={};if(!any3){for(const dx of[-6,0,6])for(const dy of[-6,0,6]){const r=one(p.x+dx,p.y+dy);seen[r]=1;if(r==='supplement'){any3=true;break}}}
 const r=s.canvas.getBoundingClientRect();return {cls:ex,any3,near:Object.keys(seen),x:p.x+r.left,y:p.y+r.top}})()`;
try {
  const t0 = Date.now(); await page.send('Page.navigate', { url: `http://127.0.0.1:${port}/mission37g-osaka-24ward-mvp.html?osaka24=1` });
  for (let i = 0; i < 80 && !(await ev('!!window.__osaka24').catch(() => false)); i++) await sleep(500);
  R.steps.apiReadyMs = Date.now() - t0;
  for (let i = 0; i < 60 && !(await ev('(window.__lcOsaka24Mode.supplement||{}).state').catch(() => null)); i++) await sleep(500);
  R.steps.supState = await ev('window.__lcOsaka24Mode.supplement||null');
  R.steps.hiddenOldUi = await ev(`['lc-search','lc-modes','btn-home','btn-panels','lc-left','lc-right'].every(i=>{const e=document.getElementById(i);return !e||getComputedStyle(e).display==='none'})`);
  R.steps.supCheckboxEnabled = await ev(`!document.getElementById('o24sup').disabled`);
  const modes = { topdown: [450, -90, 0], oblique45: [500, -45, 500 / 111320] }; R.steps.views = {};
  for (const [name, [h, pitch, d]] of Object.entries(modes)) {
    const tally = { supplement: 0, official: 0, none: 0, other: 0, offscreen: 0 }, any3 = { n: 0 }; const settleMs = []; let coveredByOfficial = 0;
    for (const c of sample) { await ev(view(c, h, pitch, d)); const s = await settle(10); settleMs.push(s.ms); await sleep(800); const r = await ev(classify(c)); tally[r.cls] = (tally[r.cls] || 0) + 1; if (r.any3) any3.n++; if (r.cls === 'official') coveredByOfficial++; }
    R.steps.views[name] = { samples: sample.length, exactPickClass: tally, supplementPickableWithin6px: any3.n, officialFrontAtCandidatePoint: coveredByOfficial, medianSettleMs: settleMs.sort((p, q) => p - q)[Math.floor(settleMs.length / 2)] };
  }
  // 実クリック(補完・公式): 真上で候補点が補完として pick できた点を探してマウスクリック
  await ev('window.__lastOsaka24Pick=null'); R.steps.supClick = { tried: 0, ok: 0, info: { hasUnadopted: 0, hasHold: 0 } }; R.steps.officialClick = { tried: 0, ok: 0 };
  for (const c of sample.slice(0, 6)) { await ev(view(c, 450, -90, 0)); await settle(10); await sleep(800); const r = await ev(classify(c));
    if (r.cls === 'supplement' || r.any3) { let pt = { x: r.x, y: r.y };
      if (r.cls !== 'supplement') { pt = await ev(`(()=>{const s=window.__osaka24.viewer.scene,S=window.__lcSup,rc=s.canvas.getBoundingClientRect();for(const dx of[-6,0,6])for(const dy of[-6,0,6]){const x=${r.x - 0}-rc.left+dx,y=${r.y}-rc.top+dy;const f=s.pick(new Cesium.Cartesian2(x,y));if(f&&S.pickRecord(f))return{x:x+rc.left,y:y+rc.top}}return null})()`); }
      if (pt) { R.steps.supClick.tried++; await ev('window.__lastOsaka24Pick=null'); await click(pt.x, pt.y); const ok = await ev('!!(window.__lastOsaka24Pick&&window.__lastOsaka24Pick.supplement)'); if (ok) { R.steps.supClick.ok++; const t = await ev(`(document.getElementById('o24info')||{}).textContent||''`); if (/未採用/.test(t)) R.steps.supClick.info.hasUnadopted++; if (/保留/.test(t)) R.steps.supClick.info.hasHold++; } } }
    if (R.steps.officialClick.tried < 3) { const o = await ev(`(()=>{const s=window.__osaka24.viewer.scene,W=s.canvas.clientWidth,H=s.canvas.clientHeight,S=window.__lcSup,rc=s.canvas.getBoundingClientRect();for(let y=H*0.15;y<H*0.95;y+=10)for(let x=W*0.1;x<W*0.9;x+=10){const f=s.pick(new Cesium.Cartesian2(x,y));if(f&&f.tileset&&f.tileset._lcOsaka24&&!(S&&S.pickRecord(f)))return{x:x+rc.left,y:y+rc.top}}return null})()`);
      if (o) { R.steps.officialClick.tried++; await ev('window.__lastOsaka24Pick=null'); await click(o.x, o.y); if (await ev('!!(window.__lastOsaka24Pick&&window.__lastOsaka24Pick.id&&!window.__lastOsaka24Pick.supplement)')) R.steps.officialClick.ok++; } } }
  // ON/OFF/ON(同一視点で supplement pickable 数を比較)
  const c0 = sample[Math.floor(sample.length / 2)]; await ev(view(c0, 450, -90, 0)); await settle(10); await sleep(800);
  const cntSup = `(()=>{const s=window.__osaka24.viewer.scene,S=window.__lcSup,W=s.canvas.clientWidth,H=s.canvas.clientHeight;let n=0;for(let y=0;y<H;y+=12)for(let x=0;x<W;x+=12){const f=s.pick(new Cesium.Cartesian2(x,y));if(f&&S.pickRecord(f))n++}return n})()`;
  const on0 = await ev(cntSup); await ev(`(()=>{const c=document.getElementById('o24sup');c.checked=false;c.onchange()})()`); await sleep(1500); const off = await ev(cntSup);
  await ev(`(()=>{const c=document.getElementById('o24sup');c.checked=true;c.onchange()})()`); await sleep(6000); const on1 = await ev(cntSup);
  R.steps.toggle = { supPickSamplesOn: on0, off, afterOn: on1 };
  R.steps.officialAfterToggle = await ev(`(()=>{const s=window.__osaka24.viewer.scene,S=window.__lcSup;let n=0;for(let y=0;y<s.canvas.clientHeight;y+=12)for(let x=0;x<s.canvas.clientWidth;x+=12){const f=s.pick(new Cesium.Cartesian2(x,y));if(f&&f.tileset&&f.tileset._lcOsaka24&&!S.pickRecord(f))n++}return n})()`);
  R.steps.oldRequests = log.filter((e) => e.cls !== 'overlay' && e.cls !== 'overlay-404' && /^\/(map-data|ext-3dtiles|photos?|towns)/.test(e.path)).length;
  R.steps.overlayRequests = log.filter((e) => e.cls === 'overlay').length; R.steps.overlay404 = log.filter((e) => e.cls === 'overlay-404').length;
  const v = R.steps.views; R.pass = { supConnected: !!R.steps.supState && R.steps.supState.state !== 'error', supPickableTopdown: v.topdown.supplementPickableWithin6px > 0, supPickableOblique: v.oblique45.supplementPickableWithin6px > 0, supClick: R.steps.supClick.ok > 0, officialClick: R.steps.officialClick.ok > 0, toggle: on0 > 0 && off === 0 && on1 > 0, js0: R.jsErrors === 0, oldRequests0: R.steps.oldRequests === 0, overlay404_0: R.steps.overlay404 === 0 };
  R.ok = Object.values(R.pass).every(Boolean);
} catch (e) { R.fatal = String(e && e.message || e); R.ok = false; }
fs.writeFileSync(out, JSON.stringify(R, null, 1)); console.log(JSON.stringify({ ok: R.ok, pass: R.pass, views: R.steps.views, sup: R.steps.supClick, off: R.steps.officialClick, toggle: R.steps.toggle, supState: R.steps.supState, js: R.jsErrors, fatal: R.fatal }));
try { await b.close?.(); } catch {} srv.close(); process.exit(0);
