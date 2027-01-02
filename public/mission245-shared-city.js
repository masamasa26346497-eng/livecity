/* Mission 245: 従来 Cesium 本体(mission37g-osaka-24ward-mvp.html)へ #75 遠景ビン層 / #77 補完候補ローダーを接続する最小アダプタ。
 * 独立 Viewer は作らない。本体の viewer をそのまま渡して使う。すべて opt-in (既定では何も読み込まない)。
 *   ?sharedcity=1   遠景の簡略3D(osaka24.bin・回転矩形近似)を既存 Viewer に重ねる。bin が無い/壊れている/座標規約が違う場合は何も追加せず「未接続」を表示。
 *                   ?sharedbin=<url> で bin の場所を変更(既定 ./osaka24.bin)。?atlas=1 で遠景だけ Canvas atlas(比較用)。
 *   ?sharedcity=1&sharedlocal=1  bin を URL fetch せず、端末内ファイル選択(FileReader・送信/保存なし)で読む。ヘッダ/原点/非合成/24区/件数を検証。解除・再読込可。(&allowsynth=1 は試験専用)
 *   ?supp=1         補完候補(livecity-supplement-export-v1・publishable=false)の端末内ローカル確認モード。ファイルは FileReader のみ(送信・保存なし)。
 * 二重描画回避: 本体が選択区の公式3D(allSets)を表示している間は遠景を隠す(suppress)。全体に戻すと遠景が再表示される。
 * 座標: 本体 PROJ と同一でなければ bin/補完とも拒否する(一律オフセットによる補正はしない)。 */
(function (root) {
  'use strict';
  var PROJ = { clat: 34.604208, clon: 135.525020, mpd: 111320 };
  var EPS = 1e-6;
  function flags(search) {
    var q = new URLSearchParams(search || '');
    var sp = q.get('sharedcity');
    return { shared: sp === '1' || sp === null, auto: sp === null, supp: q.get('supp') === '1', atlas: q.get('atlas') === '1', local: q.get('sharedlocal') === '1', allowSynth: q.get('allowsynth') === '1', bin: q.get('sharedbin') || './osaka24.bin' };
  }
  /** bin ヘッダーが本体の投影(原点・mpd・規約)と一致するか。不一致なら理由を返す(位置ずれ防止のため拒否)。 */
  function checkOrigin(h, P) {
    P = P || PROJ;
    if (!h || !h.origin) return 'origin なし';
    if (h.coordinateConvention !== 'znorth-neg-v1') return '座標規約が znorth-neg-v1 ではありません';
    var o = h.origin;
    if (!(Math.abs(o.centerLat - P.clat) < EPS && Math.abs(o.centerLon - P.clon) < EPS && o.metersPerDegree === P.mpd)) return '原点/縮尺が本体の投影と一致しません';
    return null;
  }
  /** 247: 端末内選択用の厳格検査(形状データ不要。ヘッダのメタ情報のみ): 非合成・24区・件数・タイル整合 */
  function checkHeaderStrict(h, opt) {
    opt = opt || {};
    if (h.synthetic && !opt.allowSynthetic) return '合成データ(synthetic=true)は受け付けません（試験用 allowsynth=1 のみ）';
    if (!h.wardBBox || Object.keys(h.wardBBox).length !== 24) return '24区すべての建物を含むbinではありません';
    var n = 0; for (var k in h.wardBBox) n += h.wardBBox[k].n;
    if (n !== h.count) return '区別件数の合計がヘッダ件数と一致しません';
    if (!(h.count > 0) || !h.tiles || !h.tiles.length) return '建物/タイルがありません';
    return null;
  }
  function loadScript(src) {
    return new Promise(function (res, rej) {
      var s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = function () { rej(new Error('script 読込失敗: ' + src)); };
      document.head.appendChild(s);
    });
  }
  function init(o) {
    var f = flags(o.search !== undefined ? o.search : (root.location && root.location.search));
    var st = { shared: { requested: f.shared, state: f.shared ? 'loading' : 'off', error: null, count: 0, originCheck: null, suppressed: false, bytes: 0 },
               supp: { requested: f.supp, state: f.supp ? 'loading' : 'off', error: null }, version: 1 };
    var api = { state: st, fast: null, supp: null, flags: f, viewer: o.viewer };
    root.__lc245 = api;
    var notice = null;
    function say(t) {   // 1行の小さな状態表示(出典バナー等と重ならない位置)。未接続/失敗を隠さない
      if (!notice) { notice = document.createElement('div'); notice.id = 'lc245-note';
        notice.style.cssText = 'position:fixed;left:280px;top:60px;z-index:31;max-width:340px;background:#050a18e6;color:#ffd580;font:11px/1.4 sans-serif;padding:3px 8px;border-radius:6px;pointer-events:none';
        document.body.appendChild(notice); }
      notice.textContent = t; notice.style.display = t ? '' : 'none';
    }
    /** 248: 「建物が欠ける」原因の切り分け用(実データ不足/変換/配信/描画を分ける)。診断コピー用に JSON 化可能 */
    api.diagnose = function () { var F = api.fast, fs = F && F.state || {}, cam = null;
      try { cam = Math.round(o.viewer.camera.positionCartographic.height); } catch (e) { /* noop */ }
      var cp = null, wb = null, hdr = null; try { var c = o.viewer.camera.positionCartographic; cp = { lon: +(c.longitude * 180 / Math.PI).toFixed(5), lat: +(c.latitude * 180 / Math.PI).toFixed(5), h: Math.round(c.height), pitchDeg: +(o.viewer.camera.pitch * 180 / Math.PI).toFixed(1) }; } catch (e) { /* noop */ }
      try { hdr = F && F.data && F.data.header; } catch (e) { /* noop */ }
      var fl = root.location ? root.location.search : '';   // 249: 旧URLからフラグが落ちていないか
      var flags = {}; ['lod2', 'lod2ov', 'wardgroups', 'sharedcity', 'sharedlocal', 'supp', 'o24hide', 'nobuiltin', 'ext45'].forEach(function (k) { flags[k] = new RegExp('[?&]' + k + '(=|&|$)').test(fl); });
      var wardBin = null; if (hdr && hdr.wardBBox) { wardBin = {}; Object.keys(hdr.wardBBox).forEach(function (k) { wardBin[k] = hdr.wardBBox[k].n; }); }
      var focus = { 27127: '北区', 27128: '中央区' };
      var off = o.officialState ? o.officialState() : null;
      var a249 = { schema: 'livecity.area.diagnose/249', camera: cp, flags: flags,
        note: 'binHeaderCount=binの既知件数。描画棟数(visiblePrims/prims)とは別。候補の区分は未実施(元輪郭が無いため推測で分類しない)',
        focus: Object.keys(focus).map(function (k) { return { code: k, name: focus[k], binHeaderCount: wardBin ? (wardBin[k] === undefined ? null : wardBin[k]) : null, hiddenInFar: (fs.hiddenWards || []).indexOf(k) >= 0, official: off ? (off[k] || 'なし(未マウント)') : null }; }),
        binHeaderTotal: hdr ? hdr.count : null, wardBinCounts: wardBin };
      // 253: 区ごとに bin / 公式詳細 / 候補 を別表示。欠損回避優先(遠景を隠す=hiddenInFar のときだけ bin を出していない)
      var suppAdopted = 0, suppLoaded = (st.supp && st.supp.count) || 0;
      a249.wards = wardBin ? Object.keys(wardBin).sort().map(function (k) { var ofc = off && off[k] || null, hid = (fs.hiddenWards || []).indexOf(k) >= 0;
        return { code: k, bin: wardBin[k], detail: ofc ? { entries: ofc.entries || 0, loaded: ofc.loaded || 0 } : null, candidatesAdopted: suppAdopted,
          binDisplayed: !hid, verdict: hid ? 'bin非表示(o24hide=ward)' : (ofc && ofc.loaded > 0 ? 'bin表示+公式詳細あり(二重描画の可能性。欠損なし)' : (ofc ? 'bin表示のみ(公式詳細は未読込/失敗でも建物は残る)' : 'bin表示のみ(公式詳細は未マウント)')) }; }) : [];
      a249.candidates = { loadedCount: suppLoaded, adopted: suppAdopted, note: '候補は件数のみ。区分・採用なし(権利未確認・外部転送なし)' };
      a249.official256 = (typeof window !== 'undefined' && window.LC256) ? window.LC256.state() : null;
      a249.detailSource = { kind: 'same-origin ext-3dtiles/index.json (build-cloud-preview が生成)', externalPublicUrlInCode: false, note: '公式公開URLはコード内に無く推測もしない。private release は認証を迂回しない' };
      return { a249: a249, schema: 'livecity.shared.diagnose/1', shared: { state: st.shared.state, count: st.shared.count, tiles: st.shared.tiles, error: st.shared.error, rejected: st.shared.rejected || null, synthetic: st.shared.synthetic || false },
        render: { mode: fs.mode, hideInDetail: fs.hideInDetail, far: fs.farLod || false, prims: F ? F.prims.length : 0, roofPrims: F ? F.roofPrims.length : 0, visiblePrims: F ? F.prims.filter(function (p) { return p.show; }).length + F.roofPrims.filter(function (p) { return p.show; }).length : 0, rebuilds: fs.rebuilds || 0, hiddenWards: fs.hiddenWards || [], detailIn: 5500, detailOut: 7500, cameraHeightM: cam },
        official: o.officialState ? o.officialState() : null,
        supp: { state: st.supp.state, error: st.supp.error, adopted: 0, note: '補完候補は未採用・ライセンス未確認。LODに連動して隠さない' },
        hideMode: (root.location && /[?&]o24hide=ward/.test(root.location.search)) ? 'ward(opt-in)' : 'none(既定:遠景を残す)' }; };
    var suppressFn = o.suppress || function () { return false; };
    var suppressWardsFn = (o.suppressWards && !f.atlas) ? o.suppressWards : null;
    var lastKey = null, last = null, timer = null;
    function tickShared() {
      if (!api.fast) return;
      if (suppressWardsFn) {   // 246: 区単位(公式LOD1 ready の区だけ遠景から除く)
        var ws = suppressWardsFn().slice().sort(), k = ws.join(','); st.shared.suppressed = ws.length > 0;
        if (k !== lastKey) { lastKey = k; st.shared.hiddenWards = ws; api.fast.setHiddenWards(ws); }
        return;
      }
      var s = !!suppressFn(); if (s !== last) { last = s; st.shared.suppressed = s; api.fast.refresh(); }
    }
    function unmountShared() {
      if (api.fast) { try { api.fast.destroy(); } catch (e) { /* noop */ } api.fast = null; try { delete root.__osaka24fast; } catch (e) { root.__osaka24fast = undefined; } }
      lastKey = null; last = null; st.shared.count = 0; st.shared.tiles = 0; st.shared.hiddenWards = []; st.shared.suppressed = false; st.shared.originCheck = null;
    }
    /** 検証済みバッファから遠景を mount(URL fetch モード/ローカル選択モード共通)。検証: magic/size(parse)・原点/規約・(ローカル)非合成・24区・件数 */
    function mountShared(buf, opts) {
      opts = opts || {};
      var parsed = root.Osaka24Fast.parse(buf);   // magic/size 不一致は例外
      var why = checkOrigin(parsed.header, o.PROJ || PROJ); st.shared.originCheck = why || 'ok';
      if (why) throw new Error(why);
      if (opts.strict) { var why2 = checkHeaderStrict(parsed.header, { allowSynthetic: !!opts.allowSynthetic }); if (why2) throw new Error(why2); }
      st.shared.bytes = buf.byteLength;
      unmountShared(); st.shared.originCheck = 'ok'; st.shared.state = 'loading'; st.shared.error = null;
      var url = URL.createObjectURL(new Blob([buf]));   // 検証済みバッファを再利用(二重 fetch しない。blob: は端末内のみ)
      api.fast = root.Osaka24Fast.mount({ Cesium: o.Cesium, viewer: o.viewer, url: url, atlas: f.atlas, suppress: suppressFn, suppressWards: suppressWardsFn ? function () { return []; } : undefined,
        onReady: function (s) { st.shared.state = 'ready'; st.shared.count = s.count; st.shared.tiles = s.tiles; st.shared.synthetic = !!parsed.header.synthetic; say(''); URL.revokeObjectURL(url); if (opts.onReady) opts.onReady(s, parsed.header); },
        onFallback: function (e) { st.shared.state = 'error'; st.shared.error = e; say('遠景の簡略3Dは未接続: ' + e); URL.revokeObjectURL(url); if (opts.onFail) opts.onFail(e); } });
      // 既定位置(#o24fast)が出典バナーと重ならないよう上へ
      if (api.fast.bar) { api.fast.bar.style.left = '280px'; api.fast.bar.style.bottom = 'auto'; api.fast.bar.style.top = '60px'; }   // 左パネル・下部の区ボタン/出典バナーと重ならない地図上部
      if (api.fast.info) { api.fast.info.style.bottom = 'auto'; api.fast.info.style.top = '84px'; api.fast.info.style.right = '290px'; }
      if (!timer) timer = setInterval(tickShared, 500);
    }
    function sha256Hex(buf) {
      try { return root.crypto.subtle.digest('SHA-256', buf).then(function (d) { return Array.prototype.map.call(new Uint8Array(d), function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }); } catch (e) { return Promise.resolve(null); }
    }
    /** 247: 端末内ファイル選択(FileReader/ArrayBuffer のみ。送信・永続保存・外部URLなし) */
    function mountLocalPicker() {
      st.shared.local = true; st.shared.state = 'awaiting-file'; st.shared.rejected = null; st.shared.sha256 = null; st.shared.fileName = null;
      var ui = document.createElement('div'); ui.id = 'lc247-local';
      ui.style.cssText = 'position:fixed;left:280px;top:110px;z-index:32;width:270px;background:#050a18ee;color:#eef1f3;font:11px/1.45 sans-serif;padding:6px 8px;border-radius:6px';
      ui.innerHTML = '<div style="color:#9fd8ff;font-weight:bold">遠景ビン（端末内ファイル・非公開）</div>' +
        '<div><button id="lc247-open">osaka24.bin を選ぶ</button> <button id="lc247-clear" disabled>解除</button></div>' +
        '<input id="lc247-file" type="file" accept=".bin,application/octet-stream" style="display:none">' +
        '<div id="lc247-msg" style="color:#ffd580;min-height:14px">ファイル未選択（従来表示のまま）</div>' +
        '<div style="font-size:10px;color:#9aa">選んだファイルはこの端末のブラウザ内だけで処理し、送信・保存しません。</div>';
      document.body.appendChild(ui);
      var $ = function (s) { return ui.querySelector(s); }, msg = function (t, bad) { var e = $('#lc247-msg'); e.textContent = t; e.style.color = bad ? '#ff8a8a' : '#ffd580'; };
      var fileIn = $('#lc247-file');
      function load(buf, name) {
        st.shared.rejected = null;
        try {
          mountShared(buf, { strict: true, allowSynthetic: f.allowSynth, onReady: function (s, h) {
            var syn = h.synthetic ? '（合成データ・試験用）' : '';
            msg('読込完了: ' + s.count.toLocaleString() + '棟 / ' + s.tiles + 'タイル / ' + Object.keys(h.wardBBox || {}).length + '区 ' + syn, false); $('#lc247-clear').disabled = false; },
            onFail: function (e) { msg('読込失敗: ' + e, true); } });
          st.shared.fileName = name || null; $('#lc247-clear').disabled = false; msg('検証OK・読込中…', false);
          sha256Hex(buf).then(function (h) { st.shared.sha256 = h; });
          return true;
        } catch (e) {
          st.shared.rejected = String(e && e.message || e).slice(0, 160);
          if (!api.fast) st.shared.state = 'awaiting-file';   // 既存の遠景が無ければ待機に戻す(従来表示は無傷)
          msg('拒否: ' + st.shared.rejected, true); return false;
        }
      }
      function clear() { fileIn.value = ''; unmountShared(); st.shared.state = 'awaiting-file'; st.shared.fileName = null; st.shared.sha256 = null; st.shared.rejected = null; $('#lc247-clear').disabled = true; msg('解除しました（従来表示のまま）', false); }
      $('#lc247-open').onclick = function () { fileIn.value = ''; fileIn.click(); };
      $('#lc247-clear').onclick = clear;
      fileIn.onchange = function () {
        var file = fileIn.files && fileIn.files[0]; if (!file) return;
        var fr = new FileReader(); fr.onload = function () { load(fr.result, file.name); }; fr.onerror = function () { msg('読込失敗: ファイルを読めません', true); };
        fr.readAsArrayBuffer(file);
      };
      api.local = { loadBuffer: load, clear: clear, ui: ui };
    }
    if (f.shared) {
      (async function () {
        try {
          await loadScript('osaka24-fast.js');
          if (f.local) { mountLocalPicker(); return; }   // 247: URL fetch せず(404 を出さない)、ファイル選択を待つ
          var res = await fetch(f.bin, { cache: 'force-cache' });
          if (!res.ok) {
            if (f.auto) { st.shared.state = 'absent'; st.shared.error = 'osaka24.bin HTTP ' + res.status + '（この配信に遠景ビンは同梱されていません）'; return; }   // 250: 既定URLで未同梱は静かに縮退(成功表示はしない)
            throw new Error('osaka24.bin HTTP ' + res.status + '（遠景ビン未接続）');
          }
          mountShared(await res.arrayBuffer(), f.auto ? { strict: true } : {});   // 250: 既定自動読込は実データのみ(synthetic 拒否・24区・原点を厳格検査)
        } catch (e) {
          st.shared.state = 'error'; st.shared.error = String(e && e.message || e).slice(0, 160);
          say('遠景の簡略3Dは未接続（従来表示のまま）: ' + st.shared.error);
        }
      })();
    }
    if (f.supp) {
      (async function () {
        try {
          await loadScript('osaka24-local-overlay.js');
          api.supp = root.Osaka24LocalOverlay.mount({ Cesium: o.Cesium, viewer: o.viewer, PROJ: o.PROJ || PROJ });
          st.supp.state = 'ready';
          var ui = document.getElementById('o24local');
          if (ui) { ui.style.top = '92px'; ui.style.right = 'auto'; ui.style.left = '280px'; ui.style.bottom = 'auto'; }   // 右上の詳細パネルを隠さない
        } catch (e) { st.supp.state = 'error'; st.supp.error = String(e && e.message || e).slice(0, 160); say('補完候補ローダーを読み込めません: ' + st.supp.error); }
      })();
    }
    return api;
  }
  root.LC245 = { init: init, flags: flags, checkOrigin: checkOrigin, checkHeaderStrict: checkHeaderStrict, PROJ: PROJ };
})(typeof window !== 'undefined' ? window : globalThis);
