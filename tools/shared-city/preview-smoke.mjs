#!/usr/bin/env node
// Issue #75: local-preview.mjs を実際に子プロセス起動(127.0.0.1)し、実Chrome(CDP実マウス)で 表示/ドラッグ/ズーム/補完ON→OFF→ON/クリック を確認。
//   node tools/shared-city/preview-smoke.mjs --overlay-dir <dir> --out <新規json>   出力は件数・成否のみ(座標・ID・形状なし)。headless SwiftShader・実GPUではない。
import fs from 'node:fs'; import path from 'node:path'; import { spawn } from 'node:child_process';
import { launchBrowser } from '../lib/cdp-browser.js';
const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const dir = opt('overlay-dir'), out = opt('out'), PORT = +opt('port', 8791);
if (!dir || !out || fs.existsSync(out)) { console.error('--overlay-dir <d> --out <new.json>'); process.exit(2); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); const R = { schema: 'livecity.preview-smoke/1', env: 'headless Chromium + SwiftShader(実GPUではない)・127.0.0.1・n=1', steps: {} };
const child = spawn(process.execPath, ['tools/shared-city/local-preview.mjs', '--overlay-dir', dir, '--port', String(PORT)], { stdio: ['ignore', 'pipe', 'pipe'] });
let childOut = ''; child.stdout.on('data', (d) => childOut += d); child.stderr.on('data', (d) => childOut += d);
const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
let b;
try {
  for (let i = 0; i < 40 && !/127\.0\.0\.1/.test(childOut); i++) await sleep(250);
  R.steps.serverStarted = /127\.0\.0\.1:\d+/.test(childOut) || /ブラウザで開く/.test(childOut); R.steps.preflightOk = /preflight\] OK/.test(childOut);
  const res = await fetch(`http://127.0.0.1:${PORT}/mission37g-osaka-24ward-mvp.html`); R.steps.htmlHttp = res.status;
  // 外部から到達不能: 待受は 127.0.0.1 のみ(0.0.0.0 ではない)
  R.steps.listenLoopbackOnly = (await import('node:child_process')).execSync(`ss -ltn 2>/dev/null | grep ':${PORT} ' || true`).toString().includes('127.0.0.1:' + PORT);
  b = await launchBrowser({ width: 1280, height: 800 }); const page = b.page; let jsErrors = 0; page.on('Runtime.exceptionThrown', () => jsErrors++);
  const ev = (js) => page.evaluate(js).catch((e) => ({ __err: String(e.message).slice(0, 120) }));
  const until = async (js, ms) => { const s = Date.now(); while (Date.now() - s < ms) { if (await ev(js) === true) return Date.now() - s; await sleep(500); } return null; };
  await page.send('Page.navigate', { url: `http://127.0.0.1:${PORT}/mission37g-osaka-24ward-mvp.html?ext45=1&wardgroups=1&supplement=1` });
  R.steps.viewerMs = await until('!!window.__lcViewer&&!!window.__mission37g', 60000);
  await until('!!document.querySelector("[data-group=south]")', 90000); await ev('document.querySelector("[data-group=south]").click()');
  R.steps.groupDoneMs = await until('window.__mission37g.wg.state==="done"', 120000);
  R.steps.supReadyMs = await until('(()=>{const s=window.__lcSup;return !!s&&s.layer.state==="ready"})()', 90000);
  // 地点: 補完候補を空間的に選び(中央値付近)、実3D Tiles範囲内か確認せず試行→見えなければ次の候補
  const all = []; for (const t of manifest.tiles) { const o = JSON.parse(fs.readFileSync(path.join(dir, t.file), 'utf8')); for (const bd of o.buildings) { const r = bd.polys[0][0]; all.push({ id: bd.id, X: r.reduce((s, p) => s + p[0], 0) / r.length, Z: r.reduce((s, p) => s + p[1], 0) / r.length, h: bd.h || 6 }); } }
  const P = { clat: 34.604208, clon: 135.525020, mpd: 111320 }, cos = Math.cos(P.clat * Math.PI / 180);
  const go = (s, heading, pitch, range) => ev(`(()=>{const v=window.__lcViewer,C=Cesium;v.camera.lookAtTransform(C.Matrix4.IDENTITY);v.camera.lookAt(C.Cartesian3.fromDegrees(${P.clon + s.X / (cos * P.mpd)},${P.clat - s.Z / P.mpd},0),new C.HeadingPitchRange(C.Math.toRadians(${heading}),C.Math.toRadians(${pitch}),${range}));v.scene.requestRender()})()`);
  const sorted = all.slice().sort((p, q) => p.X - q.X); const cands = [0.55, 0.7, 0.4, 0.8, 0.3].map((f) => sorted[Math.floor(f * sorted.length)]);
  let site = null;
  for (const s of cands) { await go(s, 0, -60, 260); const ms = await until('window.__mission37g.visibleTiles>0', 30000); if (ms != null) { site = s; R.steps.firstBuildingsMs = ms; break; } }
  R.steps.siteWithRealTiles = !!site; if (!site) throw new Error('no-real-tiles-visible');
  await sleep(6000); R.steps.visibleBuildings = (await ev('window.__mission37g.visibleBuildings')); R.steps.visibleTiles = await ev('window.__mission37g.visibleTiles');
  const rect = await ev('(()=>{const r=window.__lcViewer.scene.canvas.getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()');
  const mouse = async (type, x, y, extra = {}) => page.send('Input.dispatchMouseEvent', { type, x: x + rect[0], y: y + rect[1], button: 'left', clickCount: 1, buttons: type === 'mouseReleased' || type === 'mouseMoved' ? 0 : 1, ...extra });
  const click = async (x, y) => { await mouse('mouseMoved', x, y); await mouse('mousePressed', x, y); await mouse('mouseReleased', x, y); await sleep(2500); };
  const reset = 'window.__mission37g.selectedCanonicalId=null;window.__mission37g.supplementClick=null';
  // 実建物の点探索(粗格子・UI非被覆のみ)
  const findReal = async () => { for (let y = 160; y < rect[3] - 140; y += 40) { const r = await ev(`(()=>{const C=Cesium,sc=window.__lcViewer.scene,rc=sc.canvas.getBoundingClientRect();const o=[];for(let x=220;x<${rect[2]}-220;x+=40){if(document.elementFromPoint(x+rc.left,${y}+rc.top)!==sc.canvas)continue;const p=sc.pick(new C.Cartesian2(x,${y}));if(p&&p.getProperty&&!(p.tileset&&p.tileset._lcCityLod0)){let c=null;try{c=p.getProperty('canonicalId')}catch(e){}if(typeof c==='string'&&/^bldg_/.test(c)){o.push([x,${y}]);break}}}return o})()`); if (Array.isArray(r) && r.length) return r[0]; } return null; };
  const realClick = async () => { const pt = await findReal(); if (!pt) return { ok: false, reason: 'no-point' }; await ev(reset); await click(...pt); const c = await ev(`(()=>{const id=window.__mission37g.selectedCanonicalId,el=document.getElementById('lc-cid');return {ok:!!(id&&el&&el.textContent.indexOf(id)>=0)}})()`); return c; };
  const supClick = async () => { for (const V of [[0, -60, 260], [0, -89, 220]]) { await go(site, ...V); await sleep(4000); const h = await ev(`(()=>{const C=Cesium,sc=window.__lcViewer.scene,rc=sc.canvas.getBoundingClientRect(),cs=Math.cos(${P.clat}*Math.PI/180);for(const hh of [${site.h},${site.h / 2},0.5])for(const o of [[0,0],[2,0],[-2,0],[0,2],[0,-2],[4,4],[-4,-4]]){const pw=C.SceneTransforms.worldToWindowCoordinates(sc,C.Cartesian3.fromDegrees(${P.clon}+(${site.X}+o[0])/(cs*${P.mpd}),${P.clat}-(${site.Z}+o[1])/${P.mpd},hh));if(!pw||pw.x<=0||pw.y<=0||pw.x>=sc.canvas.clientWidth||pw.y>=sc.canvas.clientHeight)continue;if(document.elementFromPoint(pw.x+rc.left,pw.y+rc.top)!==sc.canvas)continue;const pk=sc.pick(pw);if(pk&&pk.id&&pk.id.layer==='supplement')return [pw.x,pw.y]}return null})()`); if (Array.isArray(h)) { await ev(reset); await click(h[0], h[1]); const c = await ev(`(()=>{const s=window.__mission37g.supplementClick,el=document.getElementById('lc-cid');return {ok:!!(s&&s.id&&el&&el.textContent===s.id),target:!!(s&&s.id===${JSON.stringify(site.id)})}})()`); return c; } } return { ok: false, reason: 'no-supplement-point' }; };
  await go(site, 0, -60, 260); await sleep(4000);
  R.steps.realClick1 = await realClick(); R.steps.supClick1 = await supClick();
  // ドラッグ(実マウス)とホイールズーム(実イベント)。前後で視点が変わり、描画継続(visibleTiles>0)であること
  await go(site, 0, -60, 260); await sleep(3000);
  const camKey = '(()=>{const c=window.__lcViewer.camera;return [c.positionWC.x,c.positionWC.y,c.positionWC.z].map(v=>Math.round(v)).join(",")})()'; const k0 = await ev(camKey);
  await mouse('mouseMoved', 640, 400); await mouse('mousePressed', 640, 400); for (let i = 1; i <= 8; i++) { await mouse('mouseMoved', 640 + i * 12, 400 + i * 6, { buttons: 1 }); await sleep(120); } await mouse('mouseReleased', 840, 450); await sleep(3000);
  const k1 = await ev(camKey); R.steps.dragMovedCamera = k0 !== k1;
  await page.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 640 + rect[0], y: 400 + rect[1], deltaX: 0, deltaY: -300 }); await sleep(3000); const k2 = await ev(camKey); R.steps.wheelMovedCamera = k1 !== k2;
  R.steps.afterNavTiles = await ev('window.__mission37g.visibleTiles');
  // 補完 ON→OFF→ON (本体にUIトグルが無いため __lcSup.disable()/enable() の API。UI操作ではない)
  await go(site, 0, -60, 260); await sleep(4000);
  const primCount = '(()=>{const p=window.__lcViewer.scene.primitives;let n=0;for(let i=0;i<p.length;i++){const q=p.get(i);if(q&&(q.layer==="supplement"||q._lcSupplement))n++}return n})()';
  R.steps.supPrimsOn1 = await ev(primCount);
  await ev('window.__lcSup.disable()'); await sleep(2000); R.steps.supPrimsOff = await ev(primCount); R.steps.supStateOff = await ev('(()=>{const s=window.__lcSup;return {state:s.layer.state,groupShow:s.group&&s.group.show!==undefined?s.group.show:null,groupLen:s.group&&s.group.length!==undefined?s.group.length:null}})()'); R.steps.supClickWhileOff = await supClick(); R.steps.realClickOff = await realClick();
  await ev('window.__lcSup.enable()'); R.steps.supReadyAgainMs = await until('(()=>{const s=window.__lcSup;return !!s&&s.layer.state==="ready"})()', 60000); await sleep(3000);
  R.steps.supPrimsOn2 = await ev(primCount); R.steps.supStateOn2 = await ev('(()=>{const s=window.__lcSup;return {state:s.layer.state,groupShow:s.group&&s.group.show!==undefined?s.group.show:null,groupLen:s.group&&s.group.length!==undefined?s.group.length:null}})()'); R.steps.realClickOn2 = await realClick(); R.steps.supClickOn2 = await supClick();
  R.steps.jsErrors = jsErrors; R.steps.stateErrors = (await ev('window.__mission37g.errors.length'));
} catch (e) { R.fatal = String(e.message).slice(0, 200); } finally { if (b) await b.close(); child.kill('SIGTERM'); }
fs.writeFileSync(out, JSON.stringify(R, null, 1), { flag: 'wx' }); console.log(JSON.stringify(R, null, 1));
