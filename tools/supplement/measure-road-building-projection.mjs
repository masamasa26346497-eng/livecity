#!/usr/bin/env node
// Issue #77: 同一シーン(本体HTML + 区の既存3D + 道路層)で、道路沿いの既存建物の「真上(nadir)」と「斜め(45°)」の画面投影差を実測する小バッチ。
//   node tools/supplement/measure-road-building-projection.mjs --ward fukushima --local-root <dir> --layers-root <dir> --ward-dir <2025再生成dir> --out <新規json> [--n 6]
// 各建物: 屋根代表点(repX,repZ,h) / 足元(h=0) / 最寄り道路面頂点(+1.4m) を両視点で投影し、
//   (a) pickPosition(屋根点) と期待座標の水平誤差(m)・canonicalId 一致  (b) 屋根-足元の画面オフセット(m換算, 高さ視差) (c) 足元-道路の画面距離と実距離の比 を記録する。
// 出力は集計のみ(ID/座標/形状/画像なし)。loopback・headless SwiftShader(実GPUではない)。補正・平行移動は一切掛けない。
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { createMainServer } from '../shared-city/serve-main.mjs';
import { launchBrowser } from '../lib/cdp-browser.js';
import { discoverLocalWards, toServerWards } from '../shared-city/local-wards.mjs';
import { loadRegistry, CITY_PROJECTION } from '../shared-city/ward24.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const a = process.argv.slice(2), opt = (k, d = null) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const wardId = opt('ward'), out = opt('out'), N = +opt('n', 6), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (!wardId || !opt('local-root') || !opt('layers-root') || !opt('ward-dir') || !out) { console.error('usage: --ward --local-root --layers-root --ward-dir --out'); process.exit(2); }
if (wardId === 'sumiyoshi') { console.error('住吉は対象外'); process.exit(2); }
if (fs.existsSync(out)) { console.error('refusing to overwrite ' + out); process.exit(2); }
const P = CITY_PROJECTION, cos = Math.cos(P.clat * Math.PI / 180);
const toLL = (x, z) => ({ lon: P.clon + x / (cos * P.metersPerDegree), lat: P.clat - z / P.metersPerDegree });
const toLocal = (lon, lat) => ({ x: (lon - P.clon) * cos * P.metersPerDegree, z: -(lat - P.clat) * P.metersPerDegree });
// 標本選定(メモリ内のみ): 道路面頂点から30m以内にある h>=8m の建物を、区内で等間隔に選ぶ
const wd = path.resolve(opt('ward-dir')), roads = JSON.parse(fs.readFileSync(path.join(path.resolve(opt('layers-root')), wardId, 'layers', 'roads.json'), 'utf8')).features.filter((f) => f.kind === 'area');
const rv = []; for (const f of roads) for (const q of f.p) rv.push(q);
const G = 40, grid = new Map(); for (const q of rv) { const k = Math.floor(q[0] / G) + ',' + Math.floor(q[1] / G); (grid.get(k) || grid.set(k, []).get(k)).push(q); }
const nearRoad = (x, z) => { let best = null; const gx = Math.floor(x / G), gz = Math.floor(z / G); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const q of grid.get((gx + i) + ',' + (gz + j)) || []) { const d = Math.hypot(q[0] - x, q[1] - z); if (!best || d < best.d) best = { d, x: q[0], z: q[1] }; } return best && best.d <= 30 ? best : null; };
const cand = [], byIdAll = new Map();
for (const f of fs.readdirSync(path.join(wd, 'attrs'))) { const j = JSON.parse(fs.readFileSync(path.join(wd, 'attrs', f), 'utf8')); for (const [id, v] of Object.entries(j.byId)) { const [h, , x, z] = v; byIdAll.set(id, { h, x, z }); if (!(h >= 8 && h < 200)) continue; const r = nearRoad(x, z); if (r) cand.push({ id, h, x, z, r }); } }
cand.sort((p, q) => p.x - q.x || p.z - q.z);
const step = Math.max(1, Math.floor(cand.length / N)), sample = []; for (let i = Math.floor(step / 2); i < cand.length && sample.length < N; i += step) sample.push(cand[i]);
const R = { schema: 'livecity.road-building-projection/1', ward: wardId, env: 'headless Chromium + SwiftShader(実GPUではない)・loopback・本体HTML ?ext45=1・2025再生成既存3D+tran道路層', candidatesNearRoad: cand.length, sampled: sample.length, views: {}, jsErrors: 0, noCorrectionApplied: true };
const reg = loadRegistry(ROOT), w = reg.wards.find((x) => x.id === wardId); if (!w) { console.error('unknown ward'); process.exit(2); }
const d = discoverLocalWards({ tilesRoot: path.resolve(opt('local-root')), layersRoot: path.resolve(opt('layers-root')), registry: reg }), lwards = toServerWards(d);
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
  const VIEWS = { nadir: -90, oblique45: -45 };
  const runPass = async (store) => {
  for (const [vn, pitch] of Object.entries(VIEWS)) {
    const rows = [];
    for (const s of sample) {
      const ll = toLL(s.x, s.z), qll = toLL(s.r.x, s.r.z);
      // 注視点=屋根の半分の高さ。カメラ距離300m、方位は北(heading 0)固定。
      await ev(`(()=>{const v=window.__lcViewer,C=Cesium;v.camera.cancelFlight&&v.camera.cancelFlight();v.camera.lookAt(C.Cartesian3.fromDegrees(${ll.lon},${ll.lat},${s.h / 2}),new C.HeadingPitchRange(0,${pitch * Math.PI / 180},300));v.camera.lookAtTransform(C.Matrix4.IDENTITY);v.scene.requestRender();})()`);
      let m = null;
      for (let t = 0; t < 8 && !(m && m.pickedId); t++) { await sleep(2500);
        m = await ev(`(()=>{const v=window.__lcViewer,C=Cesium,sc=v.scene,cv=sc.canvas,W=C.SceneTransforms.worldToWindowCoordinates||C.SceneTransforms.wgs84ToWindowCoordinates;
          const pr=(lon,lat,h)=>{const p=W(sc,C.Cartesian3.fromDegrees(lon,lat,h));return p?{x:p.x,y:p.y}:null};
          const R=pr(${ll.lon},${ll.lat},${s.h}),B=pr(${ll.lon},${ll.lat},0),Q=pr(${qll.lon},${qll.lat},1.4),R10=pr(${ll.lon + 10 / (cos * P.metersPerDegree)},${ll.lat},${s.h});
          if(!R||!B||!Q||!R10)return {noProj:true};
          const inView=[R,B,Q].every((p)=>p.x>0&&p.y>0&&p.x<cv.clientWidth&&p.y<cv.clientHeight);
          let pickedId=null,pos=null,kind='none';const pk=sc.pick(new C.Cartesian2(R.x,R.y));
          if(pk){kind=typeof pk.getProperty==='function'?'existing':'other';if(kind==='existing'){pickedId=pk.getProperty('canonicalId')||null}}
          try{const pp=sc.pickPosition(new C.Cartesian2(R.x,R.y));if(pp){const g=C.Cartographic.fromCartesian(pp);pos={lon:C.Math.toDegrees(g.longitude),lat:C.Math.toDegrees(g.latitude),h:g.height}}}catch(e){}
          const dp=(pt)=>{const o=[];try{for(const e of sc.drillPick(new C.Cartesian2(pt.x,pt.y),6)){const ex=e&&typeof e.getProperty==='function';const id=ex?(e.getProperty('canonicalId')||null):null;let hh=null;if(ex){try{hh=e.getProperty('height')??e.getProperty('h')??null}catch(_){}}o.push({k:ex?'existing':'other',own:id===${JSON.stringify(s.id)},h:hh})}}catch(_){}return o};
          const fp=pr(${ll.lon},${ll.lat},0.5);const drillRoof=dp(R),drillFoot=fp?dp(fp):[];
          let footPickPos=null;try{if(fp){const pp=sc.pickPosition(new C.Cartesian2(fp.x,fp.y));if(pp){const g=C.Cartographic.fromCartesian(pp);footPickPos={lon:C.Math.toDegrees(g.longitude),lat:C.Math.toDegrees(g.latitude),h:g.height}}}}catch(e){}
          return {drillRoof,drillFoot,footPickPos,inView,kind,pickedId,pos,pxPer10m:Math.hypot(R10.x-R.x,R10.y-R.y),roofBase:{dx:R.x-B.x,dy:R.y-B.y},baseRoad:{dx:B.x-Q.x,dy:B.y-Q.y}};})()`); }
      if (!m || m.__err || m.noProj) { rows.push({ status: 'noProjection' }); continue; }
      const ppm = m.pxPer10m / 10, row = { status: !m.inView ? 'offscreen' : (m.kind === 'existing' ? 'picked' : 'pick-' + m.kind), inView: m.inView, idMatch: m.pickedId === s.id, pxPerM: +ppm.toFixed(3), h: s.h };
      if (m.pos) { const L = toLocal(m.pos.lon, m.pos.lat); row.pickErrH = +Math.hypot(L.x - s.x, L.z - s.z).toFixed(2); row.pickErrV = +(m.pos.h - s.h).toFixed(2); }
      if (m.pickedId && m.pickedId !== s.id) { const o = byIdAll.get(m.pickedId); if (o) row.pickedOther = { h: o.h, dx: +(o.x - s.x).toFixed(1), dz: +(o.z - s.z).toFixed(1), heightConsistencyM: row.pickErrV != null ? +Math.abs(s.h + row.pickErrV - o.h).toFixed(2) : null }; } // 屋根pick高さ(s.h+pickErrV)が別建物の屋根高と一致=その屋根面に当たった(遮蔽)証拠。相対量のみ出力
      row.roofBaseOffsetM = +(Math.hypot(m.roofBase.dx, m.roofBase.dy) / ppm).toFixed(2); row.roofBaseOverH = +(row.roofBaseOffsetM / s.h).toFixed(3);
      // 足元-道路: 画面距離を px/m で割った値(斜め時は画面縦方向が cos 縮むので縦成分は参考値)。実距離は s.r.d
      row.baseRoadScreenM = +(Math.hypot(m.baseRoad.dx, m.baseRoad.dy) / ppm).toFixed(2); row.baseRoadTrueM = +s.r.d.toFixed(2); row.baseRoadDiffM = +(row.baseRoadScreenM - row.baseRoadTrueM).toFixed(2);
      // 診断(匿名): 屋根点/足元点の drillPick 順序と自己の有無、前面建物の高さ差、足元pick位置と期待位置の水平差
      const dsum=(d)=>({n:d.length,ownRank:d.findIndex((e)=>e.own),front:d[0]?d[0].k+(d[0].own?':own':':other'):'none',frontH:d[0]&&d[0].h!=null?+Number(d[0].h).toFixed(1):null});
      row.diag={roof:dsum(m.drillRoof||[]),foot:dsum(m.drillFoot||[])};
      if (m.footPickPos) { const L = toLocal(m.footPickPos.lon, m.footPickPos.lat); row.diag.footPickErrH = +Math.hypot(L.x - s.x, L.z - s.z).toFixed(2); }
      rows.push(row);
    }
    const ok = rows.filter((r) => r.status === 'picked');
    store[vn] = { pitchDeg: pitch, tried: rows.length, statusCounts: rows.reduce((o, r) => (o[r.status] = (o[r.status] || 0) + 1, o), {}), picked: ok.length, idMatch: ok.filter((r) => r.idMatch).length,
      pickErrH_m: { p50: med(ok.map((r) => r.pickErrH)), p90: q90(ok.map((r) => r.pickErrH)), n: ok.filter((r) => r.pickErrH != null).length }, pickErrV_m: { p50: med(ok.map((r) => r.pickErrV)) },
      roofBaseOverH: { p50: med(rows.map((r) => r.roofBaseOverH)) }, baseRoadDiff_m: { p50: med(rows.map((r) => r.baseRoadDiffM)), p90: q90(rows.map((r) => Math.abs(r.baseRoadDiffM))) },
      heights: { p50: med(rows.map((r) => r.h)) },
      mismatchRows: rows.filter((r) => r.status === 'picked' && !r.idMatch).map((r) => ({ h: r.h, pickErrH: r.pickErrH, pickErrV: r.pickErrV, pickedOther: r.pickedOther, diag: r.diag })), matchDiag: rows.filter((r) => r.idMatch).map((r) => ({ pickErrH: r.pickErrH, roofFront: r.diag && r.diag.roof.front, footFront: r.diag && r.diag.foot.front })) };
  }
  };
  await runPass(R.views);
  // --switch 1: 区の選択を解除→再選択後、同一標本・同一視点で再測定(afterSwitch)。状態リセット有無も記録。
  if (opt('switch', '0') === '1') {
    R.beforeSwitchState = await ev('window.__mission37g.buildingState+"/"+(window.__mission37g.wardVec&&window.__mission37g.wardVec.state)');
    await ev(`(()=>{const s=document.getElementById('sel-bldg-ward');s.value='';s.dispatchEvent(new Event('change'));})()`); await sleep(4000);
    R.stateWhileCleared = await ev('window.__mission37g.buildingState+"/"+(window.__mission37g.wardVec&&window.__mission37g.wardVec.state)');
    await ev(`(()=>{const s=document.getElementById('sel-bldg-ward');s.value='${w.code}';s.dispatchEvent(new Event('change'));})()`);
    const rb = await until('window.__mission37g.buildingState==="ready"', 120000), rv = await until('["ready","no-layers"].includes(window.__mission37g.wardVec&&window.__mission37g.wardVec.state)', 60000);
    R.afterSwitch = { buildingReadyMs: rb, wardVecReadyMs: rv, views: {} };
    await runPass(R.afterSwitch.views);
  }
} catch (e) { R.error = String(e && e.message || e).slice(0, 200); }
R.ok = !R.error && R.jsErrors === 0 && Object.values(R.views).every((v) => v.picked > 0);
R.note = '真上(nadir)では屋根-足元の画面オフセット≈0、斜めでは高さ視差が出る(データ誤差ではない)。pickErrH は屋根pick位置と attrs 代表点の水平差。標本のみ・全建物ではない。';
fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true }); fs.writeFileSync(out, JSON.stringify(R, null, 1));
await b.close?.(); srv.close(); console.log(JSON.stringify(R)); process.exit(0);
