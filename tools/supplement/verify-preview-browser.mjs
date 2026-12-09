#!/usr/bin/env node
// 合成2棟だけの integration-preview を、実 Chrome(CDP) + 実 Cesium(CDN) で検証する（デプロイなし・loopback のみ）。
//   node tools/supplement/verify-preview-browser.mjs [--out <新規json>] [--shots <新規dir>]
// - public/ を 127.0.0.1 の ephemeral port で read-only 配信。外部通信は Cesium の jsDelivr CDN のみ（mission130 と同じ）。
// - 実データ・実候補は一切使わない（?synthetic=both の架空建物のみ）。publishable/allowUnpublishable には触れない。
// - 検証: (1) ON前に補完Primitiveが0 (2) ON後に輪郭線(高さ不明)と立体(既知高さ)が描画され画素差が出る
//         (3) CDP の実マウスクリックで各建物をpick→パネルに「高さ不明（輪郭のみ）」/「推定高さ」と出典行が出る。
// - 失敗/未実行は ok:false と理由で明示。0件と未計測は区別する（measured フラグ）。
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchBrowser } from '../lib/cdp-browser.js';

const a = process.argv.slice(2);
const opt = (k) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : undefined; };
const outFile = opt('out'), shotsDir = opt('shots');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json' };

const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const p = path.resolve(root, '.' + u);
  if (!p.startsWith(root + path.sep) || !fs.existsSync(p) || !fs.statSync(p).isFile()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const port = srv.address().port;

const R = { measured: false, ok: false, browser: null, webgl: null, jsErrors: [], checks: {}, note: 'synthetic fictional buildings only; software GL, not device performance' };
let b;
try {
  b = await launchBrowser({ width: 1280, height: 800 }); R.browser = b.version;
  const page = b.page;
  page.on('Runtime.exceptionThrown', (e) => { try { R.jsErrors.push(String(e.exceptionDetails?.exception?.description || e.exceptionDetails?.text).slice(0, 200)); } catch { /* noop */ } });
  const ev = (js) => page.evaluate(js);
  await page.send('Network.enable');
  await page.send('Page.navigate', { url: `http://127.0.0.1:${port}/supplement-layer/integration-preview.html?synthetic=both` });
  let up = false;
  for (let i = 0; i < 90; i++) { await sleep(1000); if (await ev('!!(window.__viewer && window.__supplement)').catch(() => false)) { up = true; break; } }
  if (!up) throw new Error('viewer did not start (Cesium CDN unreachable or WebGL unavailable)');
  R.measured = true;
  R.webgl = await ev("(() => { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); })()");
  const grab = async () => { await sleep(1500); return (await page.send('Page.captureScreenshot', { format: 'png' })).data; };
  const diff = (A, B) => ev(`(async () => { const ld = async (d) => { const bm = await createImageBitmap(await (await fetch('data:image/png;base64,' + d)).blob()); const c = new OffscreenCanvas(bm.width, bm.height); const x = c.getContext('2d'); x.drawImage(bm, 0, 0); return x.getImageData(0, 0, bm.width, bm.height); };
    const P = await ld(${JSON.stringify(A)}), Q = await ld(${JSON.stringify(B)}); let d = 0; const n = P.width * P.height;
    for (let i = 0; i < n; i++) if (Math.abs(P.data[i*4]-Q.data[i*4]) + Math.abs(P.data[i*4+1]-Q.data[i*4+1]) + Math.abs(P.data[i*4+2]-Q.data[i*4+2]) > 24) d++;
    return +(d / n * 100).toFixed(3); })()`);

  R.checks.stateBeforeOn = await ev('window.__supplement.layer.state');
  R.checks.offNoPrimitives = (await ev('window.__supplement.layer.stats.built || 0')) === 0;
  const off = await grab();
  await ev('document.getElementById("t").click()');
  for (let i = 0; i < 40; i++) { await sleep(500); if ((await ev('window.__supplement.layer.state')) === 'ready' && (await ev('window.__supplement.layer.stats.built || 0')) > 0) break; }
  R.checks.stateAfterOn = await ev('window.__supplement.layer.state');
  const on = await grab();
  R.checks.pixelDiffPctOnVsOff = await diff(off, on);
  R.checks.rendered = R.checks.pixelDiffPctOnVsOff > 0.05;
  if (shotsDir) { fs.mkdirSync(shotsDir, { recursive: false }); fs.writeFileSync(path.join(shotsDir, 'off.png'), Buffer.from(off, 'base64')); fs.writeFileSync(path.join(shotsDir, 'on.png'), Buffer.from(on, 'base64')); }

  // 実マウスクリック: 建物中心(world)を画面座標へ投影し、CDP入力でクリック → パネル文言を読む
  const targets = [
    { name: 'unknown', x: 10, z: 25, want: ['高さ: 高さ不明（輪郭のみ）', 'ID: SYNTH-UNKNOWN-1'] }, // 外周の左辺の中点（x=10 の線上。(15,15) は外周と内周の間の空白で線に当たらない）
    { name: 'known', x: 75, z: 25, want: ['推定高さ', 'ID: SYNTH-KNOWN-1'] },
  ];
  R.checks.clicks = [];
  for (const t of targets) {
    const pt = await ev(`(() => { const C = Cesium, P = window.__P, v = window.__viewer;
      const w = C.Cartesian3.fromDegrees(P.toLon(${t.x}), P.toLat(${t.z}), 0); const s = (C.SceneTransforms.worldToWindowCoordinates || C.SceneTransforms.wgs84ToWindowCoordinates).call(C.SceneTransforms, v.scene, w); return s ? { x: s.x, y: s.y } : null; })()`);
    const row = { target: t.name, projected: !!pt, picked: false, panel: null, ok: false };
    if (pt) {
      // 輪郭線は細いので周辺を走査して pick が補完を返す点を探す（scene.pick は実クリック経路と同じ）
      let hit = null;
      for (let dy = -12; dy <= 12 && !hit; dy += 2) for (let dx = -12; dx <= 12 && !hit; dx += 2) {
        const ok = await ev(`(() => { const p = window.__viewer.scene.pick(new Cesium.Cartesian2(${pt.x + dx}, ${pt.y + dy})); return !!(p && window.__supplement.pickRecord(p)); })()`);
        if (ok) hit = { x: pt.x + dx, y: pt.y + dy };
      }
      row.picked = !!hit;
      if (hit) {
        await ev('document.getElementById("p").textContent = ""');
        for (const ty of ['mouseMoved', 'mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type: ty, x: hit.x, y: hit.y, button: ty === 'mouseMoved' ? 'none' : 'left', clickCount: ty === 'mouseMoved' ? 0 : 1 });
        await sleep(800);
        row.panel = await ev('window.__lastPanel()');
        row.ok = t.want.every((s) => row.panel.includes(s)) && /出典データセット: synthetic-fixture/.test(row.panel);
      }
    }
    R.checks.clicks.push(row);
  }
  R.ok = !!R.webgl && R.checks.rendered && R.checks.clicks.length === 2 && R.checks.clicks.every((c) => c.ok) && R.jsErrors.length === 0;
} catch (e) { R.fatal = String(e.message || e); }
finally { try { await b?.close?.(); } catch { /* noop */ } srv.close(); }
if (outFile) { if (fs.existsSync(outFile)) { console.error('refusing to overwrite ' + outFile); process.exit(2); } fs.writeFileSync(outFile, JSON.stringify(R, null, 1), { flag: 'wx' }); }
console.log(JSON.stringify(R, null, 1));
process.exit(R.ok ? 0 : 1);
