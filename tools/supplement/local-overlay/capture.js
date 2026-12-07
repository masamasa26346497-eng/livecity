// 非公開ローカル重ね表示: PR74 の IIFE 内 viewer を外から取得するため、Cesium.Viewer を包んで生成されたインスタンスを記録するだけ。
// ローカルサーバが注入したページでのみ読み込まれる（public/ 配下ではない）。
(function () {
  try {
    const V = window.Cesium.Viewer;
    function W(...args) { const v = new V(...args); window.__lcViewer = v; return v; }
    W.prototype = V.prototype;
    Object.setPrototypeOf(W, V);
    window.Cesium.Viewer = W;
    if (window.Cesium.Viewer !== W) window.__lcCaptureError = 'Cesium.Viewer を置換できない（凍結）';
  } catch (e) { window.__lcCaptureError = String(e && e.message || e); }
})();
