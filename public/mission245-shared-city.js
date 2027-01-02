/* Mission 245: 従来 Cesium 本体(mission37g-osaka-24ward-mvp.html)へ #75 遠景ビン層 / #77 補完候補ローダーを接続する最小アダプタ。
 * 独立 Viewer は作らない。本体の viewer をそのまま渡して使う。すべて opt-in (既定では何も読み込まない)。
 *   ?sharedcity=1   遠景の簡略3D(osaka24.bin・回転矩形近似)を既存 Viewer に重ねる。bin が無い/壊れている/座標規約が違う場合は何も追加せず「未接続」を表示。
 *                   ?sharedbin=<url> で bin の場所を変更(既定 ./osaka24.bin)。?atlas=1 で遠景だけ Canvas atlas(比較用)。
 *   ?supp=1         補完候補(livecity-supplement-export-v1・publishable=false)の端末内ローカル確認モード。ファイルは FileReader のみ(送信・保存なし)。
 * 二重描画回避: 本体が選択区の公式3D(allSets)を表示している間は遠景を隠す(suppress)。全体に戻すと遠景が再表示される。
 * 座標: 本体 PROJ と同一でなければ bin/補完とも拒否する(一律オフセットによる補正はしない)。 */
(function (root) {
  'use strict';
  var PROJ = { clat: 34.604208, clon: 135.525020, mpd: 111320 };
  var EPS = 1e-6;
  function flags(search) {
    var q = new URLSearchParams(search || '');
    return { shared: q.get('sharedcity') === '1', supp: q.get('supp') === '1', atlas: q.get('atlas') === '1', bin: q.get('sharedbin') || './osaka24.bin' };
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
    var suppressFn = o.suppress || function () { return false; };
    if (f.shared) {
      (async function () {
        try {
          await loadScript('osaka24-fast.js');
          var res = await fetch(f.bin, { cache: 'force-cache' });
          if (!res.ok) throw new Error('osaka24.bin HTTP ' + res.status + '（遠景ビン未接続）');
          var buf = await res.arrayBuffer(); st.shared.bytes = buf.byteLength;
          var parsed = root.Osaka24Fast.parse(buf);   // magic/size 不一致は例外
          var why = checkOrigin(parsed.header, o.PROJ || PROJ); st.shared.originCheck = why || 'ok';
          if (why) throw new Error(why);
          var url = URL.createObjectURL(new Blob([buf]));   // 検証済みバッファを再利用(二重 fetch しない)
          api.fast = root.Osaka24Fast.mount({ Cesium: o.Cesium, viewer: o.viewer, url: url, atlas: f.atlas, suppress: suppressFn, suppressWards: (o.suppressWards && !f.atlas) ? function () { return []; } : undefined,
            onReady: function (s) { st.shared.state = 'ready'; st.shared.count = s.count; say(''); },
            onFallback: function (e) { st.shared.state = 'error'; st.shared.error = e; say('遠景の簡略3Dは未接続: ' + e); } });
          // 既定位置(#o24fast)が出典バナーと重ならないよう上へ
          if (api.fast.bar) { api.fast.bar.style.left = '280px'; api.fast.bar.style.bottom = 'auto'; api.fast.bar.style.top = '60px'; }   // 左パネル・下部の区ボタン/出典バナーと重ならない地図上部
          if (api.fast.info) { api.fast.info.style.bottom = 'auto'; api.fast.info.style.top = '84px'; api.fast.info.style.right = '290px'; }
          var last = null;
          var lastKey = null;
          setInterval(function () {
            if (o.suppressWards && !f.atlas) {   // 246: 区単位(公式LOD1 ready の区だけ遠景から除く)
              var ws = o.suppressWards().slice().sort(), k = ws.join(','); st.shared.suppressed = ws.length > 0;
              if (k !== lastKey) { lastKey = k; st.shared.hiddenWards = ws; api.fast.setHiddenWards(ws); }
              return;
            }
            var s = !!suppressFn(); if (s !== last) { last = s; st.shared.suppressed = s; api.fast.refresh(); }
          }, 500);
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
  root.LC245 = { init: init, flags: flags, checkOrigin: checkOrigin, PROJ: PROJ };
})(typeof window !== 'undefined' ? window : globalThis);
