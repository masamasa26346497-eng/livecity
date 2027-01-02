/* Live City: 国土地理院ベクトルタイル由来の「PLATEAUに無い建物輪郭」(高さなし)を既存 Cesium Viewer に自動ロードする(Mission265)。
 * - 同一オリジン ./gsi-bvmap/manifest.json と区別シャードのみ取得。無ければ何もしない(従来表示のまま)。?gsi=0 で無効。
 * - 座標は本体と同一の znorth-neg-v1(位置補正なし)。高さ不明は押出さず地面の薄い面(輪郭)。推定3Dにしない。公式建物・BINは消さない/置換しない。
 * - 出典: 国土地理院ベクトルタイル提供実験(国土地理院コンテンツ利用規約)。オーナー限定確認用(publishable=false)。 */
(function (root) {
  'use strict';
  var fin = function (v) { return typeof v === 'number' && isFinite(v); };
  function validateShard(doc, entry) {
    if (!doc || doc.schema !== 'livecity.gsi-bvmap-outline-shard/1') return 'schema不正';
    if (doc.coordinateConvention !== 'znorth-neg-v1') return '座標規約不正';
    if (doc.heightClass !== 'none') return '高さ区分が none ではありません';
    if (!Array.isArray(doc.b)) return 'b がありません';
    if (entry && doc.b.length !== entry.count) return '件数不一致';
    for (var i = 0; i < doc.b.length; i++) { var fp = doc.b[i].fp; if (!Array.isArray(fp) || fp.length < 3 || fp.length > 400 || !fp.every(function (p) { return Array.isArray(p) && fin(p[0]) && fin(p[1]) && Math.abs(p[0]) < 60000 && Math.abs(p[1]) < 60000; })) return '輪郭不正(' + i + ')'; }
    return null;
  }
  function init(o) {
    var Cesium = o.Cesium, viewer = o.viewer, scene = viewer.scene, P = o.PROJ || { clat: 34.604208, clon: 135.525020, mpd: 111320 };
    if (/[?&]gsi=0(&|$)/.test(o.search || '')) return null;
    var cosC = Math.cos(P.clat * Math.PI / 180);
    var st = { state: 'loading', manifest: null, shards: {}, built: 0, count: 0, errors: [], height: 'none', attribution: null, readyMs: null };
    var t0 = performance.now(), prims = [], dead = false;
    function cart(p) { return Cesium.Cartesian3.fromDegrees(P.clon + p[0] / (cosC * P.mpd), P.clat - p[1] / P.mpd, 2.2); }
    function buildBatch(list, base) {
      var inst = list.map(function (b, i) { return new Cesium.GeometryInstance({ geometry: new Cesium.PolygonGeometry({ polygonHierarchy: new Cesium.PolygonHierarchy(b.fp.map(cart)), height: 2.2, vertexFormat: Cesium.PerInstanceColorAppearance.VERTEX_FORMAT }), attributes: { color: Cesium.ColorGeometryInstanceAttribute.fromColor(Cesium.Color.fromCssColorString('#ffd24a').withAlpha(0.5)) }, id: { layer: 'gsi-outline', sid: b.id } }); });
      return new Cesium.Primitive({ geometryInstances: inst, appearance: new Cesium.PerInstanceColorAppearance({ flat: true, translucent: true }), asynchronous: true, allowPicking: true, releaseGeometryInstances: true });
    }
    var note = document.createElement('div'); note.id = 'gsi-outline-note'; note.style.cssText = 'position:fixed;left:8px;bottom:34px;z-index:31;background:#050a18d0;color:#ffe9a8;font:10px/1.4 sans-serif;padding:3px 6px;border-radius:4px;display:none;max-width:320px';
    document.body.appendChild(note);
    function finish() { st.state = 'ready'; st.readyMs = Math.round(performance.now() - t0); note.style.display = ''; note.textContent = '黄: 地理院ベクトルタイル由来の建物輪郭 ' + st.count.toLocaleString() + '棟(高さ不明・PLATEAUに無いもの・確認用)。出典: 国土地理院ベクトルタイル提供実験'; scene.requestRender(); }
    fetch('gsi-bvmap/manifest.json', { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (m) {
      if (m.schema !== 'livecity.gsi-bvmap-outline-manifest/1' || m.coordinateConvention !== 'znorth-neg-v1' || !Array.isArray(m.shards)) throw new Error('manifest不正');
      st.manifest = { counts: m.counts, height: m.height, shards: m.shards.length }; st.attribution = m.source && m.source.attribution; st.height = m.height && m.height.class;
      var q = m.shards.slice(), batches = [];
      function next() {
        if (dead) return; var e = q.shift(); if (!e) return flush();
        fetch('gsi-bvmap/' + e.file).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); }).then(function (txt) {
          var doc = JSON.parse(txt), err = validateShard(doc, e); if (err) throw new Error(err);
          st.shards[e.ward] = { count: doc.b.length, state: 'ok' }; for (var s = 0; s < doc.b.length; s += 400) batches.push(doc.b.slice(s, s + 400)); setTimeout(next, 0);
        }).catch(function (er) { st.shards[e.ward] = { state: 'failed', error: String(er.message || er).slice(0, 80) }; st.errors.push(e.ward + ':' + (er.message || er)); setTimeout(next, 0); });
      }
      function flush() {
        var n = 0; (function step() { if (dead) return; var t1 = performance.now(); while (n < batches.length && performance.now() - t1 < 6) { var b = batches[n++]; var p = buildBatch(b); prims.push(p); scene.primitives.add(p); st.count += b.length; st.built = n; } scene.requestRender(); if (n < batches.length) setTimeout(step, 0); else finish(); })();
      }
      next();
    }).catch(function (e) { st.state = /HTTP 404/.test(String(e.message)) ? 'absent' : 'error'; st.errors.push(String(e.message || e)); });
    var api = { state: function () { return JSON.parse(JSON.stringify(st)); }, destroy: function () { dead = true; prims.forEach(function (p) { try { scene.primitives.remove(p); } catch (e) { /* noop */ } }); prims = []; note.remove(); } };
    root.LC265 = root.LC265 || {}; root.LC265.api = api; return api;
  }
  root.LC265 = root.LC265 || {}; root.LC265.init = init; root.LC265.validateShard = validateShard;
})(typeof window !== 'undefined' ? window : globalThis);
