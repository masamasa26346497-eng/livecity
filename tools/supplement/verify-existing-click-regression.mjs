#!/usr/bin/env node
// 既存PLATEAU建物の本体クリックが、補完レイヤー ON / OFF / 再ON のいずれでも退行していないかを実Chrome(CDP実マウス)で実測する（loopbackのみ）。
//   node tools/supplement/verify-existing-click-regression.mjs --pr74-root . --overlay-dir <overlay> --out <新規json> [--per-phase 5] [--eval-bbox lon0,lat0,lon1,lat1]
// 判定: 各フェーズで canvas 格子を pick し、既存建物(canonicalId=bldg_*)に当たる点のうち「最前面要素が canvas」の点だけを採用 → 実マウスクリック →
//   本体の stats.selectedCanonicalId が狙いIDと一致し、パネル(#lc-cid)に同IDが出て、補完クリック状態(supplementClick)が立たないこと。
// 未到達(画面外/UIが覆う/pick不能)は skipped に分類し成功扱いにしない。出力は集計のみ(ID・座標・パネル全文は出さない)。
import fs from 'node:fs';
import path from 'node:path';
import { createOverlayServer } from './local-overlay-server.mjs';
import { launchBrowser } from '../lib/cdp-browser.js';
const a = process.argv.slice(2); const opt = (k) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : undefined; };
const pr74 = opt('pr74-root'), ovDir = opt('overlay-dir'), outFile = opt('out');
const STEP = Number(opt('step') || 36);
const PER = Number(opt('per-phase') || 5);
const BBOX = opt('eval-bbox') ? opt('eval-bbox').split(',').map(Number) : [135.4928, 34.6047, 135.4972, 34.6083];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (!pr74 || !ovDir || !outFile) { console.error('usage: --pr74-root --overlay-dir --out <new.json> [--per-phase N]'); process.exit(2); }
if (fs.existsSync(outFile)) { console.error('refusing to overwrite ' + outFile); process.exit(2); }
const R = { measured: false, ok: false, dataKind: 'real-after-citygml-recheck+existing-plateau-tiles', phases: {}, jsErrors: 0, note: 'aggregates only; software GL; 実マウス(CDP)。分母=狙った既存建物クリック数。skippedは成功に数えない' };
let b, srv;
const T0 = Date.now(); const lg = (m) => console.error(`[${Math.round((Date.now() - T0) / 1000)}s] ${m}`);
// 全体の時間予算: 超過したら途中経過(R)を fatal=budget として書き出して終了（無出力でタイムアウトさせない）
const BUDGET = Number(opt('budget-ms') || 540000);
const bt = setTimeout(() => { R.fatal = 'budget-exceeded at ' + (R.lastStage || '?'); try { fs.writeFileSync(outFile, JSON.stringify(R, null, 1), { flag: 'wx' }); } catch { /* noop */ } console.log(JSON.stringify(R, null, 1)); process.exit(1); }, BUDGET); bt.unref?.();
try {
  srv = createOverlayServer({ pr74Public: path.join(pr74, 'public'), overlayDir: ovDir, evalBbox: BBOX });
  const port = await srv.listen(0); R.lastStage = 'server'; lg('server up');
  b = await launchBrowser({ width: 1280, height: 800 }); R.browser = b.version;
  const page = b.page, ev = (js) => page.evaluate(js);
  page.on('Runtime.exceptionThrown', () => { R.jsErrors++; });
  // ネットワーク種別集計（Issue #77: 既存建物3Dタイルと補完overlayを分けて数える。URL本体は残さず、パス種別・ステータス・件数のみ）
  const net = R.network = {}, nurls = new Map();
  const nkind = (u) => { const p = u.pathname; if (u.hostname !== '127.0.0.1') return 'external:' + u.hostname; if (p.startsWith('/__lc_data/')) return 'supplement-overlay'; if (p.startsWith('/__lc_')) return 'supplement-code'; if (/\/map-data\/osaka-city\/buildings\//.test(p)) return 'existing-buildings'; if (/ext-3dtiles|tileset\.json|\.b3dm$|\.glb$/.test(p)) return 'existing-3dtiles-other'; if (/mission37c-layers/.test(p)) return 'road-river-layers'; return 'other-static'; };
  const nbump = (u, st) => { const o = (net[nkind(u)] ||= { total: 0, ok: 0, byStatus: {}, errorPaths: {} }); o.total++; if (st >= 400 || st === 0) { o.byStatus[st] = (o.byStatus[st] || 0) + 1; const k = st + ' ' + u.pathname.replace(/\d+/g, '#').slice(0, 80); if (Object.keys(o.errorPaths).length < 12 || o.errorPaths[k]) o.errorPaths[k] = (o.errorPaths[k] || 0) + 1; } else o.ok++; };
  await page.send('Network.enable');
  page.on('Network.requestWillBeSent', (p) => nurls.set(p.requestId, p.request.url));
  page.on('Network.responseReceived', (p) => { try { nbump(new URL(p.response.url), p.response.status); } catch { /* noop */ } });
  page.on('Network.loadingFailed', (p) => { try { nbump(new URL(nurls.get(p.requestId)), 0); } catch { /* noop */ } });
  await page.send('Page.navigate', { url: `http://127.0.0.1:${port}/` });
  for (let i = 0; i < 150; i++) { await sleep(1000); if (await ev('!!window.__lcSupplement').catch(() => false)) break; if (i === 149) throw new Error('overlay client did not start'); }
  for (let i = 0; i < 120; i++) { if ((await ev('window.__lcDiag && window.__lcDiag.clientStage')) === 'auto-enabled' && (await ev('window.__lcSupplement.layer.state')) === 'ready') break; await sleep(500); }
  lg('overlay ready'); R.lastStage = 'overlay-ready';
  R.autoEnabled = (await ev('window.__lcDiag.clientStage')) === 'auto-enabled';
  R.manifestTiles = await ev('window.__lcSupplement.layer.stats.loadedTiles');
  // 既存建物は起動時には非表示（本体仕様）。建物区セレクタで住吉区(27120)を選び、既存PLATEAU 3D Tiles を本体自身の経路で読み込む。
  for (let i = 0; i < 60; i++) { const has = await ev('!!document.querySelector("#sel-bldg-ward option[value=\\"27120\\"]")'); if (has) break; await sleep(1000); }
  await ev('(() => { const s = document.getElementById("sel-bldg-ward"); s.value = "27120"; s.dispatchEvent(new Event("change")); })()');
  for (let i = 0; i < 90; i++) { if ((await ev('window.__mission37g.buildingState')) === 'ready') break; await sleep(1000); }
  R.buildingState = await ev('window.__mission37g.buildingState'); lg('buildingState=' + R.buildingState);
  // 評価bbox中心の真上へ（既存建物タイルが読み込まれる位置）。フェーズ毎に同じ視点・同じ格子を使う。
  const [lon0, lat0, lon1, lat1] = BBOX;
  const settle = async () => { const f = await ev('window.__lcViewer.scene.frameState.frameNumber'); for (let i = 0; i < 60; i++) { if ((await ev('window.__lcViewer.scene.frameState.frameNumber')) >= f + 10) break; await sleep(400); } await sleep(1500); };
  await ev(`(() => { const C = Cesium, v = window.__lcViewer; v.camera.setView({ destination: C.Cartesian3.fromDegrees(${(lon0 + lon1) / 2}, ${(lat0 + lat1) / 2}, 450), orientation: { heading: 0, pitch: C.Math.toRadians(-90), roll: 0 } }); try { window.__lcSupplement.syncView(); } catch (e) {} })()`);
  // 既存建物タイル(3D Tiles)の読込完了を待つ（pickできる既存建物が出るまで）
  for (let i = 0; i < 60; i++) { await sleep(1000); const n = await ev(`(() => { const v = window.__lcViewer, C = Cesium; let n = 0; const rc = v.scene.canvas.getBoundingClientRect(); for (let y = 100; y < rc.height - 100; y += 60) for (let x = 340; x < rc.width - 340; x += 60) { const p = v.scene.pick(new C.Cartesian2(x, y)); if (p && typeof p.getProperty === 'function' && /^bldg_/.test(String(p.getProperty('canonicalId')))) n++; } return n; })()`); lg('existing pickable=' + n); if (n >= 3) { R.existingPickableAtStart = n; break; } }
  async function phase(name) {
    R.lastStage = 'phase:' + name; lg('phase ' + name + ' start');
    await settle(); lg('settled');
    const P = { want: PER, clicked: 0, idMatch: 0, panelIdMatch: 0, noSupplementState: 0, skipped: { occluded: 0, noExisting: 0, other: 0 }, firstFailure: null };
    // pick 走査: UIの無い中央帯のみを粗い格子で走査し、既存建物を拾える点を離れた順に PER 個集める
    const pts = await ev(`(() => { const v = window.__lcViewer, C = Cesium, cv = v.scene.canvas, rc = cv.getBoundingClientRect(), out = [], seen = new Set(); let occ = 0;
      for (let y = 60; y < rc.height - 60; y += ${STEP}) for (let x = 60; x < rc.width - 60; x += ${STEP}) { const el = document.elementFromPoint(rc.left + x, rc.top + y); if (el !== cv) { occ++; continue; }
        const p = v.scene.pick(new C.Cartesian2(x, y)); if (!p || typeof p.getProperty !== 'function') continue; const id = String(p.getProperty('canonicalId')); if (!/^bldg_/.test(id) || seen.has(id)) continue; seen.add(id); out.push({ x: rc.left + x, y: rc.top + y, id }); }
      return { out, occ }; })()`);
    lg('scan done found=' + pts.out.length); P.occludedGridPoints = pts.occ;
    const step = Math.max(1, Math.floor(pts.out.length / PER)); const sel = []; for (let i = 0; i < pts.out.length && sel.length < PER; i += step) sel.push(pts.out[i]);
    P.candidatesFound = pts.out.length;
    if (sel.length === 0) P.skipped.noExisting = PER;
    for (const t of sel) {
      try {
        await ev('window.__mission37g.selectedCanonicalId = null; window.__mission37g.supplementClick = null; document.getElementById("lc-cid").textContent = ""');
        for (const ty of ['mouseMoved', 'mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type: ty, x: t.x, y: t.y, button: ty === 'mouseMoved' ? 'none' : 'left', clickCount: ty === 'mouseMoved' ? 0 : 1 });
        P.clicked++;
        let got = null; for (let i = 0; i < 20; i++) { await sleep(300); got = await ev('JSON.stringify({ sel: window.__mission37g.selectedCanonicalId, cid: document.getElementById("lc-cid").textContent, sup: !!window.__mission37g.supplementClick })').then(JSON.parse); if (got.sel) break; }
        if (got.sel === t.id) P.idMatch++; else if (!P.firstFailure) P.firstFailure = 'selected-id-mismatch-or-none';
        if (got.cid === t.id) P.panelIdMatch++;
        if (!got.sup) P.noSupplementState++;
      } catch (e) { P.skipped.other++; if (!P.firstFailure) P.firstFailure = String(e.message).slice(0, 60); }
    }
    P.skipped.noExisting = Math.max(P.skipped.noExisting, PER - sel.length);
    // 建物以外(空/遠方)のクリックで例外が出ないこと: canvas 左上付近の空き点を実クリック
    const errs0 = R.jsErrors;
    for (const ty of ['mouseMoved', 'mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type: ty, x: 700, y: 60, button: ty === 'mouseMoved' ? 'none' : 'left', clickCount: ty === 'mouseMoved' ? 0 : 1 });
    await sleep(800); P.missClickNewJsErrors = R.jsErrors - errs0;
    P.ok = P.clicked === PER && P.idMatch === PER && P.panelIdMatch === PER && P.noSupplementState === PER && P.missClickNewJsErrors === 0;
    R.phases[name] = P;
  }
  const tog = () => ev('document.getElementById("lc-sup-t").click()');
  R.supStateOn = await ev('window.__lcSupplement.layer.state');
  await phase('supplementOn');
  await tog(); await sleep(1500); R.supStateOff = await ev('window.__lcSupplement.layer.state');
  await phase('supplementOff');
  await tog(); for (let i = 0; i < 40; i++) { await sleep(500); if ((await ev('window.__lcSupplement.layer.state')) === 'ready') break; }
  R.supStateReOn = await ev('window.__lcSupplement.layer.state');
  await phase('supplementReOn');
  R.measured = true;
  R.ok = R.autoEnabled === true && R.supStateOff === 'off' && R.supStateReOn === 'ready' && Object.values(R.phases).every((p) => p.ok) && R.jsErrors === 0;
} catch (e) { R.fatal = String(e.message || e).slice(0, 300); }
finally { try { await b?.close?.(); } catch { /* noop */ } try { await srv?.close(); } catch { /* noop */ } }
fs.writeFileSync(outFile, JSON.stringify(R, null, 1), { flag: 'wx' });
console.log(JSON.stringify(R, null, 1));
process.exit(R.ok ? 0 : 1);
