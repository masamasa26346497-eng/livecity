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
  const sup = connectSupplement({ Cesium: window.Cesium, viewer, PROJ, baseUrl: cfg.dataBase, localPrivateAllowUnpublishable: true });
  window.__lcSupplement = sup; diag.clientStage = 'connected';
  const show = () => { const s = sup.layer.stats || {}; st.textContent = `state: ${sup.layer.state}${sup.layer.error ? ' (' + sup.layer.error + ')' : ''}\n` + JSON.stringify(s) + '\n※ 非公開・権利未確認の候補。公開不可'; };
  $('#lc-sup-t').onclick = async () => { try { if (sup.layer.state === 'off' || sup.layer.state === 'error') await sup.enable(); else sup.disable(); } catch (e) { st.textContent = 'error: ' + e.message; return; } show(); };
  const doFly = () => {
    const [w, s, e, n] = cfg.evalBbox, C = window.Cesium;
    viewer.camera.setView({ destination: C.Cartesian3.fromDegrees((w + e) / 2, (s + n) / 2, 600), orientation: { heading: 0, pitch: C.Math.toRadians(-90), roll: 0 } });
    // setView は moveEnd を発火しないため、移動直後に明示的に視点同期（タイル取得）する。
    try { sup.syncView(); diag.syncAfterFly = (diag.syncAfterFly || 0) + 1; } catch (err) { diag.syncError = String(err && err.message || err).slice(0, 120); }
    setTimeout(show, 1500);
  };
  $('#lc-sup-go').onclick = doFly;
  // ユーザーの手動操作（ポインタ/ホイール/タッチ/キー）を検知したら自動移動・再移動は行わない。
  // 注意: 検証の CDP 実クリックも手動操作として数える（移動完了後にしか行わない）。
  let userTouched = false;
  for (const [t, el] of [['pointerdown', viewer.scene.canvas], ['wheel', viewer.scene.canvas], ['touchstart', viewer.scene.canvas], ['keydown', window]]) el.addEventListener(t, () => { userTouched = true; }, { passive: true });
  const camMoved = (() => { let last = null; return () => { const p = viewer.camera.positionWC, h = viewer.camera.heading; const k = last && window.Cesium.Cartesian3.distance(p, last.p) < 1 && Math.abs(h - last.h) < 1e-4; last = { p: p.clone ? p.clone() : p, h }; return !k; }; })();
  /** PR74 の初期化（初期カメラ移動・非同期ロード）が落ち着くのを待ってから評価域へ移動し、戻されたら（手動操作が無い限り）再移動する。 */
  async function autoFly() {
    const t0 = Date.now(); diag.flyStage = 'waiting-settle';
    let quiet = 0;
    while (Date.now() - t0 < 60000 && quiet < 6) { await new Promise((r) => setTimeout(r, 500)); quiet = camMoved() ? 0 : quiet + 1; if (userTouched) break; } // 3秒間カメラ静止で完了
    diag.settleMs = Date.now() - t0; diag.settleTimedOut = quiet < 6 && !userTouched;
    if (userTouched) { diag.flyStage = 'user-interrupted-before-fly'; return; }
    doFly(); diag.flyStage = 'flown'; diag.flyRetries = 0;
    const t1 = Date.now();
    while (Date.now() - t1 < 45000) { // ガード期間: PR74 側の遅延カメラ処理で広域へ戻された場合のみ再移動（上限5回）
      await new Promise((r) => setTimeout(r, 1500));
      if (userTouched) { diag.flyStage = 'user-interrupted'; return; }
      let range = Infinity; try { range = sup.viewFocus().range; } catch { /* noop */ }
      if (range > 5000 && diag.flyRetries < 5) { diag.flyRetries++; doFly(); }
    }
    diag.flyStage = 'settled'; diag.flyFinalRange = (() => { try { return Math.round(sup.viewFocus().range); } catch { return null; } })();
  }
  window.__lcAutoFly = autoFly;
  const h = new window.Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
  // 通常クリック → scene.pick → 補完建物なら describe を左下パネルへ。段階別カウンタ（件数のみ）を診断に残す:
  //   clicks=ハンドラ発火 / picked=何か拾えた / handled=補完建物と判定しパネルへ出した
  diag.clicks = 0; diag.clickPicked = 0; diag.clickHandled = 0;
  h.setInputAction((e) => {
    diag.clicks++;
    let r = { handled: false, lines: [] };
    diag.lastHandledId = null; diag.lastClickPos = [e.position.x, e.position.y];
    // handlePick を通し、採用した pick から建物IDを記録（検証側が「狙った建物か」を照合する。別建物への誤反応を検出するため）。
    const tryP = (q) => { const r2 = handlePick(sup, q); if (r2.handled) { const rec = q && sup.pickRecord ? sup.pickRecord(q) : null; diag.lastHandledId = rec && rec.id || null; } return r2; };
    try {
      const p = viewer.scene.pick(e.position);
      if (p) diag.clickPicked++;
      diag.lastPickKind = p ? (p.id && p.id.layer) || (p.id ? 'other-id' : p.primitive ? 'primitive-no-id' : p.constructor && p.constructor.name || 'other') : 'none';
      r = tryP(p);
      // 実クリック座標は pick 走査と 1px 程度ずれ得る。外れたら近傍 ±1〜2px のみ再 pick（広げると隣の建物に誤反応するため）。
      if (!r.handled) { const C = window.Cesium; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1], [2, 0], [-2, 0], [0, 2], [0, -2]]) { const q = viewer.scene.pick(new C.Cartesian2(e.position.x + dx, e.position.y + dy)); r = tryP(q); if (r.handled) { diag.clickNeighborHit = (diag.clickNeighborHit || 0) + 1; break; } } }
      // 補完建物の上に既存要素(PR74の建物等)が最前面で拾われた場合に備え、重なりも走査して補完を探す。
      if (!r.handled && viewer.scene.drillPick) for (const q of viewer.scene.drillPick(e.position, 8)) { r = tryP(q); if (r.handled) break; }
    } catch (err) { diag.clickError = String(err && err.message || err).slice(0, 120); }
    if (r.handled) { diag.clickHandled++; pn.textContent = r.lines.join('\n'); }
  }, window.Cesium.ScreenSpaceEventType.LEFT_CLICK);
  setInterval(() => { if (sup.layer.state !== 'off') show(); }, 2000);
  // 通常導線: 住吉区の地図を開いたら自動でON（このサーバ経由=ローカル非公開確認専用）。?overlay=off でOFF、?fly=1 で評価域へ移動。
  const qs = new URLSearchParams(location.search);
  if (qs.get('overlay') !== 'off') {
    sup.enable().then(() => { diag.clientStage = 'auto-enabled'; show(); if (qs.get('fly') === '1') autoFly().catch((e) => { diag.flyStage = 'error'; diag.flyError = String(e && e.message || e).slice(0, 120); }); })
      .catch((e) => { diag.clientFailed = 'auto-enable失敗: ' + String(e && e.message || e).slice(0, 200); st.textContent = 'error: ' + e.message + '\n（既存地図は影響なし）'; });
  }
}
