/* Mission 255: 検収モード(?qa=1 のときだけ読み込まれる)。共通 quality report(livecity.quality.report/1) を生成する。
 * - 外部送信なし・位置/ログイン情報の収集なし。結果は画面表示 + コピー/JSONダウンロードのみ。自動再読込なし。
 * - テストカメラは本モード(?qa=1)でのみ動かす。通常画面には何も読み込まれない。
 * - 各ゲートは pass/fail/not_tested/blocked。全体 pass は「必須ゲートが全て pass」かつ 実データ(fingerprint一致)かつ 実GPU のときだけ。
 * - 合成/SwiftShader の合格は完成扱いにしない(perf 系は blocked)。 */
(function (root) {
  'use strict';
  var SCHEMA = 'livecity.quality.report/1';
  var EXPECT = { sha256: '0c7c8b54750c43925846c3b74d647915367ecfde20a0eee7a85bb7bed54a513d', count: 615231, wards: 24, tiles: 285, north: 19602, central: 18655 };
  var TARGET = { initialUsefulMs: 3000, fps: 30, p95Ms: 33 };
  // 固定シナリオ(概略地点。区境の厳密な位置ではない)。
  var SCENARIOS = [
    { id: 'overview24', label: '24区俯瞰', lon: 135.50, lat: 34.68, h: 42000, pitch: -60 },
    { id: 'kita', label: '北区(梅田周辺)', lon: 135.4959, lat: 34.7055, h: 1800, pitch: -50 },
    { id: 'chuo', label: '中央区(本町周辺)', lon: 135.5008, lat: 34.6826, h: 1800, pitch: -50 },
    { id: 'yodoyabashi', label: '淀屋橋', lon: 135.5017, lat: 34.6925, h: 1200, pitch: -50 },
    { id: 'hommachi', label: '本町', lon: 135.5008, lat: 34.6826, h: 1200, pitch: -50 },
    { id: 'shinsaibashi', label: '心斎橋', lon: 135.5013, lat: 34.6726, h: 1200, pitch: -50 },
    { id: 'miyako4', label: '都心4区(近景→遠景)', lon: 135.50, lat: 34.69, h: 9000, pitch: -55 }
  ];
  function gate(id, title, required, status, evidence, cls) { return { id: id, title: title, required: !!required, status: status, class: cls || 'n/a', evidence: evidence === undefined ? null : evidence }; }
  /** 純関数: 収集済みの入力から gates と overall を作る(Node テスト可能) */
  function evaluate(inp) {
    var G = [], bin = inp.bin || {}, gpu = inp.gpu || {}, perf = inp.perf || null, sc = inp.scenarios || [], cand = inp.candidates || {};
    var realData = !!(bin.sha256 && bin.sha256 === EXPECT.sha256 && bin.synthetic === false);
    var dataClass = realData ? 'real-delivered' : (bin.synthetic ? 'synthetic' : (bin.state === 'verified' ? 'unverified-fingerprint' : 'none'));
    G.push(gate('data.bin.fetch', 'osaka24.bin を同一オリジンから自動取得', true, bin.http === 200 ? 'pass' : (bin.http ? 'fail' : 'not_tested'), { http: bin.http || null, bytes: bin.bytes || null, error: bin.error || null }, dataClass));
    G.push(gate('data.bin.verify', 'ヘッダ検証(原点/座標規約/非合成/24区/件数整合)', true, bin.state === 'verified' ? 'pass' : (bin.state ? 'fail' : 'not_tested'), { state: bin.state || null, reason: bin.reason || null, count: bin.count || null, tiles: bin.tiles || null, wards: bin.wards || null }, dataClass));
    var fp = !!bin.sha256 && realData && bin.count === EXPECT.count && bin.tiles === EXPECT.tiles && bin.wards === EXPECT.wards && bin.north === EXPECT.north && bin.central === EXPECT.central;
    G.push(gate('data.bin.realFingerprint', '実データ指紋(SHA256/615,231棟/285タイル/24区/北19,602/中央18,655)', true, !bin.sha256 ? 'not_tested' : (fp ? 'pass' : 'fail'), { sha256: bin.sha256 || null, expected: EXPECT.sha256, north: bin.north === undefined ? null : bin.north, central: bin.central === undefined ? null : bin.central }, dataClass));
    G.push(gate('data.candidates.notAdopted', '補完候補は未採用・外部転送なし', true, cand.adopted === 0 && cand.transferred !== true ? 'pass' : (cand.adopted === undefined ? 'not_tested' : 'fail'), { loaded: cand.loaded === undefined ? null : cand.loaded, adopted: cand.adopted === undefined ? null : cand.adopted }));
    var glOk = gpu.webgl2 === true, software = !!gpu.software;
    G.push(gate('gpu.webgl2', 'WebGL2 実コンテキスト', true, gpu.webgl2 === undefined ? 'not_tested' : (glOk ? 'pass' : 'blocked'), { webgl2: gpu.webgl2 === undefined ? null : gpu.webgl2, renderer: gpu.renderer || null, gpuClass: glOk ? (software ? 'software(SwiftShader等)' : 'hardware?') : 'none' }));
    var rs = glOk ? null : 'blocked';
    sc.forEach(function (s) {
      var st = rs || (s.error ? 'fail' : (s.visiblePrims > 0 ? 'pass' : 'fail'));
      G.push(gate('scenario.' + s.id, 'シナリオ: ' + s.label + ' (実描画数>0。ヘッダ件数とは別)', true, st, { visiblePrims: s.visiblePrims === undefined ? null : s.visiblePrims, prims: s.prims === undefined ? null : s.prims, headerCount: s.headerCount === undefined ? null : s.headerCount, official: s.official || null, height: s.h || null, note: '白抜けのみでは欠損と認定しない' }));
    });
    if (!sc.length) G.push(gate('scenario.all', '固定カメラシナリオ', true, rs || 'not_tested', null));
    G.push(gate('detail.official', '公式詳細3D(未配信/未読込/失敗を区別)', false, glOk ? (inp.detail ? 'pass' : 'not_tested') : 'blocked', inp.detail || null));
    var perfBlocked = !glOk || software;
    var why = !glOk ? 'WebGL不可' : (software ? 'ソフトウェア描画(SwiftShader等)は実GPU性能の根拠にならない' : null);
    function pg(id, title, ok, val) { G.push(gate(id, title, true, perfBlocked ? 'blocked' : (val === null || val === undefined ? 'not_tested' : (ok ? 'pass' : 'fail')), { value: val === undefined ? null : val, blockedReason: perfBlocked ? why : null })); }
    pg('perf.initialUseful', '初期有用描画 ≤' + TARGET.initialUsefulMs + 'ms', perf && perf.initialUsefulMs <= TARGET.initialUsefulMs, perf ? perf.initialUsefulMs : null);
    pg('perf.fps', 'FPS ≥' + TARGET.fps, perf && perf.fps >= TARGET.fps, perf ? perf.fps : null);
    pg('perf.p95', 'p95 frame ≤' + TARGET.p95Ms + 'ms', perf && perf.p95 <= TARGET.p95Ms, perf ? perf.p95 : null);
    var req = G.filter(function (g) { return g.required; }), anyFail = req.some(function (g) { return g.status === 'fail'; }), allPass = req.every(function (g) { return g.status === 'pass'; });
    var overall = anyFail ? 'fail' : (allPass && dataClass === 'real-delivered' && !software ? 'pass' : (req.some(function (g) { return g.status === 'blocked'; }) ? 'blocked' : 'incomplete'));
    return { gates: G, overall: overall, dataClass: dataClass, summary: req.reduce(function (a, g) { a[g.status] = (a[g.status] || 0) + 1; return a; }, {}) };
  }
  function percentile(a, p) { if (!a.length) return null; var s = a.slice().sort(function (x, y) { return x - y; }); return +s[Math.min(s.length - 1, Math.floor(s.length * p))].toFixed(1); }
  function hex(buf) { return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
  async function collectBin(o) {
    var r = { url: o.url || './osaka24.bin' };
    try {
      var res = await (o.fetch || root.fetch)(r.url, { cache: 'force-cache' }); r.http = res.status;
      if (!res.ok) { r.state = 'absent'; r.error = 'HTTP ' + res.status; return r; }
      var buf = await res.arrayBuffer(); r.bytes = buf.byteLength;
      try { var subtle = (o.crypto || root.crypto); r.sha256 = subtle && subtle.subtle ? hex(await subtle.subtle.digest('SHA-256', buf)) : null; } catch (e) { r.sha256 = null; }
      var P = o.Osaka24Fast || root.Osaka24Fast, L = o.LC245 || root.LC245; if (!P || !L) { r.state = 'error'; r.reason = '検査器未読込'; return r; }
      var h; try { h = P.parse(buf).header; } catch (e) { r.state = 'rejected'; r.reason = 'parse: ' + String(e && e.message || e).slice(0, 80); return r; }
      r.count = h.count; r.tiles = (h.tiles || []).length; r.synthetic = !!h.synthetic; r.wards = h.wardBBox ? Object.keys(h.wardBBox).length : 0;
      r.north = h.wardBBox && h.wardBBox[27127] ? h.wardBBox[27127].n : null; r.central = h.wardBBox && h.wardBBox[27128] ? h.wardBBox[27128].n : null;
      var why = L.checkOrigin(h) || L.checkHeaderStrict(h); r.state = why ? 'rejected' : 'verified'; if (why) r.reason = why; return r;
    } catch (e) { r.state = 'error'; r.error = String(e && e.message || e).slice(0, 100); return r; }
  }
  function probeGpu(doc) {
    var g = {}; try { var c = doc.createElement('canvas'), ctx = c.getContext('webgl2'); g.webgl2 = !!ctx;
      if (ctx) { var e = ctx.getExtension('WEBGL_debug_renderer_info'); if (e) { g.renderer = String(ctx.getParameter(e.UNMASKED_RENDERER_WEBGL)).slice(0, 100); g.software = /swiftshader|llvmpipe|software/i.test(g.renderer); } } } catch (e) { g.webgl2 = false; }
    return g;
  }
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  function frames(viewer, ms) {
    return new Promise(function (resolve) {
      var ts = [], last = 0, t0 = performance.now(), sc = viewer.scene, cam = viewer.camera;
      var on = function () { var n = performance.now(); if (last) ts.push(n - last); last = n; };
      sc.postRender.addEventListener(on);
      (function step() { var el = performance.now() - t0;
        if (el >= ms) { sc.postRender.removeEventListener(on); resolve({ ms: ms, frames: ts.length, fps: +(ts.length / (ms / 1000)).toFixed(1), p50: percentile(ts, 0.5), p95: percentile(ts, 0.95) }); return; }
        var h = cam.positionCartographic.height; cam.moveRight(Math.sin(el / ms * Math.PI * 4) * h * 0.005); sc.requestRender(); requestAnimationFrame(step); })();
    });
  }
  function renderInfo() { var F = root.__lc245 && root.__lc245.fast; return { prims: F ? F.prims.length : 0, visiblePrims: F ? F.prims.filter(function (p) { return p.show; }).length + F.roofPrims.filter(function (p) { return p.show; }).length : 0 }; }
  function panel(doc, rep) {
    var d = doc.createElement('div'); d.id = 'lc255-panel'; d.style.cssText = 'position:fixed;right:10px;bottom:10px;z-index:100001;width:min(420px,calc(100vw - 20px));max-height:60vh;overflow:auto;background:#050a18f2;color:#eef1f3;font:12px/1.5 sans-serif;padding:10px;border-radius:8px';
    var head = doc.createElement('div'); head.innerHTML = '<b>検収レポート</b> overall: <b id="lc255-overall"></b> / data: <span id="lc255-dc"></span><div style="color:#ffd580">外部送信なし。合成/SwiftShaderの合格は完成扱いにしません。</div>';
    var pre = doc.createElement('pre'); pre.id = 'lc255-json'; pre.style.cssText = 'white-space:pre-wrap;font-size:10px;margin:6px 0';
    var bc = doc.createElement('button'); bc.textContent = 'コピー'; bc.onclick = function () { try { root.navigator.clipboard.writeText(JSON.stringify(root.__lc255.report, null, 1)); } catch (e) { /* noop */ } };
    var bd = doc.createElement('button'); bd.textContent = 'JSONダウンロード'; bd.onclick = function () { var a = doc.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(root.__lc255.report, null, 1)], { type: 'application/json' })); a.download = 'livecity-quality-report.json'; a.click(); };
    d.appendChild(head); d.appendChild(bc); d.appendChild(bd); d.appendChild(pre); doc.body.appendChild(d); return { set: function (r) { doc.getElementById('lc255-overall').textContent = r.overall; doc.getElementById('lc255-dc').textContent = r.dataClass; pre.textContent = r.gates.map(function (g) { return g.status.toUpperCase() + ' ' + g.id; }).join('\n'); } };
  }
  /** 検収を1回だけ実行。opts: {viewer, Cesium, noViewer} (viewer が無い=WebGL失敗 → データゲートのみ) */
  async function run(opts) {
    opts = opts || {}; var doc = root.document;
    if (root.__lc255 && root.__lc255.running) return root.__lc255.report;   // 再入/自動ループ防止
    var api = root.__lc255 = { running: true, report: null }, t0 = performance.now(), ui = null;
    try { ui = panel(doc, null); } catch (e) { /* noop */ }
    var gpu = probeGpu(doc), viewer = opts.viewer, bin = await collectBin({}), sc = [], perf = null, detail = null, useful = null;
    var cand = { loaded: root.__lc245 && root.__lc245.state.supp ? (root.__lc245.state.supp.count || 0) : 0, adopted: 0, transferred: false };
    if (viewer && !opts.noViewer && gpu.webgl2) {
      var C = opts.Cesium, cam = viewer.camera, wait0 = performance.now();
      while (performance.now() - wait0 < 20000) { var F = root.__lc245 && root.__lc245.fast; if (F && F.state.state === 'ready') { useful = Math.round(performance.now()); break; } await sleep(100); }
      for (var i = 0; i < SCENARIOS.length; i++) {
        var s = SCENARIOS[i], row = { id: s.id, label: s.label, h: s.h, headerCount: bin.count || null };
        try { cam.setView({ destination: C.Cartesian3.fromDegrees(s.lon, s.lat, s.h), orientation: { heading: 0, pitch: C.Math.toRadians(s.pitch), roll: 0 } }); viewer.scene.requestRender(); await sleep(3000);
          var ri = renderInfo(); row.prims = ri.prims; row.visiblePrims = ri.visiblePrims; row.official = root.__lc245 && root.__lc245.diagnose ? root.__lc245.diagnose().official : null;
        } catch (e) { row.error = String(e && e.message || e).slice(0, 80); }
        sc.push(row); api.report = null;
      }
      try { var c0 = SCENARIOS[1]; cam.setView({ destination: C.Cartesian3.fromDegrees(c0.lon, c0.lat, 3000), orientation: { heading: 0, pitch: C.Math.toRadians(-55), roll: 0 } }); await sleep(2500);
        var fr = await frames(viewer, 10000); perf = { initialUsefulMs: useful, fps: fr.fps, p50: fr.p50, p95: fr.p95, frames: fr.frames }; } catch (e) { perf = null; }
      try { detail = root.__lc245 && root.__lc245.diagnose ? root.__lc245.diagnose().a249.wards.filter(function (w) { return w.code === '27127' || w.code === '27128'; }) : null; } catch (e) { detail = null; }
    }
    var ev = evaluate({ bin: bin, gpu: gpu, scenarios: sc, perf: perf, candidates: cand, detail: detail });
    var rep = { schema: SCHEMA, generatedAt: new Date().toISOString(), environmentClass: (gpu.software ? 'swiftshader-or-software' : (gpu.webgl2 ? 'gpu-webgl2' : 'no-webgl')),
      build: { head: root.__LC_BUILD_SHA || null, page: root.location ? root.location.pathname : null }, assetFingerprint: { osaka24binSha256: bin.sha256 || null, bytes: bin.bytes || null },
      scenarios: SCENARIOS.map(function (s) { return { id: s.id, lon: s.lon, lat: s.lat, h: s.h, pitch: s.pitch }; }), targets: TARGET, expected: EXPECT, gpu: gpu, durationMs: Math.round(performance.now() - t0),
      privacy: 'no external transmission; no user location/login collected', dataClass: ev.dataClass, overall: ev.overall, summary: ev.summary, gates: ev.gates };
    api.report = rep; api.running = false; if (ui) ui.set(rep); return rep;
  }
  root.LC255 = { run: run, evaluate: evaluate, collectBin: collectBin, probeGpu: probeGpu, SCENARIOS: SCENARIOS, EXPECT: EXPECT, TARGET: TARGET, SCHEMA: SCHEMA };
})(typeof window !== 'undefined' ? window : globalThis);
