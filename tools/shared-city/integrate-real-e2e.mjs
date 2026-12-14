#!/usr/bin/env node
// Issue #75 第9段階: 既存本体HTMLの同一sceneで「実PLATEAU既存建物(repo内3D Tiles)」と「実785候補overlay(run-ward-chunks生成。CI temp・メモリ配信のみ)」を同時表示し実マウスクリックで検証。
//   node tools/shared-city/integrate-real-e2e.mjs --overlay-dir temp/ward-run/sumiyoshi/overlay-merged --out <新規json> [--sites 4] [--shared 0|1] [--wardgroups 0|1]
// 出力jsonは件数・成否・ID種別のみ。実座標/形状/候補IDは含めない(候補は連番 S#1.. に置換)。publishable:false の非公開loopback経路のみ。headless SwiftShader・実GPUではない。
import fs from 'node:fs'; import path from 'node:path';
import { createMainServer } from './serve-main.mjs';
import { launchBrowser } from '../lib/cdp-browser.js';
const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const out = opt('out'), dir = opt('overlay-dir'), NS = +opt('sites', 4), SHARED = opt('shared', '0') === '1', WG = opt('wardgroups', '0') === '1', TMO = +opt('timeout-ms', 120000);
if (!out || !dir) { console.error('--overlay-dir <d> --out <new.json>'); process.exit(2); } if (fs.existsSync(out)) { console.error('refusing to overwrite'); process.exit(2); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// ---- overlay 読込(メモリのみ) + 契約確認
const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')); const tiles = {}; let nb = 0;
for (const t of manifest.tiles) { const o = JSON.parse(fs.readFileSync(path.join(dir, t.file), 'utf8')); tiles[t.file] = o; nb += (o.buildings || []).length; }
const R = { schema: 'livecity.integrate-real-e2e/1', env: 'headless Chromium + SwiftShader(実GPUではない)・localhost・n=1', overlayKind: 'REAL-candidates(PLATEAU2025+Overture 2026-11-18.0由来。非公開・publishable:false)', mode: { shared: SHARED, wardgroups: WG },
  contract: { schema: manifest.schema, schemaOk: manifest.schema === 'livecity-supplement-layer-v1', tileSize: manifest.tileSize, publishable: manifest.publishable, tiles: manifest.tiles.length, manifestBuildings: manifest.counts && manifest.counts.buildings, loadedBuildings: nb,
    allTileLayerSupplement: Object.values(tiles).every((t) => t.layer === 'supplement'), buildingsMatch785: nb === 785, tiles208: manifest.tiles.length === 208 } };
// 評価地点: 候補を空間的に散らして NS 件(中心座標は出力に含めない)
const all = []; for (const [f, t] of Object.entries(tiles)) for (const b of t.buildings) { const ring = b.polys[0][0]; const X = ring.reduce((s, p) => s + p[0], 0) / ring.length, Z = ring.reduce((s, p) => s + p[1], 0) / ring.length; all.push({ id: b.id, X, Z, h: b.h }); }
// 既存実3D Tiles(repo内 住吉9tile)の範囲に入る候補だけを評価地点にする(範囲外では既存建物が存在しない=同時表示を測れない)
const TSDIR = path.resolve(opt('tileset-dir', 'public/mission37b-3dtiles/osaka-sumiyoshi-9tile')); const regs = []; { const w = (n) => { if (n.content && n.boundingVolume && n.boundingVolume.region) regs.push(n.boundingVolume.region.map((v) => v * 180 / Math.PI)); (n.children || []).forEach(w); }; w(JSON.parse(fs.readFileSync(path.join(TSDIR, 'tileset.json'), 'utf8')).root); }
const CL = { clat: 34.604208, clon: 135.525020, mpd: 111320 }, ccos = Math.cos(CL.clat * Math.PI / 180);
const inTs = (p) => { const lon = CL.clon + p.X / (ccos * CL.mpd), lat = CL.clat - p.Z / CL.mpd; return regs.some((r) => lon >= r[0] + 0.0004 && lon <= r[2] - 0.0004 && lat >= r[1] + 0.0004 && lat <= r[3] - 0.0004); };
const cand = all.filter(inTs); R.candidatesInsideRealTileset = cand.length; const sites = []; const sorted = cand.slice().sort((p, q) => p.X - q.X || p.Z - q.Z); for (let i = 0; i < NS; i++) sites.push(sorted[Math.floor((i + 0.5) * sorted.length / NS)]);
const CANCEL = opt('cancel-flight', '1') === '1';   // Issue #75: 0 にすると harness の lookAt 前 cancelFlight を外し、本体修正単独の効果を測れる
const PICK = opt('pick', null); if (PICK !== null) { const k = +PICK; const only = sites[k]; sites.length = 0; sites.push(only); }   // --pick k: NS 分割のうち k 番目(0始まり)だけ評価。S#1 の cold n>=5 反復用
const PROJ = { clat: 34.604208, clon: 135.525020, mpd: 111320 };
const log = []; const { srv } = createMainServer({ log, capture: true, overlay: { manifest, tiles }, deriveMeta: WG });
await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const port = srv.address().port;
const qs = (WG ? '?ext45=1&wardgroups=1' : '?') + (SHARED ? (WG ? '&' : '') + 'shared=1' : '') + '&supplement=1&wgdebug=1';
const url = `http://127.0.0.1:${port}/mission37g-osaka-24ward-mvp.html${qs.replace('?&', '?')}`;
R.url = url.replace(/^http:\/\/127\.0\.0\.1:\d+/, ''); R.jsErrors = 0; R.errors = []; R.sites = [];
const T0 = Date.now(); const b = await launchBrowser({ width: 1280, height: 800 }); const page = b.page, ev = (js) => page.evaluate(js).catch((e) => { const m = String(e && e.message); const rec = { msg: m.slice(0, 400), stack: String(e && e.stack || '').split('\n').slice(0, 4).join(' | ').slice(0, 400), jsLen: String(js).length, t: Date.now() - T0 }; if ((R.evalErrors = R.evalErrors || []).length < 12) R.evalErrors.push(rec); console.error('[evalError]', JSON.stringify(rec)); return { __err: m.slice(0, 200) }; });
try {
  page.on('Runtime.exceptionThrown', (p) => { R.jsErrors++; if (R.errors.length < 5) R.errors.push(String((p.exceptionDetails && (p.exceptionDetails.exception && p.exceptionDetails.exception.description || p.exceptionDetails.text)) || '').slice(0, 160)); });
  await page.send('Page.navigate', { url });
  const until = async (js, ms = TMO) => { const s = Date.now(); while (Date.now() - s < ms) { const v = await ev(js); if (v === true) return Date.now() - s; await sleep(500); } return null; };
  await until('!!window.__lcViewer && !!window.__mission37g', 60000);
  if (WG) { await until('!!document.querySelector("[data-group=south]")', 90000); await ev('document.querySelector("[data-group=south]").click()'); R.groupDoneMs = await until('(()=>{const w=window.__mission37g.wg;return w.state==="done"||w.state==="failed"})()'); R.wg = await ev('(()=>{const w=window.__mission37g.wg;return {state:w.state,lastError:w.lastError||null}})()'); }
  R.supReadyMs = await until('(()=>{const s=window.__lcSup;return !!s&&s.layer.state==="ready"})()', 90000);
  R.sup = await ev('(()=>{const s=window.__lcSup;return s?{state:s.layer.state,error:s.layer.error||null,stats:s.layer.stats||null}:null})()');
  // 診断フック: スキャン中は入れず、クリック時だけ install→uninstall(real7 の走査 Internal error 切り分け)。座標・ID文字列は記録しない
  const HOOK_ON = `(()=>{const sc=window.__lcViewer.scene;if(window.__pkOrig)return;window.__pkLog=[];window.__pkOn=false;const op=sc.pick.bind(sc),od=sc.drillPick.bind(sc);window.__pkOrig=true;const kind=(v)=>{if(!v)return 'none';let cid=null;try{cid=v.getProperty&&v.getProperty('canonicalId')}catch(e){}return {t:v.tileset?'tileset':v.primitive?'primitive':v.id?'entity':'other',lod0:!!(v.tileset&&v.tileset._lcCityLod0),layer:(v.id&&v.id.layer)||null,cidBldg:typeof cid==='string'&&/^bldg_/.test(cid)}};sc.pick=function(pos,...r){const v=op(pos,...r);if(window.__pkOn&&window.__pkLog.length<40)window.__pkLog.push({fn:'pick',k:kind(v)});return v};sc.drillPick=function(pos,...r){const v=od(pos,...r);if(window.__pkOn&&window.__pkLog.length<40)window.__pkLog.push({fn:'drill',n:v.length,k:v.slice(0,3).map(kind)});return v}})()`;
  const HOOK_OFF = `(()=>{const sc=window.__lcViewer.scene;if(window.__pkOrig){delete sc.pick;delete sc.drillPick;window.__pkOrig=false}})()`;
  const click = async (x, y, rect) => { await ev(HOOK_ON); await ev('window.__pkOn=true'); for (const t of ['mouseMoved', 'mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type: t, x: x + rect[0], y: y + rect[1], button: 'left', clickCount: 1, buttons: t === 'mousePressed' ? 1 : 0 }); await sleep(2500); await ev('window.__pkOn=false'); R._pk = await ev('window.__pkLog.slice(0,6)'); await ev(HOOK_OFF); };
  const reset = 'window.__mission37g.selectedCanonicalId=null;window.__mission37g.supplementClick=null';
  for (let i = 0; i < sites.length; i++) {
    const s = sites[i], row = { site: 'S#' + (i + 1) };
    const cos = Math.cos(PROJ.clat * Math.PI / 180), lon = PROJ.clon + s.X / (cos * PROJ.mpd), lat = PROJ.clat - s.Z / PROJ.mpd;
    await ev(`(()=>{const v=window.__lcViewer,C=Cesium;${CANCEL ? 'v.camera.cancelFlight();' : ''}v.camera.lookAtTransform(C.Matrix4.IDENTITY);v.camera.lookAt(C.Cartesian3.fromDegrees(${lon},${lat},0),new C.HeadingPitchRange(0,C.Math.toRadians(-60),260));v.scene.requestRender()})()`);
    row.tilesMs = await until('window.__mission37g.visibleTiles>0', 45000); if (row.tilesMs == null) { row.tileRetry = true; await ev(`(()=>{const v=window.__lcViewer,C=Cesium;v.camera.moveForward(1);v.camera.moveBackward(1);v.scene.requestRender()})()`); row.tilesMs = await until('window.__mission37g.visibleTiles>0', 45000); }
    // S#1 cold-start 診断(非機密: 状態・件数のみ)。タイル未表示時に区mount計画/世代/移動判定を記録
    const DIAG = '(()=>{const w=window.__lcWG&&window.__lcWG.snapshot();const m=window.__mission37g;return {visibleTiles:m.visibleTiles,wg:w?{state:w.state,loaded:w.loadedWards,allowed:w.allowedWards,tilesets:w.loadedTilesets,mounts:w.mountsTotal,drops:w.dropsTotal,deferredMoving:w.deferredMoving,firstTilesetRequestMs:w.firstTilesetRequestMs,firstTilesetReadyMs:w.firstTilesetReadyMs,lastError:w.lastError||null}:null,allMode:m.allMode?{ticks:m.allMode.ticks,lastPlan:m.allMode.lastPlan,lastError:m.allMode.lastError||null}:null,errors:(m.errors||[]).slice(0,3)}})()';
    row.tlog = await ev('(()=>{const w=window.__lcWG&&window.__lcWG.snapshot();return w?{allBusy:w.allBusy,allDirty:w.allDirty,bldgGen:w.bldgGen,state:w.state,loaded:(w.loadedWards||[]).length,tlog:w.tlog}:null})()');   // Issue #75: tick 診断(数値/フラグのみ・識別情報なし)
    if (row.tilesMs == null) row.diagNoTiles = await ev(DIAG); else row.diagOk = { ms: row.tilesMs }; // tilesMs===0(即時可視)は未表示ではない
    await sleep(8000);
    row.main = await ev('(()=>{const s=window.__mission37g;return {visibleTiles:s.visibleTiles,visibleBuildings:s.visibleBuildings,buildingState:s.buildingState}})()');
    // 走査は行単位の短い evaluate に分割(長大な1回の evaluate による CDP Internal error/timeout を避ける)
    const realPts = []; { const dim = await ev('(()=>{const rc=window.__lcViewer.scene.canvas.getBoundingClientRect();return {w:rc.width,h:rc.height}})()'); const t0 = Date.now();
      for (let y = 120; y < (dim.h || 800) - 120; y += 20) { const rowPts = await ev(`(()=>{const C=Cesium,sc=window.__lcViewer.scene;let covered=0;const out=[];const isReal=(p)=>!!(p&&(p.content&&p.content.tile||p.primitive&&p.primitive.tilesLoaded!==undefined||p.tileset));const rc0=sc.canvas.getBoundingClientRect();for(let x=200;x<${dim.w || 1280}-200;x+=20){const top=document.elementFromPoint(x+rc0.left,${y}+rc0.top);if(top!==sc.canvas){covered++;continue}const p=sc.pick(new C.Cartesian2(x,${y}));if(isReal(p)&&p.getProperty&&!(p.tileset&&p.tileset._lcCityLod0)){let cid=null;try{cid=p.getProperty('canonicalId')}catch(e){}if(typeof cid==='string'&&/^bldg_/.test(cid))out.push([x,${y}]);}}return {out,covered}})()`); if (rowPts && Array.isArray(rowPts.out)) { realPts.push(...rowPts.out); row.coveredByUi = (row.coveredByUi || 0) + rowPts.covered; } else row.scanError = (rowPts && rowPts.__err) || 'row-scan-failed'; }
      row.scanMs = Date.now() - t0; }
    const g = await ev(`(()=>{const v=window.__lcViewer,C=Cesium,sc=v.scene,rc=sc.canvas.getBoundingClientRect();const real=[];
      const cos=Math.cos(${PROJ.clat}*Math.PI/180),lon=${PROJ.clon}+(${s.X})/(cos*${PROJ.mpd}),lat=${PROJ.clat}-(${s.Z})/${PROJ.mpd};const pw=C.SceneTransforms.worldToWindowCoordinates(sc,C.Cartesian3.fromDegrees(lon,lat,${s.h ? s.h / 2 : 0.5}));
      let pj=null;if(pw){const pk=sc.pick(pw);pj={x:pw.x,y:pw.y,inView:pw.x>0&&pw.y>0&&pw.x<sc.canvas.clientWidth&&pw.y<sc.canvas.clientHeight,pickLayer:pk&&pk.id&&pk.id.layer||null,pickId:pk&&pk.id&&pk.id.id||null}}
      const prims=sc.primitives;let supPrims=0;for(let i=0;i<prims.length;i++){const q=prims.get(i);if(q&&(q.layer==='supplement'||q._lcSupplement))supPrims++}
      return {rect:[rc.left,rc.top],real,pj,supPrims}})()`);
    if (g && Array.isArray(g.real)) g.real = realPts;
    if (g && g.__err) row.scanError = (row.scanError ? row.scanError + '; ' : '') + g.__err;
    row.realPickable = g.real && g.real.length; row.supPrimitives = g.supPrims; row.supProjected = !!g.pj; row.supInView = !!(g.pj && g.pj.inView); row.supPickedAsSupplement = !!(g.pj && g.pj.pickLayer === 'supplement');
    row.simultaneous = !!(row.main && row.main.visibleTiles > 0 && row.realPickable > 0 && row.supInView && row.supPickedAsSupplement);
    // 実建物クリック(最大3)
    row.realClicks = []; const rp = (g.real || []).filter((_, k) => k % Math.max(1, Math.floor(g.real.length / 3)) === 0).slice(0, 3);
    for (const [x, y] of rp) { await ev(reset); await click(x, y, g.rect); const c = await ev(`(()=>{const id=window.__mission37g.selectedCanonicalId,el=document.getElementById('lc-cid');return {id:id||null,panelMatch:!!(id&&el&&el.textContent.indexOf(id)>=0),sup:!!window.__mission37g.supplementClick}})()`); const d = await ev(`(()=>{const e=document.elementFromPoint(${x + g.rect[0]},${y + g.rect[1]});const m=window.__mission37g;return {top:e?(e.tagName+'#'+(e.id||'')+'.'+String(e.className).slice(0,30)):null,cid:(document.getElementById('lc-cid')||{}).textContent,lp:m.lastPicked?Object.keys(m.lastPicked).join(','):null,wgBusy:m.wg&&m.wg.state}})()`); const pk = R._pk; row.realClicks.push({ pk, withId: !!c.id, panelMatch: c.panelMatch, supplementMisfire: c.sup, diag: d }); }
    // 補完クリック: 投影点の遮蔽(既存建物が前面)か、点選びの問題かを判定。足跡の複数点×高さ×カメラ変種でUI非被覆かつ補完が最前面になる点を探索(座標は出力しない)。既存建物の削除/移動なし
    const PROBE = (sid) => `(()=>{const v=window.__lcViewer,C=Cesium,sc=v.scene,rc=sc.canvas.getBoundingClientRect();const s=${JSON.stringify({ X: s.X, Z: s.Z, h: s.h || 6 })};const cos=Math.cos(${PROJ.clat}*Math.PI/180);const ll=(dx,dz)=>[${PROJ.clon}+(s.X+dx)/(cos*${PROJ.mpd}),${PROJ.clat}-(s.Z+dz)/${PROJ.mpd}];const tally={self:0,otherSup:0,real:0,none:0,ui:0,off:0};let hit=null;const offs=[[0,0],[2,0],[-2,0],[0,2],[0,-2],[4,4],[-4,-4],[4,-4],[-4,4]];const hs=[s.h,s.h*0.75,s.h/2,0.5];for(const hh of hs)for(const o of offs){const q=ll(o[0],o[1]);const pw=C.SceneTransforms.worldToWindowCoordinates(sc,C.Cartesian3.fromDegrees(q[0],q[1],hh));if(!pw||!(pw.x>0&&pw.y>0&&pw.x<sc.canvas.clientWidth&&pw.y<sc.canvas.clientHeight)){tally.off++;continue}const top=document.elementFromPoint(pw.x+rc.left,pw.y+rc.top);if(top!==sc.canvas){tally.ui++;continue}const pk=sc.pick(pw);const lay=pk&&pk.id&&pk.id.layer;if(lay==='supplement'){if(pk.id.id===${JSON.stringify(sid)})tally.self++;else tally.otherSup++;if(!hit||(pk.id.id===${JSON.stringify(sid)}&&!hit.self))hit={x:pw.x,y:pw.y,pid:pk.id.id,self:pk.id.id===${JSON.stringify(sid)}}}else if(pk&&(pk.tileset||pk.content||pk.primitive))tally.real++;else tally.none++}return {tally,hit,rect:[rc.left,rc.top]}})()`;
    const VARIANTS = [{ n: 'default', pitch: null }, { n: 'top', pitch: -89, range: 220, heading: 0 }, { n: 'low-e', pitch: -40, range: 200, heading: 90 }, { n: 'low-w', pitch: -40, range: 200, heading: 270 }, { n: 'low-s', pitch: -40, range: 200, heading: 180 }];
    row.supProbe = []; let hitInfo = null;
    for (const V of VARIANTS) {
      if (V.pitch !== null) { await ev(`(()=>{const v=window.__lcViewer,C=Cesium;v.camera.lookAtTransform(C.Matrix4.IDENTITY);v.camera.lookAt(C.Cartesian3.fromDegrees(${lon},${lat},0),new C.HeadingPitchRange(C.Math.toRadians(${V.heading}),C.Math.toRadians(${V.pitch}),${V.range}));v.scene.requestRender()})()`); await sleep(5000); }
      const pr = await ev(PROBE(s.id)); if (!pr || pr.__err) { row.supProbe.push({ variant: V.n, err: pr && pr.__err }); continue; }
      row.supProbe.push({ variant: V.n, ...pr.tally, found: !!pr.hit }); if (pr.hit) { hitInfo = { ...pr.hit, rect: pr.rect, variant: V.n }; row.supPickSelf = pr.hit.self; break; }
    }
    if (hitInfo) { let c = null; for (let k = 0; k < 2; k++) { await ev(reset); await click(hitInfo.x, hitInfo.y, hitInfo.rect); c = await ev(`(()=>{const sc=window.__mission37g.supplementClick;return {clickId:sc&&sc.id||null}})()`); if (c && c.clickId) break; } c = await ev(`(()=>{const sc=window.__mission37g.supplementClick,el=document.getElementById('lc-cid');return {clickId:sc&&sc.id||null,panelId:el?el.textContent:null,real:window.__mission37g.selectedCanonicalId||null,ward:(document.getElementById('lb-ward')||{}).textContent||null}})()`);
      row.supClick = { clicked: true, variant: hitInfo.variant, idMatch: !!c.clickId && c.panelId === c.clickId, targetExact: c.clickId === s.id, realMisfire: !!c.real, panelLabel: c.ward };
    } else { row.supClick = { clicked: false, idMatch: false, reason: 'no-unoccluded-pick-point-in-any-variant' }; }
    console.error('[site]', row.site, JSON.stringify({ scanMs: row.scanMs, real: row.realPickable, sim: row.simultaneous, scanError: row.scanError || null })); R.sites.push(row);
  }
  // 補完OFF/再ON後の実建物クリック・基本回帰は supplement=0 で別実行(本ハーネス外)。
  R.summary = { sites: R.sites.length, simultaneous: R.sites.filter((r) => r.simultaneous).length, realClickOk: R.sites.reduce((n, r) => n + r.realClicks.filter((c) => c.withId && c.panelMatch).length, 0), realClickTotal: R.sites.reduce((n, r) => n + r.realClicks.length, 0), supClickOk: R.sites.filter((r) => r.supClick && r.supClick.idMatch).length, supClickTotal: R.sites.filter((r) => r.supClick).length, supClickTargetExact: R.sites.filter((r) => r.supClick && r.supClick.targetExact).length, supClickAttempted: R.sites.filter((r) => r.supClick && r.supClick.clicked).length };
  R.heapMB = await ev('(()=>{const m=performance.memory;return m?Math.round(m.usedJSHeapSize/1048576):null})()');
  R.network = { bad404: log.filter((e) => /404/.test(e.cls)).length, overlayServed: log.filter((e) => e.cls === 'overlay').length, overlay404: log.filter((e) => e.cls === 'overlay-404').length };
  R.stateErrors = await ev('window.__mission37g.errors.slice(0,6)');
} catch (e) { R.fatal = String(e.message).slice(0, 200); } finally { await b.close(); srv.close(); }
fs.writeFileSync(out, JSON.stringify(R, null, 1), { flag: 'wx' }); console.log(JSON.stringify({ contract: R.contract, summary: R.summary, jsErrors: R.jsErrors, fatal: R.fatal || null, sup: R.sup && R.sup.state, wg: R.wg }, null, 1));
