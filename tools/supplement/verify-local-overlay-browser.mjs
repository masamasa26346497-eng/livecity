#!/usr/bin/env node
// 非公開ローカル重ね表示を、実 Chrome(CDP) + 実 Cesium(CDN) で検証する（GitHub Actions / PC不要。デプロイなし・loopbackのみ）。
//   node tools/supplement/verify-local-overlay-browser.mjs --pr74-root <PR74 checkout> --overlay-dir <overlay dir> --out <新規json> [--synthetic]
// - 入力 overlay は run-sumiyoshi-local-map.mjs --no-serve が書いた「元GML再照合後の候補のみ」。--synthetic は合成overlay(架空)で、実データ実測とは別扱い。
// - 出力は集計のみ（件数/真偽値）。ID・座標・形状・パネル全文は出さない。生データは外部保存しない。
// - 実測: ONで layer.stats.built（描画対象に渡した棟数）、シーン上の補完Primitive数、CDP実クリックで panel に「高さ不明（輪郭のみ）」と出典が出た棟数。
// - 未実行/失敗は measured:false / fatal で明示（0件と未計測を区別）。
import fs from 'node:fs';
import { createOverlayServer } from './local-overlay-server.mjs';
import { launchBrowser } from '../lib/cdp-browser.js';
import path from 'node:path';

const a = process.argv.slice(2);
const opt = (k) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : undefined; };
const pr74 = opt('pr74-root'), ovDir = opt('overlay-dir'), outFile = opt('out');
const synthetic = a.includes('--synthetic');
const BBOX = opt('eval-bbox') ? opt('eval-bbox').split(',').map(Number) : [135.4928, 34.6047, 135.4972, 34.6083]; // 既定=住吉400m回帰bbox。チャンク検証では --eval-bbox でチャンクの評価bboxを渡す
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (!pr74 || !ovDir || !outFile) { console.error('usage: --pr74-root <dir> --overlay-dir <dir> --out <new.json> [--synthetic]'); process.exit(2); }
if (fs.existsSync(outFile)) { console.error('refusing to overwrite ' + outFile); process.exit(2); }

const R = { measured: false, ok: false, dataKind: synthetic ? 'synthetic-fictional' : 'real-after-citygml-recheck', browser: null, webgl: null, jsErrors: 0, checks: {}, note: 'aggregates only; software GL; built=layer.stats.built (棟数をCesiumへ渡した数)。実クリックは棟ごとにpick走査' };
let b, srv;
try {
  const man = JSON.parse(fs.readFileSync(path.join(ovDir, 'manifest.json'), 'utf8'));
  R.checks.manifestTiles = (man.tiles || []).length;
  const cesiumDir = opt('cesium-dir') || null;
  if (cesiumDir && !fs.existsSync(path.join(cesiumDir, 'Cesium.js'))) throw new Error('--cesium-dir に Cesium.js がない');
  R.cesiumSource = cesiumDir ? 'local-same-origin(1.121.1)' : 'cdn';
  srv = createOverlayServer({ pr74Public: path.join(pr74, 'public'), overlayDir: ovDir, evalBbox: BBOX, cesiumDir });
  const port = await srv.listen(0);
  b = await launchBrowser({ width: 1280, height: 800 }); R.browser = b.version;
  const page = b.page, ev = (js) => page.evaluate(js);
  // 診断（集計/短い文字列のみ）。ライブラリ読込・リクエスト失敗・JS例外・コンソールエラーを段階別に分離する。
  const dg = R.diag = { requests: { total: 0, failed: 0, http4xx5xx: 0 }, cesiumJs: null, widgetsCss: null, failedHosts: [], exceptions: [], consoleErrors: [] };
  const cap = (arr, s) => { if (arr.length < 8) arr.push(String(s).slice(0, 200)); };
  const urls = new Map();
  await page.send('Network.enable');
  page.on('Network.requestWillBeSent', (p) => { dg.requests.total++; urls.set(p.requestId, p.request.url); });
  page.on('Network.responseReceived', (p) => {
    const u = p.response.url, s = p.response.status;
    if (/Cesium\.js$/.test(u)) dg.cesiumJs = { status: s, host: new URL(u).host };
    if (/widgets\.css$/.test(u)) dg.widgetsCss = { status: s, host: new URL(u).host };
    if (s >= 400) { dg.requests.http4xx5xx++; cap(dg.failedHosts, `${s} ${new URL(u).host}${new URL(u).pathname}`); }
  });
  page.on('Network.loadingFailed', (p) => {
    dg.requests.failed++; const u = urls.get(p.requestId) || '';
    let hp = ''; try { const x = new URL(u); hp = x.host + x.pathname; } catch { /* noop */ }
    if (/Cesium\.js$/.test(u)) dg.cesiumJs = { failed: p.errorText };
    cap(dg.failedHosts, `${p.errorText} ${hp}`);
  });
  page.on('Runtime.exceptionThrown', (p) => { R.jsErrors++; cap(dg.exceptions, p.exceptionDetails?.exception?.description || p.exceptionDetails?.text); });
  page.on('Runtime.consoleAPICalled', (p) => { if (p.type === 'error') cap(dg.consoleErrors, (p.args || []).map((x) => x.value ?? x.description ?? '').join(' ')); });
  await page.send('Page.navigate', { url: `http://127.0.0.1:${port}/` });
  let up = false, failedEarly = null;
  for (let i = 0; i < 150; i++) {
    await sleep(1000);
    if (await ev('!!window.__lcSupplement').catch(() => false)) { up = true; break; }
    failedEarly = await ev('window.__lcDiag && window.__lcDiag.clientFailed || null').catch(() => null);
    if (failedEarly) break;
  }
  if (!up) {
    dg.page = await ev('JSON.stringify({ diag: window.__lcDiag || null, captureError: window.__lcCaptureError || null, cesiumType: typeof window.Cesium, hasViewerEl: !!document.querySelector(".cesium-viewer"), hasCanvas: !!document.querySelector("canvas") })').then(JSON.parse).catch((e) => ({ evalFailed: String(e.message).slice(0, 100) }));
    dg.webglProbe = await ev("(() => { const c = document.createElement('canvas'); return { webgl2: !!c.getContext('webgl2'), webgl1: !!document.createElement('canvas').getContext('webgl') }; })()").catch(() => null);
    // 原因の段階分類（推定ではなく観測値のみで決める）
    const pg = dg.page || {}, d = pg.diag || {};
    R.stage = dg.cesiumJs && (dg.cesiumJs.failed || dg.cesiumJs.status >= 400) ? 'cesium-library-load-failed'
      : pg.cesiumType !== 'object' && pg.cesiumType !== 'function' ? 'cesium-undefined'
      : d.captureRan !== true ? 'capture-script-not-run'
      : !d.hookInstalled ? 'viewer-hook-not-installed'
      : d.viewerCtorThrew ? 'viewer-ctor-threw(webgl-init?)'
      : !d.viewerCreated ? 'pr74-did-not-create-viewer'
      : d.clientStage !== 'connected' ? 'overlay-client-' + (d.clientStage || 'not-started')
      : 'unknown';
    throw new Error('overlay client did not start: stage=' + R.stage + (failedEarly ? ' / ' + failedEarly : ''));
  }
  R.measured = true;
  R.webgl = await ev("(() => { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); })()");
  R.checks.stateBeforeOn = await ev('window.__lcSupplement.layer.state');
  R.checks.builtBeforeOn = await ev('window.__lcSupplement.layer.stats.built');
  // 通常の自動ON経路の完了を待つ（無条件トグルはしない。トグルすると自動ON済みのレイヤーをOFFにしてしまう）。
  for (let i = 0; i < 120; i++) {
    const d = await ev('JSON.stringify({ s: window.__lcDiag && window.__lcDiag.clientStage, f: window.__lcDiag && window.__lcDiag.clientFailed || null, st: window.__lcSupplement.layer.state })').then(JSON.parse).catch(() => ({}));
    if (d.f) { R.checks.autoEnableFailed = String(d.f).slice(0, 200); break; }
    if (d.s === 'auto-enabled' && d.st === 'ready') break;
    await sleep(500);
  }
  R.checks.autoEnabled = (await ev('window.__lcDiag && window.__lcDiag.clientStage')) === 'auto-enabled';
  R.checks.stateAfterOn = await ev('window.__lcSupplement.layer.state');
  await ev('document.getElementById("lc-sup-go").click()');
  // 「候補へ移動」後はタイルが再評価され loadedTiles が一時的に 0 へ戻る（実測: built は ON 直後から 12 のままだが、再構築中は pick が全滅した）。
  // built>0 だけで待つと再構築前に pick して picked=0 になるため、全タイル再読込完了（loadedTiles>=manifestTiles かつ inflight=0）まで待つ。
  R.checks.waitedForTilesS = 0;
  for (let i = 0; i < 60; i++) { await sleep(1000); R.checks.waitedForTilesS = i + 1; const s0 = JSON.parse(await ev('JSON.stringify(window.__lcSupplement.layer.stats)')); if (s0.built > 0 && s0.inflight === 0 && s0.loadedTiles >= R.checks.manifestTiles) break; }
  // 追加で、タイル完了後に最低 N フレーム描画されるまで待つ（ソフトウェアGLは低fps。Primitive は追加後の次フレームで初めて pick 可能になる）。
  const fr0 = await ev('window.__lcViewer.scene.frameState.frameNumber'); R.checks.framesAtReady = fr0;
  for (let i = 0; i < 60; i++) { if ((await ev('window.__lcViewer.scene.frameState.frameNumber')) >= fr0 + 8) break; await sleep(500); }
  R.checks.framesRenderedAfterReady = (await ev('window.__lcViewer.scene.frameState.frameNumber')) - fr0;
  await sleep(1000);
  R.checks.cameraHeightM = await ev('(() => { const C = Cesium, c = window.__lcViewer.camera; return Math.round(C.Cartographic.fromCartesian(c.position).height); })()');
  const st = await ev('JSON.stringify(window.__lcSupplement.layer.stats)'); R.checks.stats = JSON.parse(st);
  R.checks.scenePrimitivesAfterOn = await ev('window.__lcViewer.scene.primitives.length');
  R.checks.layerState = await ev('window.__lcSupplement.layer.state');
  R.checks.focus = await ev('(() => { try { const f = window.__lcSupplement.viewFocus(); return { from: f.from, x: Math.round(f.x), z: Math.round(f.z), range: Math.round(f.range) }; } catch (e) { return { error: String(e.message).slice(0, 80) }; } })()');
  R.checks.clientDiag = await ev('JSON.stringify({ syncAfterFly: window.__lcDiag.syncAfterFly || 0, syncError: window.__lcDiag.syncError || null })').then(JSON.parse);
  if (!(R.checks.stats.built > 0)) {
    // built=0: 時間のかかる pick 走査は省き、段階別集計を即出力して失敗にする（0件ではなく「タイル未取得」）。
    R.stages = { manifestTiles: R.checks.manifestTiles, autoEnabled: R.checks.autoEnabled === true, requests: R.checks.stats.requests, loadedTiles: R.checks.stats.loadedTiles, built: 0, sceneHasPrimitives: R.checks.scenePrimitivesAfterOn > 0 };
    R.failedStage = R.checks.stats.requests <= 1 ? 'tiles-not-requested(focus-out-of-range?)' : R.checks.stats.failed > 0 ? 'tile-fetch-failed' : 'tiles-requested-but-not-built';
    R.ok = false; throw new Error('built=0: ' + R.failedStage);
  }
  // 実クリック: 読込済みタイルから各棟の外周中心を投影 → 周辺を pick 走査 → CDP 実マウスクリック → パネル判定（全文は保存しない）
  // 各棟の狙い点: 外周の重心 + 各頂点を重心側へ寄せた点（凹形状/中庭で重心が建物外・穴に落ちても当たるように）。形状・座標は保存しない。
  const targets = await ev(`(async () => { const m = await (await fetch('/__lc_data/manifest.json')).json(); const out = [];
    for (const t of (m.tiles || [])) { const tl = await (await fetch('/__lc_data/' + t.file)).json();
      for (const bd of (tl.buildings || [])) { const polys = Array.isArray(bd.polys) ? bd.polys : Array.isArray(bd.fp) ? [[bd.fp]] : null; if (!polys || bd.diagnostic) continue;
        const r = polys[0][0]; let x = 0, z = 0; for (const p of r) { x += p[0]; z += p[1]; } x /= r.length; z /= r.length;
        const pts = [{ x, z }]; for (const p of r.slice(0, 24)) pts.push({ x: x + (p[0] - x) * 0.7, z: z + (p[1] - z) * 0.7 });
        out.push({ id: bd.id, pts }); } } return out; })()`);
  // --max-targets N: 区全域など大量overlayでは等間隔にN棟だけ実クリックする（全件クリックではない。targetsTotal と targets を別記録）
  R.checks.targetsTotal = targets.length;
  const maxT = opt('max-targets') ? Number(opt('max-targets')) : Infinity;
  if (targets.length > maxT) { const step = targets.length / maxT, pickd = []; for (let i = 0; i < maxT; i++) pickd.push(targets[Math.floor(i * step)]); targets.length = 0; targets.push(...pickd); }
  R.checks.targets = targets.length;
  const clicks = { projected: 0, picked: 0, canvasReachable: 0, handlerFired: 0, handlerHandled: 0, panelUnknownHeight: 0, panelHasSource: 0, blockedBy: {} };
  // 1棟分の狙い点を順に投影し、ページ内で ±10px を pick 走査して最初に補完建物を拾えた canvas 座標を返す（CDP往復を減らす）。
  // 狙った建物ID(wantId)と、拾った補完レコードの id が一致した点だけを採用（別建物を拾った場合は idMismatch として集計）。
  const findHit = (pts, wantId) => ev(`(() => { const C = Cesium, v = window.__lcViewer, ST = C.SceneTransforms, fn = ST.worldToWindowCoordinates || ST.wgs84ToWindowCoordinates; let proj = 0, mism = 0; const want = ${JSON.stringify(wantId)};
    for (const t of ${JSON.stringify(pts)}) { const w = window.__lcSupplement.toCart(t.x, t.z, 0); const p = fn ? fn.call(ST, v.scene, w) : null; if (!p) continue; proj++;
      for (let dy = -10; dy <= 10; dy += 2) for (let dx = -10; dx <= 10; dx += 2) { const q = v.scene.pick(new C.Cartesian2(p.x + dx, p.y + dy)); const rec = q && window.__lcSupplement.pickRecord(q); if (rec) { if (rec.id === want) return { proj, mism, x: p.x + dx, y: p.y + dy }; mism++; } } }
    return { proj, mism, x: null, y: null }; })()`);
  clicks.idMismatch = 0;
  for (const tg of targets) {
    const f = await findHit(tg.pts, tg.id);
    if (f.proj > 0) clicks.projected++;
    if (f.mism > 0 && f.x === null) clicks.idMismatch++;
    (clicks.perTarget = clicks.perTarget || []).push(f.x === null ? 0 : 1);
    if (f.x === null) continue; clicks.picked++;
    // canvas 座標 → ページ座標（canvas が画面左上でないと CDP 実クリックがずれる）。最前面要素が canvas か確認（UI が覆っていないか）。
    const page0 = await ev(`(() => { const c = window.__lcViewer.scene.canvas, r = c.getBoundingClientRect(), X = r.left + ${f.x}, Y = r.top + ${f.y}, el = document.elementFromPoint(X, Y); return { X, Y, isCanvas: el === c, tag: el ? el.tagName + (el.id ? '#' + el.id : '') : null }; })()`);
    if (!page0.isCanvas) { const k = String(page0.tag).slice(0, 40); clicks.blockedBy[k] = (clicks.blockedBy[k] || 0) + 1; continue; }
    clicks.canvasReachable++;
    // 本体HTML自身の補完経路（SUP）で処理される（diag.native）。本体の stats.supplementClick と既存の建物パネル(#lc-usage/#lb-h/#lb-note)で判定する。
    // overlay 独自ハンドラの旧経路（native でない旧HTML）のときは従来の左下パネルで判定する。
    const native = await ev('!!(window.__lcDiag && window.__lcDiag.native)'); R.checks.nativeSupplementPath = native;
    const before = await ev('JSON.stringify({ c: window.__lcDiag.clicks || 0, h: window.__lcDiag.clickHandled || 0 })').then(JSON.parse);
    if (native) await ev('window.__mission37g.supplementClick = null; document.getElementById("lc-usage").textContent = ""; document.getElementById("lb-note").textContent = ""');
    else await ev('document.getElementById("lc-sup-p").textContent = ""');
    for (const ty of ['mouseMoved', 'mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type: ty, x: page0.X, y: page0.Y, button: ty === 'mouseMoved' ? 'none' : 'left', clickCount: ty === 'mouseMoved' ? 0 : 1 });
    await sleep(500);
    const after = await ev('JSON.stringify({ c: window.__lcDiag.clicks || 0, h: window.__lcDiag.clickHandled || 0 })').then(JSON.parse);
    let txt;
    if (native) {
      const got = await ev('(() => { const s = window.__mission37g.supplementClick; return s ? { id: s.id, text: ["lc-usage", "lb-ward", "lb-h", "lb-note", "lc-photo-slot"].map((k) => document.getElementById(k).textContent).join(" | ") } : null; })()');
      if (got) { clicks.handlerFired++; clicks.handlerHandled++; if (got.id === tg.id) clicks.idMatch = (clicks.idMatch || 0) + 1; txt = got.text; } else txt = '';
      if (/補完建物（PLATEAU未収録の候補）/.test(txt)) clicks.panelIsSupplement = (clicks.panelIsSupplement || 0) + 1;
      if (/写真・住所を紐付けません/.test(txt)) clicks.panelNoPhotoAddr = (clicks.panelNoPhotoAddr || 0) + 1;
      if (/出典:/.test(txt) && /データセット:/.test(txt)) clicks.panelHasSource++;
    } else {
      if (after.c > before.c) clicks.handlerFired++;
      if (after.h > before.h) clicks.handlerHandled++;
      txt = await ev('document.getElementById("lc-sup-p").textContent');
      if (/出典データセット:/.test(txt)) clicks.panelHasSource++;
    }
    if (txt.includes('高さ不明（輪郭のみ）')) clicks.panelUnknownHeight++;
  }
  R.checks.clicks = clicks;
  // ON/OFF: OFF で補完Primitiveが消え pick 不能・stateがoff、再ONで復帰（既存の本体レイヤーには触れない）。
  const pc = () => ev('window.__lcViewer.scene.primitives.length');
  const tog = { primsOn: await pc() };
  await ev('document.getElementById("lc-sup-t").click()'); await sleep(1500);
  tog.stateOff = await ev('window.__lcSupplement.layer.state'); tog.primsOff = await pc();
  await ev('document.getElementById("lc-sup-t").click()');
  for (let i = 0; i < 40; i++) { await sleep(500); if ((await ev('window.__lcSupplement.layer.state')) === 'ready') break; }
  const fr1 = await ev('window.__lcViewer.scene.frameState.frameNumber');
  for (let i = 0; i < 40; i++) { if ((await ev('window.__lcViewer.scene.frameState.frameNumber')) >= fr1 + 8) break; await sleep(500); }
  tog.stateReOn = await ev('window.__lcSupplement.layer.state'); tog.primsReOn = await pc(); tog.builtReOn = await ev('window.__lcSupplement.layer.stats.built');
  tog.ok = tog.stateOff === 'off' && tog.primsOff < tog.primsOn && tog.stateReOn === 'ready' && tog.primsReOn === tog.primsOn;
  R.checks.toggle = tog;
  R.checks.clickError = await ev('window.__lcDiag.clickError || null');
  // 段階別の成否（実データ計測を後段の失敗でスキップしない: built までは常に記録する）。ok は従来どおり厳格（クリック失敗は失敗のまま）。
  R.stages = {
    manifestTiles: R.checks.manifestTiles, targets: targets.length,
    autoEnabled: R.checks.autoEnabled === true, built: R.checks.stats.built, sceneHasPrimitives: R.checks.scenePrimitivesAfterOn > 0,
    projected: clicks.projected, picked: clicks.picked, idMismatch: clicks.idMismatch, canvasReachable: clicks.canvasReachable, handlerFired: clicks.handlerFired, handlerHandled: clicks.handlerHandled, panelHasSource: clicks.panelHasSource,
  };
  R.ok = !!R.webgl && R.checks.autoEnabled === true && R.checks.stateAfterOn === 'ready' && R.checks.stats.built > 0 && R.jsErrors === 0 && clicks.picked > 0 && clicks.picked === targets.length && clicks.panelHasSource === clicks.picked && R.checks.toggle && R.checks.toggle.ok === true;
} catch (e) { R.fatal = String(e.message || e).slice(0, 300); }
finally { try { await b?.close?.(); } catch { /* noop */ } try { await srv?.close(); } catch { /* noop */ } }
fs.writeFileSync(outFile, JSON.stringify(R, null, 1), { flag: 'wx' });
console.log(JSON.stringify(R, null, 1));
process.exit(R.ok ? 0 : 1);
