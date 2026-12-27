#!/usr/bin/env node
// Issue #77: 道路面と重なり>50%で保留中の補完候補(面奥/面縁/交差)の少数標本と、既存建物の同条件対照を、
// 本体HTML同一シーン(既存3D+道路層+水面+補完overlay[非公開・メモリ配信])で 真上/斜め45° から比較する。
//   node tools/supplement/verify-road-overlap-scene.mjs --ward fukushima --tran <tran dir> --local-root <d> --layers-root <d> --overlay-dir <merged> --existing-jsonl <jsonl> --out <新規json>
//        [--per-cat 2 --ex-n 6 --offset 0 --budget-min 14]
// 出力は集計のみ(ID/座標/形状/画像なし。行は序数)。補正・移動・昇格・削除なし。loopback・headless SwiftShader(実GPUではない)。
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { tallyBad } from '../lib/url-class.js';
import { createMainServer } from '../shared-city/serve-main.mjs';
import { launchBrowser } from '../lib/cdp-browser.js';
import { discoverLocalWards, toServerWards } from '../shared-city/local-wards.mjs';
import { loadRegistry, CITY_PROJECTION } from '../shared-city/ward24.mjs';
import { listGml } from './build-ward-road-layer.mjs';
import { readRoadFaces, indexFaces, classifyOne } from './classify-road-overlap-cause.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const a = process.argv.slice(2), opt = (k, d = null) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const wardId = opt('ward'), out = opt('out'), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (!wardId || !opt('tran') || !opt('local-root') || !opt('overlay-dir') || !opt('existing-jsonl') || !out) { console.error('usage: --ward --tran --local-root --layers-root --overlay-dir --existing-jsonl --out'); process.exit(2); }
if (wardId === 'sumiyoshi') { console.error('住吉は対象外'); process.exit(2); }
if (fs.existsSync(out)) { console.error('refusing to overwrite ' + out); process.exit(2); }
const PER = +opt('per-cat', 2), EXN = +opt('ex-n', 6), OFF = +opt('offset', 0), BUDGET = +opt('budget-min', 14) * 60000;
const P = CITY_PROJECTION, cos = Math.cos(P.clat * Math.PI / 180);
const toLL = (x, z) => ({ lon: P.clon + x / (cos * P.metersPerDegree), lat: P.clat - z / P.metersPerDegree });
const pip = (x, z, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [p, q] = r[i], [e, f] = r[j]; if ((q > z) !== (f > z) && x < (e - p) * (z - q) / (f - q) + p) c = !c; } return c; };
const bboxOf = (r) => { let x0 = 1e18, z0 = 1e18, x1 = -1e18, z1 = -1e18; for (const [x, z] of r) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } return [x0, z0, x1, z1]; };
// 内部代表点(重心が輪郭内ならそれ、外なら最も広い走査線の中点)
const interior = (ring, holes = []) => { const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length, cz = ring.reduce((s, p) => s + p[1], 0) / ring.length;
  if (pip(cx, cz, ring) && !holes.some((h) => pip(cx, cz, h))) return { x: cx, z: cz }; const [, z0, , z1] = bboxOf(ring); let best = null;
  for (let k = 1; k < 8; k++) { const z = z0 + (z1 - z0) * k / 8, xs = []; for (const rr of [ring, ...holes]) for (let i = 0, j = rr.length - 1; i < rr.length; j = i++) { const [p, q] = rr[i], [e, f] = rr[j]; if ((q > z) !== (f > z)) xs.push((e - p) * (z - q) / (f - q) + p); }
    xs.sort((u, v) => u - v); for (let m = 0; m + 1 < xs.length; m += 2) { const w = xs[m + 1] - xs[m]; if (!best || w > best.w) best = { w, x: (xs[m] + xs[m + 1]) / 2, z }; } } return best ? { x: best.x, z: best.z } : { x: cx, z: cz }; };
const ovDir = path.resolve(opt('overlay-dir')), man = JSON.parse(fs.readFileSync(path.join(ovDir, 'manifest.json'), 'utf8')), tiles = {}, cands = [];
for (const t of man.tiles) { const j = JSON.parse(fs.readFileSync(path.join(ovDir, t.file), 'utf8')); tiles[t.file] = j; for (const b of j.buildings) { const ring = Array.isArray(b.polys) ? b.polys[0][0] : b.fp; if (ring && ring.length >= 3) cands.push({ id: b.id, ring, holes: Array.isArray(b.polys) ? b.polys[0].slice(1) : [], known: typeof b.h === 'number' && b.h > 0, hVal: typeof b.h === 'number' ? b.h : null, z0: typeof b.z0 === 'number' ? b.z0 : 0 }); } }
const proj = JSON.parse(fs.readFileSync(path.join(ROOT, 'config/areas/osaka-city.json'), 'utf8')).projection;
const faces = readRoadFaces(listGml(path.resolve(opt('tran'))), proj), ix = indexFaces(faces), CELL = 50;
const med = (v) => { const s = v.filter(Number.isFinite).sort((p, q) => p - q); return s.length ? s[Math.floor(s.length / 2)] : null; };
const medH = (r) => { const [x0, z0, x1, z1] = bboxOf(r); const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, hs = []; for (let i = -6; i <= 6; i++) for (let j = -6; j <= 6; j++) for (const k of ix.g.get(Math.floor(cx / CELL) + i + ',' + (Math.floor(cz / CELL) + j)) || []) hs.push(ix.faces[k].h); return med(hs); };
const classify = (r) => { const c = classifyOne(r, ix, 0.5, medH(r)); return c.cat ? c : null; };
const hold = []; for (const c of cands) { const k = classify(c.ring); if (k) hold.push({ ...c, cat: k.cat, edgeD: k.edgeD, frac: k.m.frac }); }
const pop = {}; for (const h of hold) pop[h.cat] = (pop[h.cat] || 0) + 1;
// 標本: カテゴリごとに edgeD 順の等間隔(決定的)。--offset で別標本。
const pickEven = (arr, n, off) => { const st = Math.max(1, Math.floor(arr.length / Math.max(1, n + off))); const o = []; for (let i = Math.floor(st / 2) + off * st; i < arr.length && o.length < n; i += st) o.push(arr[i]); return o; };
const sample = []; for (const cat of Object.keys(pop).sort()) sample.push(...pickEven(hold.filter((h) => h.cat === cat).sort((p, q) => p.edgeD - q.edgeD || p.ring[0][0] - q.ring[0][0]), PER, OFF).map((s) => ({ ...s, kind: 'supplement' })));
// 既存対照: 既存2025で同分類(>50%)の建物。canonicalId を持つもの(jsonl の id)
const W = (() => { const b = cands.map((c) => bboxOf(c.ring)); return [Math.min(...b.map((x) => x[0])) - 200, Math.min(...b.map((x) => x[1])) - 200, Math.max(...b.map((x) => x[2])) + 200, Math.max(...b.map((x) => x[3])) + 200]; })();
const exHold = []; for (const l of fs.readFileSync(path.resolve(opt('existing-jsonl')), 'utf8').split('\n')) { if (!l) continue; const rec = JSON.parse(l), r = rec.fp; const cid = rec.canonicalId || rec.id; if (!r || r.length < 3 || !cid) continue; const b = bboxOf(r); if (b[0] < W[0] || b[2] > W[2] || b[1] < W[1] || b[3] > W[3]) continue; const k = classify(r); if (k) exHold.push({ id: cid, ring: r, holes: [], known: true, cat: k.cat, edgeD: k.edgeD }); }
const exPop = {}; for (const h of exHold) exPop[h.cat] = (exPop[h.cat] || 0) + 1;
const exSample = pickEven(exHold.sort((p, q) => p.edgeD - q.edgeD || p.ring[0][0] - q.ring[0][0]), EXN, OFF).map((s) => ({ ...s, kind: 'existing' }));
const R = { schema: 'livecity.road-overlap-scene/1', ward: wardId, env: 'headless Chromium + SwiftShader(実GPUではない)・loopback・本体HTML ?ext45=1&supplement=1', coordinateConvention: 'znorth-neg-v1',
  population: { overlayCandidates: cands.length, supplementRoadOver50: hold.length, byCategory: pop, existingRoadOver50InWindow: exHold.length, existingByCategory: exPop }, sampleOffset: OFF, sampleSizes: { supplement: sample.length, existing: exSample.length },
  rows: [], summary: {}, jsErrors: 0, bad: {}, noCorrectionApplied: true, publishable: false };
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
// 読み取りのみ。drill は種別だけ返す(supplement自己/他・existing自己/他・road/water/other)。ID は自己判定に使うのみで返さない。
const probe = (lon, lat, h, selfId, kind) => ev(`(()=>{const v=window.__lcViewer,C=Cesium,sc=v.scene,cv=sc.canvas,rc=cv.getBoundingClientRect();const p=(C.SceneTransforms.worldToWindowCoordinates||C.SceneTransforms.wgs84ToWindowCoordinates)(sc,C.Cartesian3.fromDegrees(${lon},${lat},${h}));if(!p)return {proj:false};
 if(!(p.x>=0&&p.y>=0&&p.x<rc.width&&p.y<rc.height))return {proj:true,inView:false};const el=document.elementFromPoint(p.x+rc.left,p.y+rc.top),onCanvas=el===cv,self=${JSON.stringify(selfId)};
 const k=(f)=>{if(!f)return 'none';if(f.id&&f.id.layer==='supplement')return f.id.featureId===self?'sup-self':'sup-other';if(typeof f.getProperty==='function'){const c=f.getProperty('canonicalId');return c===self?'existing-self':'existing-other'}if(f.id&&f.id.poi)return 'poi';const n=(f.primitive&&f.primitive.constructor&&f.primitive.constructor.name)||'?';const t=String((f.id&&(f.id.layer||f.id.kind||f.id.type))||'');if(/road|tran/i.test(t))return 'road:'+t.slice(0,24);if(/water|river|mizu|gsiwater/i.test(t))return 'water:'+t.slice(0,24);return 'other:'+n+(t?':'+t.slice(0,24):'')};
 const w=new C.Cartesian2(p.x,p.y);let top=k(sc.pick(w)),dr=[];try{dr=sc.drillPick(w,10).map(k)}catch(e){}return {proj:true,inView:true,onCanvas,x:p.x+rc.left,y:p.y+rc.top,top,drill:dr}})()`);
const sel = () => ev(`(()=>({sup:window.__mission37g.supplementClick||null,bld:window.__mission37g.selectedCanonicalId||null}))()`);
const tilesLoadedAll = () => ev(`(()=>{const sc=window.__lcViewer.scene,ps=sc.primitives;let n=0,ok=0;for(let i=0;i<ps.length;i++){const p=ps.get(i);if(p&&p.tilesLoaded!==undefined){n++;if(p.tilesLoaded)ok++}}return {n,ok,all:n>0&&n===ok}})()`);
const surfH = (lon, lat) => ev(`(()=>{try{const sc=window.__lcViewer.scene,C=Cesium;if(!sc.sampleHeightSupported)return null;const h=sc.sampleHeight(C.Cartographic.fromDegrees(${lon},${lat}),[],0.5);return Number.isFinite(h)?h:null}catch(e){return null}})()`);
const tally = (o, k) => { o[k] = (o[k] || 0) + 1; };
const calmWait = async () => { let calm = 0; for (let k = 0; k < 15 && calm < 3; k++) { await sleep(1000); const f = await ev('(window.__lcSup&&window.__lcSup.layer.stats&&window.__lcSup.layer.stats.inflight)||0'); calm = f === 0 ? calm + 1 : 0; } const t0 = Date.now(); let tl = await tilesLoadedAll(); while (!(tl && tl.all) && Date.now() - t0 < 25000) { await sleep(1000); tl = await tilesLoadedAll(); } return { tilesetsLoaded: !!(tl && tl.all), tilesets: tl && tl.n, waitedMs: Date.now() - t0 }; };
try {
  await page.send('Page.navigate', { url: `http://127.0.0.1:${srv.address().port}/mission37g-osaka-24ward-mvp.html?ext45=1&supplement=1` });
  R.viewerReadyMs = await until('!!window.__lcViewer && !!window.__mission37g', 90000);
  R.optionReadyMs = await until(`!!document.querySelector('#sel-bldg-ward option[value="${w.code}"]')`, 90000);
  await ev(`(()=>{const s=document.getElementById('sel-bldg-ward');s.value='${w.code}';s.dispatchEvent(new Event('change'));})()`);
  R.buildingReadyMs = await until('window.__mission37g.buildingState==="ready"', 120000);
  await until('["ready","no-layers"].includes(window.__mission37g.wardVec&&window.__mission37g.wardVec.state)', 60000);
  R.scene = await ev('JSON.stringify({buildingState:window.__mission37g.buildingState,wardVec:window.__mission37g.wardVec&&{state:window.__mission37g.wardVec.state,layers:window.__mission37g.wardVec.layers}})').then((x) => { try { return JSON.parse(x); } catch { return null; } });
  R.supReadyMs = await until('(()=>{const s=window.__lcSup;return !!s&&s.layer.state==="ready"})()', 90000);
  lg(`scene bld=${R.scene?.buildingState} layers=${JSON.stringify(R.scene?.wardVec?.layers)} sup=${R.supReadyMs}`);
  let n = 0;
  for (const s of [...sample, ...exSample]) {
    if (Date.now() - T0 > BUDGET) { R.budgetStopped = true; break; }
    let H = 0, HS = 'n/a'; n++; const ip = interior(s.ring, s.holes), ll = toLL(ip.x, ip.z), row = { n, kind: s.kind, category: s.cat, edgeDistM: +s.edgeD.toFixed(1), heightKnown: !!s.known, views: {} };
    for (const [vn, go] of [['nadir', () => nadir(ll.lon, ll.lat, 200)], ['oblique45', () => oblique(ll.lon, ll.lat, 220)]]) {
      await ev('window.__mission37g.supplementClick=null;window.__mission37g.selectedCanonicalId=null'); await go(); await sleep(3500);
      // 初回(読込安定前)と安定後(補完inflight=0・既存3D tilesLoaded待ち)を分けて記録。探針高さ: 補完=描画輪郭の実高さ(高さ不明は輪郭+当たり判定fill=z0+2.2m、立体化しない)、既存=sampleHeight の実測表面高(取れなければ 6m 固定=fallback)。
      const hOf = async () => { if (s.kind === 'supplement') return s.known ? { h: s.z0 + s.hVal, src: 'render-extrude-top' } : { h: s.z0 + 2.2, src: 'outline-pick-fill(z0+2.2)' }; const sh = await surfH(ll.lon, ll.lat); return sh !== null && sh > 0 ? { h: sh, src: 'sampleHeight' } : { h: 6, src: 'fallback6' }; };
      const h0 = await hOf(); const pj0 = await probe(ll.lon, ll.lat, h0.h, s.id, s.kind); const first = { top: pj0 && pj0.top || null, pickSelf: !!(pj0 && pj0.top === (s.kind === 'supplement' ? 'sup-self' : 'existing-self')), inView: !!(pj0 && pj0.inView) };
      const settle = await calmWait(); const hh = await hOf(); H = hh.h; HS = hh.src;
      const pj = await probe(ll.lon, ll.lat, H, s.id, s.kind), v = { probeHeightSource: HS, first, settle, probeHeightChangedAfterSettle: Math.abs(h0.h - H) > 0.5, projected: !!(pj && pj.proj), inView: !!(pj && pj.inView), onCanvas: !!(pj && pj.onCanvas), top: pj && pj.top || null, drill: pj && pj.drill || [] };
      v.pickSelf = v.top === (s.kind === 'supplement' ? 'sup-self' : 'existing-self'); v.selfInDrill = v.drill.includes(s.kind === 'supplement' ? 'sup-self' : 'existing-self');
      v.roadOrWaterInDrill = v.drill.some((q) => /^(other|road|water):/.test(q)); v.roadInDrill = v.drill.some((q) => q.startsWith('road:')); v.waterInDrill = v.drill.some((q) => q.startsWith('water:'));
      if (vn === 'nadir' && pj && pj.inView && pj.onCanvas) { await click(pj.x, pj.y); await sleep(1500); const c = await sel(); v.clickSelf = s.kind === 'supplement' ? !!(c.sup && JSON.stringify(c.sup).includes(s.id)) : c.bld === s.id; v.clickPanelAny = !!(c.sup || c.bld); }
      v.cause = !v.projected || !v.inView ? 'offscreen' : !v.onCanvas ? 'ui-occluded' : v.pickSelf ? 'self' : v.selfInDrill ? 'covered-by-' + v.top.split(':')[0] : 'self-not-pickable(top=' + v.top.split(':')[0] + ')';
      row.views[vn] = v; }
    delete row.views.nadir.drill; delete row.views.oblique45.drill; R.rows.push(row); save(); lg(`row ${n} ${s.kind}/${s.cat}: nadir=${row.views.nadir.cause} obl=${row.views.oblique45.cause}`);
  }
  for (const kind of ['supplement', 'existing']) for (const cat of [...new Set(R.rows.filter((r) => r.kind === kind).map((r) => r.category))].sort()) { const rs = R.rows.filter((r) => r.kind === kind && r.category === cat), S = (R.summary[kind + ':' + cat] = { n: rs.length });
    for (const vn of ['nadir', 'oblique45']) { const vs = rs.map((r) => r.views[vn]); S[vn] = { projected: vs.filter((v) => v.projected).length, onCanvas: vs.filter((v) => v.onCanvas).length, pickSelf: vs.filter((v) => v.pickSelf).length, selfInDrill: vs.filter((v) => v.selfInDrill).length, causes: vs.reduce((o, v) => { tally(o, v.cause); return o; }, {}), firstPickSelf: vs.filter((v) => v.first && v.first.pickSelf).length, probeHeightSource: vs.reduce((o, v) => { tally(o, v.probeHeightSource); return o; }, {}), tilesetsLoadedAfterSettle: vs.filter((v) => v.settle && v.settle.tilesetsLoaded).length, roadInDrill: vs.filter((v) => v.roadInDrill).length, waterInDrill: vs.filter((v) => v.waterInDrill).length }; }
    S.clickSelfNadir = rs.filter((r) => r.views.nadir.clickSelf).length; S.roadOrWaterInDrill = rs.filter((r) => r.views.nadir.roadOrWaterInDrill).length; }
  R.ok = R.jsErrors === 0;
} catch (e) { R.fatal = String(e.message).slice(0, 200); }
save(); try { await b.close(); } catch {} srv.close(); console.log(JSON.stringify({ out, population: R.population, summary: R.summary, jsErrors: R.jsErrors, fatal: R.fatal || null }, null, 1)); process.exit(0);
