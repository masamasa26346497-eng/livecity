/* Mission 254: Cesium Viewer 初期化(WebGL)失敗時の診断と、WebGL から独立した osaka24.bin 軽量診断。
 * - WebGL1 への降格・GPU 設定の無断変更・描画成功の偽装はしない。失敗したら理由と再試行/対応環境を表示し、待機表示を止める。
 * - bin 診断は WebGL 失敗時だけ実行(初期化成功時は既存の統合ローダーが取得するので二重ダウンロードしない)。検証は既存 Osaka24Fast.parse と LC245 の検査を再利用。
 * - 「描画済み」とは決して表示しない(ヘッダ検証のみ)。 */
(function (root) {
  'use strict';
  var FOCUS = { 27127: '北区(期待19602)', 27128: '中央区(期待18655)' };
  /** 各コンテキスト種別が作れるかを調べる(本体の設定は変えない。診断用の使い捨て canvas)。 */
  function probeWebgl(doc) {
    var out = {};
    [['webgl2', {}], ['webgl', {}], ['webgl2-noCaveat', { failIfMajorPerformanceCaveat: false }], ['webgl2-failIfCaveat', { failIfMajorPerformanceCaveat: true }]].forEach(function (p) {
      try { var c = doc.createElement('canvas'); var ctx = c.getContext(p[0].split('-')[0], p[1]); out[p[0]] = !!ctx; if (ctx && ctx.getExtension) { var e = ctx.getExtension('WEBGL_debug_renderer_info'); if (e && !out.renderer) out.renderer = String(ctx.getParameter(e.UNMASKED_RENDERER_WEBGL)).slice(0, 120); } } catch (e) { out[p[0]] = 'error:' + String(e && e.message || e).slice(0, 60); }
    });
    return out;
  }
  function classify(p) {
    if (p.webgl2 === false && p.webgl === true) return 'WebGL2 のみ失敗(WebGL1 は可)。Cesium 1.121 は WebGL2 が必要なため、WebGL1 への降格はしません。';
    if (p.webgl2 === false && p.webgl === false) return 'このブラウザ/環境では WebGL コンテキストを作れません(GPU 無効・ハードウェアアクセラレーション OFF・仮想/リモート環境など)。';
    if (p['webgl2-failIfCaveat'] === false && p['webgl2-noCaveat'] === true) return 'ソフトウェアレンダリング(SwiftShader 等)の可能性。本体は failIfMajorPerformanceCaveat を指定していません。';
    if (p.webgl2 === true) return '診断用 canvas では WebGL2 を作れます。本体 Viewer 生成時の別要因(コンテキスト数上限・GPU プロセス異常・メモリ)の可能性があります。';
    return '原因を特定できません。';
  }
  /** WebGL 非依存の bin 診断。HTTP/サイズ/ヘッダ/24区件数/不正データ拒否。描画済みとは言わない。 */
  async function probeBin(o) {
    o = o || {}; var url = o.url || './osaka24.bin', r = { url: url, rendered: false, note: 'ヘッダ検証のみ。描画は確認していません。' };
    try {
      var res = await (o.fetch || root.fetch)(url, { cache: 'force-cache' }); r.http = res.status;
      if (!res.ok) { r.state = res.status === 401 || res.status === 403 ? 'auth' : 'absent'; r.error = 'HTTP ' + res.status; return r; }
      var buf = await res.arrayBuffer(); r.bytes = buf.byteLength;
      var P = o.Osaka24Fast || root.Osaka24Fast; if (!P) throw new Error('Osaka24Fast(parse) 未読込');
      var parsed; try { parsed = P.parse(buf); } catch (e) { r.state = 'rejected'; r.error = 'bin 不正: ' + String(e && e.message || e).slice(0, 80); return r; }
      var h = parsed.header, L = o.LC245 || root.LC245; r.count = h.count; r.tiles = (h.tiles || []).length; r.synthetic = !!h.synthetic;
      var why = L ? (L.checkOrigin(h) || L.checkHeaderStrict(h)) : '検査器(LC245)未読込';
      if (why) { r.state = 'rejected'; r.error = why; return r; }
      r.state = 'verified'; r.wards = Object.keys(h.wardBBox).length; r.focus = {};
      Object.keys(FOCUS).forEach(function (k) { r.focus[k] = { name: FOCUS[k], count: h.wardBBox[k] ? h.wardBBox[k].n : null }; });
      return r;
    } catch (e) { r.state = 'error'; r.error = String(e && e.message || e).slice(0, 120); return r; }
  }
  function loadScript(src, doc) { return new Promise(function (res) { var s = doc.createElement('script'); s.src = src; s.onload = function () { res(true); }; s.onerror = function () { res(false); }; doc.head.appendChild(s); }); }
  function row(t) { return '<div style="margin:2px 0">' + t + '</div>'; }
  function esc(s) { return String(s).replace(/[&<>]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]; }); }
  /** 失敗表示。待機表示(#lc-loading)を止めてエラーに切替える。 */
  function show(doc, info) {
    var ld = doc.getElementById('lc-loading'), msg = doc.getElementById('lc-loading-msg');
    if (ld) { ld.classList.add('err'); var bar = ld.querySelector('.bar'); if (bar) bar.style.display = 'none'; }
    var html = row('<b style="color:#ff8a8a">地図を表示できません: WebGL の初期化に失敗しました</b>') + row(esc(info.error)) + row('原因の推定: ' + esc(info.cause)) +
      row('WebGL 診断: ' + esc(JSON.stringify(info.webgl))) +
      row('対応環境: ハードウェアアクセラレーションが有効な Chrome / Edge / Firefox の最新版(WebGL2 対応 GPU)。リモート/仮想環境では GPU が使えない場合があります。') +
      '<div style="margin:6px 0"><button id="lc254-retry">再試行(再読込)</button></div><div id="lc254-bin" style="font-size:11px;color:#ffd580">bin 診断を実行中…</div>';
    if (msg) { msg.innerHTML = html; } else { var d = doc.createElement('div'); d.id = 'lc254-panel'; d.style.cssText = 'position:fixed;inset:60px 20px auto 20px;z-index:99999;background:#050a18f2;color:#eef1f3;font:13px/1.5 sans-serif;padding:14px;border-radius:8px'; d.innerHTML = html; doc.body.appendChild(d); }
    var b = doc.getElementById('lc254-retry'); if (b) b.onclick = function () { root.location.reload(); };
  }
  function showBin(doc, r) {
    var el = doc.getElementById('lc254-bin'); if (!el) return;
    var t = 'bin診断(描画は未確認): ' + (r.state === 'verified' ? '検証OK ' + r.count.toLocaleString() + '棟 / ' + r.tiles + 'タイル / ' + r.wards + '区 / 北区 ' + r.focus[27127].count + ' / 中央区 ' + r.focus[27128].count
      : r.state === 'absent' ? 'この配信に osaka24.bin は同梱されていません(' + r.error + ')' : r.state === 'auth' ? '認証が必要です(' + r.error + ')' : '拒否/エラー: ' + r.error) +
      '。詳細タイルの manifest と補完候補(未採用)は、WebGL 失敗時には確認していません。';
    el.textContent = t; el.style.color = r.state === 'verified' ? '#9fe6a0' : '#ff8a8a';
  }
  /** Viewer を生成する。失敗時は診断表示・bin 診断を行い、元のエラーを再 throw して以降の描画処理を止める(偽の成功にしない)。 */
  function createViewer(Cesium, id, opts, env) {
    env = env || {}; var doc = env.document || root.document;
    try { return new Cesium.Viewer(id, opts); }
    catch (e) {
      var webgl = probeWebgl(doc), info = { error: String(e && e.message || e).slice(0, 200), webgl: webgl, cause: classify(webgl) };
      root.__lc254 = { webglFailed: true, info: info, bin: null, rendered: false };
      try { console.error('[254] Cesium Viewer 初期化失敗', e, webgl); } catch (x) { /* noop */ }
      try { show(doc, info); } catch (x) { /* noop */ }
      (async function () {
        var ok = root.Osaka24Fast || await loadScript('osaka24-fast.js', doc);
        if (!root.LC245) await loadScript('mission245-shared-city.js', doc);
        var r = await probeBin({}); root.__lc254.bin = r; try { showBin(doc, r); } catch (x) { /* noop */ }
        if (/[?&]qa=1(&|$)/.test(String(root.location && root.location.search))) { await loadScript('mission255-qa.js', doc); if (root.LC255) root.LC255.run({ noViewer: true }); }   // 255: WebGL 失敗でもデータゲートのみ記録(描画/性能は blocked)
        return ok;
      })();
      throw e;
    }
  }
  root.LC254 = { createViewer: createViewer, probeWebgl: probeWebgl, classify: classify, probeBin: probeBin, show: show, showBin: showBin };
})(typeof window !== 'undefined' ? window : globalThis);
