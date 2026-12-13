#!/usr/bin/env node
// 町名表示の実Chrome回帰（loopback・非公開）。towns-24.local.json（e-Stat 2020小地域境界から tools/mission145-build-towns.cjs で生成。gitignore済み）を本体が読むことを確認し、
//  (a) 住吉区: 町の内部代表点を実マウスクリック → 本体の町名パネルの名称が期待の町名と一致するか
//  (b) 他区: 上空に飛んだとき表示ラベル文字列が全て生成データ内の名称か（架空名が混入していないか）
// 出力は集計のみ（町名の全文リストは出さない）。  node tools/supplement/verify-towns-browser.mjs --pr74-root . --overlay-dir <dir> --towns public/mission145-data/towns-24.local.json --out <新規json> [--clicks 8]
import fs from 'node:fs';
import path from 'node:path';
import { createOverlayServer } from './local-overlay-server.mjs';
import { launchBrowser } from '../lib/cdp-browser.js';
const a = process.argv.slice(2); const opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const pr74 = opt('pr74-root'), ovDir = opt('overlay-dir'), townsFile = opt('towns'), outFile = opt('out'), NC = Number(opt('clicks', 8));
if (!pr74 || !ovDir || !townsFile || !outFile) { console.error('usage: --pr74-root --overlay-dir --towns <local json> --out <new.json> [--clicks N]'); process.exit(2); }
if (fs.existsSync(outFile)) { console.error('refusing to overwrite'); process.exit(2); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const norm = (s) => String(s).normalize('NFKC').replace(/\s+/g, '');
const J = JSON.parse(fs.readFileSync(townsFile, 'utf8')); const names = new Set(J.towns.map((t) => norm(t.n)));
const baseNames = new Set(J.towns.map((t) => norm(t.b || t.n)));
const R = { measured: false, ok: false, dataKind: 'real-estat-2020-small-area (local only)', generated: { towns: J.towns.length, wards: new Set(J.towns.map((t) => t.w)).size, license: J.license, source: J.source }, jsErrors: 0, sumiyoshiClicks: { want: 0, clicked: 0, panelNameMatch: 0, panelOpen: 0, skipped: { offscreen: 0, occluded: 0, other: 0 }, panelNameNotInGenerated: 0 }, otherWards: {}, note: '集計のみ。ソフトウェアGL。町ラベルは pick 対象外(設計)。他区は表示ラベルの出典整合のみ検証し、クリックはできない仕様' };
let b, srv;
try {
  srv = createOverlayServer({ pr74Public: path.join(pr74, 'public'), overlayDir: ovDir, evalBbox: [135.4928, 34.6047, 135.4972, 34.6083] });
  const port = await srv.listen(0); b = await launchBrowser({ width: 1280, height: 800 }); R.browser = b.version;
  const page = b.page, ev = (js) => page.evaluate(js);
  page.on('Runtime.exceptionThrown', () => { R.jsErrors++; });
  await page.send('Page.navigate', { url: `http://127.0.0.1:${port}/` });
  for (let i = 0; i < 150; i++) { await sleep(1000); if (await ev('!!window.__lcSupplement && !!window.__lcViewer').catch(() => false)) break; }
  for (let i = 0; i < 60; i++) { if (await ev('!!(window.__mission37g.towns145 && window.__mission37g.towns145.total)')) break; await sleep(1000); }
  R.mounted = await ev('JSON.stringify(window.__mission37g.towns145 ? { total: window.__mission37g.towns145.total, wards: window.__mission37g.towns145.wardsWithTowns, license: window.__mission37g.towns145.license } : null)'); R.mounted = JSON.parse(R.mounted);
  R.sumiyoshiTownsLoaded = await ev('JSON.stringify(window.__mission37g.towns || null)'); R.sumiyoshiTownsLoaded = JSON.parse(R.sumiyoshiTownsLoaded);
  const fly = async (x, z, alt) => { await ev(`(() => { const C = Cesium, v = window.__lcViewer, c = C.Cartographic.fromCartesian(window.__lcSupplement.toCart(${x}, ${z}, 0)); v.camera.setView({ destination: C.Cartesian3.fromRadians(c.longitude, c.latitude, ${alt}), orientation: { heading: 0, pitch: C.Math.toRadians(-90), roll: 0 } }); })()`); const f = await ev('window.__lcViewer.scene.frameState.frameNumber'); for (let i = 0; i < 40; i++) { if ((await ev('window.__lcViewer.scene.frameState.frameNumber')) >= f + 8) break; await sleep(300); } await sleep(1800); };
  // (b) 他区のラベル
  const mean = (w) => { const ts = J.towns.filter((t) => t.w === w); return ts.length ? [ts.reduce((s, t) => s + t.x, 0) / ts.length, ts.reduce((s, t) => s + t.z, 0) / ts.length] : null; };
  for (const w of ['higashisumiyoshi', 'hirano', 'abeno']) {
    const m = mean(w); if (!m) continue; await fly(m[0], m[1], 1500);
    const st = JSON.parse(await ev('JSON.stringify(window.__mission37g.towns145 || {})')); const texts = st.shownTexts || [];
    R.otherWards[w] = { generated: J.towns.filter((t) => t.w === w).length, liveWards: st.live || [], shownLabels: texts.length, shownNotInGenerated: texts.filter((t) => !names.has(norm(t)) && !baseNames.has(norm(t))).length, tier: st.tier || null };
  }
  // (a) 住吉区の実クリック: 町の代表点（ポリゴン内部）を狙う
  const sm = mean('sumiyoshi'); await fly(sm[0], sm[1], 1500);
  const sums = J.towns.filter((t) => t.w === 'sumiyoshi'); const step = Math.max(1, Math.floor(sums.length / NC)); const targets = sums.filter((_, i) => i % step === 0).slice(0, NC); R.sumiyoshiClicks.want = targets.length;
  for (const t of targets) {
    try {
      await fly(t.x, t.z, 900);
      const pg = JSON.parse(await ev(`(() => { const C = Cesium, v = window.__lcViewer, ST = C.SceneTransforms, fn = ST.worldToWindowCoordinates || ST.wgs84ToWindowCoordinates, p = fn.call(ST, v.scene, window.__lcSupplement.toCart(${t.x}, ${t.z}, 0)); if (!p) return JSON.stringify({ off: true }); const cv = v.scene.canvas, r = cv.getBoundingClientRect(), X = r.left + p.x, Y = r.top + p.y; if (p.x < 0 || p.y < 0 || p.x > r.width || p.y > r.height) return JSON.stringify({ off: true }); return JSON.stringify({ X, Y, canvas: document.elementFromPoint(X, Y) === cv }); })()`));
      if (pg.off) { R.sumiyoshiClicks.skipped.offscreen++; continue; } if (!pg.canvas) { R.sumiyoshiClicks.skipped.occluded++; continue; }
      await ev('document.getElementById("lc-town-name").textContent = ""');
      for (const ty of ['mouseMoved', 'mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type: ty, x: pg.X, y: pg.Y, button: ty === 'mouseMoved' ? 'none' : 'left', clickCount: ty === 'mouseMoved' ? 0 : 1 });
      let nm = ''; for (let i = 0; i < 12; i++) { await sleep(300); nm = await ev('document.getElementById("lc-town-name").textContent'); if (nm) break; }
      R.sumiyoshiClicks.clicked++; if (nm) R.sumiyoshiClicks.panelOpen++;
      if (nm && norm(nm) === norm(t.n)) R.sumiyoshiClicks.panelNameMatch++;
      if (nm && !names.has(norm(nm))) R.sumiyoshiClicks.panelNameNotInGenerated++;
    } catch { R.sumiyoshiClicks.skipped.other++; }
  }
  R.measured = true;
  const c = R.sumiyoshiClicks;
  R.ok = !!R.mounted && R.mounted.total === J.towns.length && R.jsErrors === 0 && c.clicked > 0 && c.panelOpen === c.clicked && Object.values(R.otherWards).every((o) => o.shownNotInGenerated === 0);
} catch (e) { R.fatal = String(e.message || e).slice(0, 300); }
finally { try { await b?.close?.(); } catch { /* noop */ } try { await srv?.close(); } catch { /* noop */ } }
fs.writeFileSync(outFile, JSON.stringify(R, null, 1), { flag: 'wx' }); console.log(JSON.stringify(R, null, 1)); process.exit(R.ok ? 0 : 1);
