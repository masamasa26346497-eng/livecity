#!/usr/bin/env node
// Issue #77: 水面標本の真上pickで「隣接建物の重心が遠い(例271m)」と分類された低確度ケースを、フットプリントとray/drillPickで切り分ける。
//   node tools/supplement/diagnose-lowconf-pick.mjs --ward nishi --local-root <dir> --layers-root <dir> --ward-dir <2025再生成dir> --jsonl <区の変換jsonl> --out <新規json> [--far-m 100] [--views nadir]
// 各ID不一致について: 自建物/pick建物のフットプリント(面積・最大径・自重心が自輪郭内か)、pickPosition(ray命中点)がどちらの輪郭内か、drillPick順。
// 出力は集計・匿名の数値のみ(ID/座標/形状なし)。補正なし。headless SwiftShader(実GPUではない)・loopback。
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { createMainServer } from '../shared-city/serve-main.mjs';
import { launchBrowser } from '../lib/cdp-browser.js';
import { discoverLocalWards, toServerWards } from '../shared-city/local-wards.mjs';
import { loadRegistry, CITY_PROJECTION } from '../shared-city/ward24.mjs';
import { pip } from './build-ward-road-layer.mjs';
import { selectSamples } from './measure-water-building-scene.mjs';
import { isMainModule } from '../lib/paths.js';

export function polyArea(p) { let s = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) s += p[j][0] * p[i][1] - p[i][0] * p[j][1]; return Math.abs(s) / 2; }
export function polyExtent(p) { let m = 0; for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) m = Math.max(m, Math.hypot(p[i][0] - p[j][0], p[i][1] - p[j][1])); return m; }
/** 点から輪郭への最短距離(内部は0)。 */
export function distToPoly(p, x, z) { if (pip(x, z, p)) return 0; let best = Infinity; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const a = p[j], b = p[i], dx = b[0] - a[0], dz = b[1] - a[1], l = dx * dx + dz * dz; let t = l ? ((x - a[0]) * dx + (z - a[1]) * dz) / l : 0; t = Math.max(0, Math.min(1, t)); best = Math.min(best, Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz)); } return best; }
/** 原因判定: ray命中点がpick建物の輪郭内(または近傍)にあるか、自建物の輪郭内か。 */
export function classifyFar(f) {
  if (!f.pickedFp) return 'picked-footprint-unknown';
  if (f.hitToPickedM != null && f.hitToPickedM <= 1) return f.pickedMaxDiamM > f.distRepM ? 'large-footprint-neighbor(hit inside picked footprint, rep far)' : 'hit-inside-picked-footprint';
  if (f.hitToPickedM != null && f.hitToPickedM > 1) return 'hit-outside-picked-footprint(ray/ID-mapping suspect)';
  return 'no-hit-position';
}

if (isMainModule(import.meta.url)) {
  const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  const a = process.argv.slice(2), opt = (k, d = null) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
  const wardId = opt('ward'), out = opt('out'), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  if (!wardId || !opt('local-root') || !opt('layers-root') || !opt('ward-dir') || !opt('jsonl') || !out) { console.error('usage: --ward --local-root --layers-root --ward-dir --jsonl --out'); process.exit(2); }
  if (wardId === 'sumiyoshi') { console.error('住吉は対象外'); process.exit(2); }
  if (fs.existsSync(out)) { console.error('refusing to overwrite ' + out); process.exit(2); }
  const P = CITY_PROJECTION, cos = Math.cos(P.clat * Math.PI / 180);
  const toLL = (x, z) => ({ lon: P.clon + x / (cos * P.metersPerDegree), lat: P.clat - z / P.metersPerDegree });
  const waitMode = opt('wait', 'none'); // none: lookAt直後に1回だけpick(待機最小) / settle: tilesLoaded&&pending=0&&processing=0 が連続2回続くまで待ってからpick
  if (!['none', 'settle', 'frames', 'fixed'].includes(waitMode)) { console.error('--wait none|settle|frames|fixed'); process.exit(2); }
  const framesN = +opt('frames', 3), fixedMs = +opt('fixed-ms', 2500); // frames: lookAt後 postRender をN回待つ(タイル状態は待たない) / fixed: 固定時間のみ待つ
  const wd = path.resolve(opt('ward-dir')), lr = path.resolve(opt('layers-root')), farM = +opt('far-m', 100);
  const wf = path.join(lr, wardId, 'layers', 'waterways.json');
  const feats = JSON.parse(fs.readFileSync(opt('water-json', wf), 'utf8')).features.filter((f) => f.kind === 'area');
  const all = []; for (const f of fs.readdirSync(path.join(wd, 'attrs'))) { const j = JSON.parse(fs.readFileSync(path.join(wd, 'attrs', f), 'utf8')); for (const e of Object.entries(j.byId)) all.push(e); }
  const byId = new Map(all), fp = new Map();
  for (const line of fs.readFileSync(path.resolve(opt('jsonl')), 'utf8').split('\n')) { if (!line) continue; try { const r = JSON.parse(line); if (byId.has(r.id)) fp.set(r.id, r.fp); } catch {} }
  const sel = selectSamples(all, feats, +opt('n-in', 14), +opt('n-near', 6)), sample = sel.samples;
  const R = { schema: 'livecity.lowconf-pick-diagnosis/1', ward: wardId, env: 'headless Chromium + SwiftShader(実GPUではない)・loopback・本体HTML ?ext45=1', sampled: sample.length, footprintsLoaded: fp.size, buildings: all.length, views: {}, jsErrors: 0, noCorrectionApplied: true };
  const reg = loadRegistry(ROOT), w = reg.wards.find((x) => x.id === wardId);
  const d = discoverLocalWards({ tilesRoot: path.resolve(opt('local-root')), layersRoot: lr, registry: reg });
  const { srv } = createMainServer({ log: [], capture: true, localWards: toServerWards(d) });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const b = await launchBrowser({ width: 1280, height: 800 }), page = b.page, ev = (js) => page.evaluate(js).catch((e) => ({ __err: String(e.message).slice(0, 160) }));
  page.on('Runtime.exceptionThrown', () => { R.jsErrors++; });
  const until = async (e, ms = 90000) => { const s = Date.now(); while (Date.now() - s < ms) { if ((await ev(e)) === true) return Date.now() - s; await sleep(500); } return null; };
  try {
    await page.send('Page.navigate', { url: `http://127.0.0.1:${srv.address().port}/mission37g-osaka-24ward-mvp.html?ext45=1` });
    await until('!!window.__lcViewer && !!window.__mission37g');
    await until(`!!document.querySelector('#sel-bldg-ward option[value="${w.code}"]')`);
    await ev(`(()=>{const s=document.getElementById('sel-bldg-ward');s.value='${w.code}';s.dispatchEvent(new Event('change'));})()`);
    await until('window.__mission37g.buildingState==="ready"', 120000);
    await until('["ready","no-layers"].includes(window.__mission37g.wardVec&&window.__mission37g.wardVec.state)', 60000);
    await ev(`(()=>{window.__prN=0;window.__lcViewer.scene.postRender.addEventListener(()=>{window.__prN++});})()`);
    const VIEWS = { nadir: -90, oblique45: -45 }, want = opt('views', 'nadir').split(',');
    const runPass = async (store) => {
    for (const [vn, pitch] of Object.entries(VIEWS)) {
      if (!want.includes(vn)) continue;
      const rows = [];
      for (const s of sample) {
        const ll = toLL(s.x, s.z), hh = s.h >= 200 ? 3 : Math.max(s.h, 1);
        await ev(`(()=>{const v=window.__lcViewer,C=Cesium;v.camera.cancelFlight&&v.camera.cancelFlight();v.camera.lookAt(C.Cartesian3.fromDegrees(${ll.lon},${ll.lat},${hh / 2}),new C.HeadingPitchRange(0,${pitch * Math.PI / 180},250));v.camera.lookAtTransform(C.Matrix4.IDENTITY);v.scene.requestRender();})()`);
        const prBefore = await ev('window.__prN');
        let m = null; const tries = [];
        const maxT = ['none', 'frames', 'fixed'].includes(waitMode) ? 1 : 6; let settleMs = null, settleTimeout = false;
        if (waitMode === 'settle') { const t0 = Date.now(); let ok = 0; while (Date.now() - t0 < 60000) { await sleep(1000); const q = await ev(`(()=>{let n=0,l=0,pe=0,pr=0;const P=window.__lcViewer.scene.primitives;for(let i=0;i<P.length;i++){const t=P.get(i);if(t&&t.statistics&&'tilesLoaded' in t){n++;if(t.tilesLoaded)l++;pe+=t.statistics.numberOfPendingRequests||0;pr+=t.statistics.numberOfTilesProcessing||0}}return n>0&&l===n&&pe===0&&pr===0})()`); ok = q === true ? ok + 1 : 0; if (ok >= 2) { settleMs = Date.now() - t0; break; } } if (settleMs == null) settleTimeout = true; }
        if (waitMode === 'frames') { const t0 = Date.now(); while (Date.now() - t0 < 30000) { const n = await ev('window.__prN'); if (typeof n === 'number' && n - prBefore >= framesN) break; await ev('window.__lcViewer.scene.requestRender()'); await sleep(50); } }
        for (let t = 0; t < maxT && !(m && (m.pickedId || m.noProj)); t++) { await sleep(waitMode === 'none' ? 300 : waitMode === 'frames' ? 0 : waitMode === 'fixed' ? fixedMs : 500);
          m = await ev(`(()=>{const v=window.__lcViewer,C=Cesium,sc=v.scene,W=C.SceneTransforms.worldToWindowCoordinates||C.SceneTransforms.wgs84ToWindowCoordinates;
            const p=W(sc,C.Cartesian3.fromDegrees(${ll.lon},${ll.lat},${hh}));if(!p)return {noProj:true};
            let pickedId=null,kind='none';const pk=sc.pick(new C.Cartesian2(p.x,p.y));
            if(pk){kind=typeof pk.getProperty==='function'?'existing':'other';if(kind==='existing')pickedId=pk.getProperty('canonicalId')||null}
            let drill=[];try{drill=sc.drillPick(new C.Cartesian2(p.x,p.y),8).map((q)=>typeof q.getProperty==='function'?(q.getProperty('canonicalId')||'?'):'other')}catch(e){}
            let hit=null;try{const h=sc.pickPosition(new C.Cartesian2(p.x,p.y));if(h){const c=C.Cartographic.fromCartesian(h);hit={lon:C.Math.toDegrees(c.longitude),lat:C.Math.toDegrees(c.latitude),alt:c.height}}}catch(e){}
            let tl={n:0,loaded:0,pend:0,proc:0};try{const P=sc.primitives;for(let i=0;i<P.length;i++){const t=P.get(i);if(t&&t.statistics&&'tilesLoaded' in t){tl.n++;if(t.tilesLoaded)tl.loaded++;tl.pend+=t.statistics.numberOfPendingRequests||0;tl.proc+=t.statistics.numberOfTilesProcessing||0}}}catch(e){}
            const cv=sc.canvas,cam={dx:Math.round(p.x-cv.clientWidth/2),dy:Math.round(p.y-cv.clientHeight/2)};return {kind,pickedId,drill,hit,tl,cam,prN:window.__prN};})()`); (tries.push({ t, id: m && m.pickedId ? (m.pickedId === s.id ? 'self' : 'other') : 'none', tl: m && m.tl || null, frames: m && typeof m.prN === 'number' ? m.prN - prBefore : null, cam: m && m.cam || null })); }
        if (!m || m.__err || m.noProj) { rows.push({ status: 'noProjection', waitMode, settleMs, settleTimeout }); continue; }
        const row = { tries, waitMode, settleMs, settleTimeout, first: { id: tries[0] ? tries[0].id : 'none', tl: tries[0] ? tries[0].tl : null }, kind: s.kind, status: m.kind === 'existing' ? 'picked' : 'pick-' + m.kind, idMatch: m.pickedId === s.id, ownInDrill: m.drill.includes(s.id), drillLen: m.drill.length, ownDrillIndex: m.drill.indexOf(s.id) };
        const hx = m.hit ? (m.hit.lon - P.clon) * cos * P.metersPerDegree : null, hz = m.hit ? (P.clat - m.hit.lat) * P.metersPerDegree : null;
        const own = fp.get(s.id), pk = m.pickedId && m.pickedId !== s.id ? fp.get(m.pickedId) : null, pr = m.pickedId ? byId.get(m.pickedId) : null;
        row.ownFp = own ? { areaM2: +polyArea(own).toFixed(1), maxDiamM: +polyExtent(own).toFixed(1), verts: own.length, repInside: pip(s.x, s.z, own) } : null;
        if (!row.idMatch && m.pickedId) {
          const f = { distRepM: pr ? +Math.hypot(pr[2] - s.x, pr[3] - s.z).toFixed(1) : null, pickedFp: !!pk, pickedMaxDiamM: pk ? +polyExtent(pk).toFixed(1) : null, pickedAreaM2: pk ? +polyArea(pk).toFixed(1) : null, pickedHeight: pr ? pr[0] : null, ownHeight: s.h,
            hitToPickedM: pk && hx != null ? +distToPoly(pk, hx, hz).toFixed(1) : null, hitToOwnM: own && hx != null ? +distToPoly(own, hx, hz).toFixed(1) : null, hitAltM: m.hit ? +m.hit.alt.toFixed(1) : null, ownRoofM: s.h };
          row.mismatch = { ...f, far: f.distRepM != null && f.distRepM > farM, class: classifyFar(f) };
        }
        if (row.mismatch && row.mismatch.far) {
          // 同一視点・同一画素で再pick(安定性): 一過性(タイルLOD/読込中)か、再現する恒常的な当たりかを切り分ける。
          const reps = []; for (let k = 0; k < 5; k++) { await sleep(3000);
            reps.push(await ev(`(()=>{const v=window.__lcViewer,C=Cesium,sc=v.scene,W=C.SceneTransforms.worldToWindowCoordinates||C.SceneTransforms.wgs84ToWindowCoordinates;const p=W(sc,C.Cartesian3.fromDegrees(${ll.lon},${ll.lat},${hh}));if(!p)return null;const k=sc.pick(new C.Cartesian2(p.x,p.y));return k&&typeof k.getProperty==='function'?(k.getProperty('canonicalId')||'?'):(k?'other':null)})()`)); }
          row.repick = { n: reps.length, self: reps.filter((x) => x === s.id).length, samePicked: reps.filter((x) => x === m.pickedId).length, other: reps.filter((x) => x && x !== s.id && x !== m.pickedId).length };
          // 近傍(±6m)の画素格子pickで、小建物の真上だけが当たるのか、周辺もpicked建物に覆われるのかを見る。
        }
        if (row.mismatch && row.mismatch.far && pk && opt('coverage-probe', '1') === '1') {
          // 真上高度から、picked建物の輪郭bboxを格子pickし、輪郭の外(>8m)でもそのIDが当たる点の数=描画メッシュが輪郭からはみ出している証拠。
          const xs = pk.map((q) => q[0]), zs = pk.map((q) => q[1]), cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2, c = toLL(cx, cz);
          const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) + 40, alt = Math.round(span * 1.6), N = +opt('grid', 24), cell = span / N;
          await ev(`(()=>{const v=window.__lcViewer,C=Cesium;v.camera.cancelFlight&&v.camera.cancelFlight();v.camera.lookAt(C.Cartesian3.fromDegrees(${c.lon},${c.lat},0),new C.HeadingPitchRange(0,-Math.PI/2,${alt}));v.camera.lookAtTransform(C.Matrix4.IDENTITY);v.scene.requestRender();})()`);
          await sleep(9000);
          const pts = []; for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { const x = cx - span / 2 + (i + 0.5) * cell, z = cz - span / 2 + (j + 0.5) * cell, ll2 = toLL(x, z); pts.push([x, z, ll2.lon, ll2.lat]); }
          const res = await ev(`(()=>{const v=window.__lcViewer,C=Cesium,sc=v.scene,W=C.SceneTransforms.worldToWindowCoordinates||C.SceneTransforms.wgs84ToWindowCoordinates;const out=[];for(const q of ${JSON.stringify(pts.map((q) => [q[2], q[3]]))}){const p=W(sc,C.Cartesian3.fromDegrees(q[0],q[1],${pr ? Math.min(pr[0], 200) : 5}));if(!p){out.push(null);continue}const k=sc.pick(new C.Cartesian2(p.x,p.y));out.push(k&&typeof k.getProperty==='function'?(k.getProperty('canonicalId')||'?'):(k?'other':null))}return out})()`);
          if (Array.isArray(res)) { let hitN = 0, outside8 = 0, outsideFar = 0, maxOut = 0; pts.forEach((q, ix) => { if (res[ix] === m.pickedId) { hitN++; const dd = distToPoly(pk, q[0], q[1]); if (dd > 8) outside8++; if (dd > 50) outsideFar++; maxOut = Math.max(maxOut, dd); } });
            row.coverageProbe = { grid: pts.length, cellM: +cell.toFixed(1), camAltM: alt, pickedIdHits: hitN, hitsOutsidePolygonGt8m: outside8, hitsOutsidePolygonGt50m: outsideFar, maxHitDistOutsideM: +maxOut.toFixed(1), note: 'ID一致=pick結果がpicked建物。輪郭外で当たる=描画メッシュが輪郭より広い(三角分割の疑い)' }; }
          else row.coverageProbe = { error: true, detail: String(res && res.__err || 'non-array').slice(0, 160) };
        }
        rows.push(row);
      }
      const mm = rows.filter((r) => r.mismatch);
      store[vn] = { tried: rows.length, picked: rows.filter((r) => r.status === 'picked').length, idMatch: rows.filter((r) => r.idMatch).length, mismatches: mm.length, farMismatches: mm.filter((r) => r.mismatch.far).length,
        classCounts: mm.reduce((o, r) => (o[r.mismatch.class] = (o[r.mismatch.class] || 0) + 1, o), {}), mismatchDetail: mm.map((r) => ({ tries: r.tries, kind: r.kind, ownInDrill: r.ownInDrill, ownDrillIndex: r.ownDrillIndex, drillLen: r.drillLen, ownFp: r.ownFp, coverageProbe: r.coverageProbe || null, repick: r.repick || null, ...r.mismatch })) };
      // 全標本の匿名記録(ID/座標なし): 初回pick時のロード状態とID一致、settle待ち時間/タイムアウト。
      store[vn].perSample = rows.map((r) => ({ status: r.status, waitMode: r.waitMode, settleMs: r.settleMs ?? null, settleTimeout: !!r.settleTimeout, firstId: r.first ? r.first.id : null, firstTl: r.first ? r.first.tl : null, firstFrames: r.tries && r.tries[0] ? r.tries[0].frames : null, firstCam: r.tries && r.tries[0] ? r.tries[0].cam : null, finalIdMatch: !!r.idMatch }));
    }
    };
    await runPass(R.views);
    // --switch 1: 区の選択を解除→再選択(区切替)したあと、同じ標本・同じ視点・同じ待機方式でもう一度測る(afterSwitch)。
    if (opt('switch', '0') === '1') {
      await ev(`(()=>{const s=document.getElementById('sel-bldg-ward');s.value='';s.dispatchEvent(new Event('change'));})()`); await sleep(4000);
      await ev(`(()=>{const s=document.getElementById('sel-bldg-ward');s.value='${w.code}';s.dispatchEvent(new Event('change'));})()`);
      const rb = await until('window.__mission37g.buildingState==="ready"', 120000), rv = await until('["ready","no-layers"].includes(window.__mission37g.wardVec&&window.__mission37g.wardVec.state)', 60000);
      R.afterSwitch = { buildingReadyMs: rb, wardVecReadyMs: rv, views: {} };
      // postRender カウンタ(window.__prN)は同一 viewer の既存リスナをそのまま使う(二重登録しない)。
      await runPass(R.afterSwitch.views);
    }
  } catch (e) { R.error = String(e && e.message || e).slice(0, 200); }
  R.ok = !R.error && R.jsErrors === 0;
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true }); fs.writeFileSync(out, JSON.stringify(R, null, 1));
  await b.close?.(); srv.close(); console.log(JSON.stringify(R.views)); process.exit(0);
}
