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
const BBOX = [135.4928, 34.6047, 135.4972, 34.6083];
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
  for (let i = 0; i < 60; i++) { await sleep(1000); if ((await ev('window.__lcSupplement.layer.stats.built')) > 0 && (await ev('window.__lcSupplement.layer.stats.inflight')) === 0) break; }
  await sleep(2000);
  const st = await ev('JSON.stringify(window.__lcSupplement.layer.stats)'); R.checks.stats = JSON.parse(st);
  R.checks.scenePrimitivesAfterOn = await ev('window.__lcViewer.scene.primitives.length');
  // 実クリック: 読込済みタイルから各棟の外周中心を投影 → 周辺を pick 走査 → CDP 実マウスクリック → パネル判定（全文は保存しない）
  const targets = await ev(`(async () => { const m = await (await fetch('/__lc_data/manifest.json')).json(); const out = [];
    for (const t of (m.tiles || [])) { const tl = await (await fetch('/__lc_data/' + t.file)).json();
      for (const bd of (tl.buildings || [])) { const polys = Array.isArray(bd.polys) ? bd.polys : Array.isArray(bd.fp) ? [[bd.fp]] : null; if (!polys || bd.diagnostic) continue;
        const r = polys[0][0]; let x = 0, z = 0; for (const p of r) { x += p[0]; z += p[1]; } out.push({ x: x / r.length, z: z / r.length }); } } return out; })()`);
  R.checks.targets = targets.length;
  const clicks = { projected: 0, picked: 0, panelUnknownHeight: 0, panelHasSource: 0 };
  for (const t of targets) {
    const pt = await ev(`(() => { const C = Cesium, s = window.__lcSupplement.projection, v = window.__lcViewer; const w = window.__lcSupplement.toCart(${t.x}, ${t.z}, 0); const ST = C.SceneTransforms; const fn = ST.worldToWindowCoordinates || ST.wgs84ToWindowCoordinates; const p = fn ? fn.call(ST, v.scene, w) : null; return p ? { x: p.x, y: p.y } : null; })()`);
    if (!pt) continue; clicks.projected++;
    let hit = null;
    for (let dy = -14; dy <= 14 && !hit; dy += 2) for (let dx = -14; dx <= 14 && !hit; dx += 2) {
      const ok = await ev(`(() => { const p = window.__lcViewer.scene.pick(new Cesium.Cartesian2(${pt.x + dx}, ${pt.y + dy})); return !!(p && window.__lcSupplement.pickRecord(p)); })()`);
      if (ok) hit = { x: pt.x + dx, y: pt.y + dy };
    }
    if (!hit) continue; clicks.picked++;
    await ev('document.getElementById("lc-sup-p").textContent = ""');
    for (const ty of ['mouseMoved', 'mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type: ty, x: hit.x, y: hit.y, button: ty === 'mouseMoved' ? 'none' : 'left', clickCount: ty === 'mouseMoved' ? 0 : 1 });
    await sleep(500);
    const txt = await ev('document.getElementById("lc-sup-p").textContent');
    if (txt.includes('高さ不明（輪郭のみ）')) clicks.panelUnknownHeight++;
    if (/出典データセット:/.test(txt)) clicks.panelHasSource++;
  }
  R.checks.clicks = clicks;
  R.ok = !!R.webgl && R.checks.autoEnabled === true && R.checks.stateAfterOn === 'ready' && R.checks.stats.built > 0 && R.jsErrors === 0 && clicks.picked > 0 && clicks.panelHasSource === clicks.picked;
} catch (e) { R.fatal = String(e.message || e).slice(0, 300); }
finally { try { await b?.close?.(); } catch { /* noop */ } try { await srv?.close(); } catch { /* noop */ } }
fs.writeFileSync(outFile, JSON.stringify(R, null, 1), { flag: 'wx' });
console.log(JSON.stringify(R, null, 1));
process.exit(R.ok ? 0 : 1);
