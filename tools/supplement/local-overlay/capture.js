// 非公開ローカル重ね表示: PR74 の IIFE 内 viewer を外から取得するため、Cesium.Viewer を包んで生成されたインスタンスを記録するだけ。
// ローカルサーバが注入したページでのみ読み込まれる（public/ 配下ではない）。
// 診断: window.__lcDiag に段階ごとの事実（Cesium 読込・版・Viewer 置換・Viewer 生成/例外・未捕捉エラー）を残す（件数/真偽値/短い文字列のみ）。
(function () {
  const D = window.__lcDiag = { captureRan: true, cesiumDefined: false, cesiumVersion: null, viewerCtor: false, wrapped: false, viewerCreated: 0, viewerCtorThrew: null, errors: [] };
  const note = (m) => { if (D.errors.length < 10) D.errors.push(String(m).slice(0, 200)); };
  window.addEventListener('error', (e) => note('error: ' + (e && e.message)));
  window.addEventListener('unhandledrejection', (e) => note('rejection: ' + (e && e.reason && (e.reason.message || e.reason))));
  try {
    const C = window.Cesium;
    D.cesiumDefined = !!C;
    D.cesiumVersion = (C && C.VERSION) || null;
    const V = C && C.Viewer;
    D.viewerCtor = typeof V === 'function';
    if (!D.viewerCtor) { window.__lcCaptureError = 'Cesium.Viewer が関数でない（Cesium.js 未読込または読込失敗）'; return; }
    function W(...args) {
      try { const v = new V(...args); window.__lcViewer = v; D.viewerCreated++; return v; }
      catch (e) { D.viewerCtorThrew = String(e && e.message || e).slice(0, 200); throw e; } // WebGL 初期化失敗などは PR74 側へそのまま伝える
    }
    W.prototype = V.prototype;
    Object.setPrototypeOf(W, V);
    try { window.Cesium.Viewer = W; } catch (e) { window.__lcCaptureError = 'Cesium.Viewer 代入で例外: ' + (e && e.message || e); }
    D.wrapped = window.Cesium.Viewer === W;
    if (!D.wrapped && !window.__lcCaptureError) window.__lcCaptureError = 'Cesium.Viewer を置換できない（凍結/非書込）';
  } catch (e) { window.__lcCaptureError = String(e && e.message || e); }
})();
