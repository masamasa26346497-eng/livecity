#!/usr/bin/env node
// 本体単一HTML(public/livecity-osaka24-single.html)だけを静的ルートにして ?osaka24=1 を短く検証する。集計のみ保存（座標・ID・画像なし）。
//   node tools/shared-city/osaka24-single-check.mjs --out <新規json> [--boot-wait 150] [--zoom-wait 60] [--back-wait 120]
import fs from 'node:fs'; import http from 'node:http'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { launchBrowser } from '../lib/cdp-browser.js';
const a = process.argv.slice(2); const opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const pub = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public');
const out = opt('out'); if (!out || fs.existsSync(out)) { console.error('need new --out'); process.exit(2); }
const SINGLE = 'livecity-osaka24-single.html'; const served = []; const isOld = (p) => p !== '/' + SINGLE && p !== '/favicon.ico';   // favicon はブラウザ自動要求で旧データ取得ではない
const srv = http.createServer((q, r) => { const p = new URL(q.url, 'http://x').pathname; served.push(p);
  if (p !== '/' + SINGLE) { r.writeHead(404); return r.end(); }   // 静的ルートは単一HTMLのみ（他の同一オリジン取得は全て404=旧要求として数える）
  r.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); fs.createReadStream(path.join(pub, SINGLE)).pipe(r); });
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${srv.address().port}/${SINGLE}?osaka24=1`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const R = { when: new Date().toISOString(), url: '/' + SINGLE + '?osaka24=1', gpuClass: 'headless-swiftshader(実GPU未検証)', jsErrors: 0, errTexts: [], steps: {} };
const b = await launchBrowser({ width: 1280, height: 800 }); const page = b.page;
page.on('Runtime.exceptionThrown', (e) => { R.jsErrors++; if (R.errTexts.length < 5) R.errTexts.push(JSON.stringify(e).slice(0, 200)); });
const ev = (js) => page.evaluate(js);
const nvis = () => ev(`(()=>{const T=window.__osaka24.tsets;let w=0,f=0;for(const c in T){const n=T[c].statistics.numberOfFeaturesSelected||0;if(n>0)w++;f+=n;}return {wards:w,features:f}})()`);
const waitWards = async (max, tag) => { const t = Date.now(); const tl = []; let v = { wards: 0 };
  for (let s = 0; s < max; s += 3) { await sleep(3000); v = await nvis().catch(() => ({ wards: -1, features: 0 })); tl.push([Date.now() - t, v.wards, v.features]); if (v.wards >= 24) break; }
  R.steps[tag] = { visibleWards: v.wards, ms: v.wards >= 24 ? Date.now() - t : null, timeline: tl.filter((_, i) => i % 3 === 0 || i === tl.length - 1) }; return v.wards >= 24; };
try {
  const t0 = Date.now(); await page.send('Page.navigate', { url });
  for (let i = 0; i < 60 && !(await ev('!!window.__osaka24').catch(() => false)); i++) await sleep(500);
  R.steps.apiReadyMs = Date.now() - t0; R.steps.mode = await ev('window.__lcOsaka24Mode||null').catch(() => null);
  await waitWards(Number(opt('boot-wait', 150)), 'boot'); R.steps.boot.totalFromNavMs = R.steps.boot.ms == null ? null : R.steps.boot.ms + R.steps.apiReadyMs;
  R.steps.uiHidden = await ev(`['lc-left','lc-right'].every(i=>{const e=document.getElementById(i);return !e||getComputedStyle(e).display==='none'})`);
  R.steps.exitButton = await ev(`(document.getElementById('btn-osaka24')||{}).textContent||null`);
  // 背景(道路・河川 地理院)ON/OFF
  R.steps.road = await ev(`(()=>{const A=window.__osaka24;const o={};A.roadToggle(true);const l=A.roadLayer();o.onShow=!!(l&&l.show);const n1=A.viewer.imageryLayers.length;A.roadToggle(false);o.offShow=!!(A.roadLayer()&&A.roadLayer().show);A.roadToggle(true);o.onAgainShow=!!(A.roadLayer()&&A.roadLayer().show);o.layers=n1;return o})()`);
  // 1区(中央区27128)へ拡大→クリック
  const c = '27128';
  await ev(`(()=>{const o=window.__osaka24,t=o.tsets['${c}'],C=o.viewer.camera;C.lookAt(t.boundingSphere.center,new Cesium.HeadingPitchRange(0,Cesium.Math.toRadians(-45),2500));C.lookAtTransform(Cesium.Matrix4.IDENTITY);o.viewer.scene.requestRender()})()`);
  let sel = 0; for (let s = 0; s < Number(opt('zoom-wait', 60)); s++) { await sleep(1000); sel = await ev(`window.__osaka24.tsets['${c}'].statistics.numberOfFeaturesSelected||0`); if (sel > 0) break; }
  R.steps.zoomSelected = sel; await sleep(1500);
  const hit = await ev(`(()=>{const s=window.__osaka24.viewer.scene,W=s.canvas.clientWidth,H=s.canvas.clientHeight;for(let y=H*0.3;y<H*0.9;y+=20)for(let x=W*0.25;x<W*0.85;x+=20){const rc=s.canvas.getBoundingClientRect();const f=s.pick(new Cesium.Cartesian2(x,y));if(f&&f.tileset&&f.tileset._lcOsaka24)return{x:x+rc.left,y:y+rc.top}}return null})()`);
  R.steps.hitFound = !!hit; R.steps.clickOk = false;
  if (hit) { for (const ty of ['mouseMoved', 'mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type: ty, x: hit.x, y: hit.y, button: ty === 'mouseMoved' ? 'none' : 'left', buttons: ty === 'mousePressed' ? 1 : 0, clickCount: ty === 'mouseMoved' ? 0 : 1 }); await sleep(1500);
    R.steps.clickOk = !!(await ev('!!(window.__lastOsaka24Pick&&window.__lastOsaka24Pick.id)')); }
  // 全域復帰
  await ev('window.__osaka24.homeOblique()'); await waitWards(Number(opt('back-wait', 120)), 'back');
  R.steps.oldRequests = served.filter(isOld).length; R.steps.oldRequestPaths = [...new Set(served.filter(isOld))].slice(0, 5); R.steps.faviconAutoRequests = served.filter((p) => p === '/favicon.ico').length;
  R.steps.wardState = await ev(`(()=>{const T=window.__osaka24.tsets,S=window.__osaka24.state;return Object.keys(T).map(c=>({code:c,name:S[c]&&S[c].name,status:S[c]&&S[c].status,failed:S[c]&&S[c].failed,sel:T[c].statistics.numberOfFeaturesSelected||0,everVisible:S[c]&&S[c].everVisible,err:S[c]&&S[c].err||null})).filter(x=>x.sel<=0||x.failed||x.err)})()`);
  R.steps.lastError = await ev('window.__lcOsaka24Mode&&window.__lcOsaka24Mode.error||null');
  R.pass = { boot24: R.steps.boot.visibleWards >= 24, click: R.steps.clickOk, back24: R.steps.back.visibleWards >= 24, oldRequests0: R.steps.oldRequests === 0, js0: R.jsErrors === 0, uiHidden: R.steps.uiHidden, roadToggle: R.steps.road.onShow && !R.steps.road.offShow && R.steps.road.onAgainShow };
  R.ok = Object.values(R.pass).every(Boolean);
} catch (e) { R.fatal = String(e && e.message || e); R.ok = false; }
fs.writeFileSync(out, JSON.stringify(R, null, 1)); console.log(JSON.stringify({ ok: R.ok, pass: R.pass, boot: R.steps.boot && { w: R.steps.boot.visibleWards, ms: R.steps.boot.ms }, back: R.steps.back && { w: R.steps.back.visibleWards, ms: R.steps.back.ms }, apiReadyMs: R.steps.apiReadyMs, old: R.steps.oldRequests, js: R.jsErrors, fatal: R.fatal }));
try { await b.close?.(); } catch {} srv.close(); process.exit(0);
