#!/usr/bin/env node
// Issue #75 第8段階: 既存本体HTML(mission37g-osaka-24ward-mvp.html)の「同一viewport・同一カメラ」で、実在の既存PLATEAU建物と補完overlayを同時表示し、
// 実マウスクリック(CDP Input.dispatchMouseEvent)で両方の詳細パネル/ID を確認する。本体HTMLは変更しない(検証サーバが応答を書き換えるだけ)。
//   node tools/shared-city/integrate-e2e.mjs --out <新規json> [--mode default|wardgroups] [--shared 0|1] [--derive-meta 1] [--n 8]
// 重要な区別:
//   - 既存建物 = repo 内の実 3D Tiles(住吉9tile)。補完 = **合成(架空)overlay**。実際の785候補overlayは CI に無い(生成にはPLATEAU2025+Overtureの取得が必要で、権利未確認の座標はrepo/artifactに出さない)。
//     合成overlayは「実建物が写っていない地面」にだけ置く(pick で空と確認した画素)。実データ補完の実測とは混同しない。
//   - 公開フラグ: overlay は publishable:false。loopback の非公開経路(__lcLocalPrivateSupplement)のみで描画される。
//   - headless SwiftShader(実GPUではない)・n=1。
import fs from 'node:fs';
import { createMainServer } from './serve-main.mjs';
import { launchBrowser } from '../lib/cdp-browser.js';
const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const out = opt('out'), MODE = opt('mode', 'default'), SHARED = opt('shared', '0') === '1', DERIVE = opt('derive-meta', MODE === 'wardgroups' ? '1' : '0') === '1', NSYN = +opt('n', 8), TMO = +opt('timeout-ms', 120000);
if (!out) { console.error('--out <new.json>'); process.exit(2); } if (fs.existsSync(out)) { console.error('refusing to overwrite ' + out); process.exit(2); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); const T0 = Date.now(); const lg = (m) => console.error(`[${Math.round((Date.now() - T0) / 1000)}s] ${m}`);
const PROJ = { clat: 34.604208, clon: 135.525020, mpd: 111320 };   // znorth-neg-v1 (supplement-layer/projection.js と同一。変更禁止)
const R = { schema: 'livecity.integrate-e2e/1', mode: MODE, shared: SHARED, deriveMeta: DERIVE, env: 'headless Chromium + SwiftShader(実GPUではない)・localhost・n=1', overlayKind: 'synthetic-fictional(実データ補完ではない)', phases: {} };

async function phase(name, overlay, plan) {
  const log = []; const { srv } = createMainServer({ log, capture: true, overlay, deriveMeta: DERIVE }); await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const port = srv.address().port;
  const qs = (MODE === 'wardgroups' ? '?ext45=1&wardgroups=1' : '?') + (SHARED ? (MODE === 'wardgroups' ? '&' : '') + 'shared=1' : '') + (overlay ? '&supplement=1' : '');
  const url = `http://127.0.0.1:${port}/mission37g-osaka-24ward-mvp.html${qs.replace('?&', '?')}`;
  const P = { url: url.replace(/^http:\/\/127\.0\.0\.1:\d+/, ''), jsErrors: 0, errors: [] };
  const b = await launchBrowser({ width: 1280, height: 800 }); const page = b.page, ev = (js) => page.evaluate(js).catch((e) => ({ __err: String(e.message).slice(0, 200) }));
  try {
    page.on('Runtime.exceptionThrown', (p) => { P.jsErrors++; if (P.errors.length < 5) P.errors.push(String((p.exceptionDetails && (p.exceptionDetails.exception && p.exceptionDetails.exception.description || p.exceptionDetails.text)) || '').slice(0, 160)); });
    await page.send('Page.navigate', { url });
    const until = async (js, ms = TMO) => { const s = Date.now(); while (Date.now() - s < ms) { const v = await ev(js); if (v === true) return Date.now() - s; await sleep(500); } return null; };
    await until('!!window.__lcViewer && !!window.__mission37g', 60000);
    if (MODE === 'wardgroups') {
      P.groupsUiMs = await until('!!document.querySelector("[data-group=south]")', 90000);
      await ev('document.querySelector("[data-group=south]").click()');
      P.groupDoneMs = await until('(()=>{const w=window.__mission37g.wg;return w.state==="done"||w.state==="failed";})()', TMO);
      P.wg = await ev('(()=>{const w=window.__mission37g.wg;return {state:w.state,groupId:w.groupId,lastError:w.lastError||null}})()');
    }
    // 同一カメラ: 最初に見つかった Cesium3DTileset の中心を 700m・俯角-60° で固定(両phaseで同一手順)
    const cam = `(()=>{const v=window.__lcViewer,C=Cesium,pr=v.scene.primitives;for(let i=0;i<pr.length;i++){const t=pr.get(i);if(t&&t.tilesLoaded!==undefined&&t.boundingSphere){v.camera.lookAtTransform(C.Matrix4.IDENTITY);v.camera.lookAt(t.boundingSphere.center,new C.HeadingPitchRange(0,C.Math.toRadians(-60),700));v.scene.requestRender();return true}}return false})()`;
    P.cameraSetMs = await until(cam, 90000); await sleep(1000); await ev(cam);
    P.tilesVisibleMs = await until('window.__mission37g.visibleTiles>0', 120000); await sleep(10000);
    P.main = await ev('(()=>{const s=window.__mission37g;return {buildingState:s.buildingState,visibleTiles:s.visibleTiles,visibleBuildings:s.visibleBuildings,loadedTilesTotal:s.loadedTilesTotal,layers:Object.fromEntries(Object.entries(s.layers||{}).map(([k,v])=>[k,(v&&(v.count||v.features||v.n||v.state))||typeof v]))}})()');
    P.shared = SHARED ? await ev('window.__lcShared?{state:window.__lcShared.state,hit:window.__lcShared.hit,miss:window.__lcShared.miss,passthrough:window.__lcShared.passthrough,errors:window.__lcShared.errors}:null') : null;
    // 実建物 pick 画素(画面内)
    const G = `(()=>{const v=window.__lcViewer,C=Cesium,sc=v.scene,rc=sc.canvas.getBoundingClientRect();const real=[],free=[];const isReal=(p)=>!!(p&&(p.content&&p.content.tile||p.primitive&&p.primitive.tilesLoaded!==undefined||p.tileset));const pk=(x,y)=>sc.pick(new C.Cartesian2(x,y));
      for(let y=150;y<rc.height-150;y+=22)for(let x=260;x<rc.width-260;x+=22){const p=pk(x,y);if(isReal(p)&&p.getProperty){real.push([x,y]);}else if(!p){let ok=true;for(const [dx,dy] of [[-14,0],[14,0],[0,-14],[0,14],[-14,-14],[14,14],[-14,14],[14,-14]]){if(pk(x+dx,y+dy)){ok=false;break}}if(!ok)continue;const g=v.camera.pickEllipsoid(new C.Cartesian2(x,y));if(!g)continue;const c=C.Cartographic.fromCartesian(g);free.push([x,y,C.Math.toDegrees(c.longitude),C.Math.toDegrees(c.latitude)]);}}
      return {rect:[rc.left,rc.top],real,free}})()`;
    const g = await ev(G); P.scan = { realPickable: g.real && g.real.length, freeGround: g.free && g.free.length };
    P.realClicks = []; const pickReal = (g.real || []).filter((_, i) => i % Math.max(1, Math.floor(g.real.length / 6)) === 0).slice(0, 6);
    const click = async (x, y) => { for (const t of ['mouseMoved', 'mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type: t, x: x + g.rect[0], y: y + g.rect[1], button: 'left', clickCount: 1, buttons: t === 'mousePressed' ? 1 : 0 }); await sleep(1500); };
    for (const [x, y] of pickReal) { await ev('window.__mission37g.selectedCanonicalId=null;window.__mission37g.supplementClick=null'); await click(x, y);
      const s = await ev(`(()=>{const id=window.__mission37g.selectedCanonicalId,el=document.getElementById('lc-cid');return {id:id||null,panel:el?el.textContent:null,ward:(document.getElementById('lb-ward')||{}).textContent||null,sup:!!window.__mission37g.supplementClick}})()`);
      P.realClicks.push({ px: [x, y], id: s.id, panelMatch: !!(s.id && s.panel && s.panel.indexOf(s.id) >= 0), wardLabel: s.ward, supplementMisfire: s.sup }); }
    P.realClickSummary = { clicks: P.realClicks.length, withId: P.realClicks.filter((c) => c.id).length, panelMatch: P.realClicks.filter((c) => c.panelMatch).length, supplementMisfire: P.realClicks.filter((c) => c.supplementMisfire).length };
    if (plan === 'scan') { // overlay 用の空地を選ぶ(地上座標→znorth-neg-v1 のローカルm)。間隔 >=40m
      const cos = Math.cos(PROJ.clat * Math.PI / 180), sel = [];
      for (const [x, y, lon, lat] of g.free) { const X = (lon - PROJ.clon) * cos * PROJ.mpd, Z = -((lat - PROJ.clat) * PROJ.mpd); if (sel.every((s) => Math.hypot(s.X - X, s.Z - Z) >= 40)) sel.push({ x, y, X, Z }); if (sel.length >= NSYN) break; }
      P.freeSpots = sel; P.realPixels = pickReal;
    }
    if (overlay) {
      P.supReady = await until('(()=>{const s=window.__lcSup;return !!s&&s.layer.state==="ready"})()', 90000); await sleep(6000);
      P.sup = await ev('(()=>{const s=window.__lcSup;return s?{state:s.layer.state,error:s.layer.error||null,stats:s.layer.stats||null}:null})()');
      P.supPrims = await ev(`(()=>{const pr=window.__lcViewer.scene.primitives;let n=0;for(let i=0;i<pr.length;i++){const p=pr.get(i);if(p&&p.layer==='supplement'||p&&p._lcSupplement)n++;}return n})()`);
      P.supClicks = [];
      for (const s of overlay.spots) {
        const pj = await ev(`(()=>{const v=window.__lcViewer,C=Cesium,cos=Math.cos(${PROJ.clat}*Math.PI/180);const lon=${PROJ.clon}+${s.X}/(cos*${PROJ.mpd}),lat=${PROJ.clat}-${s.Z}/${PROJ.mpd};const p=C.SceneTransforms.worldToWindowCoordinates?C.SceneTransforms.worldToWindowCoordinates(v.scene,C.Cartesian3.fromDegrees(lon,lat,${s.h ? s.h / 2 : 0.5})):null;if(!p)return null;const pk=v.scene.pick(p);return {x:p.x,y:p.y,inView:p.x>0&&p.y>0&&p.x<v.scene.canvas.clientWidth&&p.y<v.scene.canvas.clientHeight,pickLayer:pk&&pk.id&&pk.id.layer||null,pickId:pk&&pk.id&&pk.id.id||null}})()`);
        const row = { id: s.id, kind: s.h ? 'known-height' : 'outline-only', projected: !!pj && !pj.__err, inView: !!(pj && pj.inView), pickedAsSupplement: !!(pj && pj.pickLayer === 'supplement') };
        if (pj && pj.inView) { await ev('window.__mission37g.selectedCanonicalId=null;window.__mission37g.supplementClick=null'); await click(pj.x, pj.y);
          const c = await ev(`(()=>{const sc=window.__mission37g.supplementClick;const el=document.getElementById('lc-cid');return {clickId:sc&&sc.id||null,panelId:el?el.textContent:null,ward:(document.getElementById('lb-ward')||{}).textContent||null,height:(document.getElementById('lb-h')||{}).textContent||null,real:window.__mission37g.selectedCanonicalId||null}})()`);
          row.clicked = true; row.clickId = c.clickId; row.idMatch = c.clickId === s.id && c.panelId === s.id; row.panelLabel = c.ward; row.heightLabel = c.height; row.realMisfire = !!c.real; }
        P.supClicks.push(row); }
      // 補完 ON 後も実建物クリックが同一IDを返すか(同一画素)
      P.realAfterOverlay = []; for (const [x, y] of (overlay.realPixels || [])) { await ev('window.__mission37g.selectedCanonicalId=null'); await click(x, y); P.realAfterOverlay.push({ px: [x, y], id: await ev('window.__mission37g.selectedCanonicalId||null') }); }
      P.supSummary = { spots: overlay.spots.length, built: P.sup && P.sup.stats && P.sup.stats.built, projectedInView: P.supClicks.filter((r) => r.inView).length, picked: P.supClicks.filter((r) => r.pickedAsSupplement).length, clicked: P.supClicks.filter((r) => r.clicked).length, idMatch: P.supClicks.filter((r) => r.idMatch).length };
    }
    P.heapMB = await ev('(()=>{const m=performance.memory;return m?Math.round(m.usedJSHeapSize/1048576):null})()');
    P.network = { bad: log.filter((e) => /404/.test(e.cls)).reduce((m, e) => (m[e.path.replace(/\d+/g, '#').slice(0, 80)] = (m[e.path.replace(/\d+/g, '#').slice(0, 80)] || 0) + 1, m), {}), derivedMeta: log.filter((e) => e.cls === 'derived-meta').length, overlayServed: log.filter((e) => e.cls === 'overlay').length };
    P.stateErrors = await ev('window.__mission37g.errors.slice(0,6)');
    P.fatal = P.tilesVisibleMs == null ? 'visibleTiles stayed 0' : null;
    return { P, free: P.freeSpots };
  } catch (e) { P.fatal = String(e.message).slice(0, 200); return { P }; } finally { await b.close(); srv.close(); }
}
const mk = (spots) => { // 合成overlay(架空・publishable:false)。polys は world(x,z)[m]
  const tiles = {}, ts = 100; const bl = spots.map((s, i) => { const hs = 7, ring = [[s.X - hs, s.Z - hs], [s.X + hs, s.Z - hs], [s.X + hs, s.Z + hs], [s.X - hs, s.Z + hs]]; const known = i % 2 === 0; return { id: 'SYNTH-' + String(i + 1).padStart(3, '0'), sourceId: 'synthetic', polys: [[ring]], h: known ? 9 : null, heightEstimated: known, heightSource: known ? 'synthetic' : null, sourceDataset: 'synthetic-fixture', X: s.X, Z: s.Z }; });
  for (const b of bl) { const tx = Math.floor(b.X / ts), tz = Math.floor(b.Z / ts), k = `tile_${tx}_${tz}.json`; (tiles[k] = tiles[k] || { tx, tz, buildings: [] }).buildings.push({ id: b.id, sourceId: b.sourceId, polys: b.polys, h: b.h, heightEstimated: b.heightEstimated, heightSource: b.heightSource, sourceDataset: b.sourceDataset }); }
  const manifest = { schema: 'livecity-supplement-layer-v1', tileSize: ts, publishable: false, source: '合成データ（架空・実在建物ではない）', license: 'synthetic-test-only', attribution: null, tiles: Object.values(tiles).map((t) => ({ tx: t.tx, tz: t.tz, file: `tile_${t.tx}_${t.tz}.json`, count: t.buildings.length })), counts: { buildings: bl.length } };
  const tf = {}; for (const t of Object.values(tiles)) tf[`tile_${t.tx}_${t.tz}.json`] = { layer: 'supplement', buildings: t.buildings };
  return { manifest, tiles: tf, spots: bl.map((b) => ({ id: b.id, X: b.X, Z: b.Z, h: b.h })) }; };
lg('phase A: 既存建物のみ(補完OFF・空地スキャン)'); const A = await phase('base', null, 'scan'); R.phases.base = A.P; fs.writeFileSync(out + '.partial', JSON.stringify(R, null, 1));
if (A.free && A.free.length) { const ov = mk(A.free); ov.realPixels = A.P.realPixels; lg(`phase B: 既存+補完(合成${ov.spots.length}棟)`); const B = await phase('both', ov, 'none'); R.phases.both = B.P; }
else R.phases.both = { skipped: 'no free ground spots / base failed', fatal: A.P.fatal };
fs.writeFileSync(out, JSON.stringify(R, null, 1), { flag: 'wx' }); try { fs.unlinkSync(out + '.partial'); } catch { /* noop */ }
console.log(JSON.stringify({ base: { fatal: A.P.fatal, main: A.P.main, scan: A.P.scan, realClickSummary: A.P.realClickSummary }, both: R.phases.both.supSummary ? { sup: R.phases.both.supSummary, real: R.phases.both.realClickSummary, realAfter: R.phases.both.realAfterOverlay, jsErrors: R.phases.both.jsErrors, state: R.phases.both.sup } : R.phases.both }, null, 1));
