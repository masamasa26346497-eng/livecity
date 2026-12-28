#!/usr/bin/env node
// Issue #77: 道路標本が pick できない原因の切り分け(mount / ready / visibility / ID付与 / Cesium投入頂点)。
//   node tools/supplement/probe-road-mount.mjs --ward fukushima --tran <tran dir> --local-root <d> --layers-root <d> --out <新規json> [--road-n 4] [--vcull both|0|1]
// 方法(補正なし・集計のみ。ID/座標/形状は出さない):
//  1) 新規ドキュメントで GeometryInstance を包み、道路レイヤー(layer が roads.json)のインスタンス(id オブジェクトと
//     Cesium へ渡した頂点 ECEF)を記録する。= 「描画直前の実頂点」。GPU 頂点バッファの読み戻しではない(RTC/float32 は別問題)。
//  2) 標本は元 tran GML(独立元)から選ぶ。頂点の比較は Cesium 投入頂点(ECEF→測地→標本 ENU)と元 GML 経緯度(同 ENU)で、
//     PROJ 変換の自己比較にならないよう、元 GML は PROJ を一切通さない。
//  3) 標本ごとに ①インスタンス生成の有無(mount) ②所属 Primitive の ready/show ③属性 show ④真上250mでの scene.pick /
//     drillPick の最前面・背後に道路IDがあるか、を ?vcull=0 と既定(vcull有効)で同一視点・同一標本で比較する。
//  地表深度(pickPosition)は使わない。頂点整合と実描画(pick)は別判定。
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { createMainServer } from '../shared-city/serve-main.mjs';
import { launchBrowser } from '../lib/cdp-browser.js';
import { discoverLocalWards, toServerWards } from '../shared-city/local-wards.mjs';
import { loadRegistry, CITY_PROJECTION } from '../shared-city/ward24.mjs';
import { listGml } from './build-ward-road-layer.mjs';
import { tallyBad } from '../lib/url-class.js';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const r2 = (v) => v === null || !Number.isFinite(v) ? null : Math.round(v * 100) / 100;

export const parsePosListLatLon = (txt) => { const n = txt.trim().split(/\s+/).map(Number); const o = []; for (let i = 0; i + 2 < n.length; i += 3) o.push({ lat: n[i], lon: n[i + 1], h: n[i + 2] }); return o; };
const ringArea = (r) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]); return Math.abs(a / 2); };
/** 頂点集合 A から B への最近傍距離の分位(m)。順序/閉じ点/間引きの差に依存しない。 */
export function nearestStats(A, B) {
  const d = A.map((a) => Math.min(...B.map((b) => Math.hypot(a[0] - b[0], a[1] - b[1])))).sort((x, y) => x - y);
  const q = (p) => d.length ? d[Math.min(d.length - 1, Math.floor(p * d.length))] : null;
  return { n: d.length, p50: r2(q(0.5)), p90: r2(q(0.9)), max: d.length ? r2(d[d.length - 1]) : null };
}
/** 頂点整合の判定。両方向の最大が tol(m) 以内なら aligned。 */
export function judgeVertices(ab, ba, tol = 0.5) {
  if (!ab || !ba || !ab.n || !ba.n) return 'no-vertices';
  return Math.max(ab.max, ba.max) <= tol ? 'aligned' : 'vertex-diff';
}
/** 実描画(pick)の判定。 */
export function judgePick(o) {
  if (!o) return 'no-data'; if (o.cause) return o.cause;
  if (!o.mounted) return 'not-mounted';
  if (!o.primitiveReady) return 'primitive-not-ready';
  if (!o.visible) return 'hidden';
  if (o.topIsTarget) return 'picked-top';
  if (o.behindTarget) return 'picked-behind(occluded)';
  return 'mounted-but-not-pickable';
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();

async function main() {
  const a = process.argv.slice(2), opt = (k, d = null) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
  const wardId = opt('ward'), out = opt('out');
  for (const k of ['tran', 'local-root', 'layers-root']) if (!opt(k)) { console.error('missing --' + k); process.exit(2); }
  if (!wardId || !out) { console.error('usage: --ward --out ...'); process.exit(2); }
  if (wardId === 'sumiyoshi') { console.error('住吉は対象外'); process.exit(2); }
  if (fs.existsSync(out)) { console.error('refusing to overwrite ' + out); process.exit(2); }
  const RN = +opt('road-n', 4), MODES = opt('vcull', 'both') === 'both' ? ['0', '1'] : [opt('vcull')], BUDGET = +opt('budget-min', 20) * 60000;
  const P = CITY_PROJECTION, cos = Math.cos(P.clat * Math.PI / 180), toM = (p) => [(p.lon - P.clon) * cos * P.metersPerDegree, (p.lat - P.clat) * P.metersPerDegree];
  const pickEven = (arr, n) => { if (arr.length <= n) return arr; const o = []; for (let i = 0; i < n; i++) o.push(arr[Math.floor((i + 0.5) * arr.length / n)]); return o; };
  // 標本: 元 tran GML(小さい外周のみ・PROJ 非経由)
  const roads = [];
  for (const f of listGml(path.resolve(opt('tran')))) { const xml = fs.readFileSync(f, 'utf8');
    for (const rm of xml.matchAll(/<tran:Road\b[^>]*gml:id="([^"]+)"[\s\S]*?<\/tran:Road>/g)) { const lm = rm[0].match(/<tran:lod1MultiSurface>[\s\S]*?<\/tran:lod1MultiSurface>/); if (!lm) continue;
      const ex = lm[0].match(/<gml:exterior>[\s\S]*?<gml:posList[^>]*>([\s\S]*?)<\/gml:posList>/g); if (!ex || ex.length !== 1 || lm[0].includes('<gml:interior>')) continue;
      const pts = parsePosListLatLon(ex[0].match(/<gml:posList[^>]*>([\s\S]*?)<\/gml:posList>/)[1]); if (pts.length < 4) continue;
      const mm = pts.map(toM), xs = mm.map((p) => p[0]), ys = mm.map((p) => p[1]), w = Math.max(...xs) - Math.min(...xs), hh = Math.max(...ys) - Math.min(...ys);
      if (Math.max(w, hh) < 10 || Math.max(w, hh) > 40 || Math.min(w, hh) < 3 || ringArea(mm) < 40) continue;
      roads.push({ id: 'tran:' + rm[1], ring: pts }); }
    if (roads.length > RN * 80) break; }
  // 描画対象は layers/roads.json にある id のみ(builder は地下(subsurface)・重複・領域外などを除外する)。層に無い標本は「描画対象外」として別集計。
  const layerIds = new Set(JSON.parse(fs.readFileSync(path.join(path.resolve(opt('layers-root')), wardId, 'layers', 'roads.json'), 'utf8')).features.map((f) => f.id));
  const inLayer = roads.filter((r) => layerIds.has(r.id)), notInLayer = roads.length - inLayer.length;
  const sample = pickEven(inLayer, RN);
  const reg = loadRegistry(ROOT), w = reg.wards.find((x) => x.id === wardId); if (!w) { console.error('unknown ward'); process.exit(2); }
  const d = discoverLocalWards({ tilesRoot: path.resolve(opt('local-root')), layersRoot: path.resolve(opt('layers-root')), registry: reg }), lwards = toServerWards(d);
  const { srv } = createMainServer({ log: [], capture: true, localWards: lwards });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const b = await launchBrowser({ width: 1280, height: 800 }), page = b.page, ev = (js) => page.evaluate(js).catch((e) => ({ __err: String(e.message).slice(0, 160) }));
  const R = { schema: 'livecity.road-mount-probe/1', ward: wardId, env: 'headless Chromium + SwiftShader(実GPUではない)・loopback・本体HTML ?ext45=1', coordinateConvention: 'znorth-neg-v1',
    note: '頂点比較は Cesium 投入頂点(GeometryInstance 構築時の ECEF)と元 tran GML 経緯度。GPU バッファ読戻しではない。地表深度は不使用。', sampleSize: sample.length, candidateRoads: roads.length, candidatesNotInLayer: notInLayer, layerFeatures: layerIds.size, modes: {}, jsErrors: 0, bad: {}, noCorrectionApplied: true, publishable: false };
  const T0 = Date.now(), lg = (m) => console.error(`[${Math.round((Date.now() - T0) / 1000)}s] ${m}`), save = () => fs.writeFileSync(out, JSON.stringify(R, null, 1));
  page.on('Runtime.exceptionThrown', () => { R.jsErrors++; }); await page.send('Network.enable');
  page.on('Network.responseReceived', (p) => { if (p.response.status >= 400) tallyBad(R.bad, p.response.status, p.response.url); });
  //   // Primitive.prototype.update を包み、初回 update 時(geometryInstances がまだ残っている)に道路レイヤーの id と投入頂点を記録する
  // (GeometryInstance/PolygonGeometry は非 configurable で包めない。prototype は書換え可)。
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__rec={byFeature:new Map(),wrapped:null,count:0,prims:0};
(()=>{let C;Object.defineProperty(window,'Cesium',{configurable:true,get(){return C},set(v){C=v;try{const P=v.Primitive.prototype,u=P.update;P.update=function(f){try{if(!this.__seen){this.__seen=true;window.__rec.prims++;const gi=this.geometryInstances,arr=Array.isArray(gi)?gi:(gi?[gi]:[]);for(const o of arr){const id=o&&o.id;if(id&&typeof id==='object'&&/roads/.test(String(id.layer))){const h=o.geometry&&o.geometry._polygonHierarchy;window.__rec.byFeature.set(id.featureId,{id,pos:h&&h.positions?h.positions.slice():null,holes:h&&h.holes?h.holes.length:0,height:o.geometry&&o.geometry._height});window.__rec.count++}}}}catch(e){}return u.call(this,f)};window.__rec.wrapped=true}catch(e){window.__rec.wrapped='err:'+String(e.message).slice(0,80)}}})})();` });
  const until = async (e, ms = 90000) => { const s = Date.now(); while (Date.now() - s < ms) { if ((await ev(e)) === true) return Date.now() - s; await sleep(500); } return null; };
  const camJs = (s) => { const c = s.ring.reduce((o, p) => ({ lon: o.lon + p.lon / s.ring.length, lat: o.lat + p.lat / s.ring.length }), { lon: 0, lat: 0 });
    return `(()=>{const v=window.__lcViewer,C=Cesium;v.camera.cancelFlight&&v.camera.cancelFlight();v.camera.lookAtTransform(C.Matrix4.IDENTITY);v.camera.setView({destination:C.Cartesian3.fromDegrees(${c.lon},${c.lat},250),orientation:{heading:0,pitch:-Math.PI/2,roll:0}});v.scene.requestRender();})()`; };
  const probe = (s) => ev(`(()=>{const v=window.__lcViewer,C=Cesium,sc=v.scene,rc=sc.canvas.getBoundingClientRect(),id=${JSON.stringify(s.id)};sc.pickTranslucentDepth=false;
 const rec=window.__rec.byFeature.get(id);const R=${JSON.stringify(s.ring.map((p) => [p.lon, p.lat]))};
 const cl=R.reduce((o,p)=>[o[0]+p[0]/R.length,o[1]+p[1]/R.length],[0,0]);const fr=C.Transforms.eastNorthUpToFixedFrame(C.Cartesian3.fromDegrees(cl[0],cl[1],0)),inv=C.Matrix4.inverseTransformation(fr,new C.Matrix4());
 const enu=(c)=>{const p=C.Matrix4.multiplyByPoint(inv,c,new C.Cartesian3());return [p.x,p.y]};
 const out={mounted:!!rec,instancesTotal:window.__rec.count,wrapped:window.__rec.wrapped};
 if(rec){out.renderedRing=rec.pos?rec.pos.map(enu):null;out.holes=rec.holes;out.polyHeight=rec.height===undefined?null:rec.height;
  const ps=sc.primitives;let found=null,nPrim=0,nReady=0,nShow=0;for(let i=0;i<ps.length;i++){const p=ps.get(i);if(!p||!p.getGeometryInstanceAttributes)continue;nPrim++;if(p.ready)nReady++;if(p.show)nShow++;let at=null;try{at=p.getGeometryInstanceAttributes(rec.id)}catch(e){}if(at){found={ready:!!p.ready,show:!!p.show,attrShow:at.show?at.show[0]:null,hasColor:!!at.color,translucent:!!(p.appearance&&p.appearance.translucent)};break}}
  out.areaPrimitives={total:nPrim,ready:nReady,show:nShow};out.primitive=found;out.primitiveReady=!!(found&&found.ready);out.visible=!!(found&&found.show&&found.attrShow!==0);}
 const w=C.SceneTransforms.worldToWindowCoordinates||C.SceneTransforms.wgs84ToWindowCoordinates;const mid=w(sc,C.Cartesian3.fromDegrees(cl[0],cl[1],1.4));
 if(!mid||!(mid.x>=0&&mid.y>=0&&mid.x<rc.width&&mid.y<rc.height)){out.cause='offscreen';return out}
 const P=new C.Cartesian2(mid.x,mid.y);const top=sc.pick(P);const topId=top&&top.id&&typeof top.id==='object'?top.id:null;out.topKind=!top?'none':(typeof top.getProperty==='function'?'building':(topId?String(topId.layer).replace(/[^a-z]/gi,'').slice(0,12):'other'));
 out.topIsTarget=!!(topId&&topId.featureId===id);let dl=[];try{dl=sc.drillPick(P,12)||[]}catch(e){out.drillErr=1}
 out.drillKinds=dl.map((o)=>typeof o.getProperty==='function'?'building':(o.id&&typeof o.id==='object'?(o.id.featureId===id?'TARGET':'roadlike:'+(/roads/.test(String(o.id.layer))?1:0)):'other'));
 out.behindTarget=out.drillKinds.includes('TARGET')&&!out.topIsTarget;
 let m=null;try{m=window.__mission45k&&window.__mission45k.snapshot?window.__mission45k.snapshot():null}catch(e){out.snapshotErr=String(e.message).slice(0,60)}out.vcull=m&&{on:m.vcull,residentCells:m.residentCells,indexedCells:m.indexedCells,residentVertices:m.residentVertices,pending:m.pendingCells};
 return out})()`);
  try {
    for (const mode of MODES) {
      if (Date.now() - T0 > BUDGET) { R.budgetStopped = true; break; }
      const M = R.modes['vcull' + mode] = { rows: [], load: {} };
      await page.send('Page.navigate', { url: `http://127.0.0.1:${srv.address().port}/mission37g-osaka-24ward-mvp.html?ext45=1${mode === '0' ? '&vcull=0' : ''}` });
      M.load.viewerMs = await until('!!window.__lcViewer && !!window.__mission37g', 90000);
      M.load.optionMs = await until(`!!document.querySelector('#sel-bldg-ward option[value="${w.code}"]')`, 90000);
      await ev(`(()=>{const s=document.getElementById('sel-bldg-ward');s.value='${w.code}';s.dispatchEvent(new Event('change'));})()`);
      M.load.buildingMs = await until('window.__mission37g.buildingState==="ready"', 120000);
      M.load.vecMs = await until('window.__mission37g.wardVec&&window.__mission37g.wardVec.state==="ready"', 90000);
      M.load.wardVec = await ev('(()=>{const x=window.__mission37g.wardVec;return x?{state:x.state,layers:x.layers}:null})()');
      M.load.recorderWrapped = await ev('window.__rec&&window.__rec.wrapped'); M.load.roadInstancesAfterLoad = await ev('window.__rec.count');
      lg(`vcull${mode}: load ${JSON.stringify(M.load)}`);
      let n = 0;
      for (const s of sample) {
        if (Date.now() - T0 > BUDGET) { R.budgetStopped = true; break; } n++;
        await ev(camJs(s)); await sleep(2500); for (let k = 0; k < 8; k++) { await ev('window.__lcViewer.scene.render()'); await sleep(700); }
        let o = await probe(s), tries = 1; while (o && !o.cause && !o.__err && !o.topIsTarget && tries < 3) { for (let k = 0; k < 8; k++) { await ev('window.__lcViewer.scene.render()'); await sleep(900); } o = await probe(s); tries++; }
        if (!o || o.__err) { M.rows.push({ n, cause: 'error:' + (o && o.__err) }); save(); continue; }
        // 頂点整合(Cesium 投入頂点 vs 元 GML)。標本 ENU は probe と同じ重心フレーム。
        const ringE = o.renderedRing, src = (() => { const c = s.ring.reduce((q, p) => [q[0] + p.lon / s.ring.length, q[1] + p.lat / s.ring.length], [0, 0]); return { c }; })();
        const srcE = await ev(`(()=>{const C=Cesium,R=${JSON.stringify(s.ring.map((p) => [p.lon, p.lat]))},cl=R.reduce((o,p)=>[o[0]+p[0]/R.length,o[1]+p[1]/R.length],[0,0]);const fr=C.Transforms.eastNorthUpToFixedFrame(C.Cartesian3.fromDegrees(cl[0],cl[1],0)),inv=C.Matrix4.inverseTransformation(fr,new C.Matrix4());return R.map((p)=>{const q=C.Matrix4.multiplyByPoint(inv,C.Cartesian3.fromDegrees(p[0],p[1],0),new C.Cartesian3());return [q.x,q.y]})})()`);
        const vt = ringE && Array.isArray(srcE) ? { renderedToSource: nearestStats(ringE, srcE), sourceToRendered: nearestStats(srcE, ringE), renderedVertices: ringE.length, sourceVertices: srcE.length } : null;
        void src;
        const row = { n, tries, pick: judgePick(o), mounted: o.mounted, primitive: o.primitive || null, areaPrimitives: o.areaPrimitives || null, topKind: o.topKind, drillKinds: o.drillKinds, polyHeight: o.polyHeight, holes: o.holes, vcull: o.vcull || null,
          vertices: vt && { ...vt, verdict: judgeVertices(vt.renderedToSource, vt.sourceToRendered) } };
        M.rows.push(row); save(); lg(`vcull${mode} row ${n}: pick=${row.pick} vtx=${row.vertices && row.vertices.verdict}`);
      }
      const tally = {}; M.rows.forEach((r) => { tally[r.pick || r.cause] = (tally[r.pick || r.cause] || 0) + 1; }); M.pickVerdicts = tally;
      const vt = {}; M.rows.forEach((r) => { const k = r.vertices ? r.vertices.verdict : 'no-vertices'; vt[k] = (vt[k] || 0) + 1; }); M.vertexVerdicts = vt;
      M.mountedCount = M.rows.filter((r) => r.mounted).length; M.roadInstancesAtEnd = await ev('window.__rec.count');
    }
    R.ok = R.jsErrors === 0;
  } catch (e) { R.fatal = String(e.message).slice(0, 200); }
  save(); try { await b.close(); } catch {} srv.close();
  console.log(JSON.stringify({ out, modes: Object.fromEntries(Object.entries(R.modes).map(([k, v]) => [k, { load: v.load, pick: v.pickVerdicts, vertices: v.vertexVerdicts, mounted: v.mountedCount }])), jsErrors: R.jsErrors, fatal: R.fatal || null }, null, 1)); process.exit(0);
}
