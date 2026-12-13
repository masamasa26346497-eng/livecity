#!/usr/bin/env node
// 河川線から --within m 以内の補完候補を、実Chrome + 本体HTML(loopback) で1棟ずつ訪問し、画面投影・河川の描画位置・pick・実クリックを測る。
//   node tools/supplement/verify-river-sites-browser.mjs --pr74-root . --overlay-dir <merged overlay> --layers-dir public/mission37c-layers/osaka-sumiyoshi-9tile --out <新規json> [--within 50] [--max-sites N]
// 出力は集計のみ（ID・座標・形状・スクリーンショットは保存しない）。同時に、ネットワーク要求を「補完overlay / 既存建物タイル / 道路河川レイヤー / Cesium / その他」に分けて集計し、
// 4xx/5xx はパス種別(数字を # に畳む)・ステータス・件数で記録する（Issue #77: 既存3Dタイルの4xx/5xx切り分け）。
// 河川画面整合の指標（座標補正はしない。znorth-neg-v1 のまま本体の変換で投影）:
//   ppm=画面px/m（建物重心と+10m点の投影から）、期待px距離=河川最近点までの実距離(m)×ppm、実測px距離=投影点間の距離、比=実測/期待（1.0付近なら投影一貫）。
//   河川描画px=河川最近点の周囲(±4px)に本体の河川線色(青系)が描かれているか（canvas読み戻し）。
import fs from 'node:fs';
import path from 'node:path';
import { createOverlayServer } from './local-overlay-server.mjs';
import { launchBrowser } from '../lib/cdp-browser.js';

const a = process.argv.slice(2);
const opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const pr74 = opt('pr74-root'), ovDir = opt('overlay-dir'), lyDir = opt('layers-dir'), outFile = opt('out');
const WG = opt('wardgroups', '0') === '1', STRIDE = Number(opt('stride', 0));
const W = Number(opt('within', 50)), MAXS = Number(opt('max-sites', 1e9)), ALT = Number(opt('altitude', 150));
if (!pr74 || !ovDir || !lyDir || !outFile) { console.error('usage: --pr74-root --overlay-dir --layers-dir --out <new.json> [--within 50] [--max-sites N] [--altitude 150]'); process.exit(2); }
if (fs.existsSync(outFile)) { console.error('refusing to overwrite ' + outFile); process.exit(2); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rd = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

// ---- 河川近接候補の選定（select-river-sites.mjs と同じ幾何）。メモリ内のみ。
const water = rd(path.join(lyDir, 'waterways.json')).features.filter((f) => f.kind === 'line' && Array.isArray(f.p));
const seg = (px, pz, [x1, z1], [x2, z2]) => { const dx = x2 - x1, dz = z2 - z1, l = dx * dx + dz * dz; let t = l ? ((px - x1) * dx + (pz - z1) * dz) / l : 0; t = Math.max(0, Math.min(1, t)); const qx = x1 + t * dx, qz = z1 + t * dz; return { d: Math.hypot(px - qx, pz - qz), qx, qz }; };
const nearest = (x, z) => { let best = { d: Infinity }; for (const f of water) for (let i = 0; i + 1 < f.p.length; i++) { const s = seg(x, z, f.p[i], f.p[i + 1]); if (s.d < best.d) best = s; } return best; };
const man = rd(path.join(ovDir, 'manifest.json'));
let sites = [], totalCand = 0;
for (const t of man.tiles) for (const b of rd(path.join(ovDir, t.file)).buildings) {
  const polys = Array.isArray(b.polys) ? b.polys : Array.isArray(b.fp) ? [[b.fp]] : null; if (!polys || b.diagnostic) continue; totalCand++;
  const r = polys[0][0]; let x = 0, z = 0; for (const p of r) { x += p[0]; z += p[1]; } x /= r.length; z /= r.length;
  const n = nearest(x, z); if (n.d > W) continue;
  const pts = [{ x, z }]; for (const p of r.slice(0, 24)) pts.push({ x: x + (p[0] - x) * 0.7, z: z + (p[1] - z) * 0.7 });
  sites.push({ id: b.id, x, z, riverX: n.qx, riverZ: n.qz, d: n.d, pts });
}
sites.sort((p, q) => p.d - q.d); if (STRIDE > 0) sites = sites.filter((_, i) => i % STRIDE === 0); sites = sites.slice(0, MAXS);

const R = { measured: false, ok: false, dataKind: 'real-after-citygml-recheck', browser: null, webgl: null, jsErrors: 0, within: W, altitudeM: ALT, totalCandidates: totalCand, riverLines: water.length, sites: sites.length, checks: {}, note: 'aggregates only; software GL; 座標補正なし(znorth-neg-v1)' };
let b, srv;
try {
  srv = createOverlayServer({ pr74Public: path.join(pr74, 'public'), overlayDir: ovDir, evalBbox: [135.4928, 34.6047, 135.4972, 34.6083] });
  const port = await srv.listen(0);
  b = await launchBrowser({ width: 1280, height: 800 }); R.browser = b.version;
  const page = b.page, ev = (js) => page.evaluate(js);
  // ---- ネットワーク集計（種別別）。URL本体は保存せず、パス種別(数字→#)だけ。
  const kind = (u) => { const p = u.pathname; if (u.hostname !== '127.0.0.1' && u.hostname !== 'localhost') return 'external:' + u.hostname; if (p.startsWith('/__lc_data/')) return 'supplement-overlay'; if (p.startsWith('/__lc_layer/') || p.startsWith('/__lc_overlay/')) return 'supplement-code'; if (/\/map-data\/osaka-city\/buildings\//.test(p)) return 'existing-buildings'; if (/\/ext-3dtiles\//.test(p) || /tileset\.json$|\.b3dm$|\.glb$|\.cmpt$/.test(p)) return 'existing-3dtiles-other'; if (/mission37c-layers|\/layers\//.test(p)) return 'road-river-layers'; return 'other-static'; };
  const shape = (p) => p.replace(/\d+/g, '#').slice(0, 80);
  const urls = new Map(), net = {};
  const bump = (k, st, p) => { const o = (net[k] = net[k] || { total: 0, ok: 0, byStatus: {}, errorPaths: {} }); o.total++; if (st >= 400 || st === 0) { o.byStatus[st] = (o.byStatus[st] || 0) + 1; const s = st + ' ' + shape(p); if (Object.keys(o.errorPaths).length < 12 || o.errorPaths[s]) o.errorPaths[s] = (o.errorPaths[s] || 0) + 1; } else o.ok++; };
  await page.send('Network.enable');
  page.on('Network.requestWillBeSent', (p) => { urls.set(p.requestId, p.request.url); });
  page.on('Network.responseReceived', (p) => { try { const u = new URL(p.response.url); bump(kind(u), p.response.status, u.pathname); } catch { /* noop */ } });
  page.on('Network.loadingFailed', (p) => { try { const u = new URL(urls.get(p.requestId)); bump(kind(u), 0, u.pathname); } catch { /* noop */ } });
  page.on('Runtime.exceptionThrown', () => { R.jsErrors++; });
  await page.send('Page.navigate', { url: `http://127.0.0.1:${port}/${WG ? '?wardgroups=1&wgdebug=1' : ''}` });
  let up = false;
  for (let i = 0; i < 150; i++) { await sleep(1000); if (await ev('!!window.__lcSupplement').catch(() => false)) { up = true; break; } }
  if (!up) throw new Error('overlay client did not start');
  R.measured = true;
  R.webgl = await ev("(() => { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); })()");
  for (let i = 0; i < 120; i++) { if ((await ev('window.__lcDiag && window.__lcDiag.clientStage')) === 'auto-enabled' && (await ev('window.__lcSupplement.layer.state')) === 'ready') break; await sleep(500); }
  R.checks.autoEnabled = (await ev('window.__lcDiag && window.__lcDiag.clientStage')) === 'auto-enabled';
  R.checks.native = await ev('!!(window.__lcDiag && window.__lcDiag.native)');
  if (WG) { // ?wardgroups=1: 住吉区(27120)を含む地域グループを本体自身の wgSelect で選択し、既存建物・道路河川の遅延ロードを待つ（供給は補完と独立）
    R.checks.wg = { hasDebugApi: await ev('!!window.__lcWG'), groupId: null, state: null };
    try {
      const gl = JSON.parse(await ev('JSON.stringify(Array.from(document.querySelectorAll("button[data-group]")).map((b) => ({ id: b.dataset.group, t: b.textContent })))')); R.checks.wg.groupButtons = gl.length;
      const gid = (gl.find((g) => /住吉/.test(g.t)) || {}).id || null;
      R.checks.wg.groupId = gid ? 'resolved' : null;
      if (gid) { await ev(`window.__lcWG.select(${JSON.stringify(gid)})`); for (let i = 0; i < 90; i++) { await sleep(1000); const sn = JSON.parse(await ev('JSON.stringify({ s: window.__lcWG.snapshot().state, b: window.__lcWG.snapshot().firstBuildingMs, l: window.__lcWG.snapshot().loadedWards })')); R.checks.wg.state = sn.s; R.checks.wg.firstBuildingMs = sn.b; R.checks.wg.loadedWardCount = (sn.l || []).length; if (sn.b != null) break; } }
      R.checks.wg.supplementStateAfterSelect = await ev('window.__lcSupplement.layer.state');
    } catch (e) { R.checks.wg.error = String(e.message).slice(0, 120); }
  }
  // 既存の道路・河川レイヤーを本体の経路で読み込む（区選択→本体が mission37c-layers を取得）。住吉区(27120)。
  R.checks.wardSelected = await ev(`(() => { const s = document.querySelector('#wgSelect, select'); return !!s; })()`);

  const flyTo = async (x, z, alt) => {
    await ev(`(() => { const C = Cesium, v = window.__lcViewer, c = C.Cartographic.fromCartesian(window.__lcSupplement.toCart(${x}, ${z}, 0)); v.camera.setView({ destination: C.Cartesian3.fromRadians(c.longitude, c.latitude, ${alt}), orientation: { heading: 0, pitch: C.Math.toRadians(-90), roll: 0 } }); try { window.__lcSupplement.syncView(); } catch (e) {} })()`);
    for (let i = 0; i < 40; i++) { await sleep(500); const s1 = JSON.parse(await ev('JSON.stringify(window.__lcSupplement.layer.stats)')); if (s1.inflight === 0 && s1.built > 0) break; }
    const f = await ev('window.__lcViewer.scene.frameState.frameNumber');
    for (let i = 0; i < 30; i++) { if ((await ev('window.__lcViewer.scene.frameState.frameNumber')) >= f + 4) break; await sleep(300); }
  };
  // 投影・河川描画位置・読み戻し（同一タスク内で render→drawImage）。
  const measure = (s) => ev(`(() => { const C = Cesium, v = window.__lcViewer, ST = C.SceneTransforms, fn = ST.worldToWindowCoordinates || ST.wgs84ToWindowCoordinates, S = window.__lcSupplement;
    const P = (x, z) => fn.call(ST, v.scene, S.toCart(x, z, 0)); const b = P(${s.x}, ${s.z}), r = P(${s.riverX}, ${s.riverZ}), e = P(${s.x + 10}, ${s.z});
    if (!b || !r || !e) return { projected: false };
    const ppm = Math.hypot(e.x - b.x, e.y - b.y) / 10, pxd = Math.hypot(r.x - b.x, r.y - b.y), expd = ${s.d} * ppm;
    const cv = v.scene.canvas; v.scene.render(); const c2 = document.createElement('canvas'); c2.width = cv.width; c2.height = cv.height; const g = c2.getContext('2d'); g.drawImage(cv, 0, 0);
    const sc = cv.width / cv.getBoundingClientRect().width; let water = 0, nonBg = 0, n = 0;
    const scan = (p, R2) => { let w = 0; for (let dy = -R2; dy <= R2; dy++) for (let dx = -R2; dx <= R2; dx++) { const X = Math.round((p.x + dx) * sc), Y = Math.round((p.y + dy) * sc); if (X < 0 || Y < 0 || X >= cv.width || Y >= cv.height) continue; const d = g.getImageData(X, Y, 1, 1).data; if (d[2] > d[0] + 40 && d[2] > d[1] + 10 && d[2] > 140) w++; } return w; };
    water = scan(r, 4);
    // 建物と河川の間の線分上で、河川色ピクセルが現れる位置(河川点から建物側へのpx)を調べる＝河川帯の幅の目安
    return { projected: true, ppm: +ppm.toFixed(3), pxd: +pxd.toFixed(2), expd: +expd.toFixed(2), ratio: expd > 0 ? +(pxd / expd).toFixed(4) : null, riverPixelsNearRiverPoint: water, onScreen: b.x >= 0 && b.y >= 0 && b.x < cv.getBoundingClientRect().width && b.y < cv.getBoundingClientRect().height && r.x >= 0 && r.y >= 0 && r.x < cv.getBoundingClientRect().width && r.y < cv.getBoundingClientRect().height }; })()`);
  const findHit = (pts, wantId) => ev(`(() => { const C = Cesium, v = window.__lcViewer, ST = C.SceneTransforms, fn = ST.worldToWindowCoordinates || ST.wgs84ToWindowCoordinates, cv = v.scene.canvas, rc = cv.getBoundingClientRect(); let proj = 0, mism = 0, off = 0, occ = 0, free = 0; const want = ${JSON.stringify(wantId)};
    const reach = (x, y) => { const X = rc.left + x, Y = rc.top + y; if (x < 0 || y < 0 || x >= rc.width || y >= rc.height) return 'off'; const el = document.elementFromPoint(X, Y); return el === cv ? 'ok' : 'occ'; };
    for (const t of ${JSON.stringify(pts)}) { const w = window.__lcSupplement.toCart(t.x, t.z, 0); const p = fn.call(ST, v.scene, w); if (!p) continue; proj++;
      for (let dy = -10; dy <= 10; dy += 2) for (let dx = -10; dx <= 10; dx += 2) { const r0 = reach(p.x + dx, p.y + dy); if (r0 === 'off') { off++; continue; } if (r0 !== 'ok') { occ++; continue; } free++;
        const q = v.scene.pick(new C.Cartesian2(p.x + dx, p.y + dy)); const rec = q && window.__lcSupplement.pickRecord(q); if (rec) { if (rec.id === want) return { proj, mism, off, occ, free, x: p.x + dx, y: p.y + dy }; mism++; } } }
    return { proj, mism, off, occ, free, x: null, y: null }; })()`);

  const res = { visited: 0, projected: 0, onScreen: 0, riverDrawnNearRiverPoint: 0, picked: 0, canvasReachable: 0, panelOk: 0, idMatch: 0, skipped: { offscreen: 0, occluded: 0, pickMiss: 0, timeout: 0, other: 0 }, ratios: [], dists: [] };
  for (const s of sites) {
    res.visited++;
    try {
      await flyTo((s.x + s.riverX) / 2, (s.z + s.riverZ) / 2, ALT);
      const m = await measure(s);
      if (m.projected) { res.projected++; if (m.onScreen) res.onScreen++; if (m.riverPixelsNearRiverPoint > 0) res.riverDrawnNearRiverPoint++; if (m.ratio != null) res.ratios.push(m.ratio); res.dists.push(+s.d.toFixed(1)); }
      // クリックは建物の真上へ寄せて測る（中点視点では建物が端に寄るため）
      await flyTo(s.x, s.z, ALT);
      const f = await Promise.race([findHit(s.pts, s.id), sleep(60000).then(() => { throw new Error('per-target-timeout'); })]);
      if (f.x === null) { if (f.proj === 0 || (f.free === 0 && f.occ === 0)) res.skipped.offscreen++; else if (f.free === 0) res.skipped.occluded++; else res.skipped.pickMiss++; continue; }
      res.picked++;
      const pg = await ev(`(() => { const c = window.__lcViewer.scene.canvas, r = c.getBoundingClientRect(), X = r.left + ${f.x}, Y = r.top + ${f.y}, el = document.elementFromPoint(X, Y); return { X, Y, isCanvas: el === c }; })()`);
      if (!pg.isCanvas) { res.skipped.occluded++; continue; }
      res.canvasReachable++;
      await ev('window.__mission37g.supplementClick = null; document.getElementById("lc-usage").textContent = ""; document.getElementById("lb-note").textContent = ""');
      for (const ty of ['mouseMoved', 'mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type: ty, x: pg.X, y: pg.Y, button: ty === 'mouseMoved' ? 'none' : 'left', clickCount: ty === 'mouseMoved' ? 0 : 1 });
      await sleep(500);
      const got = await ev('(() => { const s = window.__mission37g.supplementClick; return s ? { id: s.id, text: ["lc-usage", "lb-ward", "lb-h", "lb-note"].map((k) => document.getElementById(k).textContent).join(" | ") } : null; })()');
      if (got) { if (got.id === s.id) res.idMatch++; if (/補完建物（PLATEAU未収録の候補）/.test(got.text) && /出典:/.test(got.text)) res.panelOk++; }
    } catch (err) { if (/timeout/.test(String(err.message))) res.skipped.timeout++; else res.skipped.other++; }
  }
  const q = (arr, f) => { const s = [...arr].sort((x, y) => x - y); return s.length ? +s[Math.min(s.length - 1, Math.floor(f * s.length))].toFixed(4) : null; };
  R.checks.river = { ...res, ratios: undefined, dists: undefined, ratioMin: q(res.ratios, 0), ratioP50: q(res.ratios, 0.5), ratioMax: q(res.ratios, 0.999), distP50m: q(res.dists, 0.5), distMinM: q(res.dists, 0) };
  // 本体の河川レイヤーが同一画面で描画されているか（河川色ピクセルが1点も無い場合は「河川レイヤー未描画」を示す）。
  R.checks.riverRenderedInAnyView = res.riverDrawnNearRiverPoint > 0;
  R.network = net;
  if (WG) { try { const sn = JSON.parse(await ev('JSON.stringify(window.__lcWG.snapshot())')); R.checks.wg.final = { state: sn.state, loadedWards: (sn.loadedWards || []).length, loadedTilesets: sn.loadedTilesets, lastError: sn.lastError || null }; R.checks.wg.supplementStateEnd = await ev('window.__lcSupplement.layer.state'); } catch (e) { R.checks.wg.finalError = String(e.message).slice(0, 100); } }
  R.ok = !!R.webgl && R.checks.autoEnabled && R.jsErrors === 0 && res.visited === sites.length && res.picked === sites.length && res.panelOk === res.picked;
} catch (e) { R.fatal = String(e.message || e).slice(0, 300); }
finally { try { await b?.close?.(); } catch { /* noop */ } try { await srv?.close(); } catch { /* noop */ } }
fs.writeFileSync(outFile, JSON.stringify(R, null, 1), { flag: 'wx' });
console.log(JSON.stringify(R, null, 1));
process.exit(R.ok ? 0 : 1);
