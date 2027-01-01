/* Live City 大阪市24区 全域表示コア（PLATEAU 2025 LOD1 公式配信を直接ストリーム）。
 * 単独プレビュー(osaka24-official-preview.html にインライン化)と本体(?osaka24=1)で共用。
 * 実データはリポジトリに含めない。GET のみ・鍵不要。Ion 不使用。 */
(function (root) {
  'use strict';
  const WARDS = /*WARDS*/[["27102", "都島区", "https://assets.cms.plateau.reearth.io/assets/ea/520f01-415e-424f-a973-6a35856e6430/27100_osaka-shi_city_2025_citygml_1_op_bldg_3dtiles_27102_miyakojima-ku_lod1/tileset.json", 11.5], ["27103", "福島区", "https://assets.cms.plateau.reearth.io/assets/db/dadcf8-1214-4161-bf22-a60d9142cfc7/27100_osaka-shi_city_2025_citygml_1_op_bldg_3dtiles_27103_fukushima-ku_lod1/tileset.json", 8.1], ["27104", "此花区", "https://assets.cms.plateau.reearth.io/assets/4c/7f47b0-6ff9-41ce-92b4-b2dbeb3be119/27100_osaka-shi_city_2025_citygml_1_op_bldg_3dtiles_27104_konohana-ku_lod1/tileset.json", 11.3], ["27106", "西区", "https://assets.cms.plateau.reearth.io/assets/37/00bcbf-5b8c-49be-9c89-76a68507aa61/27100_osaka-shi_city_2025_citygml_1_op_bldg_3dtiles_27106_nishi-ku_lod1/tileset.json", 7.7], ["27107", "港区", "https://assets.cms.plateau.reearth.io/assets/58/e2ff4e-4afe-40d9-97ff-f12371127bb9/27100_osaka-shi_city_2025_citygml_1_op_bldg_3dtiles_27107_minato-ku_lod1/tileset.json", 10.2], ["27108", "大正区", "https://assets.cms.plateau.reearth.io/assets/06/2458e8-5ace-4b51-9f99-c4a048852a11/27100_osaka-shi_city_2025_citygml_1_op_bldg_3dtiles_27108_taisho-ku_lod1/tileset.json", 11.1], ["27109", "天王寺区", "https://assets.cms.plateau.reearth.io/assets/84/435ce6-00dd-47fe-87db-19958af5a6ac/27100_osaka-shi_city_2025_citygml_1_op_bldg_3dtiles_27109_tennoji-ku_lod1/tileset.json", 8.5], ["27111", "浪速区", "https://assets.cms.plateau.reearth.io/assets/01/9e98f9-121f-4a18-80c8-32b2c3fc071c/27100_osaka-shi_city_2025_citygml_1_op_bldg_3dtiles_27111_naniwa-ku_lod1/tileset.json", 6.5], ["27113", "西淀川区", "https://assets.cms.plateau.reearth.io/assets/87/d206f3-29c6-4b1e-8135-08f9a9a870a3/27100_osaka-shi_city_2025_citygml_1_op_bldg_3dtiles_27113_nishiyodogawa-ku_lod1/tileset.json", 17.0], ["27114", "東淀川区", "https://assets.cms.plateau.reearth.io/assets/ba/a16b05-652a-491b-9e0e-b3550398e65f/27100_osaka-shi_city_2025_citygml_1_op_bldg_3dtiles_27114_higashiyodogawa-ku_lod1/tileset.json", 22.6], ["27115", "東成区", "https://assets.cms.plateau.reearth.io/assets/0e/c24fa1-af58-48c9-bf24-63bc58daaaf1/27100_osaka-shi_city_2025_citygml_1_op_bldg_3dtiles_27115_higashinari-ku_lod1/tileset.json", 12.9], ["27116", "生野区", "https://assets.cms.plateau.reearth.io/assets/4a/9f6675-d430-4170-8a40-df8308ee9984/27100_osaka-shi_city_2025_citygml_1_op_bldg_3dtiles_27116_ikuno-ku_lod1/tileset.json", 25.2], ["27117", "旭区", "https://assets.cms.plateau.reearth.io/assets/25/e6ec51-85da-4133-b595-91a1dca16fea/27100_osaka-shi_city_2025_citygml_1_op_bldg_3dtiles_27117_asahi-ku_lod1/tileset.json", 14.7], ["27118", "城東区", "https://assets.cms.plateau.reearth.io/assets/bb/0993c8-e192-458b-8c87-bd507f7d811a/27100_osaka-shi_city_2025_citygml_1_op_bldg_3dtiles_27118_joto-ku_lod1/tileset.json", 19.8], ["27119", "阿倍野区", "https://assets.cms.plateau.reearth.io/assets/43/2982ec-f91c-4d81-a70f-d13c997f520a/27100_osaka-shi_city_2025_citygml_1_op_bldg_3dtiles_27119_abeno-ku_lod1/tileset.json", 15.5], ["27120", "住吉区", "https://assets.cms.plateau.reearth.io/assets/48/116eb6-d434-4920-9de1-5951e53b099e/27100_osaka-shi_city_2025_citygml_1_op_bldg_3dtiles_27120_sumiyoshi-ku_lod1/tileset.json", 20.5], ["27121", "東住吉区", "https://assets.cms.plateau.reearth.io/assets/e6/22e19a-e2d1-4334-8b5c-85eb5401c0ce/27100_osaka-shi_city_2025_citygml_1_op_bldg_3dtiles_27121_higashisumiyoshi-ku_lod1/tileset.json", 22.3], ["27122", "西成区", "https://assets.cms.plateau.reearth.io/assets/33/62510b-6c6f-4937-94d4-777874906ac8/27100_osaka-shi_city_2025_citygml_1_op_bldg_3dtiles_27122_nishinari-ku_lod1/tileset.json", 18.4], ["27123", "淀川区", "https://assets.cms.plateau.reearth.io/assets/da/6340ff-d3c4-4e15-8577-975d0ba44446/27100_osaka-shi_city_2025_citygml_1_op_bldg_3dtiles_27123_yodogawa-ku_lod1/tileset.json", 23.8], ["27124", "鶴見区", "https://assets.cms.plateau.reearth.io/assets/2c/2d107b-375a-49c9-8877-106ed53db820/27100_osaka-shi_city_2025_citygml_1_op_bldg_3dtiles_27124_tsurumi-ku_lod1/tileset.json", 15.5], ["27125", "住之江区", "https://assets.cms.plateau.reearth.io/assets/74/4f2272-b0ef-4742-bb22-f9f97ef662cf/27100_osaka-shi_city_2025_citygml_1_op_bldg_3dtiles_27125_suminoe-ku_lod1/tileset.json", 17.8], ["27126", "平野区", "https://assets.cms.plateau.reearth.io/assets/de/f68892-cd4e-476e-899e-7a9818f41fee/27100_osaka-shi_city_2025_citygml_1_op_bldg_3dtiles_27126_hirano-ku_lod1/tileset.json", 27.1], ["27127", "北区", "https://assets.cms.plateau.reearth.io/assets/73/bc9017-e521-43f2-8777-2837eefd9795/27100_osaka-shi_city_2025_citygml_1_op_bldg_3dtiles_27127_kita-ku_lod1/tileset.json", 12.9], ["27128", "中央区", "https://assets.cms.plateau.reearth.io/assets/6e/cc10bb-07ec-4f6c-949d-aaace115b581/27100_osaka-shi_city_2025_citygml_1_op_bldg_3dtiles_27128_chuo-ku_lod1/tileset.json", 11.5]];
  const ALL_RECT = [135.376, 34.587, 135.599, 34.768];
  function mount(o) {
    const Cesium = o.Cesium, viewer = o.viewer, scene = viewer.scene, T0 = performance.now();
    const tag = 'osaka24';
    const state = {}, tsets = {};
    let shown = true, destroyed = false;
    const style = new Cesium.Cesium3DTileStyle({ color: { conditions: [
      ["Number(${feature['bldg:measuredHeight']}) >= 60", "color('#ffb454')"],
      ["Number(${feature['bldg:measuredHeight']}) >= 30", "color('#8fd3ff')"],
      ["Number(${feature['bldg:measuredHeight']}) >= 12", "color('#a9b8d8')"],
      ["true", "color('#8e9ab4')"]] } });
    // ---- UI（画面を覆わない: 既定で折りたたみ、小さなバッジのみ）
    const css = document.createElement('style');
    css.textContent = '#o24{position:fixed;' + (o.corner || 'left:8px;bottom:8px') + ';z-index:30;font:12px/1.4 sans-serif;color:#eef1f3}' +
      '#o24 .bar{background:#050a18e6;border-radius:6px;padding:4px 8px;cursor:pointer;display:inline-block;max-width:330px}' +
      '#o24 .body{display:none;background:#050a18e6;border-radius:6px;padding:6px;margin-top:4px;max-height:50vh;overflow:auto;width:250px}' +
      '#o24.open .body{display:block}#o24 button{font:12px sans-serif;margin:1px;padding:2px 6px;cursor:pointer}' +
      '#o24 .w{display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #223;padding:1px 0}' +
      '#o24 .s{font-size:11px;color:#9ab}#o24 .w.ok .s{color:#6f6}#o24 .w.err .s{color:#f77}#o24 .w.ld .s{color:#fc6}' +
      '#o24info{position:fixed;right:8px;bottom:8px;max-width:340px;background:#050a18e6;color:#eef1f3;padding:6px 8px;border-radius:6px;font:12px/1.4 sans-serif;white-space:pre-wrap;z-index:30;display:none}';
    document.head.appendChild(css);
    const ui = document.createElement('div'); ui.id = 'o24';
    ui.innerHTML = '<div class="bar" id="o24bar">大阪市24区 ▸</div><div class="body"><div style="margin-bottom:4px"><button id="o24home">全域に戻る</button><button id="o24top">真上</button>' + (o.onExit ? '<button id="o24exit">元の表示へ</button>' : '') + '</div><div id="o24layers" style="border-bottom:1px solid #223;margin-bottom:4px;padding-bottom:3px"><label><input type="checkbox" id="o24road"> 道路・河川（地理院 淡色地図・公式無料配信）</label><br><label><input type="checkbox" id="o24sup" disabled> 補完候補（非公開ローカルのみ・未接続）</label><div id="o24supnote" style="display:none;font-size:10px;color:#ffb0f0">補完候補は公式建物ではなく未採用の候補です。高さ・位置は補完側の既存の扱い（実測/推定/未確認/輪郭のみ、位置補正なし）。保留: 道路との干渉・既存建物との重複の検査は未了。クリックで出典・高さ根拠を表示。</div><div class="s" id="o24layerinfo">道路・河川は全24区に地図画像として重ねます（3D線ではありません）。補完候補はローカル非公開データ指定時のみ。</div></div><div id="o24list"></div>' +
      '<div style="font-size:10px;color:#ffd580;margin-top:4px">PLATEAU 2025 LOD1(テクスチャなし・高さ色分け)を公式配信から直接表示。道路・河川は地理院 淡色地図（公式・画像）を重ねて個別にON/OFFでき、補完候補・町名は含まず、位置補正なし。出典: 国土交通省 Project PLATEAU 大阪市建築物モデル(2025)。<a style="color:#9cf" target="_blank" rel="noopener" href="https://www.mlit.go.jp/plateau/site-policy/">サイトポリシー</a></div></div>';
    document.body.appendChild(ui);
    const info = document.createElement('div'); info.id = 'o24info'; document.body.appendChild(info);
    ui.querySelector('#o24bar').onclick = () => ui.classList.toggle('open');
    const list = ui.querySelector('#o24list');
    for (const [code, name, url, mb] of WARDS) {
      state[code] = { code, name, mb, status: 'loading', failed: 0, firstMs: null, visible: 0, everVisible: false };
      const d = document.createElement('div'); d.className = 'w ld'; d.id = 'o24w' + code;
      d.innerHTML = '<span>' + name + ' <span class="s" id="o24s' + code + '">準備中</span></span><button data-c="' + code + '">移動</button>'; list.appendChild(d);
    }
    function renderStatus() {
      const v = Object.values(state);
      const vis = v.filter((x) => x.visible > 0).length, ever = v.filter((x) => x.everVisible).length;
      const ld = v.filter((x) => x.status === 'loading' || (x.status === 'ready' && !x.everVisible)).length, er = v.filter((x) => x.status === 'error' || x.failed > 0).length;
      const bar = ui.querySelector('#o24bar');
      bar.textContent = '大阪市24区 建物表示 ' + vis + '/24 ・読込中 ' + ld + ' ・失敗 ' + er + (ui.classList.contains('open') ? ' ▾' : ' ▸');
      for (const x of v) {
        const e = ui.querySelector('#o24s' + x.code), w = ui.querySelector('#o24w' + x.code); if (!e) continue;
        e.textContent = x.status === 'error' ? '失敗' : x.visible > 0 ? '表示中 ' + x.visible.toLocaleString() + '棟' : x.everVisible ? '視野外/未選択' : x.status === 'ready' ? '建物読込中' : '準備中';
        w.className = 'w ' + (x.status === 'error' || x.failed > 0 ? 'err' : x.visible > 0 ? 'ok' : 'ld');
      }
    }
    function adaptSse() {
      const h = viewer.camera.positionCartographic.height;
      const sse = h > 15000 ? 10 : h > 5000 ? 8 : 4;   // 遠景は粗く・拡大で詳細。全域でも各区の粗いルートが確実に選ばれる値
      // 各区のルート(粗い代表タイル)は、ルートの画面誤差が閾値未満だと「十分粗い」と判定され一度も要求されない(実測: 遠景で5区が0棟のまま停止)。
      // 各区の閾値をルート誤差の80%まで下げ(ルートは必ず要求・選択され、さらに1段だけ細かい子タイルも取得される)、全区で少なくとも粗いタイルを確実に表示する。読込後に閾値を戻すと選択が0棟になる現象も実測したため常時適用。
      for (const c in tsets) {
        const t = tsets[c], r = t.root; let v = sse;
        if (r && r._screenSpaceError > 0) v = Math.min(sse, Math.max(0.5, r._screenSpaceError * 0.8));
        t.maximumScreenSpaceError = v;
      }
      return sse;
    }
    function poll() {
      if (destroyed) return;
      for (const c in tsets) {
        const s = state[c], n = tsets[c].statistics.numberOfFeaturesSelected || 0;
        s.visible = shown ? n : 0; if (n > 0 && s.firstMs === null) s.firstMs = Math.round(performance.now() - T0); if (n > 0) s.everVisible = true;
      }
      if (shown && !o.noHeightAdapt) adaptSse();
      renderStatus();
    }
    const pollTimer = setInterval(poll, 500);
    async function load(code, url) {
      try {
        // 全域メモリ制御: 区あたり 24MB(+24MB overflow) ≒ 24区で最大約1.1GB上限。遠景は粗いので実使用は大幅に小さい
        const ts = await Cesium.Cesium3DTileset.fromUrl(url, { maximumScreenSpaceError: 10, cacheBytes: 24 * 1048576, maximumCacheOverflowBytes: 24 * 1048576, skipLevelOfDetail: true, dynamicScreenSpaceError: true, dynamicScreenSpaceErrorDensity: 0.0005, cullRequestsWhileMoving: true, cullRequestsWhileMovingMultiplier: 120, preferLeaves: false, foveatedScreenSpaceError: true });
        if (destroyed) { ts.destroy(); return; }
        ts.style = style; ts.show = shown; ts._lcOsaka24 = true; tsets[code] = ts; scene.primitives.add(ts); scene.requestRender();
        state[code].status = 'ready';
        ts.tileFailed.addEventListener(() => { state[code].failed++; });
      } catch (e) { state[code].status = 'error'; state[code].err = String(e && e.message || e).slice(0, 120); }
    }
    // 公平な読込: 24区のルート tileset は小さいので 6 本並列で全区を先に開く。以降の b3dm 要求は Cesium の要求スケジューラが
    // 画面内誤差の大きい順(=遠景では各区の粗いルートが先)に処理する。
    const loadedW = {}; const loadWard = (code) => { const w = WARDS.find((x) => x[0] === code); if (!w || loadedW[code]) return loadedW[code] || Promise.resolve(); return (loadedW[code] = load(w[0], w[2])); };
    const loadAll = async () => { const q = WARDS.slice(); await Promise.all(Array.from({ length: 6 }, async () => { while (q.length) { const w = q.shift(); await loadWard(w[0]); } })); state.__allRootsMs = Math.round(performance.now() - T0); };
    if (!o.lazy) loadAll();
        const render = setInterval(() => { if (!destroyed && shown) scene.requestRender(); }, 250);
    function view(lon, lat, h, p) { viewer.camera.setView({ destination: Cesium.Cartesian3.fromDegrees(lon, lat, h), orientation: { heading: 0, pitch: Cesium.Math.toRadians(p), roll: 0 } }); scene.requestRender(); }
    const homeOblique = () => view(135.4875, 34.5600, 32000, -68);   // 24区の南端(住吉・住之江等)が視錐台の後縁から外れない位置（旧 34.63/-72 は 1280x800 で住吉が常に視野外）
    const homeTop = () => view(135.4875, 34.6775, 42000, -90);
    ui.querySelector('#o24home').onclick = homeOblique; ui.querySelector('#o24top').onclick = homeTop;
    const ex = ui.querySelector('#o24exit'); if (ex) ex.onclick = () => o.onExit();
    list.addEventListener('click', (ev) => { const c = ev.target.dataset && ev.target.dataset.c; const ts = c && tsets[c]; if (!ts) return;
      viewer.camera.flyToBoundingSphere(ts.boundingSphere, { duration: 1.2, offset: new Cesium.HeadingPitchRange(0, Cesium.Math.toRadians(-40), ts.boundingSphere.radius * 1.6) }); });
    // ---- 道路・河川: 地理院 淡色地図(公式・無料・鍵不要)を画像として重ねる。個別ON/OFF。位置補正なし。
    let roadLayer = null;
    const roadCb = ui.querySelector('#o24road');
    roadCb.onchange = () => {
      if (roadCb.checked) {
        if (!roadLayer) {
          roadLayer = viewer.imageryLayers.addImageryProvider(new Cesium.UrlTemplateImageryProvider({ url: 'https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png', maximumLevel: 18,
            credit: new Cesium.Credit('<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener">地理院タイル（淡色地図）</a>', true) }));
          roadLayer.alpha = 0.85; roadLayer._lcOsaka24 = true;
        }
        roadLayer.show = true;
      } else if (roadLayer) roadLayer.show = false;
      scene.requestRender();
    };
    // ---- 補完候補: 本体側(?supplement=1 / ローカル非公開注入)の SUP が存在するときだけ切替可能。公開データは持たない。
    const supCb = ui.querySelector('#o24sup');
    const supTimer = setInterval(() => { const S = root.__lcSup; if (S && supCb.disabled) { supCb.disabled = false; supCb.checked = true; supCb.parentNode.lastChild.textContent = ' 補完候補（マゼンタ・非公開ローカル・publishable=false・未採用）'; const n = document.getElementById('o24supnote'); if (n) n.style.display = 'block'; } }, 1000);
    supCb.onchange = () => { const S = root.__lcSup; if (!S) return; try { supCb.checked ? S.enable() : S.disable(); } catch (e) { /* noop */ } };
    const handler = new Cesium.ScreenSpaceEventHandler(scene.canvas);
    handler.setInputAction((e) => {
      if (!shown) return; const f = scene.pick(e.position);
      { const S = root.__lcSup; let d = null; try { const rec = S && f && S.pickRecord(f); d = rec && S.describe(rec); } catch (x) { d = null; }
        if (d) { info.style.display = 'block'; info.textContent = '【補完候補・未採用】' + (d.title || '') + '\nID: ' + (d.id || '') + '\n高さ: ' + (d.heightLabel || '不明') + (d.height != null ? ' ' + d.height + ' m' : '') + '\n保留: 道路干渉・重複の検査は未了'; root.__lastOsaka24Pick = { supplement: true, id: d.id || null }; return; } }
      if (Cesium.defined(f) && f.tileset && f.tileset._lcOsaka24 && f.getProperty) {
        const g = (n) => f.getProperty(n);
        info.style.display = 'block'; info.textContent = '建物 ' + (g('gml:name') || '') + '\nID: ' + (g('gml_id') || '') + '\n区: ' + (g('city_name') || '') + '\n高さ: ' + (g('bldg:measuredHeight') ?? '不明') + ' m\n階数: ' + (g('bldg:storeysAboveGround') ?? '不明') + '\n出典: PLATEAU 2025 LOD1';
        root.__lastOsaka24Pick = { id: g('gml_id') || null, city: g('city_name') || null, h: g('bldg:measuredHeight') ?? null };
      } else { info.style.display = 'none'; root.__lastOsaka24Pick = null; }
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK);
    function setShown(v) { shown = !!v; for (const c in tsets) tsets[c].show = shown; ui.style.display = shown ? '' : 'none'; if (!shown) info.style.display = 'none'; scene.requestRender(); }
    function destroy() { destroyed = true; clearInterval(pollTimer); clearInterval(supTimer); if (roadLayer) { try { viewer.imageryLayers.remove(roadLayer); } catch (e) { /* noop */ } } clearInterval(render); handler.destroy(); for (const c in tsets) { try { scene.primitives.remove(tsets[c]); } catch (e) { /* noop */ } } ui.remove(); info.remove(); css.remove(); }
    const setTilesShown = (v) => { for (const c in tsets) tsets[c].show = !!v; scene.requestRender(); };
    const api = { state, tsets, viewer, loadWard, loadAll, setTilesShown, roadToggle: (v) => { roadCb.checked = !!v; roadCb.onchange(); }, roadLayer: () => roadLayer, homeOblique, homeTop, view, setShown, destroy, adaptSse,
      stats: () => { poll(); return { wards: Object.values(state).filter((s) => s.code).map((s) => ({ code: s.code, status: s.status, visible: s.visible, everVisible: s.everVisible, failed: s.failed, firstMs: s.firstMs })),
        visibleWards: Object.values(state).filter((s) => s.visible > 0).length, allRootsMs: state.__allRootsMs || null, webgl: !!scene.context }; } };
    root.__osaka24 = api; return api;
  }
  root.Osaka24 = { mount, WARDS, ALL_RECT };
})(typeof window !== 'undefined' ? window : globalThis);
