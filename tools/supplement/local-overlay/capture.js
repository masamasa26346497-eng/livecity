// 非公開ローカル重ね表示: PR74 の IIFE 内 viewer を取得するフック。
// Cesium.Viewer（凍結ライブラリ）は書き換えない。サーバが返す HTML 内の `new Cesium.Viewer(` だけを
// `window.__lcNewViewer(Cesium.Viewer, ` に置換しており、本関数が PR74 自身の生成した viewer を記録して返す。
// ローカルサーバが注入したページでのみ読み込まれる（public/ 配下ではない）。
// 診断: window.__lcDiag に段階ごとの事実（件数/真偽値/短い文字列のみ）を残す。
(function () {
  const D = window.__lcDiag = { captureRan: true, cesiumDefined: false, cesiumVersion: null, viewerCtor: false, hookInstalled: false, viewerCreated: 0, viewerCtorThrew: null, errors: [] };
  const note = (m) => { if (D.errors.length < 10) D.errors.push(String(m).slice(0, 200)); };
  window.addEventListener('error', (e) => note('error: ' + (e && e.message)));
  window.addEventListener('unhandledrejection', (e) => note('rejection: ' + (e && e.reason && (e.reason.message || e.reason))));
  const C = window.Cesium;
  D.cesiumDefined = !!C;
  D.cesiumVersion = (C && C.VERSION) || null;
  D.viewerCtor = !!C && typeof C.Viewer === 'function';
  window.__lcNewViewer = function (Ctor, ...args) {
    try { const v = new Ctor(...args); window.__lcViewer = v; D.viewerCreated++; return v; }
    catch (e) { D.viewerCtorThrew = String(e && e.message || e).slice(0, 200); throw e; } // WebGL 初期化失敗などは PR74 側へそのまま伝える
  };
  // 本体HTML自身の補完経路（SUP）を、この loopback 確認サーバ経由のときだけ非公開 overlay へ向ける。公開ファイルには無い。
  window.__lcLocalPrivateSupplement = { baseUrl: '/__lc_data/' };
  D.hookInstalled = true;
  if (!D.viewerCtor) window.__lcCaptureError = 'Cesium.Viewer が関数でない（Cesium.js 未読込または読込失敗）';
})();
