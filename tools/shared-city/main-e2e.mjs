#!/usr/bin/env node
// Issue #75 第7段階: 既存本体HTML(mission37g-osaka-24ward-mvp.html)を実Chrome(CDP)で、従来(ext45+wardgroups)と ?shared=1 併用で比較する。
//   node tools/shared-city/main-e2e.mjs --out <新規json> [--runs 1] [--supplement 0|1] [--timeout-ms 150000]
// loopback のみ(serve-main.mjs)。本体HTML・座標・補完ロジックは変更しない。headless SwiftShader(実GPUではない)。
// 計測: 区グループ選択→最初の建物/詳細(wg.* と buildingFirstMs)・ネットワーク(legacy/shared/static 別 bytes)・建物pick→実クリック→selectedCanonicalId・
//       別区グループへ切替(prune/解放)・JSエラー。補完(?supplement=1)は overlay データ未配置なら「データ無し」を記録し、成功扱いにしない。
import fs from 'node:fs'; import path from 'node:path';
import { createMainServer } from './serve-main.mjs';
import { launchBrowser } from '../lib/cdp-browser.js';
const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const out = opt('out'), RUNS = +opt('runs', 1), SUP = opt('supplement', '0') === '1', TMO = +opt('timeout-ms', 150000);
if (!out) { console.error('--out <new.json>'); process.exit(2); } if (fs.existsSync(out)) { console.error('refusing to overwrite ' + out); process.exit(2); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); const T0 = Date.now(); const lg = (m) => console.error(`[${Math.round((Date.now() - T0) / 1000)}s] ${m}`);
const med = (v) => { const s = v.filter((x) => x != null).sort((p, q) => p - q); return s.length ? s[s.length >> 1] : null; };
const log = []; const { srv } = createMainServer({ log }); await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const port = srv.address().port;
const R = { schema: 'livecity.main-e2e/1', env: 'headless Chromium + SwiftShader(実GPUではない)・localhost配信', runs: RUNS, supplementFlag: SUP, results: [], note: '集計のみ。形状/ID/画像は保存しない' };
async function one(variant) {
  const qs = variant === 'shared' ? '?ext45=1&shared=1&wardgroups=1' : '?ext45=1&wardgroups=1'; const url = `http://127.0.0.1:${port}/mission37g-osaka-24ward-mvp.html${qs}${SUP ? '&supplement=1' : ''}`;
  const o = { variant, url: url.replace(/^http:\/\/127\.0\.0\.1:\d+/, ''), jsErrors: 0, errors: [], steps: {} }; const mark = log.length;
  const b = await launchBrowser({ width: 1280, height: 800 }); const page = b.page, ev = (js) => page.evaluate(js).catch((e) => ({ __err: String(e.message).slice(0, 160) }));
  o.browser = b.version;
  try {
    page.on('Runtime.exceptionThrown', (p) => { o.jsErrors++; if (o.errors.length < 5) o.errors.push(String((p.exceptionDetails && (p.exceptionDetails.exception && p.exceptionDetails.exception.description || p.exceptionDetails.text)) || '').slice(0, 160)); });
    await page.send('Network.enable'); const nt = { bytes: 0, reqs: 0, bad: {} }; const ids = new Map();
    page.on('Network.requestWillBeSent', (p) => ids.set(p.requestId, p.request.url));
    page.on('Network.responseReceived', (p) => { nt.reqs++; if (p.response.status >= 400) { let u; try { u = new URL(p.response.url); } catch { return; } const k = p.response.status + ' ' + (u.hostname === '127.0.0.1' ? u.pathname.replace(/\d+/g, '#').slice(0, 70) : 'ext:' + u.hostname); nt.bad[k] = (nt.bad[k] || 0) + 1; } });
    page.on('Network.loadingFinished', (p) => { nt.bytes += p.encodedDataLength || 0; });
    const t0 = Date.now(); await page.send('Page.navigate', { url });
    const until = async (js, ms = TMO) => { const s = Date.now(); while (Date.now() - s < ms) { const v = await ev(js); if (v === true) return Date.now() - s; await sleep(500); } return null; };
    o.steps.groupsUiMs = await until('!!document.querySelector("[data-group]") && window.__mission37g && window.__mission37g.wg && window.__mission37g.wg.state==="idle"', 90000);
    o.webgl = await ev('(()=>{const c=document.createElement("canvas");return !!(c.getContext("webgl2")||c.getContext("webgl"));})()');
    if (o.steps.groupsUiMs == null) { o.fatal = 'wardgroups UI did not become idle'; o.stats = await ev('JSON.stringify({wg:window.__mission37g&&window.__mission37g.wg&&{state:window.__mission37g.wg.state,err:window.__mission37g.wg.lastError},fail:window.__lcWebglFailure||null})'); return o; }
    o.initialRequests = nt.reqs; o.initialBytes = nt.bytes;
    // 住吉(27120)・西(27106) の所属グループ
    const grp = await ev(`fetch('mission37g-data/ward-groups.json').then(r=>r.json()).then(d=>({s:(d.groups.find(g=>g.wards.indexOf('27120')>=0)||{}).id,n:(d.groups.find(g=>g.wards.indexOf('27106')>=0)||{}).id}))`);
    o.groups = grp; const pick = (g) => ev(`(()=>{const b=document.querySelector('[data-group="${g}"]'); if(!b) return false; b.click(); return true;})()`);
    // --- 先に選ぶ群: 西区(core)。住吉(south)は本リポジトリの住吉タイルに source.json が無く wardgroups の meta が失敗するため(従来経路でも同じ=データ欠落)、2番目に切替として記録
    const tSel = Date.now(); o.steps.clickFirstGroup = await pick(grp.n);
    o.steps.buildingReadyMs = await until('(()=>{const w=window.__mission37g.wg;return w.state==="done"||w.state==="failed";})()', TMO);
    o.steps.tilesVisibleMs = await until('window.__mission37g.visibleTiles>0', 90000); await sleep(6000);
    o.steps.afterSelectBytes = nt.bytes - o.initialBytes; o.steps.afterSelectReqs = nt.reqs - o.initialRequests;
    o.wg = await ev(`(()=>{const w=window.__mission37g.wg||{};return {state:w.state,groupId:w.groupId,firstMetaMs:w.firstMetaMs,metaReadyMs:w.metaReadyMs,firstTileVisibleMs:w.firstTileVisibleMs,prunedWards:w.prunedWards,lastError:w.lastError||null,initialAssert:w.initialAssert&&w.initialAssert.pass,validation:w.validation&&w.validation.ok};})()`);
    o.main = await ev(`(()=>{const s=window.__mission37g;return {buildingState:s.buildingState,tilesetBuildings:s.tilesetBuildings,visibleTiles:s.visibleTiles,visibleBuildings:s.visibleBuildings,loadedTilesTotal:s.loadedTilesTotal};})()`);
    o.shared = await ev('window.__lcShared ? JSON.parse(JSON.stringify(window.__lcShared)) : null'); if (o.shared) { delete o.shared.hitSample; }
    // --- 建物 pick → 実クリック
    const cand = await ev(`(()=>{const v=window.__lcViewer,C=Cesium,rc=v.scene.canvas.getBoundingClientRect();const pts=[];for(let y=120;y<rc.height-120;y+=40)for(let x=200;x<rc.width-200;x+=40){const p=v.scene.pick(new C.Cartesian2(x,y));if(p&&p.content&&p.content.tile||p&&p.primitive&&p.primitive.tilesLoaded!==undefined||p&&p.id){pts.push([x,y]);}}return {n:pts.length,pts:pts.slice(0,200),rect:[rc.left,rc.top]};})()`);
    o.pick = { candidates: cand && cand.n, clicks: 0, selectedId: 0, panelMatch: 0 };
    if (cand && cand.n) { for (const [x, y] of cand.pts.filter((_, i) => i % Math.max(1, Math.floor(cand.n / 5)) === 0).slice(0, 5)) {
      await ev('window.__mission37g.selectedCanonicalId=null'); const px = x + cand.rect[0], py = y + cand.rect[1];
      for (const t of ['mouseMoved', 'mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type: t, x: px, y: py, button: 'left', clickCount: 1, buttons: t === 'mousePressed' ? 1 : 0 });
      await sleep(1200); o.pick.clicks++; const s = await ev(`(()=>{const id=window.__mission37g.selectedCanonicalId;const el=document.getElementById('lc-cid');return {id:!!id,pm:!!(id&&el&&el.textContent.indexOf(id)>=0)};})()`);
      if (s.id) o.pick.selectedId++; if (s.pm) o.pick.panelMatch++; } }
    // --- 区移動(西区グループへ)・解放
    const tSw = Date.now(); const b0 = nt.bytes; o.steps.clickSecondGroup = await pick(grp.s); o.steps.secondDoneMs = await until('(()=>{const w=window.__mission37g.wg;return w.groupId==="'+grp.s+'"&&(w.state==="done"||w.state==="failed");})()', 60000); await sleep(4000);
    o.switch = { bytes: nt.bytes - b0, wg: await ev(`(()=>{const w=window.__mission37g.wg;return {state:w.state,groupId:w.groupId,prunedWards:w.prunedWards,switches:w.switches,lastError:w.lastError||null};})()`), buildingState: await ev('window.__mission37g.buildingState') };
    // --- 補完フラグ
    if (SUP) o.supplement = await ev('(()=>{const s=window.__lcSup||null;return {adapterPresent:!!s,state:s&&s.layer&&s.layer.state||null};})()');
    o.perf = await ev(`(()=>{const m=performance.memory;return {heapMB:m?Math.round(m.usedJSHeapSize/1048576):null,renders:window.__mission37g.perf&&window.__mission37g.perf.renders};})()`);
    o.network = { reqs: nt.reqs, encodedBytes: nt.bytes, bad: nt.bad }; o.totalMs = Date.now() - t0;
  } catch (e) { o.fatal = String(e.message).slice(0, 200); } finally { await b.close(); }
  const L = log.slice(mark); const by = {}; for (const e of L) { const k = by[e.cls] = by[e.cls] || { n: 0, bytes: 0 }; k.n++; k.bytes += e.bytes || 0; } o.serverByClass = by; return o;
}
try { for (let i = 1; i <= RUNS; i++) for (const v of (i % 2 ? ['legacy', 'shared'] : ['shared', 'legacy'])) { lg(`run ${i} ${v}`); const r = await one(v); r.run = i; R.results.push(r); fs.writeFileSync(out + '.partial', JSON.stringify(R, null, 1)); } }
finally { srv.close(); }
R.summary = {}; for (const v of ['legacy', 'shared']) { const rs = R.results.filter((r) => r.variant === v && !r.fatal); R.summary[v] = { ok: rs.length, buildingReadyMs: med(rs.map((r) => r.steps.buildingReadyMs)), firstTileVisibleMs: med(rs.map((r) => r.wg && r.wg.firstTileVisibleMs)), bytes: med(rs.map((r) => r.network && r.network.encodedBytes)), reqs: med(rs.map((r) => r.network && r.network.reqs)), pickIds: rs.map((r) => r.pick && r.pick.selectedId + '/' + r.pick.clicks) }; }
fs.writeFileSync(out, JSON.stringify(R, null, 1), { flag: 'wx' }); try { fs.unlinkSync(out + '.partial'); } catch { /* noop */ } console.log(JSON.stringify(R.summary, null, 1));
