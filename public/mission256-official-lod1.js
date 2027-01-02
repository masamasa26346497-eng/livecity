/* Mission256: PLATEAU 2025 大阪市 公式 LOD1 3D Tiles(公開配信) を既存の単一 Viewer へ接続する(詳細3D復旧)。
 *  - 出典: 国土交通省 Project PLATEAU(3D都市モデル 大阪市 2025, LOD1)。利用条件は PDL1.0 系(加工・出典表示が必要)。個別条件は未検証として扱う。
 *  - URL は旧 osaka24-core(既存 owner-only Site v4/v6)に記載されていた参照先。推測URLなし。鍵/secret なし。CORS: access-control-allow-origin:* (2027-01-02 に北区/中央区で HEAD/GET 確認)。
 *  - 既存 ext-3dtiles/index.json に区があれば本モジュールは何もしない(既存詳細を優先・重複させない)。?official=1 で強制、?official=0 で無効。
 *  - 軽量 BIN(osaka24.bin)は消さない。公式 tileset が読めなくても BIN は残る。二重描画の区単位抑止は ?o24hide=ward(既存 opt-in)のときだけ。
 *  - 読み込み: tileset.json(約45KB/区)を同時2件で順に取得し show=false で保持、カメラが近い区だけ show=true にして Cesium にタイルを要求させる(高度 MAXH 超は全て非表示)。 */
(function () {
  'use strict';
  var A = 'https://assets.cms.plateau.reearth.io/assets/';
  var S = '/27100_osaka-shi_city_2025_citygml_1_op_bldg_3dtiles_';
  function u(p, c, n) { return A + p + S + c + '_' + n + '_lod1/tileset.json'; }
  var WARDS = [
    ['27127', '北区', u('73/bc9017-e521-43f2-8777-2837eefd9795', '27127', 'kita-ku')],
    ['27128', '中央区', u('6e/cc10bb-07ec-4f6c-949d-aaace115b581', '27128', 'chuo-ku')],
    ['27106', '西区', u('37/00bcbf-5b8c-49be-9c89-76a68507aa61', '27106', 'nishi-ku')],
    ['27111', '浪速区', u('01/9e98f9-121f-4a18-80c8-32b2c3fc071c', '27111', 'naniwa-ku')],
    ['27102', '都島区', u('ea/520f01-415e-424f-a973-6a35856e6430', '27102', 'miyakojima-ku')],
    ['27103', '福島区', u('db/dadcf8-1214-4161-bf22-a60d9142cfc7', '27103', 'fukushima-ku')],
    ['27104', '此花区', u('4c/7f47b0-6ff9-41ce-92b4-b2dbeb3be119', '27104', 'konohana-ku')],
    ['27107', '港区', u('58/e2ff4e-4afe-40d9-97ff-f12371127bb9', '27107', 'minato-ku')],
    ['27108', '大正区', u('06/2458e8-5ace-4b51-9f99-c4a048852a11', '27108', 'taisho-ku')],
    ['27109', '天王寺区', u('84/435ce6-00dd-47fe-87db-19958af5a6ac', '27109', 'tennoji-ku')],
    ['27113', '西淀川区', u('87/d206f3-29c6-4b1e-8135-08f9a9a870a3', '27113', 'nishiyodogawa-ku')],
    ['27114', '東淀川区', u('ba/a16b05-652a-491b-9e0e-b3550398e65f', '27114', 'higashiyodogawa-ku')],
    ['27115', '東成区', u('0e/c24fa1-af58-48c9-bf24-63bc58daaaf1', '27115', 'higashinari-ku')],
    ['27116', '生野区', u('4a/9f6675-d430-4170-8a40-df8308ee9984', '27116', 'ikuno-ku')],
    ['27117', '旭区', u('25/e6ec51-85da-4133-b595-91a1dca16fea', '27117', 'asahi-ku')],
    ['27118', '城東区', u('bb/0993c8-e192-458b-8c87-bd507f7d811a', '27118', 'joto-ku')],
    ['27119', '阿倍野区', u('43/2982ec-f91c-4d81-a70f-d13c997f520a', '27119', 'abeno-ku')],
    ['27120', '住吉区', u('48/116eb6-d434-4920-9de1-5951e53b099e', '27120', 'sumiyoshi-ku')],
    ['27121', '東住吉区', u('e6/22e19a-e2d1-4334-8b5c-85eb5401c0ce', '27121', 'higashisumiyoshi-ku')],
    ['27122', '西成区', u('33/62510b-6c6f-4937-94d4-777874906ac8', '27122', 'nishinari-ku')],
    ['27123', '淀川区', u('da/6340ff-d3c4-4e15-8577-975d0ba44446', '27123', 'yodogawa-ku')],
    ['27124', '鶴見区', u('2c/2d107b-375a-49c9-8877-106ed53db820', '27124', 'tsurumi-ku')],
    ['27125', '住之江区', u('74/4f2272-b0ef-4742-bb22-f9f97ef662cf', '27125', 'suminoe-ku')],
    ['27126', '平野区', u('de/f68892-cd4e-476e-899e-7a9818f41fee', '27126', 'hirano-ku')]
  ];
  var MAXH = 7000;          // これより高い(遠景)では公式詳細を要求しない。BIN が担当
  var CONC = 2;             // tileset.json の同時取得数
  var st = { enabled: false, reason: 'not-started', maxH: MAXH, wards: {}, shown: [], queue: 0, errors: 0, h: null };
  WARDS.forEach(function (w) { st.wards[w[0]] = { name: w[1], state: 'idle', shown: false, tilesLoaded: false, error: null }; });
  var sets = {};
  var api = { state: function () { return JSON.parse(JSON.stringify(st)); },
    wards: WARDS.map(function (w) { return { code: w[0], name: w[1], url: w[2] }; }),
    loadedWards: function () { var o = []; for (var c in sets) { var t = sets[c]; if (t && !t.isDestroyed() && t.show && t.tilesLoaded) o.push(c); } return o; },
    officialState: function () { var o = {}; for (var c in st.wards) o[c] = { state: st.wards[c].state, shown: st.wards[c].shown, tilesLoaded: st.wards[c].tilesLoaded, tileErrors: st.wards[c].tileErrors || 0, tries: st.wards[c].tries || 0 }; return o; } };
  window.LC256 = api;

  function extHasWards() {
    var p = window.__lcIdx ? window.__lcIdx() : fetch('ext-3dtiles/index.json').then(function (r) { return r.ok ? r.json() : null; });
    return Promise.resolve(p).then(function (j) { var c = {}; if (j && Array.isArray(j.wards)) j.wards.forEach(function (w) { if (w && /^[0-9]{5}$/.test(String(w.code))) c[w.code] = 1; }); return c; }).catch(function () { return {}; });
  }

  api.init = function (o) {
    var Cesium = o.Cesium, viewer = o.viewer, q = new URLSearchParams(o.search != null ? o.search : location.search);
    var force = q.get('official');
    if (force === '0') { st.reason = 'disabled(?official=0)'; return; }
    (force === '1' ? Promise.resolve({}) : extHasWards()).then(function (ext) {
      // Mission257: 区単位。ext-3dtiles に有効な区はそちらを優先(重複しない)、無い区だけ公式LOD1で補う。
      var skip = WARDS.filter(function (w) { return ext[w[0]]; }).map(function (w) { return w[0]; });
      skip.forEach(function (c) { st.wards[c].state = 'ext-priority'; });
      st.extWards = skip;
      var rest = WARDS.filter(function (w) { return !ext[w[0]]; });
      if (!rest.length) { st.enabled = false; st.reason = 'ext-3dtiles が全24区を提供(重複しない)'; return; }
      st.enabled = true; st.reason = force === '1' ? 'forced' : (skip.length ? 'ext-3dtiles 未提供の ' + rest.length + ' 区のみ公式LOD1で補完' : 'ext-3dtiles に区なし → 公式LOD1へ接続');
      run(Cesium, viewer, rest);
    });
  };

  function run(Cesium, viewer, list) {
    var scene = viewer.scene, pending = list.slice(), active = 0, stopped = false;
    function camH() { try { return viewer.camera.positionCartographic.height; } catch (e) { return 1e9; } }
    function pump() {
      if (stopped || camH() > MAXH) return;
      while (active < CONC && pending.length) { var w = pending.shift(); load(w); }
      st.queue = pending.length;
    }
    function load(w) {
      var code = w[0], rec = st.wards[code]; active++; rec.state = 'loading';
      Cesium.Cesium3DTileset.fromUrl(w[2], { maximumScreenSpaceError: 16, cacheBytes: 128 * 1048576, maximumCacheOverflowBytes: 64 * 1048576 }).then(function (ts) {
        ts.show = false; ts.style = new Cesium.Cesium3DTileStyle({ color: "color('#d9dde4')" }); ts._lc256 = code;
        scene.primitives.add(ts); sets[code] = ts; rec.state = 'ready';
        ts.tileFailed.addEventListener(function (e) { rec.tileErrors = (rec.tileErrors || 0) + 1; rec.lastTileError = String((e && e.message) || '').slice(0, 120); });
        ts.allTilesLoaded.addEventListener(function () { rec.tilesLoaded = true; });
        ts.loadProgress.addEventListener(function (n, p) { if (n + p > 0) rec.tilesLoaded = false; });
      }).catch(function (e) {
        rec.state = 'failed'; rec.tries = (rec.tries || 0) + 1; if (rec.tries < 3) setTimeout(function () { if (rec.state === 'failed') { rec.state = 'idle'; pending.push(w); } }, 5000 * rec.tries); rec.error = String((e && e.message) || e).slice(0, 160); st.errors++;   // BIN は残る。未ロードを表示済みにしない
      }).then(function () { active--; sync(); pump(); });
    }
    function sync() {
      var h = camH(), shown = []; st.h = Math.round(h);
      var cam = viewer.camera.positionWC;
      for (var code in sets) {
        var ts = sets[code]; if (!ts || ts.isDestroyed()) continue;
        var on = false;
        if (h <= MAXH) { var bs = ts.boundingSphere; on = Cesium.Cartesian3.distance(cam, bs.center) < bs.radius * 1.2 + h * 3; }
        if (ts.show !== on) { ts.show = on; scene.requestRender(); }
        st.wards[code].shown = on; if (on) shown.push(code);
      }
      st.shown = shown; st.queue = pending.length;
    }
    function tick() { sync(); pump(); }
    viewer.camera.moveEnd.addEventListener(tick);
    viewer.camera.changed.addEventListener(sync);
    var iv = setInterval(tick, 1500);
    api.stop = function () { stopped = true; clearInterval(iv); for (var c in sets) { try { if (!sets[c].isDestroyed()) scene.primitives.remove(sets[c]); } catch (e) { /* noop */ } } sets = {}; };
    tick();
  }
})();
