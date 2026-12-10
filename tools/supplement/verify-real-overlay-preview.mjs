#!/usr/bin/env node
// tools/supplement/verify-real-overlay-preview.mjs  [Issue #77 / 実候補の描画・クリック実測。非公開・loopback のみ]
//   node tools/supplement/verify-real-overlay-preview.mjs --overlay-dir <overlay dir> --out <新規json>
// - overlay は run-sumiyoshi-local-map.mjs --no-serve の出力（元GML再照合後の候補のみ。publishable=false / license 未確認）。
// - public/ と overlay を 127.0.0.1 の ephemeral port で配信。補完層は localPrivateAllowUnpublishable=true を「コードで」渡す
//   （loopback ホストでのみ有効。URL/manifest からは変更不可）。外部通信は Cesium の jsDelivr CDN のみ。
// - 出力は集計のみ（件数・真偽値）。ID・座標・形状・パネル全文・スクリーンショットは出さない/保存しない。
// - 失敗/未実行は measured:false / fatal で明示する。built(描画に渡した棟数)・シーン上Primitive数・実クリック成功数を別々に数える。
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchBrowser } from '../lib/cdp-browser.js';

const a = process.argv.slice(2);
const opt = (k) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : undefined; };
const ovDir = opt('overlay-dir'), outFile = opt('out');
if (!ovDir || !outFile) { console.error('usage: --overlay-dir <dir> --out <new.json>'); process.exit(2); }
if (fs.existsSync(outFile)) { console.error('refusing to overwrite ' + outFile); process.exit(2); }
const pub = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public');
const ov = path.resolve(ovDir);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json' };

const PAGE = `<!doctype html><meta charset="utf-8">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/cesium@1.121.1/Build/Cesium/Widgets/widgets.css">
<script src="https://cdn.jsdelivr.net/npm/cesium@1.121.1/Build/Cesium/Cesium.js"></script>
<style>html,body,#c{margin:0;height:100%}#p{position:fixed;left:8px;bottom:8px;background:#050a18cc;color:#eef1f3;font:12px sans-serif;padding:8px;white-space:pre-wrap;max-width:420px}</style>
<div id="c"></div><div id="p"></div>
<script type="module">
import { connectSupplement } from '/supplement-layer/supplement-cesium-adapter.js';
import { PROJ, makeProjection } from '/supplement-layer/projection.js';
import { handlePick } from '/supplement-layer/preview-panel.js';
const viewer = new Cesium.Viewer('c', { baseLayer: false, baseLayerPicker: false, geocoder: false, homeButton: false, sceneModePicker: false,
  navigationHelpButton: false, animation: false, timeline: false, fullscreenButton: false, infoBox: false, selectionIndicator: false,
  requestRenderMode: true, maximumRenderTimeChange: Infinity, scene3DOnly: true, shouldAnimate: false });
const P = makeProjection(PROJ);
const sup = connectSupplement({ Cesium, viewer, PROJ, baseUrl: '/__private-overlay/', localPrivateAllowUnpublishable: true });
const panel = document.getElementById('p');
const h = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
h.setInputAction((e) => { const r = handlePick(sup, viewer.scene.pick(e.position)); if (r.handled) panel.textContent = r.lines.join('\\n'); }, Cesium.ScreenSpaceEventType.LEFT_CLICK);
window.__viewer = viewer; window.__P = P; window.__supplement = sup; window.__lastPanel = () => panel.textContent;
</script>`;

const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (u === '/real.html') { res.writeHead(200, { 'content-type': MIME['.html'] }); return res.end(PAGE); }
  const priv = u.startsWith('/__private-overlay/');
  const base = priv ? ov : pub;
  const p = path.resolve(base, '.' + (priv ? u.slice('/__private-overlay'.length) : u));
  if (!p.startsWith(base + path.sep) || !fs.existsSync(p) || !fs.statSync(p).isFile()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const port = srv.address().port;

const R = { measured: false, ok: false, dataKind: 'real-after-citygml-recheck', browser: null, webgl: null, jsErrors: 0, checks: {}, note: 'aggregates only; software GL; no ids/coords/panel text/screenshots recorded' };
let b;
try {
  const man = JSON.parse(fs.readFileSync(path.join(ov, 'manifest.json'), 'utf8'));
  const targets = []; // メモリ内のみ。外へ出さない
  for (const t of man.tiles || []) {
    const tj = JSON.parse(fs.readFileSync(path.join(ov, t.file), 'utf8'));
    for (const bd of tj.buildings || []) {
      const ring = (bd.polys && bd.polys[0] && (Array.isArray(bd.polys[0][0]) && typeof bd.polys[0][0][0] === 'number' ? bd.polys[0] : bd.polys[0][0])) || null;
      if (ring && ring.length >= 2) targets.push({ x: (ring[0][0] + ring[1][0]) / 2, z: (ring[0][1] + ring[1][1]) / 2, cx: ring[0][0], cz: ring[0][1] });
    }
  }
  R.checks.manifestTiles = (man.tiles || []).length;
  R.checks.overlayBuildings = targets.length;
  R.checks.manifestPublishable = man.publishable === true; // false のはず（権利ゲート維持）
  b = await launchBrowser({ width: 1280, height: 800 }); R.browser = b.version;
  const page = b.page;
  page.on('Runtime.exceptionThrown', () => { R.jsErrors++; });
  const ev = (js) => page.evaluate(js);
  await page.send('Network.enable');
  await page.send('Page.navigate', { url: `http://127.0.0.1:${port}/real.html` });
  let up = false;
  for (let i = 0; i < 90; i++) { await sleep(1000); if (await ev('!!(window.__viewer && window.__supplement)').catch(() => false)) { up = true; break; } }
  if (!up) throw new Error('viewer did not start');
  R.measured = true;
  R.webgl = await ev("(() => { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); })()");
  const cx = targets.reduce((s, t) => s + t.cx, 0) / (targets.length || 1), cz = targets.reduce((s, t) => s + t.cz, 0) / (targets.length || 1);
  R.checks.stateBeforeOn = await ev('window.__supplement.layer.state');
  R.checks.offBuilt = await ev('window.__supplement.layer.stats.built || 0');
  // ON（loopback かつコードで明示した場合のみ unpublishable を読む）
  await ev(`window.__supplement.enable()`);
  // 各候補へ個別に寄って（真上・低高度）描画→pick を実測する
  const rows = [];
  for (const t of targets) {
    await ev(`(() => { const C = Cesium, P = window.__P, v = window.__viewer; v.camera.setView({ destination: C.Cartesian3.fromDegrees(P.toLon(${t.x}), P.toLat(${t.z}), 90) }); window.__supplement.syncView && window.__supplement.syncView(); v.scene.requestRender(); })()`);
    for (let i = 0; i < 20; i++) { await sleep(500); if ((await ev('window.__supplement.layer.stats.built || 0')) > 0 && (await ev('window.__supplement.layer.state')) === 'ready') break; }
    await sleep(1200);
    const row = { projected: false, picked: false, panelOk: false };
    const pt = await ev(`(() => { const C = Cesium, P = window.__P, v = window.__viewer; const w = C.Cartesian3.fromDegrees(P.toLon(${t.x}), P.toLat(${t.z}), 0); const s = (C.SceneTransforms.worldToWindowCoordinates || C.SceneTransforms.wgs84ToWindowCoordinates).call(C.SceneTransforms, v.scene, w); return s ? { x: s.x, y: s.y } : null; })()`);
    if (pt) {
      row.projected = true;
      let hit = null;
      for (let dy = -10; dy <= 10 && !hit; dy += 2) for (let dx = -10; dx <= 10 && !hit; dx += 2) {
        const ok = await ev(`(() => { const p = window.__viewer.scene.pick(new Cesium.Cartesian2(${pt.x + dx}, ${pt.y + dy})); return !!(p && window.__supplement.pickRecord(p)); })()`);
        if (ok) hit = { x: pt.x + dx, y: pt.y + dy };
      }
      if (hit) {
        row.picked = true;
        await ev('document.getElementById("p").textContent = ""');
        for (const ty of ['mouseMoved', 'mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type: ty, x: hit.x, y: hit.y, button: ty === 'mouseMoved' ? 'none' : 'left', clickCount: ty === 'mouseMoved' ? 0 : 1 });
        await sleep(600);
        const txt = await ev('window.__lastPanel()');
        row.panelOk = /補完建物/.test(txt) && /出典/.test(txt) && /(高さ不明|推定高さ|実測高さ|高さ根拠未確認)/.test(txt); // 文言の有無のみ判定。全文は保持しない
      }
    }
    rows.push(row);
  }
  R.checks.stateAfterOn = await ev('window.__supplement.layer.state');
  R.checks.built = await ev('window.__supplement.layer.stats.built || 0'); // 最後の視点での描画棟数（視点依存。全体数ではない）
  R.checks.projected = rows.filter((r) => r.projected).length;
  R.checks.pickedCount = rows.filter((r) => r.picked).length;
  R.checks.clickPanelOk = rows.filter((r) => r.panelOk).length;
  R.checks.failed = rows.length - R.checks.clickPanelOk;
  R.ok = !!R.webgl && R.checks.manifestPublishable === false && rows.length > 0 && R.checks.clickPanelOk === rows.length && R.jsErrors === 0;
} catch (e) { R.fatal = String(e.message || e).slice(0, 300); }
finally { try { await b?.close?.(); } catch { /* noop */ } srv.close(); }
fs.writeFileSync(outFile, JSON.stringify(R, null, 1), { flag: 'wx' });
console.log(JSON.stringify(R, null, 1));
process.exit(R.ok ? 0 : 1);
