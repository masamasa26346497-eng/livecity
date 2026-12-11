// 非公開ローカル重ね表示クライアント（ローカルサーバが注入。localhost 限定、既定OFF、公開ファイルではない）。
// 元GML再照合後の補完候補だけを、PR74 住吉区ビューアの viewer 上に輪郭(高さ不明)/立体(高さあり)で重ねる。
const diag = (window.__lcDiag = window.__lcDiag || {});
diag.clientStage = 'start';
let cfg, connectSupplement, PROJ, handlePick;
try {
  cfg = await (await fetch('/__lc_overlay/config.json')).json(); diag.clientStage = 'config';
  ({ connectSupplement } = await import(cfg.layerBase + 'supplement-cesium-adapter.js'));
  ({ PROJ } = await import(cfg.layerBase + 'projection.js'));
  ({ handlePick } = await import(cfg.layerBase + 'preview-panel.js')); diag.clientStage = 'modules';
} catch (e) { diag.clientFailed = 'モジュール読込失敗: ' + String(e && e.message || e).slice(0, 200); throw e; }

const box = document.createElement('div');
box.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:99999;background:#050a18e6;color:#eef1f3;font:12px/1.5 sans-serif;padding:8px 10px;border-radius:6px;max-width:440px;white-space:pre-wrap';
box.innerHTML = '<b>補完候補（非公開ローカル確認）</b> <button id="lc-sup-t">ON/OFF（既定OFF）</button> <button id="lc-sup-go">候補へ移動</button><pre id="lc-sup-s" style="margin:4px 0 0">state: off</pre><div id="lc-sup-p">候補をクリックすると高さ・出典を表示します</div>';
document.body.appendChild(box);
const $ = (id) => box.querySelector(id), st = $('#lc-sup-s'), pn = $('#lc-sup-p');

let viewer = null;
for (let i = 0; i < 600 && !viewer; i++) { viewer = window.__lcViewer; if (!viewer) await new Promise((r) => setTimeout(r, 100)); }
diag.clientStage = viewer ? 'viewer' : 'no-viewer';
if (!viewer) { diag.clientFailed = 'viewer を取得できない: ' + (window.__lcCaptureError || 'Cesium.Viewer が生成されなかった（PR74 側の初期化が未到達/例外）'); st.textContent = 'viewer を取得できない: ' + (window.__lcCaptureError || 'Cesium.Viewer が生成されなかった') + '\n（既存地図は影響なし）'; }
else {
  // 本体HTML自身の補完経路(SUP, window.__lcSup)を使う。クリックも本体のハンドラが処理する（本体が先に pick するので、町丁目ハイライトに邪魔されない）。
  // 本体が SUP を作れない旧HTMLのときだけ、従来どおり overlay 側で独自に接続する。
  let sup = null, native = false;
  for (let i = 0; i < 300 && !sup; i++) { sup = window.__lcSup || null; if (!sup) await new Promise((r) => setTimeout(r, 100)); }
  if (sup) native = true; else sup = connectSupplement({ Cesium: window.Cesium, viewer, PROJ, baseUrl: cfg.dataBase, localPrivateAllowUnpublishable: true });
  diag.native = native;
  window.__lcSupplement = sup; diag.clientStage = 'connected';
  const show = () => { const s = sup.layer.stats || {}; st.textContent = `state: ${sup.layer.state}${sup.layer.error ? ' (' + sup.layer.error + ')' : ''}\n` + JSON.stringify(s) + '\n※ 非公開・権利未確認の候補。公開不可'; };
  $('#lc-sup-t').onclick = async () => { try { if (sup.layer.state === 'off' || sup.layer.state === 'error') await sup.enable(); else sup.disable(); } catch (e) { st.textContent = 'error: ' + e.message; return; } show(); };
  $('#lc-sup-go').onclick = () => {
    const [w, s, e, n] = cfg.evalBbox, C = window.Cesium;
    viewer.camera.setView({ destination: C.Cartesian3.fromDegrees((w + e) / 2, (s + n) / 2, 600), orientation: { heading: 0, pitch: C.Math.toRadians(-90), roll: 0 } });
    // setView は moveEnd を発火しないため、移動直後に明示的に視点同期（タイル取得）する。カメラ状態は setView 直後に確定している。
    try { sup.syncView(); diag.syncAfterFly = (diag.syncAfterFly || 0) + 1; } catch (err) { diag.syncError = String(err && err.message || err).slice(0, 120); }
    setTimeout(show, 1500);
  };
  if (!native) {
  const h = new window.Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
  // 通常クリック → scene.pick → 補完建物なら describe を左下パネルへ。段階別カウンタ（件数のみ）を診断に残す:
  //   clicks=ハンドラ発火 / picked=何か拾えた / handled=補完建物と判定しパネルへ出した
  diag.clicks = 0; diag.clickPicked = 0; diag.clickHandled = 0;
  h.setInputAction((e) => {
    diag.clicks++;
    let r = { handled: false, lines: [] };
    try {
      const p = viewer.scene.pick(e.position);
      if (p) diag.clickPicked++;
      r = handlePick(sup, p);
      // 補完建物の上に既存要素(PR74の建物等)が重なって最前面で拾われた場合に備え、重なりも走査して補完を探す。
      if (!r.handled && viewer.scene.drillPick) for (const q of viewer.scene.drillPick(e.position, 8)) { r = handlePick(sup, q); if (r.handled) break; }
    } catch (err) { diag.clickError = String(err && err.message || err).slice(0, 120); }
    if (r.handled) { diag.clickHandled++; pn.textContent = r.lines.join('\n'); }
  }, window.Cesium.ScreenSpaceEventType.LEFT_CLICK);
  }
  setInterval(() => { if (sup.layer.state !== 'off') show(); }, 2000);
  // 通常導線: 住吉区の地図を開いたら自動でON（このサーバ経由=ローカル非公開確認専用）。?overlay=off でOFF、?fly=1 で評価域へ移動。
  const qs = new URLSearchParams(location.search);
  if (qs.get('overlay') !== 'off') {
    (native ? Promise.resolve() : sup.enable()).then(() => { diag.clientStage = 'auto-enabled'; show(); if (qs.get('fly') === '1') $('#lc-sup-go').onclick(); })
      .catch((e) => { diag.clientFailed = 'auto-enable失敗: ' + String(e && e.message || e).slice(0, 200); st.textContent = 'error: ' + e.message + '\n（既存地図は影響なし）'; });
  }
}
