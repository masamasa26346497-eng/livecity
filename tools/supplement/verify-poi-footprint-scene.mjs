#!/usr/bin/env node
// Issue #77: 同一シーン(本体HTML + 区の既存3D + 道路層 + 水面 + 補完overlay[非公開・メモリ配信])での
//  (A) POI優先の回帰: 補完候補/既存建物の近傍にあるPOIを実マウスでクリックし、POIパネルが開き、補完・建物の選択が奪われないこと。
//  (B) 補完足元の真上(nadir)/斜め(45°)投影: 候補の内部点を両視点で投影→pick(補完自己か/最前面種別)→自己pick時のみ pickPosition との水平誤差を測る。
//      遮蔽(自己以外が最前面)と座標差(自己pickの水平誤差)を分離して集計する。補正・平行移動なし。
//   node tools/supplement/verify-poi-footprint-scene.mjs --ward fukushima --local-root <dir> --layers-root <dir> --overlay-dir <merged> --out <新規json>
//        [--poi-n 8 --poi-offset 0 --fp-n 6 --fp-offset 0 --budget-min 20]
// 出力は集計のみ(ID/座標/POI名/形状/画像なし)。loopback・headless SwiftShader(実GPUではない)。再開は --poi-offset/--fp-offset。
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { tallyBad } from '../lib/url-class.js';
import { createMainServer } from '../shared-city/serve-main.mjs';
import { launchBrowser } from '../lib/cdp-browser.js';
import { discoverLocalWards, toServerWards } from '../shared-city/local-wards.mjs';
import { loadRegistry, CITY_PROJECTION } from '../shared-city/ward24.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const a = process.argv.slice(2), opt = (k, d = null) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const wardId = opt('ward'), out = opt('out'), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (!wardId || !opt('local-root') || !opt('overlay-dir') || !out) { console.error('usage: --ward --local-root --layers-root --overlay-dir --out'); process.exit(2); }
if (wardId === 'sumiyoshi') { console.error('住吉は対象外'); process.exit(2); }
if (fs.existsSync(out)) { console.error('refusing to overwrite ' + out); process.exit(2); }
const PN = +opt('poi-n', 8), PO = +opt('poi-offset', 0), FN = +opt('fp-n', 6), FO = +opt('fp-offset', 0), BUDGET = +opt('budget-min', 20) * 60000;
const P = CITY_PROJECTION, cos = Math.cos(P.clat * Math.PI / 180);
const toLL = (x, z) => ({ lon: P.clon + x / (cos * P.metersPerDegree), lat: P.clat - z / P.metersPerDegree });
const pip = (x, z, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [p, q] = r[i], [e, f] = r[j]; if ((q > z) !== (f > z) && x < (e - p) * (z - q) / (f - q) + p) c = !c; } return c; };
const ovDir = path.resolve(opt('overlay-dir')), man = JSON.parse(fs.readFileSync(path.join(ovDir, 'manifest.json'), 'utf8')), tiles = {}, cands = [];
for (const t of man.tiles) { const j = JSON.parse(fs.readFileSync(path.join(ovDir, t.file), 'utf8')); tiles[t.file] = j; for (const b of j.buildings) { const ring = Array.isArray(b.polys) ? b.polys[0][0] : b.fp; if (!ring || ring.length < 3) continue; const holes = Array.isArray(b.polys) ? b.polys[0].slice(1) : [];
  const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length, cz = ring.reduce((s, p) => s + p[1], 0) / ring.length; let ip = { x: cx, z: cz };
  if (!(pip(cx, cz, ring) && !holes.some((h) => pip(cx, cz, h)))) { const zs = ring.map((p) => p[1]), z0 = Math.min(...zs), z1 = Math.max(...zs); let best = null; for (let k = 1; k < 8; k++) { const z = z0 + (z1 - z0) * k / 8, xs = []; for (const rr of [ring, ...holes]) for (let i = 0, j = rr.length - 1; i < rr.length; j = i++) { const [p, q] = rr[i], [e, f] = rr[j]; if ((q > z) !== (f > z)) xs.push((e - p) * (z - q) / (f - q) + p); } xs.sort((u, v) => u - v); for (let m = 0; m + 1 < xs.length; m += 2) { const w = xs[m + 1] - xs[m]; if (!best || w > best.w) best = { w, x: (xs[m] + xs[m + 1]) / 2, z }; } } if (best) ip = { x: best.x, z: best.z }; }
  const hk = typeof b.h === 'number' && b.h > 0; cands.push({ id: b.id, x: cx, z: cz, ix: ip.x, iz: ip.z, known: hk }); } }
cands.sort((p, q) => p.x - q.x || p.z - q.z);
const facFile = path.join(ROOT, 'public', 'map-data', 'osaka-city', 'facilities', 'wards', wardId + '.json');
const pois = fs.existsSync(facFile) ? JSON.parse(fs.readFileSync(facFile, 'utf8')).records.filter((r) => Number.isFinite(r.localX) && Number.isFinite(r.localZ)) : [];
// POI標本: 補完候補までの距離(m)が近い順に等間隔(決定的)。near=60m以内。control=300m超(補完の影響がない対照)
const nd = (r) => { let d = Infinity; for (const c of cands) { const e = Math.hypot(c.x - r.localX, c.z - r.localZ); if (e < d) d = e; } return d; };
const scored = pois.map((r) => ({ r, d: nd(r) })).sort((p, q) => p.d - q.d || p.r.localX - q.r.localX);
const nearAll = scored.filter((s) => s.d <= 60), ctlAll = scored.filter((s) => s.d > 300);
const pickEven = (arr, n, off) => { const st = Math.max(1, Math.floor(arr.length / Math.max(1, n + off))); const o = []; for (let i = Math.floor(st / 2) + off * st; i < arr.length && o.length < n; i += st) o.push(arr[i]); return o; };
const poiSample = [...pickEven(nearAll, PN, PO).map((s) => ({ ...s, kind: 'near' })), ...pickEven(ctlAll, Math.max(1, Math.floor(PN / 4)), PO).map((s) => ({ ...s, kind: 'control' }))];
const fpStep = Math.max(1, Math.floor(cands.length / Math.max(1, FN + FO))), fpSample = []; for (let i = Math.floor(fpStep / 2) + FO * fpStep; i < cands.length && fpSample.length < FN; i += fpStep) fpSample.push(cands[i]);
const R = { schema: 'livecity.poi-footprint-scene/1', ward: wardId, env: 'headless Chromium + SwiftShader(実GPUではない)・loopback・本体HTML ?ext45=1&supplement=1', overlay: { candidates: cands.length, tiles: man.tiles.length },
  poiPopulation: { records: pois.length, nearSupplement60m: nearAll.length, farControl300m: ctlAll.length }, poiRange: [PO, PO + PN], fpRange: [FO, FO + FN], poi: { rows: 0 }, fp: { rows: 0 }, jsErrors: 0, bad: {}, noCorrectionApplied: true, publishable: false };
const T0 = Date.now(), lg = (m) => console.error(`[${Math.round((Date.now() - T0) / 1000)}s] ${m}`), save = () => fs.writeFileSync(out, JSON.stringify(R, null, 1));
const reg = loadRegistry(ROOT), w = reg.wards.find((x) => x.id === wardId); if (!w) { console.error('unknown ward'); process.exit(2); }
const d = discoverLocalWards({ tilesRoot: path.resolve(opt('local-root')), layersRoot: opt('layers-root') ? path.resolve(opt('layers-root')) : null, registry: reg }), lwards = toServerWards(d);
const { srv } = createMainServer({ log: [], capture: true, localWards: lwards, overlay: { manifest: man, tiles } });
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const b = await launchBrowser({ width: 1280, height: 800 }), page = b.page, ev = (js) => page.evaluate(js).catch((e) => ({ __err: String(e.message).slice(0, 160) }));
page.on('Runtime.exceptionThrown', () => { R.jsErrors++; }); await page.send('Network.enable');
page.on('Network.responseReceived', (p) => { if (p.response.status >= 400) tallyBad(R.bad, p.response.status, p.response.url); });
const until = async (e, ms = 90000) => { const s = Date.now(); while (Date.now() - s < ms) { if ((await ev(e)) === true) return Date.now() - s; await sleep(500); } return null; };
const click = async (x, y) => { for (const ty of ['mouseMoved', 'mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type: ty, x, y, button: 'left', clickCount: 1, buttons: ty === 'mousePressed' ? 1 : 0 }); };
const nadir = (lon, lat, h) => ev(`(()=>{const v=window.__lcViewer,C=Cesium;v.camera.cancelFlight&&v.camera.cancelFlight();v.camera.lookAtTransform(C.Matrix4.IDENTITY);v.camera.setView({destination:C.Cartesian3.fromDegrees(${lon},${lat},${h}),orientation:{heading:0,pitch:-Math.PI/2,roll:0}});v.scene.requestRender();})()`);
const oblique = (lon, lat, rng) => ev(`(()=>{const v=window.__lcViewer,C=Cesium;v.camera.cancelFlight&&v.camera.cancelFlight();v.camera.lookAt(C.Cartesian3.fromDegrees(${lon},${lat},0),new C.HeadingPitchRange(0,-Math.PI/4,${rng}));v.camera.lookAtTransform(C.Matrix4.IDENTITY);v.scene.requestRender();})()`);
// 画面投影+pick(読み取りのみ)。種別: poi / supplement / existing(building) / other。canvas最前面かも hit test。
const probe = (lon, lat, h) => ev(`(()=>{const v=window.__lcViewer,C=Cesium,sc=v.scene,cv=sc.canvas,rc=cv.getBoundingClientRect();const p=(C.SceneTransforms.worldToWindowCoordinates||C.SceneTransforms.wgs84ToWindowCoordinates)(sc,C.Cartesian3.fromDegrees(${lon},${lat},${h}));if(!p)return {proj:false};
 const inView=p.x>=0&&p.y>=0&&p.x<rc.width&&p.y<rc.height;if(!inView)return {proj:true,inView:false};const cx=p.x+rc.left,cy=p.y+rc.top,top=document.elementFromPoint(cx,cy),onCanvas=top===cv;const w=new C.Cartesian2(p.x,p.y);
 const kind=(f)=>!f?'none':(f.id&&f.id.poi)?'poi':(f.id&&f.id.layer==='supplement')?'supplement':(typeof f.getProperty==='function')?'existing':'other';let f=sc.pick(w),dr=[];try{dr=sc.drillPick(w,8).map(kind)}catch(e){}
 let pos=null;try{if(sc.pickPositionSupported){const c=sc.pickPosition(w);if(c){const g=C.Cartographic.fromCartesian(c);pos={lon:C.Math.toDegrees(g.longitude),lat:C.Math.toDegrees(g.latitude),h:g.height}}}}catch(e){}
 return {proj:true,inView:true,onCanvas,x:cx,y:cy,top:kind(f),topSupId:f&&f.id&&f.id.layer==='supplement'?(f.id.featureId||null):null,topPoiId:f&&f.id&&f.id.poi?f.id.poi.id:null,drill:dr,pos}})()`);
const poiPanel = () => ev(`(()=>({on:document.getElementById('lc-poi-body').classList.contains('on'),name:(document.getElementById('lc-poi-name')||{}).textContent||'',sup:!!window.__mission37g.supplementClick,bld:window.__mission37g.selectedCanonicalId||null}))()`);
const tally = (o, k) => { o[k] = (o[k] || 0) + 1; };
try {
  await page.send('Page.navigate', { url: `http://127.0.0.1:${srv.address().port}/mission37g-osaka-24ward-mvp.html?ext45=1&supplement=1` });
  R.viewerReadyMs = await until('!!window.__lcViewer && !!window.__mission37g', 90000);
  R.optionReadyMs = await until(`!!document.querySelector('#sel-bldg-ward option[value="${w.code}"]')`, 90000);
  await ev(`(()=>{const s=document.getElementById('sel-bldg-ward');s.value='${w.code}';s.dispatchEvent(new Event('change'));})()`);
  R.buildingReadyMs = await until('window.__mission37g.buildingState==="ready"', 120000);
  await until('["ready","no-layers"].includes(window.__mission37g.wardVec&&window.__mission37g.wardVec.state)', 60000);
  R.scene = await ev('JSON.stringify({buildingState:window.__mission37g.buildingState,wardVec:window.__mission37g.wardVec&&{state:window.__mission37g.wardVec.state,layers:window.__mission37g.wardVec.layers}})').then((x) => { try { return JSON.parse(x); } catch { return null; } });
  R.supReadyMs = await until('(()=>{const s=window.__lcSup;return !!s&&s.layer.state==="ready"})()', 90000);
  R.poiReady = await until('!!(window.__mission37g.poi&&window.__mission37g.poi.total>0)', 60000);
  lg(`scene bld=${R.scene?.buildingState} roads=${R.scene?.wardVec?.layers?.roads} water=${R.scene?.wardVec?.layers?.waterways} sup=${R.supReadyMs} poiReady=${R.poiReady}`);
  // (A) POI優先
  for (const s of poiSample) {
    if (Date.now() - T0 > BUDGET) { R.budgetStopped = true; break; }
    const r = s.r, row = { kind: s.kind, nearestCandM: +s.d.toFixed(1), category: r.category || null }; R.poi.rows++;
    await ev('window.__mission37g.supplementClick=null;window.__mission37g.selectedCanonicalId=null;document.getElementById("lc-poi-body").classList.remove("on")');
    await nadir(r.longitude, r.latitude, 120); await sleep(3500);
    const pj = await probe(r.longitude, r.latitude, 6);
    row.inView = !!(pj && pj.inView); row.onCanvas = !!(pj && pj.onCanvas); row.topKind = pj && pj.top || null; row.pickedPoiIsSelf = !!(pj && pj.topPoiId === r.id); row.drill = pj && pj.drill || [];
    if (pj && pj.inView && pj.onCanvas) { await click(pj.x, pj.y); await sleep(1500); const pp = await poiPanel(); row.clicked = true; row.poiPanelOn = !!pp.on; row.poiNameMatch = !!pp.on && pp.name === (r.name || '(名称なし)'); row.supStolen = !!pp.sup; row.buildingStolen = !!pp.bld;
      row.cause = row.poiNameMatch ? 'poi-selected' : !row.pickedPoiIsSelf ? (row.topKind === 'none' ? 'poi-not-rendered-or-budget-culled' : 'poi-occluded-by-' + row.topKind) : 'poi-picked-but-panel-mismatch'; }
    else row.cause = !pj || !pj.inView ? 'projection-offscreen' : 'ui-occluded';
    tally(R.poi, 'cause:' + row.cause); (R.poi[s.kind] = R.poi[s.kind] || { n: 0, selected: 0, supStolen: 0, buildingStolen: 0 }); const g = R.poi[s.kind]; g.n++; if (row.poiNameMatch) g.selected++; if (row.supStolen) g.supStolen++; if (row.buildingStolen) g.buildingStolen++;
    (R.poiRows = R.poiRows || []).push(row); save(); lg(`poi ${s.kind} ${row.cause}`);
  }
  // (B) 補完足元 nadir / oblique
  const fp = R.fp; fp.views = { nadir: { n: 0, projected: 0, onCanvas: 0, pickSelf: 0, occluded: {}, errM: [] }, oblique45: { n: 0, projected: 0, onCanvas: 0, pickSelf: 0, occluded: {}, errM: [] } };
  for (const s of fpSample) {
    if (Date.now() - T0 > BUDGET) { R.budgetStopped = true; break; }
    const ll = toLL(s.ix, s.iz), H = s.known ? 3 : 0; fp.rows++;
    for (const [vn, go] of [['nadir', () => nadir(ll.lon, ll.lat, 200)], ['oblique45', () => oblique(ll.lon, ll.lat, 220)]]) {
      const V = fp.views[vn]; V.n++; await go(); await sleep(3500);
      const calmWait = async () => { let calm = 0; for (let k = 0; k < 15 && calm < 3; k++) { await sleep(1000); const f = await ev('(window.__lcSup&&window.__lcSup.layer.stats&&window.__lcSup.layer.stats.inflight)||0'); calm = f === 0 ? calm + 1 : 0; } };
      await calmWait(); const pj = await probe(ll.lon, ll.lat, H);
      if (pj && pj.proj) V.projected++; if (pj && pj.onCanvas) V.onCanvas++; else { tally(V.occluded, pj && pj.inView ? 'ui-occluded' : 'offscreen'); continue; }
      if (pj.top === 'supplement' && pj.topSupId === s.id) { V.pickSelf++; if (pj.pos) { const lx = (pj.pos.lon - P.clon) * cos * P.metersPerDegree, lz = -(pj.pos.lat - P.clat) * P.metersPerDegree; V.errM.push(+Math.hypot(lx - s.ix, lz - s.iz).toFixed(2)); } }
      else tally(V.occluded, pj.top === 'supplement' ? 'other-candidate' : (pj.top === 'none' ? 'pick-none' : 'covered-by-' + pj.top));
    }
    save(); lg('fp row ' + fp.rows);
  }
  const q = (xs, p) => { const s = [...xs].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))] : null; };
  for (const V of Object.values(fp.views)) { V.errP50 = q(V.errM, 0.5); V.errMax = V.errM.length ? Math.max(...V.errM) : null; }
  R.ok = R.jsErrors === 0;
} catch (e) { R.fatal = String(e.message).slice(0, 200); }
save(); try { await b.close(); } catch {} srv.close(); console.log(JSON.stringify({ out, poi: R.poi, fp: R.fp, jsErrors: R.jsErrors, fatal: R.fatal || null }, null, 1)); process.exit(0);
