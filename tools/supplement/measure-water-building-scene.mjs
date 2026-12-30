#!/usr/bin/env node
// Issue #77: 本体HTML同一シーン(区の既存3D + 道路層 + GSI WA 水面層 waterways.json)で、水面と建物の画面投影を実測する小バッチ。
//   node tools/supplement/measure-water-building-scene.mjs --ward fukushima --local-root <dir> --layers-root <dir> --ward-dir <2025再生成dir> --out <新規json> [--n-in 14] [--n-near 6] [--views nadir,oblique45]
// 水面層の接続は本体の既存区別レイヤー経路(<ward>/layers/waterways.json の kind:'area')そのもの。本体HTMLは変更しない。
// 水面層は opt-in: layers に waterways.json を置いたときだけ描かれる(置かなければ従来どおり=既定OFF)。--layers-root を変えて ON/OFF を比較する。
// 各標本(重心が水面内の建物、水面から50m以内の建物): 足元(h=0)と最寄り水面縁(+0.5m)を投影し、画面距離/(px/m) と実距離の差、屋根pickのcanonicalId一致を記録。
// 出力は集計のみ(ID/座標/形状/画像なし)。補正・平行移動は掛けない。headless SwiftShader(実GPUではない)・loopback。
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { createMainServer } from '../shared-city/serve-main.mjs';
import { launchBrowser } from '../lib/cdp-browser.js';
import { discoverLocalWards, toServerWards } from '../shared-city/local-wards.mjs';
import { loadRegistry, CITY_PROJECTION } from '../shared-city/ward24.mjs';
import { pip } from './build-ward-road-layer.mjs';
import { isMainModule } from '../lib/paths.js';

/** 水面(features: {p:外周,h:穴})に対する点の最寄り縁(穴含む)と距離。範囲外は null。 */
export function nearestWaterEdge(features, x, z, maxM = 150) {
  let best = null;
  for (const f of features) for (const ring of [f.p, ...(f.h || [])]) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j], b = ring[i], dx = b[0] - a[0], dz = b[1] - a[1], l = dx * dx + dz * dz; let t = l ? ((x - a[0]) * dx + (z - a[1]) * dz) / l : 0; t = Math.max(0, Math.min(1, t));
    const px = a[0] + t * dx, pz = a[1] + t * dz, d = Math.hypot(x - px, z - pz); if (d <= maxM && (!best || d < best.d)) best = { d, x: px, z: pz };
  }
  return best;
}
export const inWater = (features, x, z) => features.some((f) => pip(x, z, f.p) && !(f.h || []).some((h) => pip(x, z, h)));
/** 標本選定(メモリ内のみ): 水面内(全件、上限nIn) + 水面縁50m以内(重心は水面外)を距離順に等間隔でnNear件。 */
export function selectSamples(attrsList, features, nIn, nNear) {
  const inW = [], near = [];
  for (const [id, v] of attrsList) { const [h, , x, z] = v; if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
    if (inWater(features, x, z)) { const e = nearestWaterEdge(features, x, z); if (e) inW.push({ id, h, x, z, e, kind: 'inWater' }); }
    else { const e = nearestWaterEdge(features, x, z, 50); if (e) near.push({ id, h, x, z, e, kind: 'near50' }); } }
  inW.sort((p, q) => p.x - q.x || p.z - q.z); near.sort((p, q) => p.x - q.x || p.z - q.z);
  const step = Math.max(1, Math.floor(near.length / Math.max(1, nNear))), nearS = []; for (let i = Math.floor(step / 2); i < near.length && nearS.length < nNear; i += step) nearS.push(near[i]);
  return { inWaterTotal: inW.length, near50Total: near.length, samples: [...inW.slice(0, nIn), ...nearS] };
}

/** pick結果とID不一致の原因分類(集計用、IDは出さない)。s=標本{id,h,x,z}, m=ブラウザ計測{kind,pickedId,drill}, byId=Map(id->[h,_,x,z])。 */
export function classifyMismatch(s, m, byId) {
  if (m.kind === 'existing' && m.pickedId === s.id) return null;
  const drill = Array.isArray(m.drill) ? m.drill : [];
  const ownInDrill = drill.includes(s.id);
  if (m.kind === 'none') return { cause: 'pick-none' };
  if (m.kind === 'other') return { cause: ownInDrill ? 'covered-by-non-building-layer' : 'non-building-primitive-picked', ownInDrill };
  const o = byId.get(m.pickedId); let dist = null, dh = null;
  if (o) { dist = +Math.hypot(o[2] - s.x, o[3] - s.z).toFixed(1); dh = +(Math.min(o[0], 200) - Math.min(s.h, 200)).toFixed(1); }
  if (ownInDrill) return { cause: dh != null && dh > 0 ? 'roof-occlusion-by-taller-neighbor' : 'pick-order-neighbor-in-front', ownInDrill, neighborDistM: dist, neighborHeightDiffM: dh };
  return { cause: dist != null && dist < 30 ? 'adjacent-building-picked(own-not-pickable)' : 'projection-or-other', ownInDrill, neighborDistM: dist, neighborHeightDiffM: dh };
}

if (isMainModule(import.meta.url)) {
  const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  const a = process.argv.slice(2), opt = (k, d = null) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
  const wardId = opt('ward'), out = opt('out'), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  if (!wardId || !opt('local-root') || !opt('layers-root') || !opt('ward-dir') || !out) { console.error('usage: --ward --local-root --layers-root --ward-dir --out'); process.exit(2); }
  if (wardId === 'sumiyoshi') { console.error('住吉は対象外'); process.exit(2); }
  if (fs.existsSync(out)) { console.error('refusing to overwrite ' + out); process.exit(2); }
  const P = CITY_PROJECTION, cos = Math.cos(P.clat * Math.PI / 180);
  const toLL = (x, z) => ({ lon: P.clon + x / (cos * P.metersPerDegree), lat: P.clat - z / P.metersPerDegree });
  const wd = path.resolve(opt('ward-dir')), lr = path.resolve(opt('layers-root'));
  const wf = path.join(lr, wardId, 'layers', 'waterways.json'), waterOn = fs.existsSync(wf);
  // 標本は常に区の GSI 水面(--water-json、既定=layers-root の waterways.json)から選ぶ。OFF 実行は同じ標本で比較する。
  const wj = opt('water-json', wf);
  const feats = JSON.parse(fs.readFileSync(wj, 'utf8')).features.filter((f) => f.kind === 'area');
  const all = []; for (const f of fs.readdirSync(path.join(wd, 'attrs'))) { const j = JSON.parse(fs.readFileSync(path.join(wd, 'attrs', f), 'utf8')); for (const e of Object.entries(j.byId)) all.push(e); }
  const byId = new Map(all);
  const waitMode = opt('wait', 'legacy'); // legacy: 2.5秒待ち×最大6回 / settle: 全tilesetが tilesLoaded かつ pending=0 かつ processing=0 を連続2回確認(最大60秒)してから pick
  const topmost = opt('topmost', '0') === '1'; // 1: 屋根点と足元点で最前面primitiveの種別(建物/他+primitive型)と同点の再pick3回を記録
  const fpById = new Map(); if (opt('jsonl')) for (const line of fs.readFileSync(path.resolve(opt('jsonl')), 'utf8').split('\n')) { if (!line) continue; try { const r = JSON.parse(line); if (byId.has(r.id) && r.fp) fpById.set(r.id, r.fp); } catch { /* noop */ } }
  const sel = selectSamples(all, feats, +opt('n-in', 14), +opt('n-near', 6)), sample = sel.samples;
  const R = { schema: 'livecity.water-building-scene/1', waitMode, topmost, ward: wardId, env: 'headless Chromium + SwiftShader(実GPUではない)・loopback・本体HTML ?ext45=1・2025再生成既存3D+tran道路層', waterLayerFilePresent: waterOn, waterFeatures: feats.length,
    inWaterTotal: sel.inWaterTotal, near50Total: sel.near50Total, sampled: sample.length, sampledInWater: sample.filter((s) => s.kind === 'inWater').length, views: {}, jsErrors: 0, noCorrectionApplied: true };
  const reg = loadRegistry(ROOT), w = reg.wards.find((x) => x.id === wardId); if (!w) { console.error('unknown ward'); process.exit(2); }
  const d = discoverLocalWards({ tilesRoot: path.resolve(opt('local-root')), layersRoot: lr, registry: reg }), lwards = toServerWards(d);
  R.localWards = { adopted: lwards.length, rejected: d.rejected.length };
  const { srv } = createMainServer({ log: [], capture: true, localWards: lwards });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const b = await launchBrowser({ width: 1280, height: 800 }), page = b.page, ev = (js) => page.evaluate(js).catch((e) => ({ __err: String(e.message).slice(0, 160) }));
  page.on('Runtime.exceptionThrown', () => { R.jsErrors++; });
  const until = async (e, ms = 90000) => { const s = Date.now(); while (Date.now() - s < ms) { if ((await ev(e)) === true) return Date.now() - s; await sleep(500); } return null; };
  const med = (xs) => { const s = xs.filter(Number.isFinite).sort((p, q) => p - q); return s.length ? s[Math.floor(s.length / 2)] : null; };
  const q90 = (xs) => { const s = xs.filter(Number.isFinite).sort((p, q) => p - q); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * 0.9))] : null; };
  try {
    await page.send('Page.navigate', { url: `http://127.0.0.1:${srv.address().port}/mission37g-osaka-24ward-mvp.html?ext45=1` });
    R.viewerReadyMs = await until('!!window.__lcViewer && !!window.__mission37g', 90000);
    R.optionReadyMs = await until(`!!document.querySelector('#sel-bldg-ward option[value="${w.code}"]')`, 90000);
    await ev(`(()=>{const s=document.getElementById('sel-bldg-ward');s.value='${w.code}';s.dispatchEvent(new Event('change'));})()`);
    R.buildingReadyMs = await until('window.__mission37g.buildingState==="ready"', 120000);
    R.wardVecReadyMs = await until('["ready","no-layers"].includes(window.__mission37g.wardVec&&window.__mission37g.wardVec.state)', 60000);
    R.scene = await ev('window.__mission37g.buildingState+"/"+(window.__mission37g.wardVec&&window.__mission37g.wardVec.state)');
    R.wardVecLayers = await ev('(window.__mission37g.wardVec&&window.__mission37g.wardVec.layers)||null');
    const VIEWS = { nadir: -90, oblique45: -45 }, want = (opt('views', 'nadir,oblique45')).split(',');
    const runPass = async (store) => {
    for (const [vn, pitch] of Object.entries(VIEWS)) {
      if (!want.includes(vn)) continue;
      const rows = [];
      for (const s of sample) {
        const ll = toLL(s.x, s.z), ql = toLL(s.e.x, s.e.z), hh = s.h >= 200 ? 3 : Math.max(s.h, 1);
        await ev(`(()=>{const v=window.__lcViewer,C=Cesium;v.camera.cancelFlight&&v.camera.cancelFlight();v.camera.lookAt(C.Cartesian3.fromDegrees(${ll.lon},${ll.lat},${hh / 2}),new C.HeadingPitchRange(0,${pitch * Math.PI / 180},250));v.camera.lookAtTransform(C.Matrix4.IDENTITY);v.scene.requestRender();})()`);
        let m = null, settleMs = null, settleTimeout = false;
        if (waitMode === 'settle') { const t0 = Date.now(); let okc = 0; while (Date.now() - t0 < 60000) { await sleep(1000); const q = await ev(`(()=>{let n=0,l=0,pe=0,pr=0;const P=window.__lcViewer.scene.primitives;for(let i=0;i<P.length;i++){const t=P.get(i);if(t&&t.statistics&&'tilesLoaded' in t){n++;if(t.tilesLoaded)l++;pe+=t.statistics.numberOfPendingRequests||0;pr+=t.statistics.numberOfTilesProcessing||0}}return n>0&&l===n&&pe===0&&pr===0})()`); okc = q === true ? okc + 1 : 0; if (okc >= 2) { settleMs = Date.now() - t0; break; } } if (settleMs == null) settleTimeout = true; await sleep(500); }
        for (let t = 0; t < (waitMode === 'settle' ? 1 : 6) && !(m && (m.pickedId || m.noProj)); t++) { if (waitMode !== 'settle') await sleep(2500);
          m = await ev(`(()=>{const v=window.__lcViewer,C=Cesium,sc=v.scene,cv=sc.canvas,W=C.SceneTransforms.worldToWindowCoordinates||C.SceneTransforms.wgs84ToWindowCoordinates;
            const pr=(lon,lat,h)=>{const p=W(sc,C.Cartesian3.fromDegrees(lon,lat,h));return p?{x:p.x,y:p.y}:null};
            const B=pr(${ll.lon},${ll.lat},0),R=pr(${ll.lon},${ll.lat},${hh}),Q=pr(${ql.lon},${ql.lat},0.5),B10=pr(${ll.lon + 10 / (cos * P.metersPerDegree)},${ll.lat},0);
            if(!B||!R||!Q||!B10)return {noProj:true};
            const inView=[B,R,Q].every((p)=>p.x>0&&p.y>0&&p.x<cv.clientWidth&&p.y<cv.clientHeight);
            let pickedId=null,kind='none';const pk=sc.pick(new C.Cartesian2(R.x,R.y));
            if(pk){kind=typeof pk.getProperty==='function'?'existing':'other';if(kind==='existing'){pickedId=pk.getProperty('canonicalId')||null}}
            let drill=[];try{drill=sc.drillPick(new C.Cartesian2(R.x,R.y),8).map((q)=>typeof q.getProperty==='function'?(q.getProperty('canonicalId')||'?'):'other')}catch(e){}
            const cls=(q)=>typeof q.getProperty==='function'?'building':('other:'+((q.primitive&&q.primitive.constructor&&q.primitive.constructor.name)||(q.collection&&q.collection.constructor&&q.collection.constructor.name)||typeof q));
            let drillK=[],foot=null,reps=[];if(${topmost}){try{drillK=sc.drillPick(new C.Cartesian2(R.x,R.y),8).map(cls)}catch(e){}
              try{const f=sc.pick(new C.Cartesian2(B.x,B.y));foot=f?(typeof f.getProperty==='function'?{k:'building',id:f.getProperty('canonicalId')||null}:{k:cls(f)}):{k:'none'}}catch(e){}
              for(let i=0;i<3;i++){const r=sc.pick(new C.Cartesian2(R.x,R.y));reps.push(r?(typeof r.getProperty==='function'?(r.getProperty('canonicalId')||'?'):cls(r)):null)}}
            return {inView,kind,pickedId,drill,drillK,foot,reps,pxPer10m:Math.hypot(B10.x-B.x,B10.y-B.y),baseWater:{dx:B.x-Q.x,dy:B.y-Q.y}};})()`); }
        if (!m || m.__err || m.noProj) { rows.push({ status: 'noProjection', kind: s.kind }); continue; }
        const ppm = m.pxPer10m / 10, row = { kind: s.kind, status: !m.inView ? 'offscreen' : (m.kind === 'existing' ? 'picked' : 'pick-' + m.kind), idMatch: m.pickedId === s.id, h: s.h };
        row.baseWaterScreenM = +(Math.hypot(m.baseWater.dx, m.baseWater.dy) / ppm).toFixed(2); row.baseWaterTrueM = +s.e.d.toFixed(2); row.diffM = +(row.baseWaterScreenM - row.baseWaterTrueM).toFixed(2);
        const cls = classifyMismatch(s, m, byId); if (cls) row.mismatch = cls;
        row.wait = { mode: waitMode, settleMs, settleTimeout };
        if (topmost) { row.topmost = { roofTop: m.drillK && m.drillK[0] || null, drillKinds: m.drillK || [], ownRank: (m.drill || []).indexOf(s.id), footPick: m.foot ? (m.foot.k === 'building' ? (m.foot.id === s.id ? 'self' : 'other-building') : m.foot.k) : null, repick: { n: (m.reps || []).length, self: (m.reps || []).filter((x) => x === s.id).length } };
          const fp = fpById.get(s.id); if (fp) { const feats2 = feats; const cx = s.x, cz = s.z; const vin = fp.filter(([x, z]) => inWater(feats2, x, z)).length; let dmin = Infinity; for (const [x, z] of fp) { const e = nearestWaterEdge(feats2, x, z, 150); if (e) dmin = Math.min(dmin, e.d); }
            row.footprintControl = { verts: fp.length, vertsInWater: vin, repInWater: inWater(feats2, cx, cz), minVertToWaterEdgeM: Number.isFinite(dmin) ? +dmin.toFixed(2) : null }; } }
        rows.push(row);
      }
      const ok = rows.filter((r) => r.status === 'picked'), proj = rows.filter((r) => r.diffM != null);
      store[vn] = { pitchDeg: pitch, tried: rows.length, statusCounts: rows.reduce((o, r) => (o[r.status] = (o[r.status] || 0) + 1, o), {}), picked: ok.length, idMatch: ok.filter((r) => r.idMatch).length,
        byKind: ['inWater', 'near50'].reduce((o, k) => (o[k] = { tried: rows.filter((r) => r.kind === k).length, picked: ok.filter((r) => r.kind === k).length, idMatch: ok.filter((r) => r.kind === k && r.idMatch).length }, o), {}),
        mismatchCauses: rows.reduce((o, r) => { if (r.mismatch) o[r.mismatch.cause] = (o[r.mismatch.cause] || 0) + 1; return o; }, {}),
        mismatchDetail: rows.filter((r) => r.mismatch).map((r) => ({ kind: r.kind, status: r.status, ...r.mismatch, wait: r.wait, topmost: r.topmost, footprintControl: r.footprintControl })),
        perSample: topmost ? rows.map((r) => ({ kind: r.kind, status: r.status, idMatch: !!r.idMatch, wait: r.wait, topmost: r.topmost, footprintControl: r.footprintControl })) : undefined,
        projected: proj.length, baseWaterDiff_m: { p50: med(proj.map((r) => r.diffM)), p90abs: q90(proj.map((r) => Math.abs(r.diffM))), maxAbs: proj.length ? Math.max(...proj.map((r) => Math.abs(r.diffM))) : null }, heightsP50: med(rows.map((r) => r.h)) };
    }
    };
    await runPass(R.views);
    // --switch 1: 区の選択を解除→再選択(区切替)後に、同一標本・同一視点で再測定(afterSwitch)。ロード状態のリセット有無も記録。
    if (opt('switch', '0') === '1') {
      R.beforeSwitchState = await ev('window.__mission37g.buildingState+"/"+(window.__mission37g.wardVec&&window.__mission37g.wardVec.state)');
      await ev(`(()=>{const s=document.getElementById('sel-bldg-ward');s.value='';s.dispatchEvent(new Event('change'));})()`); await sleep(4000);
      R.stateWhileCleared = await ev('window.__mission37g.buildingState+"/"+(window.__mission37g.wardVec&&window.__mission37g.wardVec.state)');
      await ev(`(()=>{const s=document.getElementById('sel-bldg-ward');s.value='${w.code}';s.dispatchEvent(new Event('change'));})()`);
      const rb = await until('window.__mission37g.buildingState==="ready"', 120000), rv = await until('["ready","no-layers"].includes(window.__mission37g.wardVec&&window.__mission37g.wardVec.state)', 60000);
      R.afterSwitch = { buildingReadyMs: rb, wardVecReadyMs: rv, wardVecLayers: await ev('(window.__mission37g.wardVec&&window.__mission37g.wardVec.layers)||null'), views: {} };
      await runPass(R.afterSwitch.views);
    }
  } catch (e) { R.error = String(e && e.message || e).slice(0, 200); }
  R.ok = !R.error && R.jsErrors === 0 && Object.values(R.views).length > 0 && Object.values(R.views).every((v) => v.picked > 0);
  R.note = '真上(nadir)では足元-水面縁の画面距離/実距離が一致するはず。斜めは縦方向が縮むため参考値(pxPer10mは東西方向基準)。標本のみ・全建物ではない。足元の見た目(接地/前後関係)は目視していない。';
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true }); fs.writeFileSync(out, JSON.stringify(R, null, 1));
  await b.close?.(); srv.close(); console.log(JSON.stringify(R)); process.exit(0);
}
