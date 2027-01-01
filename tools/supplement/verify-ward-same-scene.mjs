#!/usr/bin/env node
// Issue #77: 本体 mission37g HTML 上で「区の既存3D(公式PLATEAU2025再生成, local-wards経由) + 道路層 + 補完overlay(非公開)」を同一シーンに出し、
// 補完候補の標本を実マウスでクリックし、既存建物のクリックも同シーンで回帰する。loopback のみ・headless SwiftShader(実GPUではない)。
//   node tools/supplement/verify-ward-same-scene.mjs --ward joto --local-root <dir> --layers-root <dir> --overlay-dir <merged overlay> --out <新規json> [--samples 12] [--existing-clicks 5]
// 出力は集計のみ(ID/座標/形状/画像は保存しない)。overlay はメモリ配信(/__lc_data/)で、ディスク・Git・artifact へ出さない。publishable=false のまま。
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { tallyBad } from '../lib/url-class.js';
import { createMainServer } from '../shared-city/serve-main.mjs';
import { launchBrowser } from '../lib/cdp-browser.js';
import { discoverLocalWards, toServerWards } from '../shared-city/local-wards.mjs';
import { loadRegistry, CITY_PROJECTION } from '../shared-city/ward24.mjs';
import { assignCandidatesToChunks } from '../lib/chunk-assignment.js';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const a = process.argv.slice(2), opt = (k, d = null) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const wardId = opt('ward'), out = opt('out'), NS = +opt('samples', 12), NE = +opt('existing-clicks', 5), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (!wardId || !opt('local-root') || !opt('overlay-dir') || !out) { console.error('usage: --ward --local-root --layers-root --overlay-dir --out'); process.exit(2); }
if (fs.existsSync(out)) { console.error('refusing to overwrite ' + out); process.exit(2); }
const P = CITY_PROJECTION, cos = Math.cos(P.clat * Math.PI / 180);
const toLL = (x, z) => ({ lon: P.clon + x / (cos * P.metersPerDegree), lat: P.clat - z / P.metersPerDegree });
const ovDir = path.resolve(opt('overlay-dir')), man = JSON.parse(fs.readFileSync(path.join(ovDir, 'manifest.json'), 'utf8'));
const tiles = {}, cands = [];
for (const t of man.tiles) { const j = JSON.parse(fs.readFileSync(path.join(ovDir, t.file), 'utf8')); tiles[t.file] = j; for (const b of j.buildings) { const r = (Array.isArray(b.polys) ? b.polys[0][0] : b.fp), holes = Array.isArray(b.polys) ? b.polys[0].slice(1) : []; cands.push({ ring: r, holes, id: b.id, sid: b.sourceId ?? null, x: r.reduce((s, p) => s + p[0], 0) / r.length, z: r.reduce((s, p) => s + p[1], 0) / r.length, known: Number.isFinite(b.h) && b.heightSource !== 'unknown' && b.h > 0, edge: r.length > 1 ? [(r[0][0] + r[1][0]) / 2, (r[0][1] + r[1][1]) / 2] : null }); } }
// 頂点平均の重心は凹形状で輪郭外に出る。点内判定と、重心が外のとき水平走査線の最長区間中点(内部代表点)を求める(メモリ内のみ。座標は出力しない)。
const pip = (x, z, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [a, b] = r[i], [e, f] = r[j]; if ((b > z) !== (f > z) && x < (e - a) * (z - b) / (f - b) + a) c = !c; } return c; };
const interiorPoint = (r, cx, cz, holes = []) => { const all = [r, ...holes]; if (pip(cx, cz, r) && !holes.some((h) => pip(cx, cz, h))) return { x: cx, z: cz, inside: true }; const zs = r.map((p) => p[1]), z0 = Math.min(...zs), z1 = Math.max(...zs); let best = null;
  // 穴(中庭)を持つ候補では頂点平均が穴の中に入りうる(城東52350423の実例)。外周+内周すべての交点で偶奇規則の区間を取り、最長区間の中点を内部代表点とする。
  for (let k = 1; k < 8; k++) { const z = z0 + (z1 - z0) * k / 8, xs = []; for (const rr of all) for (let i = 0, j = rr.length - 1; i < rr.length; j = i++) { const [a, b] = rr[i], [e, f] = rr[j]; if ((b > z) !== (f > z)) xs.push((e - a) * (z - b) / (f - b) + a); } xs.sort((u, v) => u - v);
    for (let m = 0; m + 1 < xs.length; m += 2) { const w = xs[m + 1] - xs[m]; if (!best || w > best.w) best = { w, x: (xs[m] + xs[m + 1]) / 2, z }; } }
  return best ? { x: best.x, z: best.z, inside: false } : { x: cx, z: cz, inside: false }; };
// 道路面(本体は roads.json の area を地表+約1.1mに描く)の内側か。補完の輪郭のみ候補は地表0mの極薄fillなので、道路面と重なると pick が道路側に取られる仮説の検証用(メモリ内のみ)。
let roadAreas = []; try { if (opt('layers-root')) roadAreas = JSON.parse(fs.readFileSync(path.join(path.resolve(opt('layers-root')), wardId, 'layers', 'roads.json'), 'utf8')).features.filter((f) => f.kind === 'area').map((f) => { const r = f.p; return { r, x0: Math.min(...r.map((q) => q[0])), x1: Math.max(...r.map((q) => q[0])), z0: Math.min(...r.map((q) => q[1])), z1: Math.max(...r.map((q) => q[1])) }; }); } catch {}
const inRoadArea = (x, z) => roadAreas.some((a) => x >= a.x0 && x <= a.x1 && z >= a.z0 && z <= a.z1 && pip(x, z, a.r));
cands.sort((p, q) => p.x - q.x || p.z - q.z);
const step = Math.max(1, Math.floor(cands.length / NS)), sample = []; for (let i = Math.floor(step / 2); i < cands.length && sample.length < NS; i += step) sample.push(cands[i]);
// --chunk-state <state.json> --per-chunk N: 各チャンクの評価bbox内の候補から N 棟ずつ標本にする(チャンク別の分母を出す)
const chunkRows = []; let R_assignedCount = null;
if (opt('chunk-state')) {
  const cs = JSON.parse(fs.readFileSync(path.resolve(opt('chunk-state')), 'utf8')), PN = +opt('per-chunk', 2); sample.length = 0;
  const asg = assignCandidatesToChunks(cands, cs.chunks, toLL);
  Object.entries(cs.chunks).forEach(([cid, c], ci) => { const bb = c.evalBbox; if (!bb) { chunkRows.push({ chunk: ci, chunkId: cid, status: c.status, candidates: 0, sampled: 0 }); return; }
    const inb = asg.perChunk[cid] || []; // 所有は全候補で決定的(区間指定の有無で母数が変わらない)
    const pick = []; const st = Math.max(1, Math.floor(inb.length / PN)); for (let i = Math.floor(st / 2); i < inb.length && pick.length < PN; i += st) pick.push(inb[i]);
    // 候補単位の小分け: --candidate-offset/--candidate-limit は候補順(決定的)の連続区間だけを検査する。区間は chunkRows.range に記録し、集計側で和集合を取る。
    const off = opt('candidate-offset') != null ? Math.max(0, +opt('candidate-offset')) : null, lim = opt('candidate-limit') != null ? Math.max(1, +opt('candidate-limit')) : null;
    const ranged = (off != null || lim != null) ? pick.slice(off || 0, (off || 0) + (lim || pick.length)) : pick;
    ranged.forEach((k) => { k.chunk = ci; k.chunkId = cid; sample.push(k); }); chunkRows.push({ chunk: ci, chunkId: cid, status: c.status, candidates: inb.length, sampled: ranged.length, ...((off != null || lim != null) ? { range: [off || 0, (off || 0) + ranged.length] } : {}) }); });
}
if (opt('chunk-state')) { const assigned = new Set(sample); R_assignedCount = assigned.size; }
if (opt('only-chunk-ids')) { const keepId = new Set(opt('only-chunk-ids').split(',')); for (let i = sample.length - 1; i >= 0; i--) if (!keepId.has(String(sample[i].chunkId))) sample.splice(i, 1); for (let i = chunkRows.length - 1; i >= 0; i--) if (!keepId.has(String(chunkRows[i].chunkId))) chunkRows.splice(i, 1); }
if (opt('only-chunks')) { const keep = new Set(opt('only-chunks').split(',').map(Number)); for (let i = sample.length - 1; i >= 0; i--) if (!keep.has(sample[i].chunk)) sample.splice(i, 1); }
const R = { schema: 'livecity.ward-same-scene/1', batch: { onlyChunkIds: opt('only-chunk-ids') ? opt('only-chunk-ids').split(',') : null, supplementOnly: a.includes('--supplement-only'), populationOverlay: cands.length, assignedToAnyChunk: R_assignedCount, unassignedToAnyChunk: R_assignedCount == null ? null : cands.length - R_assignedCount }, ward: wardId, env: 'headless Chromium + SwiftShader(実GPUではない)・loopback・本体HTML ?ext45=1&supplement=1・overlayはメモリ配信', overlay: { buildings: cands.length, tiles: man.tiles.length, publishable: man.publishable, sampled: sample.length }, supplement: {}, existing: {}, jsErrors: 0, bad: {} };
const T0 = Date.now(), lg = (m) => console.error(`[${Math.round((Date.now() - T0) / 1000)}s] ${m}`);
const reg = loadRegistry(ROOT), w = reg.wards.find((x) => x.id === wardId); if (!w) { console.error('unknown ward'); process.exit(2); }
const d = discoverLocalWards({ tilesRoot: path.resolve(opt('local-root')), layersRoot: opt('layers-root') ? path.resolve(opt('layers-root')) : null, registry: reg }), lwards = toServerWards(d);
R.localWards = { adopted: lwards.length, rejected: d.rejected.length };
const log = [], { srv } = createMainServer({ log, capture: true, localWards: lwards, overlay: { manifest: man, tiles }, cesiumDir: process.env.LC_CESIUM_DIR || null });
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const b = await launchBrowser({ width: 1280, height: 800 }), page = b.page, ev = (js) => page.evaluate(js).catch((e) => ({ __err: String(e.message).slice(0, 160) }));
page.on('Runtime.exceptionThrown', () => { R.jsErrors++; }); await page.send('Network.enable');
page.on('Network.responseReceived', (p) => { if (p.response.status >= 400) tallyBad(R.bad, p.response.status, p.response.url); });
const until = async (e, ms = 90000) => { const s = Date.now(); while (Date.now() - s < ms) { if ((await ev(e)) === true) return Date.now() - s; await sleep(500); } return null; };
const click = async (x, y) => { for (const ty of ['mouseMoved', 'mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type: ty, x, y, button: 'left', clickCount: 1, buttons: ty === 'mousePressed' ? 1 : 0 }); };
const fly = (lon, lat, h) => ev(`(()=>{const v=window.__lcViewer,C=Cesium;v.camera.cancelFlight&&v.camera.cancelFlight();v.camera.setView({destination:C.Cartesian3.fromDegrees(${lon},${lat},${h}),orientation:{heading:0,pitch:-Math.PI/2,roll:0}});v.scene.requestRender();})()`);
try {
  await page.send('Page.navigate', { url: `http://127.0.0.1:${srv.address().port}/mission37g-osaka-24ward-mvp.html?ext45=1&supplement=1${opt('road-toggle') ? '&perf=1' : ''}${opt('wardgroups') ? '&wardgroups=1&wgdebug=1' : ''}` });
  R.viewerReadyMs = await until('!!window.__lcViewer && !!window.__mission37g', 90000);
  R.optionReadyMs = await until(`!!document.querySelector('#sel-bldg-ward option[value="${w.code}"]')`, 90000);
  await ev(`(()=>{const s=document.getElementById('sel-bldg-ward');s.value='${w.code}';s.dispatchEvent(new Event('change'));})()`);
  R.buildingReadyMs = await until('window.__mission37g.buildingState==="ready"', 120000);
  R.wardVecReadyMs = await until('["ready","no-layers"].includes(window.__mission37g.wardVec&&window.__mission37g.wardVec.state)', 60000);
  R.scene = await ev('JSON.stringify({buildingState:window.__mission37g.buildingState,wardVec:window.__mission37g.wardVec&&{state:window.__mission37g.wardVec.state,layers:window.__mission37g.wardVec.layers}})').then((x) => { try { return JSON.parse(x); } catch { return null; } });
  R.waterDrawn = (R.scene && R.scene.wardVec && R.scene.wardVec.layers && R.scene.wardVec.layers.waterways) || 0;   // GSI WA 水面層(opt-in: layers/waterways.json がある時のみ描画)
  R.layersRootSupplied = !!opt('layers-root'); R.roadsDrawn = (R.scene && R.scene.wardVec && R.scene.wardVec.layers && R.scene.wardVec.layers.roads) || 0;   // no-layers の原因切り分け: --layers-root 未指定だと道路層は配信されず本体は no-layers になる(不具合ではない)
  if (!R.layersRootSupplied) lg('WARN: --layers-root 未指定=道路層は配信されず wardVec.state=no-layers になる。道路同時描画の検査にはならない');
  R.supReadyMs = await until('(()=>{const s=window.__lcSup;return !!s&&s.layer.state==="ready"})()', 90000);
  if (opt('wardgroups')) {   // 1220: wardgroups では区ベクタ層は stats.wardVec(単区経路)ではなく vecAll/stats.vec45i.mounted に載る。区セレクタでなく「その区を含むグループ」を選んでから読む
    const wgv = { groupSelected: false, tried: 0 };
    try {
      const gids = await ev("[...document.querySelectorAll('button[data-group]')].map((b)=>b.dataset.group)");
      for (const gid of Array.isArray(gids) ? gids : []) {
        wgv.tried++; await ev(`window.__lcWG.select(${JSON.stringify(gid)})`); await sleep(700);
        const ok = await ev(`(window.__lcWG.snapshot().allowedWards||[]).includes(${JSON.stringify(String(w.code))})`);
        if (ok === true) { wgv.groupSelected = true; break; }
      }
      const code = JSON.stringify(String(w.code));
      wgv.readyMs = await until(`(()=>{const m=window.__mission37g.vec45i.mounted[${code}];return !!m&&m.layers.some((l)=>/^roads:/.test(l))})()`, 90000);
      await sleep(4000);
      wgv.mounted = await ev(`(()=>{const m=window.__mission37g.vec45i.mounted[${code}];return m?{level:m.level,layers:m.layers}:null})()`);
      wgv.wardVecSingleState = R.scene && R.scene.wardVec && R.scene.wardVec.state;
      wgv.vec45i = await ev('(()=>{const v=window.__mission37g.vec45i;return {mountsTotal:v.mountsTotal,dropsTotal:v.dropsTotal,available:v.available,lastError:v.lastError}})()');
      wgv.wg = await ev('(()=>{const s=window.__lcWG.snapshot();return {state:s.state,firstRoadMs:s.firstRoadMs,firstWaterMs:s.firstWaterMs,loadedWards:(s.loadedWards||[]).length}})()');
    } catch (e) { wgv.error = String(e.message).slice(0, 120); }
    R.wgVec = wgv;
  }
  lg('scene ready bld=' + R.scene?.buildingState + ' sup=' + R.supReadyMs);
  // 補完標本: 各候補の真上200mへ移動 → 投影 → pick(layer=supplement) → 実クリック → パネルに補完建物表記
  const rows = [];
  for (const s of sample) {
    const ip = interiorPoint(s.ring, s.x, s.z, s.holes), usePt = opt('point') === 'interior' ? ip : { x: s.x, z: s.z }, ll = toLL(usePt.x, usePt.z); await fly(ll.lon, ll.lat, 200); await sleep(2500);
    await ev('window.__mission37g.supplementClick=null;window.__mission37g.selectedCanonicalId=null');
    const pj = await ev(`(()=>{const v=window.__lcViewer,C=Cesium,sc=v.scene,cv=sc.canvas,rc=cv.getBoundingClientRect();const p=(C.SceneTransforms.worldToWindowCoordinates||C.SceneTransforms.wgs84ToWindowCoordinates)(sc,C.Cartesian3.fromDegrees(${ll.lon},${ll.lat},${s.known ? 3 : 0.5}));if(!p)return null;const pk=sc.pick(p);const el=document.elementFromPoint(rc.left+p.x,rc.top+p.y);let dr=[];try{dr=sc.drillPick(p,6).map((q)=>q&&q.id&&q.id.layer==='supplement'?{k:'sup',id:q.id.featureId||null}:(q&&typeof q.getProperty==='function'?{k:'existing'}:{k:'other'}))}catch(e){}return {x:rc.left+p.x,y:rc.top+p.y,inView:p.x>0&&p.y>0&&p.x<cv.clientWidth&&p.y<cv.clientHeight,pickedSup:!!(pk&&pk.id&&pk.id.layer==='supplement'),pickedSupId:(pk&&pk.id&&pk.id.layer==='supplement')?(pk.id.featureId||null):null,pickedKind:!pk?'none':(pk.id&&pk.id.layer==='supplement'?'sup':(typeof pk.getProperty==='function'?'existing':'other')),drill:dr,onCanvas:el===cv}})()`);
    // 初回pick(fly+2.5s直後)と安定後pick(inflight=0が3回連続→同一点を再pick)を標本ごとに記録する。どちらも成功に置換せず別集計(ID/座標は出さない)。
    let settledPj = null, settledCalm = false;
    if (pj && pj.inView) { let calm = 0; for (let k = 0; k < 20 && calm < 3; k++) { await sleep(1000); const f = await ev('(window.__lcSup&&window.__lcSup.layer.stats&&window.__lcSup.layer.stats.inflight)||0'); calm = f === 0 ? calm + 1 : 0; } settledCalm = calm >= 3;
      settledPj = await ev(`(()=>{const v=window.__lcViewer,C=Cesium,sc=v.scene;const p=(C.SceneTransforms.worldToWindowCoordinates||C.SceneTransforms.wgs84ToWindowCoordinates)(sc,C.Cartesian3.fromDegrees(${ll.lon},${ll.lat},${s.known ? 3 : 0.5}));if(!p)return null;const pk=sc.pick(p);return {sup:!!(pk&&pk.id&&pk.id.layer==='supplement'),id:(pk&&pk.id&&pk.id.layer==='supplement')?(pk.id.featureId||null):null,kind:!pk?'none':(pk.id&&pk.id.layer==='supplement'?'sup':(typeof pk.getProperty==='function'?'existing':'other'))}})()`); }
    const row = { chunk: s.chunk ?? null, projected: !!pj && !pj.__err, inView: !!(pj && pj.inView), pickedSup: !!(pj && pj.pickedSup), onCanvas: !!(pj && pj.onCanvas), firstPickSelf: !!(pj && pj.pickedSup && pj.pickedSupId === s.id), settledAchieved: settledCalm, settledPickSup: !!(settledPj && settledPj.sup), settledPickSelf: !!(settledPj && settledPj.sup && settledPj.id === s.id), settledKind: settledPj ? settledPj.kind : null, clicked: false, idMatch: false, panelLabel: false };
    if (pj && pj.inView && pj.onCanvas) { await click(pj.x, pj.y); await sleep(1500); row.clicked = true;
      const c = await ev('(()=>{const sc=window.__mission37g.supplementClick;return {id:sc&&sc.id||null,sid:sc&&sc.sourceId||null,inflight:(window.__lcSup&&window.__lcSup.layer.stats&&window.__lcSup.layer.stats.inflight)||0,text:["lc-usage","lb-ward","lb-h","lb-note","lc-photo-slot"].map((k)=>(document.getElementById(k)||{}).textContent||"").join(" | "),real:window.__mission37g.selectedCanonicalId||null}})()');
      row.idMatch = c.id === s.id; row.panelLabel = /補完建物/.test(c.text || ''); row.realMisfire = !!c.real;
      if (!row.idMatch || !pj.pickedSup) { // 不一致の原因切り分け(標本は差し替えない。ID/座標は出さず分類と距離のみ)
        let nd = Infinity, nid = null; for (const k of cands) { if (k === s) continue; const dd = Math.hypot(k.x - s.x, k.z - s.z); if (dd < nd) { nd = dd; nid = k.id; } }
        const other = !!c.id && c.id !== s.id;
        // 重心が輪郭外/高さ不明の輪郭のみ描画で外れた可能性の切り分け: 同一候補の最初の辺の中点で pick し直す(行は成功に置換しない)
        let edgeProbe = null; if (s.edge && !c.id) { const e = toLL(s.edge[0], s.edge[1]); edgeProbe = await ev(`(()=>{const v=window.__lcViewer,C=Cesium,sc=v.scene,p=(C.SceneTransforms.worldToWindowCoordinates||C.SceneTransforms.wgs84ToWindowCoordinates)(sc,C.Cartesian3.fromDegrees(${e.lon},${e.lat},${s.known ? 3 : 0.5}));if(!p)return null;const pk=sc.pick(p);return {sup:!!(pk&&pk.id&&pk.id.layer==='supplement'),self:!!(pk&&pk.id&&pk.id.layer==='supplement'&&pk.id.featureId===${JSON.stringify(s.id)})}})()`); }
        let retryProbe = null; if (!c.id) { await sleep(4000); await fly(ll.lon, ll.lat, 200); await sleep(3000); retryProbe = await ev(`(()=>{const v=window.__lcViewer,C=Cesium,sc=v.scene;const p=(C.SceneTransforms.worldToWindowCoordinates||C.SceneTransforms.wgs84ToWindowCoordinates)(sc,C.Cartesian3.fromDegrees(${ll.lon},${ll.lat},${s.known ? 3 : 0.5}));if(!p)return null;const pk=sc.pick(p);return {sup:!!(pk&&pk.id&&pk.id.layer==='supplement'),self:!!(pk&&pk.id&&pk.id.layer==='supplement'&&pk.id.featureId===${JSON.stringify(s.id)}),tilesReady:(window.__lcSup&&window.__lcSup.layer.stats)?Object.keys(window.__lcSup.layer.stats).length:null}})()`); }
        // 初回 pick の後に同一点を(視点そのままで)もう一度 pick する。初回 none・再 pick が自己なら「タイル再構築中の一過性」と分類(行は成功に置換しない)。
        const repick = await ev(`(()=>{const v=window.__lcViewer,C=Cesium,sc=v.scene;const p=(C.SceneTransforms.worldToWindowCoordinates||C.SceneTransforms.wgs84ToWindowCoordinates)(sc,C.Cartesian3.fromDegrees(${ll.lon},${ll.lat},${s.known ? 3 : 0.5}));if(!p)return null;const pk=sc.pick(p);return {sup:!!(pk&&pk.id&&pk.id.layer==='supplement'),self:!!(pk&&pk.id&&pk.id.layer==='supplement'&&pk.id.featureId===${JSON.stringify(s.id)})}})()`);
        let interiorProbe = null; if (!ip.inside && usePt.x === s.x) { const e2 = toLL(ip.x, ip.z); interiorProbe = await ev(`(()=>{const v=window.__lcViewer,C=Cesium,sc=v.scene,p=(C.SceneTransforms.worldToWindowCoordinates||C.SceneTransforms.wgs84ToWindowCoordinates)(sc,C.Cartesian3.fromDegrees(${e2.lon},${e2.lat},${s.known ? 3 : 0.5}));if(!p)return null;const pk=sc.pick(p);return {sup:!!(pk&&pk.id&&pk.id.layer==='supplement'),self:!!(pk&&pk.id&&pk.id.layer==='supplement'&&pk.id.featureId===${JSON.stringify(s.id)})}})()`); }
        row.diag = { pickedKind: pj.pickedKind, pickedSupIsSelf: pj.pickedSupId === s.id, clickedIsNearestCandidate: !!c.id && c.id === nid, clickedOtherCandidate: other, clickedNone: !c.id, drillKinds: (pj.drill || []).map((q) => q.k), drillContainsSelf: (pj.drill || []).some((q) => q.id === s.id), nearestCandidateM: +nd.toFixed(2), heightKnown: s.known, edgeProbe, repickAfterClick: repick, centroidInsideFootprint: ip.inside, centroidInRoadArea: inRoadArea(s.x, s.z), roadAreasLoaded: roadAreas.length, clickPoint: opt('point') === 'interior' ? 'interior' : 'centroid', interiorProbe, retryProbe, inflightTiles: c.inflight || 0, sameSourceIdDifferentId: other && !!s.sid && c.sid === s.sid, cause: c.inflight > 0 ? 'lazy-load-in-flight' : (c.id === s.id && !pj.pickedSup && repick && repick.self) ? 'pick-transient(click-ok,repick-self)' : (!c.id && repick && repick.self && retryProbe && retryProbe.self) ? 'pick-transient(click-none,repick-self)' : (other && !!s.sid && c.sid === s.sid) ? 'id-mapping(same sourceId)' : !c.id ? (pj.pickedKind === 'existing' ? (pj.drill || []).some((q) => q.id === s.id) ? 'occluded-by-existing(self under)' : 'occluded-by-existing' : 'pick-miss(centroid-outside-outline-or-height-unknown)') : (other ? (nd < 8 ? 'adjacent-candidate-selected' : 'other-candidate-selected') : 'unknown') }; } }
    else { row.diag = { cause: !pj || !pj.inView ? 'projection-offscreen' : 'ui-occluded(not-on-canvas)', pickedKind: pj ? pj.pickedKind : null }; }
    // 対照実験(--control): 未選択/ID不一致の行だけ、(1)遅延ロード完了(inflight=0が連続)を待って同一点を再クリック、(2)描画物種別の最前面を記録。行自体は失敗のまま(成功に置換しない)。resolvedBySettle は「待てば自己を選べた」=ロード待ち起因の証拠。
    // 1224f: 初回pickが自己でない行(クリックは成功=idMatchOnly型)にも対照を適用(従来は !idMatch のみで、pickMiss のみの行に control が一度も記録されなかった)。
    if (opt('control') && row.clicked && (!row.idMatch || !row.firstPickSelf) && row.diag) { let calm = 0; for (let k = 0; k < 20 && calm < 3; k++) { await sleep(1000); const f = await ev('(window.__lcSup&&window.__lcSup.layer.stats&&window.__lcSup.layer.stats.inflight)||0'); calm = f === 0 ? calm + 1 : 0; }
      await ev('window.__mission37g.supplementClick=null'); await click(pj.x, pj.y); await sleep(2000);
      const c2 = await ev('(()=>{const sc=window.__mission37g.supplementClick;return {id:sc&&sc.id||null}})()');
      row.control = { settled: calm >= 3, reclickSelf: c2.id === s.id, reclickNone: !c2.id, reclickOther: !!c2.id && c2.id !== s.id, topKind: (pj.drill || [])[0] ? pj.drill[0].k : 'none' };
      row.diag.control = row.control; (R.controlRows = R.controlRows || []).push(row.control); }
    // 1225: --persist-probe。control後も未選択(reclickNone)の持続行だけ、同一候補の内部点・輪郭上(各辺の中点と頂点)・外側へ+3m の点で pick/drillPick を測る。
    // 行は失敗のまま。座標/IDは出さず、点種別ごとの自己pick可否・最前面種別・道路面内外のみ(匿名)を R.persistProbe に積む。高さ不明を架空高さで補わない(pick高さは既存と同じ)。
    if (opt('persist-probe') && row.control && row.control.reclickNone && Array.isArray(s.ring) && s.ring.length >= 3) {
      const H = s.known ? 3 : 0.5, pts = [{ k: 'interior', x: ip.x, z: ip.z }, { k: 'centroid', x: s.x, z: s.z }];
      s.ring.forEach((q, i) => { const n = s.ring[(i + 1) % s.ring.length]; pts.push({ k: 'edgeMid', x: (q[0] + n[0]) / 2, z: (q[1] + n[1]) / 2 }); pts.push({ k: 'vertex', x: q[0], z: q[1] }); });
      const out = { n: 0, byKind: {}, roadInside: 0, anySelf: false, topKinds: {} };
      for (const q of pts.slice(0, 40)) { const l2 = toLL(q.x, q.z); const pp = await ev(`(()=>{const v=window.__lcViewer,C=Cesium,sc=v.scene,rc=sc.canvas.getBoundingClientRect();const p=(C.SceneTransforms.worldToWindowCoordinates||C.SceneTransforms.wgs84ToWindowCoordinates)(sc,C.Cartesian3.fromDegrees(${l2.lon},${l2.lat},${H}));if(!p)return null;const on=p.x>=0&&p.y>=0&&p.x<rc.width&&p.y<rc.height;if(!on)return {off:true};const pk=sc.pick(p);let dr=[];try{dr=sc.drillPick(p,6).map((o)=>o&&o.id&&o.id.layer==='supplement'?'sup'+(o.id.featureId===${JSON.stringify(s.id)}?':self':':other'):(o&&typeof o.getProperty==='function'?'existing':'other'))}catch(e){}const lay=(o)=>{if(!o)return 'none';if(typeof o.getProperty==='function')return 'existing(3dtile)';const i=o.id;if(i&&typeof i==='object'&&i.layer)return 'layer:'+String(i.layer).slice(0,40);if(i&&typeof i==='object')return 'idkeys:'+Object.keys(i).slice(0,3).join('+')+((o.primitive&&o.primitive.constructor&&o.primitive.constructor.name)?'@'+o.primitive.constructor.name:'');if(i!==undefined&&i!==null)return 'id:'+typeof i;return 'noid:'+((o.primitive&&o.primitive.constructor&&o.primitive.constructor.name)||'?')};let dl=[];try{dl=sc.drillPick(p,6).map(lay)}catch(e){}return {topLayer:lay(pk),drillLayers:dl,top:!pk?'none':(pk.id&&pk.id.layer==='supplement'?(pk.id.featureId===${JSON.stringify(s.id)}?'self':'sup-other'):(typeof pk.getProperty==='function'?'existing':'other')),selfInDrill:dr.some((x)=>x==='sup:self')}})()`);
        if (!pp || pp.off) continue; out.n++; const b = out.byKind[q.k] = out.byKind[q.k] || { n: 0, self: 0, selfInDrill: 0 }; b.n++; if (pp.top === 'self') { b.self++; out.anySelf = true; } if (pp.selfInDrill) b.selfInDrill++; out.topKinds[pp.top] = (out.topKinds[pp.top] || 0) + 1; if (pp.top === 'other') { out.otherTopLayers = out.otherTopLayers || {}; out.otherTopLayers[pp.topLayer] = (out.otherTopLayers[pp.topLayer] || 0) + 1; } for (const l of (pp.drillLayers || [])) { out.drillLayerCounts = out.drillLayerCounts || {}; out.drillLayerCounts[l] = (out.drillLayerCounts[l] || 0) + 1; } if (inRoadArea(q.x, q.z)) out.roadInside++; }
      out.interiorInRoadArea = inRoadArea(ip.x, ip.z); out.ringVertices = s.ring.length; out.heightKnown = s.known;
      (R.persistProbe = R.persistProbe || []).push(out); row.persistProbe = out; }
    // 失敗行のローカル診断(ID/座標を含むため temp 等の非公開パスにのみ書く。コミット対象外)。真上と斜め(pitch -45°, 南から北向き)で同一点を pick し比較する
    if (!row.idMatch || !pj || !pj.pickedSup) R.failRowsSeen = (R.failRowsSeen || 0) + 1; // 診断行欠落の検出用(失敗行の総数)
    if (opt('diag-local') && (!row.idMatch || !pj || !pj.pickedSup)) {
      const T = `Cesium.Cartesian3.fromDegrees(${ll.lon},${ll.lat},${s.known ? 3 : 0.5})`;
      const probe = `(()=>{const v=window.__lcViewer,C=Cesium,sc=v.scene;const p=(C.SceneTransforms.worldToWindowCoordinates||C.SceneTransforms.wgs84ToWindowCoordinates)(sc,${T});if(!p)return null;const pk=sc.pick(p);let dr=[];try{dr=sc.drillPick(p,8).map((q)=>q&&q.id&&q.id.layer==='supplement'?'sup:'+(q.id.featureId||''):(q&&typeof q.getProperty==='function'?'existing':'other:'+((q&&q.primitive&&q.primitive.constructor&&q.primitive.constructor.name)||'?')+':'+(q&&q.id&&typeof q.id==='object'?Object.keys(q.id).slice(0,5).join('+'):typeof (q&&q.id))+':'+((q&&q.id&&(q.id.layer||q.id.kind||q.id.type))||'')))}catch(e){}return {pickKind:!pk?'none':(pk.id&&pk.id.layer==='supplement'?'sup':(typeof pk.getProperty==='function'?'existing':'other')),pickId:(pk&&pk.id&&pk.id.featureId)||null,drill:dr,heading:v.camera.heading,pitch:v.camera.pitch,height:v.camera.positionCartographic.height}})()`;
      const nadir = await ev(probe);
      const dLat = 200 / 111320; await ev(`(()=>{const v=window.__lcViewer,C=Cesium;v.camera.setView({destination:C.Cartesian3.fromDegrees(${ll.lon},${ll.lat - dLat},200),orientation:{heading:0,pitch:-Math.PI/4,roll:0}});v.scene.requestRender();})()`); await sleep(3500);
      const oblique = await ev(probe);
      (R.__localDiag = R.__localDiag || []).push({ chunk: s.chunk ?? null, chunkId: s.chunkId ?? null, expectedId: s.id, sourceId: s.sid || null, heightKnown: s.known, local: { x: +usePt.x.toFixed(2), z: +usePt.z.toFixed(2), px: pj ? { x: +(pj.x).toFixed(1), y: +(pj.y).toFixed(1) } : null }, clickedId: row.diag && row.diag.clickedOtherCandidate ? 'other' : null, nadir, oblique });
    }
    // 1228(#75 第26段階): --road-toggle / --oblique-all。真上と斜視(pitch-45°)で、補完の実ポリゴン内点を pick し、道路/面ボタンOFFの対照で「道路面が最前面か」を切り分ける。
    // 失敗行(!idMatch または初回pickが自己でない)は全数、それ以外は --probe-every N 件に1件。ID/座標は出さず集計(種別・自己判定)のみ。補正・透過選択はしない(対照はON/OFF切替のみ)。
    if ((opt('road-toggle') || opt('oblique-all')) && pj && pj.inView) {
      const failRow = !row.idMatch || !row.firstPickSelf, every = +opt('probe-every', 4);
      if (failRow || (rows.length % every === 0)) {
        const lI = toLL(ip.x, ip.z), hh = s.known ? 3 : 0.5;
        const pickJS = `(()=>{const v=window.__lcViewer,C=Cesium,sc=v.scene;const p=(C.SceneTransforms.worldToWindowCoordinates||C.SceneTransforms.wgs84ToWindowCoordinates)(sc,C.Cartesian3.fromDegrees(${lI.lon},${lI.lat},${hh}));if(!p)return null;const pk=sc.pick(p);const k=!pk?'none':(pk.id&&pk.id.layer==='supplement'?'sup':(typeof pk.getProperty==='function'?'existing':'other'));const F=window.__roadFlip;return {k,self:k==='sup'&&pk.id.featureId===${JSON.stringify(s.id)},cls:k==='other'?((pk.primitive&&pk.primitive.constructor&&pk.primitive.constructor.name)||'?'):null,isRoad:k==='other'&&!!F&&F.size>0?!!((pk.primitive&&F.has(pk.primitive))||(pk.collection&&F.has(pk.collection))):null}})()`;
        // 道路primitiveの識別と検証付きON/OFF(1228 第27段階): scene.primitives を再帰で平坦化し、ボタンOFF前後で show が true→false になった leaf を「道路/面 primitive」とする。
        // OFFが有効なのは flipped>0 かつ可視leaf数が減ったときだけ。復元後に全leafの show がOFF前と一致しなければ restoreOk=false。透過選択・建物移動はしない。
        const snapJS = `(()=>{const sc=window.__lcViewer.scene,leaves=[];const walk=(c)=>{for(let i=0;i<c.length;i++){const p=c.get(i);if(!p)continue;if(typeof p.get==='function'&&typeof p.length==='number'&&p!==c)walk(p);else leaves.push(p)}};walk(sc.primitives);return leaves})()`;
        const roadCtl = async (want) => {
          const pre = await ev(`(()=>{const L=${snapJS};window.__roadSnap=L.map((p)=>p.show!==false);return {n:L.length,vis:window.__roadSnap.filter(Boolean).length}})()`);
          const st = await ev(`(()=>{const b=[...document.querySelectorAll('button')].find((x)=>/^道路\\/面/.test(x.textContent));if(!b)return 'nobtn';const on=/ON/.test(b.textContent);if(on!==${want})b.click();return /ON/.test(b.textContent)?'on':'off'})()`);
          if (st === 'nobtn') return { st, valid: false };
          await sleep(1200); await ev('window.__lcViewer.scene.requestRender()'); await sleep(600);
          const post = await ev(`(()=>{const L=${snapJS},S=window.__roadSnap||[];const F=window.__roadFlip=window.__roadFlip||new Set();let flipped=0,restored=0;if(L.length===S.length){L.forEach((p,i)=>{const now=p.show!==false;if(S[i]&&!now){flipped++;F.add(p)}if(!S[i]&&now){restored++}})}const cl=window.__lcViewer.scene.frameState&&window.__lcViewer.scene.frameState.commandList;return {n:L.length,vis:L.filter((p)=>p.show!==false).length,sameLen:L.length===S.length,flipped,restored,cmds:cl?cl.length:null,mism:L.length===S.length?L.filter((p,i)=>(p.show!==false)!==S[i]).length:null}})()`);
          return { st, pre, post, valid: st === 'off' ? (post.sameLen && post.flipped > 0 && post.vis < pre.vis) : (st === 'on' ? post.sameLen : false) };
        };
        const roadBtn = async (want) => { const r = await roadCtl(want); SP.ctl = SP.ctl || { offTried: 0, offValid: 0, onTried: 0, onValid: 0, onExact: 0, flippedMax: 0, visDropMax: 0, cmdDropSeen: 0, buttonNotFound: 0 }; const C2 = SP.ctl; if (r.st === 'nobtn') { C2.buttonNotFound++; return 'nobtn'; } if (!want) { C2.offTried++; if (r.valid) C2.offValid++; C2.flippedMax = Math.max(C2.flippedMax, r.post.flipped); C2.visDropMax = Math.max(C2.visDropMax, r.pre.vis - r.post.vis); C2.lastOff = { flipped: r.post.flipped, visBefore: r.pre.vis, visAfter: r.post.vis, cmds: r.post.cmds }; if (!r.valid) pr.ctlInvalid = true; } else { C2.onTried++; if (r.valid) C2.onValid++; if (r.post.mism === 0) C2.onExact++; else pr.restoreMismatch = r.post.mism; } return r.st; };
        const SP = R.sceneProbe = R.sceneProbe || { schema: 'livecity.scene-probe/1', note: '補完の実ポリゴン内点(外れる場合は代表点)でのpick。ID/座標なし。対照は道路/面ボタンのON/OFFのみ', rows: 0, buttonFound: null, nadir: {}, oblique: {}, nadirRoadOff: {}, obliqueRoadOff: {}, failRows: [] };
        const bump = (o, r) => { const k = !r ? 'null' : r.k + (r.cls ? ':' + r.cls : ''); o[k] = (o[k] || 0) + 1; if (r && r.self) o.self = (o.self || 0) + 1; if (r && r.isRoad) o.isRoad = (o.isRoad || 0) + 1; o.n = (o.n || 0) + 1; };
        const pr = { heightKnown: s.known, interiorInside: ip.inside, centroidInRoadArea: inRoadArea(s.x, s.z), interiorInRoadArea: inRoadArea(ip.x, ip.z), fail: failRow };
        await fly(lI.lon, lI.lat, 200); await sleep(2500);
        pr.nadir = await ev(pickJS);
        if (opt('road-toggle')) { const st = await roadBtn(false); SP.buttonFound = st !== 'nobtn'; await sleep(1500); pr.nadirRoadOff = await ev(pickJS); await roadBtn(true); await sleep(800); }
        const dLat2 = 200 / 111320; await ev(`(()=>{const v=window.__lcViewer,C=Cesium;v.camera.setView({destination:C.Cartesian3.fromDegrees(${lI.lon},${lI.lat - dLat2},200),orientation:{heading:0,pitch:-Math.PI/4,roll:0}});v.scene.requestRender();})()`); await sleep(3500);
        pr.oblique = await ev(pickJS);
        if (opt('road-toggle')) { await roadBtn(false); await sleep(1500); pr.obliqueRoadOff = await ev(pickJS); await roadBtn(true); await sleep(800); }
        SP.rows++; bump(SP.nadir, pr.nadir); bump(SP.oblique, pr.oblique); if (pr.nadirRoadOff) bump(SP.nadirRoadOff, pr.nadirRoadOff); if (pr.obliqueRoadOff) bump(SP.obliqueRoadOff, pr.obliqueRoadOff);
        if (failRow) SP.failRows.push({ chunk: s.chunk ?? null, heightKnown: pr.heightKnown, interiorInside: pr.interiorInside, centroidInRoadArea: pr.centroidInRoadArea, interiorInRoadArea: pr.interiorInRoadArea, nadirTop: pr.nadir && (pr.nadir.k + (pr.nadir.cls ? ':' + pr.nadir.cls : '')), nadirTopIsRoad: pr.nadir ? pr.nadir.isRoad : null, obliqueTopIsRoad: pr.oblique ? pr.oblique.isRoad : null, ctlInvalid: !!pr.ctlInvalid, restoreMismatch: pr.restoreMismatch ?? 0, nadirSelf: !!(pr.nadir && pr.nadir.self), nadirRoadOffTop: pr.nadirRoadOff ? pr.nadirRoadOff.k : null, nadirRoadOffSelf: !!(pr.nadirRoadOff && pr.nadirRoadOff.self), obliqueTop: pr.oblique && pr.oblique.k, obliqueSelf: !!(pr.oblique && pr.oblique.self), obliqueRoadOffSelf: !!(pr.obliqueRoadOff && pr.obliqueRoadOff.self), rowClickOk: row.idMatch });
      }
    }
    rows.push(row);
  }
  // 1230: --switch 1 --switch-n N。区の選択を解除→再選択(区切替)した後、同一標本・同一視点・同一待機で補完クリックを再測定する(afterSwitch)。
  // 切替前は上の標本ループの行(firstPickSelf/settledPickSelf/idMatch/panelLabel)をそのまま使う(再測定で置換しない)。ID/座標は出さず集計のみ。
  if (opt('switch') === '1' && rows.length) {
    const SN = Math.min(rows.length, +opt('switch-n', 8)), stp = rows.length / SN, idx = []; for (let i = 0; i < SN; i++) idx.push(Math.floor(i * stp));
    const SW = { n: idx.length, note: '標本のみ。切替前=同一実行の標本ループの行、切替後=解除→再選択後に同一標本・同一視点(真上200m)・同一待機(fly+2.5s→初回pick→クリック→inflight=0連続3回→安定後pick)で再測定。' };
    const sup = () => ev('(()=>{const s=window.__lcSup;return s&&s.layer?{state:s.layer.state,inflight:(s.layer.stats&&s.layer.stats.inflight)||0,loadedTiles:(s.layer.stats&&s.layer.stats.loadedTiles)??null}:null})()');
    const tally = (list) => ({ tried: list.length, projected: list.filter((r) => r.projected).length, onCanvas: list.filter((r) => r.onCanvas).length, firstSelf: list.filter((r) => r.firstPickSelf).length, settledSelf: list.filter((r) => r.settledPickSelf).length, clicked: list.filter((r) => r.clicked).length, idMatch: list.filter((r) => r.idMatch).length, panelLabelOk: list.filter((r) => r.panelLabel).length, realMisfire: list.filter((r) => r.realMisfire).length });
    SW.canvasOffsetBefore = await ev('(()=>{const r=window.__lcViewer.scene.canvas.getBoundingClientRect();return {left:Math.round(r.left),top:Math.round(r.top)}})()'); SW.before = tally(idx.map((i) => rows[i])); SW.supBefore = await sup();
    await ev(`(()=>{const s=document.getElementById('sel-bldg-ward');s.value='';s.dispatchEvent(new Event('change'));})()`); await sleep(4000);
    SW.stateWhileCleared = { building: await ev('window.__mission37g.buildingState'), wardVec: await ev('(window.__mission37g.wardVec&&window.__mission37g.wardVec.state)||null'), sup: await sup() };
    await ev(`(()=>{const s=document.getElementById('sel-bldg-ward');s.value='${w.code}';s.dispatchEvent(new Event('change'));})()`);
    SW.afterBuildingReadyMs = await until('window.__mission37g.buildingState==="ready"', 120000);
    SW.afterWardVecReadyMs = await until('["ready","no-layers"].includes(window.__mission37g.wardVec&&window.__mission37g.wardVec.state)', 60000);
    SW.afterSupReadyMs = await until('(()=>{const s=window.__lcSup;return !!s&&s.layer.state==="ready"})()', 90000);
    const after = [];
    for (const i of idx) {
      const sm = sample[i], ip2 = interiorPoint(sm.ring, sm.x, sm.z, sm.holes), up = opt('point') === 'interior' ? ip2 : { x: sm.x, z: sm.z }, l2 = toLL(up.x, up.z); await fly(l2.lon, l2.lat, 200); await sleep(2500);
      await ev('window.__mission37g.supplementClick=null;window.__mission37g.selectedCanonicalId=null');
      const PJ = `(()=>{const v=window.__lcViewer,C=Cesium,sc=v.scene,cv=sc.canvas,rc=cv.getBoundingClientRect();const p=(C.SceneTransforms.worldToWindowCoordinates||C.SceneTransforms.wgs84ToWindowCoordinates)(sc,C.Cartesian3.fromDegrees(${l2.lon},${l2.lat},${sm.known ? 3 : 0.5}));if(!p)return null;const inView=p.x>=0&&p.y>=0&&p.x<rc.width&&p.y<rc.height;const pk=sc.pick(p);const el=document.elementFromPoint(rc.left+p.x,rc.top+p.y);return {x:p.x,y:p.y,wx:rc.left+p.x,wy:rc.top+p.y,offX:rc.left,offY:rc.top,inView,onCanvas:!!el&&el===cv,sup:!!(pk&&pk.id&&pk.id.layer==='supplement'),id:(pk&&pk.id&&pk.id.layer==='supplement')?(pk.id.featureId||null):null}})()`;
      const TL = `(()=>{let n=0,l=0,pe=0,pr=0;const P=window.__lcViewer.scene.primitives;for(let i=0;i<P.length;i++){const t=P.get(i);if(t&&t.statistics&&'tilesLoaded' in t){n++;if(t.tilesLoaded)l++;pe+=t.statistics.numberOfPendingRequests||0;pr+=t.statistics.numberOfTilesProcessing||0}}return {n,loaded:l,pend:pe,proc:pr,stable:l===n&&pe===0&&pr===0}})()`, tl0 = await ev(TL);
      const q = await ev(PJ), r2 = { canvasOffsetY: q ? Math.round(q.offY) : null, projected: !!q && !q.__err, onCanvas: !!(q && q.inView && q.onCanvas), firstPickSelf: !!(q && q.sup && q.id === sm.id), tilesStableAtFirstPick: !!(tl0 && tl0.stable) };
      if (q && q.inView && q.onCanvas) { await click(q.wx, q.wy); await sleep(1500); r2.clicked = true;
        const c = await ev('(()=>{const sc=window.__mission37g.supplementClick;return {id:sc&&sc.id||null,text:["lc-usage","lb-ward","lb-h","lb-note","lc-photo-slot"].map((k)=>(document.getElementById(k)||{}).textContent||"").join(" | "),real:window.__mission37g.selectedCanonicalId||null}})()');
        r2.idMatch = c.id === sm.id; r2.panelLabel = /補完建物/.test(c.text || ''); r2.realMisfire = !!c.real; r2.clickNone = !c.id && !c.real;
        // 対照(行は失敗のまま置換しない): 既存3Dタイルの安定(全 tileset の tilesLoaded・pending0・processing0 を連続2回)を待って同一点を再クリックし、安定後に自己を選べるかを別記する。
        if (!r2.idMatch) { let okc = 0; const t0 = Date.now(); while (Date.now() - t0 < 60000 && okc < 2) { await sleep(1000); const t2 = await ev(TL); okc = t2 && t2.stable ? okc + 1 : 0; }
          await ev('window.__mission37g.supplementClick=null;window.__mission37g.selectedCanonicalId=null'); const q3 = await ev(PJ);
          if (q3 && q3.inView && q3.onCanvas) { await ev("(()=>{const sc=window.__lcViewer.scene;if(!sc.__pkW){const o=sc.pick.bind(sc);sc.__pkLog=[];sc.pick=function(p,...r){const v=o(p,...r);try{sc.__pkLog.push({layer:v&&v.id&&v.id.layer||null,poi:!!(v&&v.id&&v.id.poi),isExisting:!!(v&&typeof v.getProperty==='function'),lod0:!!(v&&v.tileset&&v.tileset._lcCityLod0),none:!v,px:p&&[Math.round(p.x),Math.round(p.y)]})}catch(e){}return v};sc.__pkW=true}sc.__pkLog.length=0})()"); await click(q3.wx, q3.wy); await sleep(1500); r2.handlerPicks = await ev("(()=>{const l=window.__lcViewer.scene.__pkLog||[];return l.map((x)=>({layer:x.layer,poi:x.poi,isExisting:x.isExisting,lod0:x.lod0,none:x.none,px:x.px}))})()"); { const q4 = await ev(PJ); r2.postClickProbe = q4 ? { sup: !!(q4.sup && q4.id === sm.id), dxPx: Math.round(q4.x - q3.x), dyPx: Math.round(q4.y - q3.y), handlerDx: r2.handlerPicks && r2.handlerPicks[0] && r2.handlerPicks[0].px ? Math.round(r2.handlerPicks[0].px[0] - q3.x) : null, handlerDy: r2.handlerPicks && r2.handlerPicks[0] && r2.handlerPicks[0].px ? Math.round(r2.handlerPicks[0].px[1] - q3.y) : null } : null; } r2.clickVsProbePx = q3 ? { probe: [Math.round(q3.x), Math.round(q3.y)] } : null; const c3 = await ev('(()=>{const sc=window.__mission37g.supplementClick;return {id:sc&&sc.id||null,real:window.__mission37g.selectedCanonicalId||null}})()'); r2.reclickAfterStable = { stable: okc >= 2, self: c3.id === sm.id, real: !!c3.real, none: !c3.id && !c3.real, pickSelf: !!(q3.sup && q3.id === sm.id) }; } } }
      let calm = 0; for (let k = 0; k < 20 && calm < 3; k++) { await sleep(1000); const f = await ev('(window.__lcSup&&window.__lcSup.layer.stats&&window.__lcSup.layer.stats.inflight)||0'); calm = f === 0 ? calm + 1 : 0; }
      const q2 = await ev(PJ); r2.settledPickSelf = !!(q2 && q2.sup && q2.id === sm.id); after.push(r2);
    }
    SW.canvasOffsetAfter = await ev('(()=>{const r=window.__lcViewer.scene.canvas.getBoundingClientRect();return {left:Math.round(r.left),top:Math.round(r.top)}})()'); SW.after = tally(after); SW.afterDetail = { tilesStableAtFirstPick: after.filter((r) => r.tilesStableAtFirstPick).length, clickNone: after.filter((r) => r.clickNone).length, mismatchRows: after.filter((r) => r.clicked && !r.idMatch).length, reclickAfterStable: after.filter((r) => r.reclickAfterStable).length, reclickSelf: after.filter((r) => r.reclickAfterStable && r.reclickAfterStable.self).length, reclickReal: after.filter((r) => r.reclickAfterStable && r.reclickAfterStable.real).length, reclickNone: after.filter((r) => r.reclickAfterStable && r.reclickAfterStable.none).length, handlerPickKinds: after.reduce((a, r) => { for (const h of r.handlerPicks || []) { const k = h.none ? 'none' : h.layer ? 'layer:' + h.layer : h.poi ? 'poi' : h.lod0 ? 'lod0' : h.isExisting ? 'existing' : 'other'; a[k] = (a[k] || 0) + 1; } return a; }, {}), postClick: after.filter((r) => r.postClickProbe).map((r) => r.postClickProbe), handlerCallsPerClick: after.filter((r) => r.handlerPicks).map((r) => r.handlerPicks.length), reclickStableAchieved: after.filter((r) => r.reclickAfterStable && r.reclickAfterStable.stable).length }; SW.supAfter = await sup();
    R.switchSupplement = SW;
  }
  const n = (f) => rows.filter(f).length;
  if (chunkRows.length) R.perChunk = chunkRows.map((c) => { const rs = rows.filter((r) => r.chunk === c.chunk); return { ...c, projected: rs.filter((r) => r.projected).length, onCanvas: rs.filter((r) => r.onCanvas).length, pickedAsSupplement: rs.filter((r) => r.pickedSup).length, clicked: rs.filter((r) => r.clicked).length, idMatch: rs.filter((r) => r.idMatch).length, panelLabelOk: rs.filter((r) => r.panelLabel).length }; });
  R.mismatchDiag = rows.filter((r) => r.diag).map((r) => ({ chunk: r.chunk, chunkId: (sample.find((q) => q.chunk === r.chunk) || {}).chunkId ?? null, ...r.diag })); R.mismatchCauses = R.mismatchDiag.reduce((a, d) => (a[d.cause] = (a[d.cause] || 0) + 1, a), {}); R.sampleOutcome = { sampled: rows.length, idMatchAndPickedSup: rows.filter((r) => r.idMatch && r.pickedSup).length, idMatchOnly: rows.filter((r) => r.idMatch && !r.pickedSup).length }; R.pickTiming = { sampled: rows.length, firstPickSup: n((r) => r.pickedSup), firstPickSelf: n((r) => r.firstPickSelf), settledAchieved: n((r) => r.settledAchieved), settledPickSup: n((r) => r.settledPickSup), settledPickSelf: n((r) => r.settledPickSelf), resolvedBySettle: n((r) => !r.pickedSup && r.settledPickSup), regressedAfterSettle: n((r) => r.pickedSup && !r.settledPickSup), settledKinds: rows.reduce((o, r) => (o[r.settledKind || 'n/a'] = (o[r.settledKind || 'n/a'] || 0) + 1, o), {}), note: '標本のみ。初回=移動2.5s後、安定後=inflight 0が3回連続後。失敗行は成功に置換しない' }; R.supplement = { sampled: rows.length, projected: n((r) => r.projected), inView: n((r) => r.inView), onCanvas: n((r) => r.onCanvas), pickedAsSupplement: n((r) => r.pickedSup), clicked: n((r) => r.clicked), idMatch: n((r) => r.idMatch), panelLabelOk: n((r) => r.panelLabel), realMisfire: n((r) => r.realMisfire), note: '標本のみ。全候補のクリックではない' };
  if (R.controlRows) { const c = R.controlRows; R.controlSummary = { rows: c.length, settled: c.filter((x) => x.settled).length, resolvedBySettle: c.filter((x) => x.reclickSelf).length, stillNone: c.filter((x) => x.reclickNone).length, stillOther: c.filter((x) => x.reclickOther).length, topKind: c.reduce((a, x) => (a[x.topKind] = (a[x.topKind] || 0) + 1, a), {}) }; delete R.controlRows; }
  R.supPrimitives = await ev('(()=>{const s=window.__lcSup;return s&&s.layer.stats?{built:s.layer.stats.built,loadedTiles:s.layer.stats.loadedTiles??null,state:s.layer.state}:null})()');
  if (a.includes('--supplement-only')) { R.supplementOnlyOk = R.supplement.clicked > 0 && R.supplement.idMatch === R.supplement.clicked && R.supplement.panelLabelOk === R.supplement.clicked && !R.jsErrors; R.ok = null; R.okNote = '--supplement-only: 補完クリックのみ(既存クリック・ON/OFFは未実施。ok判定は検収に使わない)'; throw { __done: true }; }
  // ON/OFF 復元(adapter の disable()/enable() を使う。標本の1棟の真上で、OFF→プリミティブ減・pick不能、再ON→復元・pick可能を測る)
  const prim = () => ev('window.__lcViewer.scene.primitives.length');
  const s0 = sample[Math.floor(sample.length / 2)], l0 = toLL(s0.x, s0.z); await fly(l0.lon, l0.lat, 200); await sleep(2500);
  const pickAt = () => ev(`(()=>{const v=window.__lcViewer,C=Cesium,sc=v.scene,p=(C.SceneTransforms.worldToWindowCoordinates||C.SceneTransforms.wgs84ToWindowCoordinates)(sc,C.Cartesian3.fromDegrees(${l0.lon},${l0.lat},${s0.known ? 3 : 0.5}));if(!p)return false;const pk=sc.pick(p);return !!(pk&&pk.id&&pk.id.layer==='supplement')})()`);
  // 遅延ロード安定待ち: primitive 数が 2秒間隔で3回連続同値になるまで(最大40秒)待つ。安定しなかった場合は settled=false を記録し、復元判定を合格にしない。
  const settle = async () => { let last = -1, same = 0; for (let i = 0; i < 20; i++) { const c = await prim(); same = c === last ? same + 1 : 0; last = c; if (same >= 2) return { settled: true, count: c, polls: i + 1 }; await sleep(2000); } return { settled: false, count: last, polls: 20 }; };
  const settleOn = await settle();
  const tg = { settleOn, primitivesOn: await prim(), pickOn: await pickAt() };
  await ev('(()=>{window.__lcSup.disable();window.__lcViewer.scene.requestRender();})()'); await sleep(1500);
  tg.primitivesOff = await prim(); tg.pickOff = await pickAt();
  const st = await ev('window.__lcSup.enable().then((x)=>x)'); await sleep(3500); await fly(l0.lon, l0.lat, 200); await sleep(2500);
  tg.reEnableState = st; tg.settleOff = null; tg.settleRe = await settle(); tg.primitivesRe = await prim(); tg.pickRe = await pickAt();
  tg.reEqualsOn = tg.settleOn.settled && tg.settleRe.settled && tg.primitivesRe === tg.primitivesOn; // 安定後に ON 時と同数まで戻ったか(厳密)
  tg.restored = tg.primitivesOff < tg.primitivesOn && tg.primitivesRe > tg.primitivesOff && tg.pickRe === true && tg.pickOff === false; // 件数は読込中に±1揺れるため厳密一致にしない
  R.toggle = tg;
  // fill持ち上げ(+2.2m)の位置整合: 補完を pick できた点の pickPosition を局所座標へ戻し、候補の内部代表点との水平差と高さを測る(nadir視点なので持上げによる視差は出ないはず。補正はしない)。
  try { const fa = []; for (const s of sample.slice(0, 12)) { const ip = interiorPoint(s.ring, s.x, s.z, s.holes), l = toLL(ip.x, ip.z); await fly(l.lon, l.lat, 200); await sleep(2500);
      const r = await ev(`(()=>{const v=window.__lcViewer,C=Cesium,sc=v.scene,p=(C.SceneTransforms.worldToWindowCoordinates||C.SceneTransforms.wgs84ToWindowCoordinates)(sc,C.Cartesian3.fromDegrees(${l.lon},${l.lat},${s.known ? 3 : 0.5}));if(!p)return null;const pk=sc.pick(p);if(!(pk&&pk.id&&pk.id.layer==='supplement'))return {sup:false};const w=sc.pickPosition(p);if(!w)return {sup:true};const g=C.Cartographic.fromCartesian(w);return {sup:true,lon:C.Math.toDegrees(g.longitude),lat:C.Math.toDegrees(g.latitude),h:g.height}})()`);
      if (r && r.sup && r.lon != null) fa.push({ dx: (r.lon - l.lon) * cos * P.metersPerDegree, dz: -(r.lat - l.lat) * P.metersPerDegree, h: r.h, known: s.known }); }
    const q = (a, f) => { const v = a.slice().sort((m, n) => m - n); return v.length ? +v[Math.min(v.length - 1, Math.floor(v.length * f))].toFixed(2) : null; };
    R.fillAlignment = { tried: Math.min(12, sample.length), picked: fa.length, dxAbsMax: fa.length ? +Math.max(...fa.map((r) => Math.abs(r.dx))).toFixed(2) : null, dzAbsMax: fa.length ? +Math.max(...fa.map((r) => Math.abs(r.dz))).toFixed(2) : null, heightOutlineOnly: { n: fa.filter((r) => !r.known).length, p50: q(fa.filter((r) => !r.known).map((r) => r.h), 0.5) }, note: 'nadir視点・内部代表点。持上げ+2.2mは水平位置を変えない(斜め視点では視差<=2.2m*tan(傾き)。未測定)。補正なし。' };
  } catch (e) { R.fillAlignment = { error: String(e.message).slice(0, 120) }; }
  // 既存建物クリック(同シーン): 区の中心へ戻り pick 走査
  // 既存建物の走査位置: 既定は従来どおり候補の中央。--existing-dense(+ --ward-dir)で、既存2025建物の代表点が最も密な250m格子の中心へ飛ぶ(既存の分母が1棟に落ちる問題の切り分け用。座標は出力しない)。
  let c0 = cands[Math.floor(cands.length / 2)], denseCell = null;
  if (a.includes('--existing-dense') && opt('ward-dir')) { try { const wd0 = path.resolve(opt('ward-dir')), cnt = new Map(); for (const f of fs.readdirSync(path.join(wd0, 'attrs'))) { const j = JSON.parse(fs.readFileSync(path.join(wd0, 'attrs', f), 'utf8')), ia = j.fields.indexOf('repX'), ic = j.fields.indexOf('repZ'); for (const v of Object.values(j.byId)) { const k = Math.floor(v[ia] / 250) + ',' + Math.floor(v[ic] / 250); cnt.set(k, (cnt.get(k) || 0) + 1); } } let bk = null, bn = 0; for (const [k, n2] of cnt) if (n2 > bn) { bn = n2; bk = k; } if (bk) { const [gx, gz] = bk.split(',').map(Number); c0 = { x: (gx + 0.5) * 250, z: (gz + 0.5) * 250 }; denseCell = { existingInCell: bn, cellM: 250 }; } } catch {} }
  const ll0 = toLL(c0.x, c0.z); await fly(ll0.lon, ll0.lat, +opt('existing-alt', 450)); await sleep(5000);
  const scanExpr = `(()=>{const v=window.__lcViewer,C=Cesium,cv=v.scene.canvas,rc=cv.getBoundingClientRect(),out=[],seen=new Set();let occ=0;for(let y=60;y<rc.height-60;y+=${+opt('existing-step', 72)})for(let x=60;x<rc.width-60;x+=${+opt('existing-step', 72)}){const el=document.elementFromPoint(rc.left+x,rc.top+y);if(el!==cv){occ++;continue;}const p=v.scene.pick(new C.Cartesian2(x,y));if(!p||typeof p.getProperty!=='function')continue;const id=p.getProperty('canonicalId');if(!id||seen.has(id))continue;seen.add(id);out.push({x:rc.left+x,y:rc.top+y,id});}return {out,occ}})()`;
  let scan = await ev(scanExpr), scanRetried = false; if (!scan || !scan.out || scan.out.length < NE) { scanRetried = true; await sleep(8000); const s2 = await ev(scanExpr); if (s2 && s2.out && (!scan || !scan.out || s2.out.length > scan.out.length)) scan = s2; }

  const cl = (scan && scan.out) || [], st2 = Math.max(1, Math.floor(cl.length / NE)), ex = { candidates: cl.length, scanRetried, denseCell, tried: 0, selectedId: 0, panelMatch: 0, supplementMisfire: 0 };
  for (let i = 0; i < cl.length && ex.tried < NE; i += st2) { const t = cl[i]; ex.tried++; await ev('window.__mission37g.selectedCanonicalId=null;window.__mission37g.supplementClick=null;document.getElementById("lc-cid").textContent=""'); await click(t.x, t.y); await sleep(1500);
    const g = await ev('JSON.stringify({sel:window.__mission37g.selectedCanonicalId,cid:document.getElementById("lc-cid").textContent,sup:!!window.__mission37g.supplementClick})').then((x) => { try { return JSON.parse(x); } catch { return null; } });
    if (g && g.sel === t.id) ex.selectedId++; if (g && g.sel === t.id && g.cid.indexOf(t.id) >= 0) ex.panelMatch++; if (g && g.sup) ex.supplementMisfire++; }
  // 描画後ワールド座標(pickPosition→局所座標)と attrs 代表点の差(区の中心 nadir 視点・実描画)。系統的な平行移動の検出用。補正はしない。
  try {
    const wd = path.resolve(opt('ward-dir') || ''), ix = {}; if (opt('ward-dir')) { for (const f of fs.readdirSync(path.join(wd, 'attrs'))) { const j = JSON.parse(fs.readFileSync(path.join(wd, 'attrs', f), 'utf8')), a = j.fields.indexOf('repX'), c = j.fields.indexOf('repZ'), hh = j.fields.indexOf('h'); for (const [id, v] of Object.entries(j.byId)) ix[id] = [v[a], v[c], hh >= 0 ? v[hh] : null]; } }
    const proj = await ev(`(()=>{const v=window.__lcViewer,C=Cesium,sc=v.scene,cv=sc.canvas,rc=cv.getBoundingClientRect(),out=[],seen=new Set();for(let y=60;y<rc.height-60;y+=48)for(let x=60;x<rc.width-60;x+=48){const el=document.elementFromPoint(rc.left+x,rc.top+y);if(el!==cv)continue;const p=sc.pick(new C.Cartesian2(x,y));if(!p||typeof p.getProperty!=='function')continue;const id=p.getProperty('canonicalId');if(!id||seen.has(id))continue;const w=sc.pickPosition(new C.Cartesian2(x,y));if(!w)continue;const g=C.Cartographic.fromCartesian(w);seen.add(id);out.push({id,lon:C.Math.toDegrees(g.longitude),lat:C.Math.toDegrees(g.latitude),h:g.height});}return out})()`);
    const rows = [], q = (a, f) => { const v = a.slice().sort((m, n) => m - n); return v.length ? +v[Math.min(v.length - 1, Math.floor(v.length * f))].toFixed(2) : null; };
    for (const r of (Array.isArray(proj) ? proj : [])) { const t = ix[r.id]; if (!t) continue; const x = (r.lon - P.clon) * cos * P.metersPerDegree, z = (P.clat - r.lat) * P.metersPerDegree; rows.push({ dx: x - t[0], dz: z - t[1], dh: t[2] != null && t[2] < 1000 ? r.h - t[2] : null }); }
    const dxs = rows.map((r) => r.dx), dzs = rows.map((r) => r.dz), dhs = rows.filter((r) => r.dh != null).map((r) => r.dh);
    R.renderedVsAttrs = { sampled: Array.isArray(proj) ? proj.length : 0, matched: rows.length, dx: { p10: q(dxs, 0.1), p50: q(dxs, 0.5), p90: q(dxs, 0.9) }, dz: { p10: q(dzs, 0.1), p50: q(dzs, 0.5), p90: q(dzs, 0.9) }, roofMinusAttrH: { n: dhs.length, p10: q(dhs, 0.1), p50: q(dhs, 0.5), p90: q(dhs, 0.9) }, note: 'pickPosition は屋根/壁面の可視点。重心との定義差で p10〜p90 は散る。系統的な平行移動は p50 のずれで見る。補正は未実施。' };
  } catch (e) { R.renderedVsAttrs = { error: String(e.message).slice(0, 120) }; }
  // 区グループ切替での旧選択残留: 補完建物を選択してパネルを開いた後、wardgroups の選択/解除でパネルが閉じるか(?wardgroups=1 のときのみ)
  if (opt('wardgroups')) {
    const sw = { hasDebugApi: await ev('!!window.__lcWG') };
    try {
      const sm = sample[0], ls = toLL(sm.x, sm.z); await fly(ls.lon, ls.lat, 200); await sleep(2500);
      const pj = await ev(`(()=>{const v=window.__lcViewer,C=Cesium,sc=v.scene,cv=sc.canvas,rc=cv.getBoundingClientRect();const p=(C.SceneTransforms.worldToWindowCoordinates||C.SceneTransforms.wgs84ToWindowCoordinates)(sc,C.Cartesian3.fromDegrees(${ls.lon},${ls.lat},${sm.known ? 3 : 0.5}));return p?{x:rc.left+p.x,y:rc.top+p.y,onCanvas:document.elementFromPoint(rc.left+p.x,rc.top+p.y)===cv}:null})()`);
      if (pj && pj.onCanvas) { await click(pj.x, pj.y); await sleep(1500); }
      const panel = () => ev(`(()=>({open:document.getElementById('lc-bldg-body').classList.contains('on'),label:/補完建物/.test((document.getElementById('lc-usage')||{}).textContent||''),flag:!!window.__mission37g.supplementPanelOpen}))()`);
      sw.afterClick = await panel();
      const gid = await ev("(()=>{const b=document.querySelector('button[data-group]');return b?b.dataset.group:null})()");
      sw.groupResolved = !!gid;
      if (gid) { await ev(`window.__lcWG.select(${JSON.stringify(gid)})`); await sleep(2500); sw.afterGroupSelect = await panel(); sw.supPrimitivesAfterSelect = await ev('window.__lcSup.layer.stats&&window.__lcSup.layer.stats.built'); }
      // 解除も確認: 再度補完を選んでから clear
      if (pj && pj.onCanvas) { await fly(ls.lon, ls.lat, 200); await sleep(3000); const q2 = await ev(`(()=>{const v=window.__lcViewer,C=Cesium,sc=v.scene,cv=sc.canvas,rc=cv.getBoundingClientRect();const p=(C.SceneTransforms.worldToWindowCoordinates||C.SceneTransforms.wgs84ToWindowCoordinates)(sc,C.Cartesian3.fromDegrees(${ls.lon},${ls.lat},${sm.known ? 3 : 0.5}));return p?{x:rc.left+p.x,y:rc.top+p.y}:null})()`); if (q2) { await click(q2.x, q2.y); await sleep(1500); sw.reopened = await panel(); await ev('window.__lcWG.clear()'); await sleep(2000); sw.afterClear = await panel(); } }
      sw.residualAfterSelect = !!(sw.afterGroupSelect && sw.afterGroupSelect.open && sw.afterGroupSelect.label);
      sw.residualAfterClear = !!(sw.afterClear && sw.afterClear.open && sw.afterClear.label);
    } catch (e) { sw.error = String(e.message).slice(0, 120); }
    R.groupSwitch = sw;
  }
  R.existing = ex; R.ok = R.scene && R.scene.buildingState === 'ready' && R.supplement.clicked > 0 && R.supplement.idMatch === R.supplement.clicked && R.supplement.panelLabelOk === R.supplement.clicked && ex.tried > 0 && ex.panelMatch === ex.tried && !R.jsErrors;
} catch (e) { if (!(e && e.__done)) R.fatal = String(e.message).slice(0, 200); } finally { await b.close(); srv.close(); }
if (R.__localDiag) { if (opt('diag-local')) fs.writeFileSync(opt('diag-local'), JSON.stringify(R.__localDiag, null, 1), { flag: 'wx' }); R.localDiagRows = R.__localDiag.length; delete R.__localDiag; }
if (opt('diag-local')) R.diagRowGap = (R.failRowsSeen || 0) - (R.localDiagRows || 0); // >0 なら失敗行に診断行が出ていない
fs.writeFileSync(out, JSON.stringify(R, null, 1), { flag: 'wx' }); console.log(JSON.stringify(R, null, 1));
