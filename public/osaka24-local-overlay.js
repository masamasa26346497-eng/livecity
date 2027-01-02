/* Live City 大阪市24区: ローカル補完候補JSONの重ね合わせ (?osaka24=1 / ?osaka24=1&fast=1 共通)。
 * 「補完候補を開く」ボタンで、端末上の単一JSON(tools/supplement/export-city-overlay-json.mjs の出力 = livecity-supplement-export-v1)を選ぶ。
 *  - 読込は FileReader のみ。fetch/XHR/beacon・localStorage/IndexedDB・自動公開は一切なし。ページを閉じる/解除で消える。
 *  - 座標は本体と同一の znorth-neg-v1 (lon = clon + x/(cos(clat)*mpd), lat = clat - z/mpd)。位置補正なし。z0 は楕円体0m基準。
 *  - 高さ: measured=実測 / estimated=推定 / unverified=根拠未確認 / unknown=不明(押出さず輪郭のみ)。推定・未確認は表示とパネルに明記。
 *  - 2万棟程度を、高さ区分ごとに 400棟/Primitive へバッチ化し、asynchronous で数フレームに分けて生成(操作を止めない)。
 *  - 検証に失敗したら何も追加しない(既存の地図・前回読込分に触れない)。上限: ファイル 160MB / 40,000棟 / 1棟 400頂点 / 座標 ±60km。
 * 補完候補は公式建物ではなく未採用の候補(publishable=false)。実データはこのファイルに含まれない。 */
(function (root) {
  'use strict';
  var SCHEMA = 'livecity-supplement-export-v1', LAYER_SCHEMA = 'livecity-supplement-layer-v1';
  var LIMITS = { fileBytes: 160 * 1024 * 1024, buildings: 40000, vertsPerBuilding: 400, coord: 60000, batch: 400, invalidRatio: 0.2 };
  var PROJ = { clat: 34.604208, clon: 135.525020, mpd: 111320 };   // 本体の PROJ と同一(変更禁止)
  var CLASSES = {
    measured: { label: '実測高さ', css: '#ff4fd8', hex: 0xff4fd8 },
    estimated: { label: '推定高さ', css: '#b98cff', hex: 0xb98cff },
    unverified: { label: '高さ根拠未確認', css: '#3ff0b4', hex: 0x3ff0b4 },
    unknown: { label: '高さ不明(輪郭のみ)', css: '#ffffff', hex: 0xffffff }
  };
  var fin = function (v) { return typeof v === 'number' && isFinite(v); };
  var validRing = function (r) { return Array.isArray(r) && r.length >= 3 && r.every(function (p) { return Array.isArray(p) && fin(p[0]) && fin(p[1]); }); };
  function heightClass(b) {
    if (!fin(b.h) || b.h <= 0 || b.heightSource === 'unknown') return 'unknown';
    if (b.heightEstimated === false && b.heightSource && String(b.heightSource).indexOf('unverified') < 0) return 'measured';
    if (b.heightEstimated === true) return 'estimated';
    return 'unverified';
  }
  /** 検証 + 正規化。失敗時は {ok:false, error}。成功時は {ok:true, records, counts, skipped}。副作用なし。 */
  function validate(doc, L) {
    L = L || LIMITS;
    if (!doc || typeof doc !== 'object') return { ok: false, error: 'JSONの形式が不正です' };
    if (doc.schema !== SCHEMA) return { ok: false, error: '対応外のschema(' + String(doc.schema).slice(0, 40) + ')。livecity-supplement-export-v1 のみ' };
    if (doc.publishable !== false) return { ok: false, error: 'publishable=false のデータのみ受け付けます' };
    var m = doc.manifest; if (!m || typeof m !== 'object') return { ok: false, error: 'manifest がありません' };
    if (m.schema !== LAYER_SCHEMA) return { ok: false, error: 'manifest.schema が不正' };
    if (m.layer !== 'supplement') return { ok: false, error: 'manifest.layer が supplement ではありません' };
    if (m.coordinateConvention !== 'znorth-neg-v1') return { ok: false, error: '座標規約が znorth-neg-v1 ではありません(位置ずれ防止のため拒否)' };
    if (m.publishable !== false) return { ok: false, error: 'manifest.publishable が false ではありません' };
    if (!doc.tiles || typeof doc.tiles !== 'object') return { ok: false, error: 'tiles がありません' };
    var declared = m.counts && m.counts.buildings;
    if (fin(declared) && declared > L.buildings) return { ok: false, error: '件数が上限を超えています(' + declared + ' > ' + L.buildings + ')' };
    var records = [], seen = Object.create(null), total = 0, skipped = 0, dup = 0, counts = { measured: 0, estimated: 0, unverified: 0, unknown: 0 };
    var keys = Object.keys(doc.tiles);
    for (var ti = 0; ti < keys.length; ti++) {
      var t = doc.tiles[keys[ti]];
      if (!t || t.layer !== 'supplement' || !Array.isArray(t.buildings)) return { ok: false, error: 'タイル形式が不正(' + keys[ti].slice(0, 40) + ')' };
      for (var bi = 0; bi < t.buildings.length; bi++) {
        var b = t.buildings[bi]; total++;
        if (total > L.buildings * 1.5) return { ok: false, error: '件数が上限を超えています' };
        var polys = b && Array.isArray(b.polys) ? b.polys : (b && validRing(b.fp) ? [[b.fp]] : null);
        var ok = !!polys && polys.length > 0 && !b.diagnostic && b.geometry !== null && polys.every(function (p) { return Array.isArray(p) && p.length && p.every(validRing); });
        if (ok) { var nv = 0; polys.forEach(function (p) { p.forEach(function (r) { nv += r.length; r.forEach(function (q) { if (Math.abs(q[0]) > L.coord || Math.abs(q[1]) > L.coord) ok = false; }); }); }); if (nv > L.vertsPerBuilding) ok = false; }
        if (!ok) { skipped++; continue; }
        var id = String(b.id != null ? b.id : b.sourceId);
        if (seen[id]) { dup++; continue; } seen[id] = 1;
        var cls = heightClass(b); counts[cls]++;
        records.push({ id: id, cls: cls, polys: polys, z0: fin(b.z0) ? b.z0 : 0, h: cls === 'unknown' ? 0 : b.h, src: b.heightSource != null ? String(b.heightSource).slice(0, 60) : null });
      }
    }
    if (!records.length) return { ok: false, error: '表示できる建物がありません' };
    if (records.length > L.buildings) return { ok: false, error: '件数が上限を超えています(' + records.length + ' > ' + L.buildings + ')' };
    if (skipped + dup > total * L.invalidRatio) return { ok: false, error: '不正な建物が多すぎます(' + (skipped + dup) + '/' + total + ')' };
    if (fin(declared) && declared !== total) return { ok: false, error: 'manifest の件数と実件数が一致しません' };
    return { ok: true, records: records, counts: counts, skipped: skipped, duplicates: dup, total: total };
  }
  function mount(o) {
    var Cesium = o.Cesium, viewer = o.viewer, scene = viewer.scene, P = o.PROJ || PROJ;
    var cosC = Math.cos(P.clat * Math.PI / 180);
    var toLon = function (x) { return P.clon + x / (cosC * P.mpd); }, toLat = function (z) { return P.clat - z / P.mpd; };
    var st = { state: 'idle', loaded: 0, counts: null, batches: 0, built: 0, skipped: 0, error: null, loadMs: null, readyMs: null, version: 1 };
    var records = [], prims = { measured: [], estimated: [], unverified: [], unknown: [] }, vis = { measured: true, estimated: true, unverified: true, unknown: true }, gen = 0, timer = null;
    var ui = document.createElement('div'); ui.id = 'o24local';
    ui.style.cssText = 'position:fixed;right:8px;top:calc(var(--lc-header-h, 48px) + 8px);z-index:32;width:250px;background:#050a18ee;color:#eef1f3;font:11px/1.45 sans-serif;padding:6px 8px;border-radius:6px;border:1px solid #402040';
    var rows = Object.keys(CLASSES).map(function (k) { return '<label style="display:block;opacity:.4" data-k="' + k + '"><input type="checkbox" data-k="' + k + '" checked disabled> <span style="color:' + CLASSES[k].css + '">■</span> ' + CLASSES[k].label + ' <b data-n="' + k + '">0</b>棟</label>'; }).join('');
    ui.innerHTML = '<div style="color:#ffb0f0;font-weight:bold">補完候補（端末内のみ・未採用）</div>' +
      '<div><button id="o24lopen">補完候補を開く</button> <button id="o24lclear" disabled>解除</button> <button id="o24lgo" disabled>候補へ移動</button></div>' +
      '<input id="o24lfile" type="file" accept=".json,application/json" style="display:none">' +
      '<div id="o24lmsg" style="color:#ffd580;min-height:14px"></div><div id="o24lrows">' + rows + '</div>' +
      '<div style="font-size:10px;color:#9aa">選んだJSONはこの端末のブラウザ内だけで処理し、送信・保存しません。公式建物ではなく未採用の候補です(publishable=false・ライセンス未確認=利用前に要確認)。推定/未確認の高さは実測ではありません。</div>' +
      '<div id="o24linfo" style="display:none;margin-top:4px;padding-top:4px;border-top:1px solid #402040;white-space:pre-wrap"></div>';
    document.body.appendChild(ui);
    var $ = function (s) { return ui.querySelector(s); }, msg = function (t, bad) { var e = $('#o24lmsg'); e.textContent = t || ''; e.style.color = bad ? '#ff8a8a' : '#ffd580'; };
    var fileIn = $('#o24lfile');
    function clearAll() {
      gen++; if (timer) { clearTimeout(timer); timer = null; }
      Object.keys(prims).forEach(function (k) { prims[k].forEach(function (p) { try { scene.primitives.remove(p); } catch (e) { /* noop */ } }); prims[k] = []; });
      records = []; st.state = 'idle'; st.loaded = 0; st.counts = null; st.batches = 0; st.built = 0; root.__lastLocalOverlayPick = null;
      $('#o24linfo').style.display = 'none'; $('#o24lclear').disabled = true; $('#o24lgo').disabled = true;
      ui.querySelectorAll('input[data-k]').forEach(function (c) { c.disabled = true; c.checked = true; c.parentNode.style.opacity = '.4'; }); vis = { measured: true, estimated: true, unverified: true, unknown: true };
      Object.keys(CLASSES).forEach(function (k) { $('[data-n="' + k + '"]').textContent = '0'; });
      scene.requestRender();
    }
    function cart(x, z, h) { return Cesium.Cartesian3.fromDegrees(toLon(x), toLat(z), h); }
    function buildBatch(cls, list, base) {
      var inst = [], c = Cesium.Color.fromCssColorString(CLASSES[cls].css);
      list.forEach(function (r, i) {
        var gid = { layer: 'supplement-local', idx: base + i };
        r.polys.forEach(function (poly) {
          var holes = poly.slice(1).map(function (ring) { return new Cesium.PolygonHierarchy(ring.map(function (p) { return cart(p[0], p[1], 0); })); });
          var hier = new Cesium.PolygonHierarchy(poly[0].map(function (p) { return cart(p[0], p[1], 0); }), holes);
          if (cls === 'unknown') {   // 高さ不明: 押出さず地面の薄い面(当たり判定+輪郭の視認用)。道路面(約1.4m)より上に持ち上げて選択可能に
            inst.push(new Cesium.GeometryInstance({ geometry: new Cesium.PolygonGeometry({ polygonHierarchy: hier, height: r.z0 + 2.2, vertexFormat: Cesium.PerInstanceColorAppearance.VERTEX_FORMAT }), attributes: { color: Cesium.ColorGeometryInstanceAttribute.fromColor(c.withAlpha(0.55)) }, id: gid }));
          } else {
            inst.push(new Cesium.GeometryInstance({ geometry: new Cesium.PolygonGeometry({ polygonHierarchy: hier, height: r.z0, extrudedHeight: r.z0 + r.h, vertexFormat: Cesium.PerInstanceColorAppearance.VERTEX_FORMAT }), attributes: { color: Cesium.ColorGeometryInstanceAttribute.fromColor(c.withAlpha(0.92)) }, id: gid }));
          }
        });
      });
      return new Cesium.Primitive({ geometryInstances: inst, appearance: new Cesium.PerInstanceColorAppearance({ flat: false, translucent: true }), asynchronous: true, allowPicking: true, releaseGeometryInstances: true, show: vis[cls] });
    }
    function build(v, myGen, t0) {
      records = v.records; var byCls = { measured: [], estimated: [], unverified: [], unknown: [] };
      records.forEach(function (r, i) { byCls[r.cls].push({ r: r, i: i }); });
      var jobs = []; Object.keys(byCls).forEach(function (k) { for (var s = 0; s < byCls[k].length; s += LIMITS.batch) jobs.push({ k: k, items: byCls[k].slice(s, s + LIMITS.batch) }); });
      st.state = 'building'; st.batches = jobs.length; var n = 0;
      function step() {
        if (myGen !== gen) return;
        var t1 = performance.now();
        while (n < jobs.length && performance.now() - t1 < 8) {   // 1フレームに8msまで。残りは次のtimerへ(操作を阻害しない)
          var j = jobs[n++]; var p = buildBatchIdx(j); prims[j.k].push(p); scene.primitives.add(p); st.built = n;
        }
        scene.requestRender(); msg(n < jobs.length ? ('生成中 ' + n + '/' + jobs.length) : '');
        if (n < jobs.length) timer = setTimeout(step, 0); else { timer = null; st.state = 'ready'; st.readyMs = Math.round(performance.now() - t0); msg(v.records.length.toLocaleString() + '棟を表示中'); }
      }
      function buildBatchIdx(j) { var recs = j.items.map(function (x) { return x.r; }); var p = buildBatch(j.k, recs, 0); j.items.forEach(function () { }); p._lcIdx = j.items.map(function (x) { return x.i; }); return p; }
      step();
    }
    function load(text, t0) {
      var doc; try { doc = JSON.parse(text); } catch (e) { return fail('JSONを解析できません'); }
      var v = validate(doc); doc = null;
      if (!v.ok) return fail(v.error);
      clearAll();   // 検証に合格したときだけ前回分を置換(不正時は既存表示を保つ)
      st.loaded = v.records.length; st.counts = v.counts; st.skipped = v.skipped + v.duplicates; st.error = null; st.loadMs = Math.round(performance.now() - t0);
      Object.keys(CLASSES).forEach(function (k) { $('[data-n="' + k + '"]').textContent = String(v.counts[k]); var cb = ui.querySelector('input[data-k="' + k + '"]'); cb.disabled = !v.counts[k]; cb.parentNode.style.opacity = v.counts[k] ? '1' : '.4'; });
      $('#o24lclear').disabled = false; $('#o24lgo').disabled = false;
      if (v.skipped + v.duplicates) msg('不正/重複 ' + (v.skipped + v.duplicates) + ' 棟は除外', false);
      build(v, gen, t0);
    }
    function fail(why) { st.error = why; msg('読込を中止: ' + why + '（既存の地図は変更していません）', true); return false; }
    $('#o24lopen').onclick = function () { fileIn.value = ''; fileIn.click(); };
    fileIn.onchange = function () {
      var f = fileIn.files && fileIn.files[0]; if (!f) return;
      if (f.size > LIMITS.fileBytes) return fail('ファイルが大きすぎます(上限 160MB)');
      msg('読込中…'); var t0 = performance.now(), rd = new FileReader();
      rd.onerror = function () { fail('ファイルを読めません'); };
      rd.onload = function () { setTimeout(function () { load(String(rd.result), t0); }, 0); };
      rd.readAsText(f);
    };
    $('#o24lclear').onclick = function () { clearAll(); msg('解除しました（端末内のデータを破棄）'); };
    ui.querySelectorAll('input[data-k]').forEach(function (cb) { cb.onchange = function () { var k = cb.getAttribute('data-k'); vis[k] = cb.checked; prims[k].forEach(function (p) { p.show = cb.checked; }); scene.requestRender(); }; });
    $('#o24lgo').onclick = function () {
      if (!records.length) return; var sx = 0, sz = 0, n = 0; records.forEach(function (r) { var q = r.polys[0][0][0]; sx += q[0]; sz += q[1]; n++; });
      viewer.camera.flyTo({ destination: cart(sx / n, sz / n + 1800, 2500), orientation: { heading: 0, pitch: Cesium.Math.toRadians(-55), roll: 0 }, duration: 1.5 });
    };
    var handler = new Cesium.ScreenSpaceEventHandler(scene.canvas);
    handler.setInputAction(function (e) {
      st.clicks = (st.clicks || 0) + 1; if (!records.length) return; var f; try { f = scene.pick(e.position); } catch (x) { st.pickErr = String(x && x.message || x).slice(0, 80); return; }
      st.lastPick = f ? (f.id && f.id.layer || 'other') : 'none';
      var id = f && f.id; if (!id || id.layer !== 'supplement-local') return;
      var idx = f.primitive && f.primitive._lcIdx ? f.primitive._lcIdx[id.idx] : null; var r = idx != null ? records[idx] : null; if (!r) return;
      var info = $('#o24linfo'); info.style.display = 'block';
      info.textContent = '【補完候補・未採用】\nID: ' + r.id + '\n高さ: ' + CLASSES[r.cls].label + (r.cls === 'unknown' ? '' : ' ' + r.h + ' m' + (r.cls === 'estimated' ? '（推定）' : r.cls === 'unverified' ? '（未確認）' : '')) + (r.src ? '\n根拠: ' + r.src : '') + '\n※ 公式建物ではありません';
      root.__lastLocalOverlayPick = { id: r.id, cls: r.cls, h: r.h };
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK);
    function destroy() { clearAll(); try { handler.destroy(); } catch (e) { /* noop */ } ui.remove(); }
    var api = { state: st, validate: validate, destroy: destroy, clear: clearAll, loadText: function (t) { load(t, performance.now()); }, records: function () { return records; }, prims: prims, setVisible: function (k, v) { var cb = ui.querySelector('input[data-k="' + k + '"]'); if (cb) { cb.checked = !!v; cb.onchange(); } } };
    root.__osaka24LocalOverlay = api; return api;
  }
  root.Osaka24LocalOverlay = { mount: mount, validate: validate, LIMITS: LIMITS, CLASSES: CLASSES, SCHEMA: SCHEMA };
})(typeof window !== 'undefined' ? window : globalThis);
