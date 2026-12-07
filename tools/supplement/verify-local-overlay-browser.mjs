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
  srv = createOverlayServer({ pr74Public: path.join(pr74, 'public'), overlayDir: ovDir, evalBbox: BBOX });
  const port = await srv.listen(0);
  b = await launchBrowser({ width: 1280, height: 800 }); R.browser = b.version;
  const page = b.page, ev = (js) => page.evaluate(js);
  page.on('Runtime.exceptionThrown', () => { R.jsErrors++; });
  await page.send('Page.navigate', { url: `http://127.0.0.1:${port}/` });
  let up = false;
  for (let i = 0; i < 120; i++) { await sleep(1000); if (await ev('!!window.__lcSupplement').catch(() => false)) { up = true; break; } }
  if (!up) throw new Error('overlay client did not start (viewer capture failed or Cesium CDN unreachable)');
  R.measured = true;
  R.webgl = await ev("(() => { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); })()");
  R.checks.stateBeforeOn = await ev('window.__lcSupplement.layer.state');
  R.checks.builtBeforeOn = await ev('window.__lcSupplement.layer.stats.built');
  await ev('document.getElementById("lc-sup-t").click()');
  for (let i = 0; i < 40; i++) { await sleep(500); if ((await ev('window.__lcSupplement.layer.state')) === 'ready') break; }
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
    const pt = await ev(`(() => { const C = Cesium, s = window.__lcSupplement.projection, v = window.__lcViewer; const w = window.__lcSupplement.toCart(${t.x}, ${t.z}, 0); const p = C.SceneTransforms.wgs84ToWindowCoordinates(v.scene, w); return p ? { x: p.x, y: p.y } : null; })()`);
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
  R.ok = !!R.webgl && R.checks.stateAfterOn === 'ready' && R.checks.stats.built > 0 && R.jsErrors === 0 && clicks.picked > 0 && clicks.panelHasSource === clicks.picked;
} catch (e) { R.fatal = String(e.message || e).slice(0, 300); }
finally { try { await b?.close?.(); } catch { /* noop */ } try { await srv?.close(); } catch { /* noop */ } }
fs.writeFileSync(outFile, JSON.stringify(R, null, 1), { flag: 'wx' });
console.log(JSON.stringify(R, null, 1));
process.exit(R.ok ? 0 : 1);
