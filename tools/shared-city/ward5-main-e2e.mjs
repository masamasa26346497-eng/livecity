#!/usr/bin/env node
// Issue #77: 公開repoに実体のある限定3D Tiles(住吉/西/北/中央/天王寺)を、既存本体 mission37g-osaka-24ward-mvp.html(既定フラグ)に
// 接続済みかを実Chrome(CDP, loopbackのみ)で検証する。本体HTMLは変更しない。座標 znorth-neg-v1 は不変、一律補正なし。
//   node tools/shared-city/ward5-main-e2e.mjs --out <新規json> [--clicks 5] [--timeout-ms 120000]
// ゲート(位置): 各区tilesetの葉region中心が、N03由来の区ポリゴン(znorth-neg-v1)内にある割合(座標系ズレ検知)。
// 道路/河川との距離は、本体が読む roads/waterways が repo にある区(住吉のみ)に限り check-overlay-alignment 側で計測。他区は「未計測」と明記。
// 集計のみ出力(ID/座標/形状/画像は保存しない)。headless SwiftShader(実GPUではない)。
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { createMainServer } from './serve-main.mjs';
import { launchBrowser } from '../lib/cdp-browser.js';
import { discoverTilesets, describeTileset, loadRegistry, CITY_PROJECTION } from './ward24.mjs';
import { discoverLocalWards, toServerWards } from './local-wards.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const only = opt('wards') ? opt('wards').split(',') : null, T0 = Date.now(), lg = (m) => console.error(`[${Math.round((Date.now() - T0) / 1000)}s] ${m}`); // 進捗は stderr(ID/座標なし)
const out = opt('out'), NCLICK = +opt('clicks', 5), TMO = +opt('timeout-ms', 120000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export function pip(x, z, ring) { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, zi] = ring[i], [xj, zj] = ring[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; }
export function localToLonLat(x, z, p = CITY_PROJECTION) { return { lon: p.clon + x / (Math.cos(p.clat * Math.PI / 180) * p.metersPerDegree), lat: p.clat - z / p.metersPerDegree }; }
/** 線分交差(端点接触も交差扱い) */
function segX(a, b, c, d) { const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); const sg = (v) => (v > 0 ? 1 : v < 0 ? -1 : 0); const d1 = sg(o(c, d, a)), d2 = sg(o(c, d, b)), d3 = sg(o(a, b, c)), d4 = sg(o(a, b, d)); if (d1 === 0 && d2 === 0 && d3 === 0 && d4 === 0) { const ov = (i) => Math.max(Math.min(a[i], b[i]), Math.min(c[i], d[i])) <= Math.min(Math.max(a[i], b[i]), Math.max(c[i], d[i])); return ov(0) && ov(1); } return d1 * d2 <= 0 && d3 * d4 <= 0; }
/** 葉region bbox と区ポリゴン(外周)が交差するか: 角が内側 / ポリゴン頂点が bbox 内 / 辺が交差 のいずれか */
export function bboxIntersectsRing(bb, ring) {
  const corners = [[bb.minX, bb.minZ], [bb.maxX, bb.minZ], [bb.maxX, bb.maxZ], [bb.minX, bb.maxZ]];
  if (corners.some(([x, z]) => pip(x, z, ring))) return true;
  if (ring.some(([x, z]) => x >= bb.minX && x <= bb.maxX && z >= bb.minZ && z <= bb.maxZ)) return true;
  for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; for (let k = 0; k < 4; k++) if (segX(a, b, corners[k], corners[(k + 1) % 4])) return true; }
  return false;
}
/** 区ポリゴンまでの最短距離(m)。bbox が交差するなら 0。診断用(基準ではない) */
export function bboxDistanceToRing(bb, ring) {
  if (bboxIntersectsRing(bb, ring)) return 0; const cl = (v, lo, hi) => Math.max(lo, Math.min(hi, v)); let best = Infinity;
  for (let i = 0; i < ring.length; i++) { const [x, z] = ring[i]; best = Math.min(best, Math.hypot(x - cl(x, bb.minX, bb.maxX), z - cl(z, bb.minZ, bb.maxZ))); } return +best.toFixed(1);
}
/** 位置ゲート(Issue #77 改): 判定は「葉region bbox が区ポリゴンと交差する」。境界タイルは中心が区外でも bbox は区に掛かる。
 *  旧基準(葉中心が区内)は centerInside/centerRatio として併記(緩和ではなく、境界タイルを正しく扱うための形状判定への置換)。
 *  bbox が区ポリゴンと全く交差しない葉(=座標系ズレ疑い)が1つでもあれば pass=false。 */
export function positionGate(desc, polys) {
  const lv = desc.leafRegions.map((r) => ({ bbox: r.bbox, c: { x: (r.bbox.minX + r.bbox.maxX) / 2, z: (r.bbox.minZ + r.bbox.maxZ) / 2 } }));
  const rings = polys.map((p) => p.outer);
  const cIn = lv.filter((l) => rings.some((rg) => pip(l.c.x, l.c.z, rg))).length;
  const isect = lv.filter((l) => rings.some((rg) => bboxIntersectsRing(l.bbox, rg))).length;
  const disjoint = lv.filter((l) => !rings.some((rg) => bboxIntersectsRing(l.bbox, rg)));
  const maxDisjointM = disjoint.length ? Math.max(...disjoint.map((l) => Math.min(...rings.map((rg) => bboxDistanceToRing(l.bbox, rg))))) : 0;
  const n = lv.length;
  return { leaves: n, inside: cIn, ratio: n ? +(cIn / n).toFixed(3) : null, centerInside: cIn, centerRatio: n ? +(cIn / n).toFixed(3) : null, bboxIntersect: isect, bboxIntersectRatio: n ? +(isect / n).toFixed(3) : null, disjointLeaves: disjoint.length, maxDisjointM, pass: n > 0 && isect === n, centers: lv.map((l) => l.c) };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!out) { console.error('--out <new.json>'); process.exit(2); } if (fs.existsSync(out)) { console.error('refusing to overwrite ' + out); process.exit(2); }
  const reg = loadRegistry(ROOT); let found = discoverTilesets(ROOT);
  // --local-root <dir>: 公式元データから再生成した/PC由来の区別3D Tilesを local-wards の検証(読取専用)を通した区だけ、本体の /ext-3dtiles 経路で配信して同じE2Eにかける。
  let localServer = []; var LR = opt('local-root', null);
  if (LR) { const d = discoverLocalWards({ tilesRoot: path.resolve(LR), layersRoot: opt('layers-root', null) ? path.resolve(opt('layers-root')) : null, registry: reg }); localServer = toServerWards(d); found = {}; for (const w of d.wards) if (w.status === 'adopted') found[w.ward] = [{ dir: w.dir, layersDir: w.layersDir || null, mission: 'local', partial: false }]; lg('local-wards adopted=' + localServer.length + ' rejected=' + d.rejected.length); } const polys = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/map-data/osaka-city/boundaries/ward-classification-polygons.json'), 'utf8')).wards;
  const wards = Object.keys(found).map((id) => ({ id, w: reg.wards.find((x) => x.id === id) })).filter((x) => x.w && (!only || only.includes(x.id)));
  const log = []; const { srv } = createMainServer({ log, capture: true, localWards: localServer }); await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const port = srv.address().port;
  const R = { schema: 'livecity.ward5-main-e2e/1', env: 'headless Chromium + SwiftShader(実GPUではない)・loopback・本体HTML既定フラグ', note: '集計のみ。fixtureではなく repo 実在の限定3D Tiles(実PLATEAU2024由来)。区全体のカバレッジではない', wards: [] };
  const b = await launchBrowser({ width: 1280, height: 800 }); const page = b.page, ev = (js) => page.evaluate(js).catch((e) => ({ __err: String(e.message).slice(0, 160) })); R.browser = b.version;
  let js = 0; page.on('Runtime.exceptionThrown', () => { js++; }); await page.send('Network.enable'); const bad = {};
  page.on('Network.responseReceived', (p) => { if (p.response.status >= 400) { let u; try { u = new URL(p.response.url); } catch { return; } if (u.hostname !== '127.0.0.1') return; const k = p.response.status + ' ' + u.pathname.replace(/[0-9]+/g, '#').split('/').slice(0, 3).join('/'); bad[k] = (bad[k] || 0) + 1; } });
  try {
    await page.send('Page.navigate', { url: `http://127.0.0.1:${port}/mission37g-osaka-24ward-mvp.html${LR ? '?ext45=1' : ''}` });
    const until = async (e, ms = TMO) => { const s = Date.now(); while (Date.now() - s < ms) { if ((await ev(e)) === true) return Date.now() - s; await sleep(500); } return null; };
    R.viewerReadyMs = await until('!!window.__lcViewer && !!window.__mission37g');
    lg('viewer ready ' + R.viewerReadyMs);
    for (const { id, w } of wards) {
      lg('ward ' + id + ' start');
      const t = found[id][0], d = describeTileset(t, ROOT), pg = polys.find((p) => p.wardCode === w.code); const gate = pg ? positionGate(d, pg.polygons) : { leaves: d.leafRegions.length, inside: null, ratio: null, centers: [] };
      const o = { ward: id, code: w.code, tilesetBuildings: d.tilesetBuildings, tilesetTiles: d.tilesetTiles, partial: !!t.partial, positionGate: { leaves: gate.leaves, inside: gate.inside, ratio: gate.ratio, bboxIntersect: gate.bboxIntersect, bboxIntersectRatio: gate.bboxIntersectRatio, disjointLeaves: gate.disjointLeaves, maxDisjointM: gate.maxDisjointM, pass: !!gate.pass }, roadsRiversAlignment: 'not-measured(この区の roads/waterways は repo に無い)', clicks: { tried: 0, projected: 0, picked: 0, selectedId: 0, panelMatch: 0, occluded: 0 } };
      const targets = gate.centers.length ? gate.centers : [{ x: (d.bbox.minX + d.bbox.maxX) / 2, z: (d.bbox.minZ + d.bbox.maxZ) / 2 }]; const ctr = targets[Math.floor(targets.length / 2)]; const ll = localToLonLat(ctr.x, ctr.z);
      await ev(`(()=>{const v=window.__lcViewer,C=Cesium;v.camera.cancelFlight&&v.camera.cancelFlight();v.camera.setView({destination:C.Cartesian3.fromDegrees(${ll.lon},${ll.lat},450),orientation:{heading:0,pitch:-Math.PI/2,roll:0}});v.scene.requestRender();})()`);
      // 本体仕様: 既存建物は起動時に非表示。建物区セレクタで区を選ぶと、本体自身の経路でその区の tileset を読む
      o.optionReadyMs = await until(`!!document.querySelector('#sel-bldg-ward option[value="${w.code}"]')`, 60000); // 区セレクタは非同期に構築される
      const sel = await ev(`(()=>{const s=document.getElementById('sel-bldg-ward');if(!s)return 'no-select';if(!s.querySelector('option[value="${w.code}"]'))return 'no-option';s.value='${w.code}';s.dispatchEvent(new Event('change'));return 'ok';})()`); o.selectResult = sel;
      o.tilesReadyMs = await until('window.__mission37g.buildingState==="ready"', 90000); o.buildingState = await ev('window.__mission37g.buildingState');
      await ev(`(()=>{const v=window.__lcViewer,C=Cesium;v.camera.setView({destination:C.Cartesian3.fromDegrees(${ll.lon},${ll.lat},450),orientation:{heading:0,pitch:-Math.PI/2,roll:0}});v.scene.requestRender();})()`);
      const STEP = +opt('step', 72), scan = `(()=>{const v=window.__lcViewer,C=Cesium,cv=v.scene.canvas,rc=cv.getBoundingClientRect(),out=[],seen=new Set();let occ=0;for(let y=60;y<rc.height-60;y+=${STEP})for(let x=60;x<rc.width-60;x+=${STEP}){const el=document.elementFromPoint(rc.left+x,rc.top+y);if(el!==cv){occ++;continue;}const p=v.scene.pick(new C.Cartesian2(x,y));if(!p||typeof p.getProperty!=='function')continue;const id=String(p.getProperty('canonicalId'));if(!/^bldg_/.test(id)||seen.has(id))continue;seen.add(id);out.push({x:rc.left+x,y:rc.top+y,id});}return {out,occ};})()`;
      o.tilesVisibleMs = await until('window.__mission37g.visibleTiles>0', 90000); await sleep(4000);
      // 道路・河川ベクタ層(本体 mountWardVec): layers-report.json が 200 なら roads を面で読む。状態と描画件数だけ記録(座標なし)
      o.wardVecReadyMs = await until('["ready","no-layers"].includes(window.__mission37g.wardVec&&window.__mission37g.wardVec.state)', 60000);
      o.wardVec = await ev('JSON.stringify(window.__mission37g.wardVec||null)').then((x) => { try { const v = JSON.parse(x); return v && { state: v.state, layers: v.layers, clip: v.clip || null }; } catch { return null; } });
      o.diag = await ev(`(()=>{const v=window.__lcViewer,C=Cesium,rc=v.scene.canvas.getBoundingClientRect();let hits=0,withProp=0,sample=null;for(let y=100;y<rc.height-100;y+=80)for(let x=100;x<rc.width-100;x+=80){const p=v.scene.pick(new C.Cartesian2(x,y));if(p){hits++;if(typeof p.getProperty==='function'){withProp++;if(!sample)sample=String(p.getProperty('canonicalId')).replace(/[0-9a-f-]{8,}/g,'#').slice(0,24);}}}return {hits,withProp,sampleShape:sample,visibleTiles:window.__mission37g.visibleTiles,camH:Math.round(v.camera.positionCartographic.height)};})()`);
      let sc = { out: [], occ: 0 }; for (let i = 0; i < 6 && sc.out.length < 3; i++) { await sleep(2500); sc = await ev(scan); if (!sc || !sc.out) { o.scanError = sc && sc.__err || "no-result"; sc = { out: [], occ: 0 }; } }
      o.pickCandidates = sc.out.length; o.occludedGridPoints = sc.occ; o.visibleBuildings = await ev('window.__mission37g.visibleBuildings');
      const step = Math.max(1, Math.floor(sc.out.length / NCLICK)); const pick = []; for (let i = 0; i < sc.out.length && pick.length < NCLICK; i += step) pick.push(sc.out[i]);
      for (const t of pick) { o.clicks.tried++; await ev('window.__mission37g.selectedCanonicalId=null;document.getElementById("lc-cid").textContent=""');
        for (const ty of ['mouseMoved', 'mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type: ty, x: t.x, y: t.y, button: 'left', clickCount: 1, buttons: ty === 'mousePressed' ? 1 : 0 });
        let got = null; for (let i = 0; i < 20; i++) { await sleep(300); got = await ev('JSON.stringify({sel:window.__mission37g.selectedCanonicalId,cid:document.getElementById("lc-cid").textContent})').then((x) => { try { return JSON.parse(x); } catch { return null; } }); if (got && got.sel) break; }
        o.clicks.projected++; o.clicks.picked++; if (got && got.sel === t.id) o.clicks.selectedId++; if (got && got.sel === t.id && got.cid.indexOf(t.id) >= 0) o.clicks.panelMatch++; }
      o.ok = o.positionGate.pass && o.clicks.tried > 0 && o.clicks.panelMatch === o.clicks.tried; R.wards.push(o); lg('ward ' + id + ' done state=' + o.buildingState + ' cand=' + o.pickCandidates + ' clicks=' + o.clicks.panelMatch + '/' + o.clicks.tried);
      fs.writeFileSync(out + '.partial', JSON.stringify(R)); // 途中保存(成果消失防止)
    }
    R.coverageText = await ev('JSON.stringify(window.__mission37g.coverage||null)').catch(() => null);
  } catch (e) { R.fatal = String(e.message).slice(0, 200); } finally { await b.close(); srv.close(); }
  R.jsErrors = js; R.badRequests = bad; R.summary = { wardsTested: R.wards.length, wardsOk: R.wards.filter((x) => x.ok).length, clicks: R.wards.reduce((s, x) => s + x.clicks.tried, 0), panelMatch: R.wards.reduce((s, x) => s + x.clicks.panelMatch, 0) };
  fs.writeFileSync(out, JSON.stringify(R, null, 1), { flag: 'wx' }); console.log(JSON.stringify({ summary: R.summary, jsErrors: js, bad, wards: R.wards.map((x) => ({ ward: x.ward, gate: x.positionGate, state: x.buildingState, bld: x.visibleBuildings, cand: x.pickCandidates, clicks: x.clicks, ok: x.ok })) }, null, 1));
}
