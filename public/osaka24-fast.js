/* Live City 大阪市24区 全域「簡略3D実建物」高速表示層 (?osaka24=1&fast=1)。
 * ./osaka24.bin (tools/shared-city/osaka24-fast-pack.mjs が PLATEAU CityGML(配信BINは2024年度由来と確認済み: Mission260 body SHA一致)から作る 1棟12byte の回転矩形近似) を取得できたときだけ有効。
 * 1km格子のタイルごとに Geometry(頂点配列)を1つだけ作り Primitive 1個にまとめる。建物ごとの Entity / GeometryInstance は作らない。
 * 全域表示中は公式LOD1タイルを要求しない。カメラが近づくと簡略表示を隠し、視界内の区だけ公式LOD1(osaka24-core)を読み込んで表示。戻ると簡略へ。
 * bin が無い/壊れている場合は onFallback() を呼ぶだけ（従来表示）。実データ・秘密は含まない。 */
(function (root) {
  'use strict';
  function parse(buf) {
    const dv = new DataView(buf); const hl = dv.getUint32(0, true);
    const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl)));
    if (header.magic !== 'O24B' || header.version !== 1 || header.record.bytes !== 12) throw new Error('bad osaka24.bin header');
    const base = 4 + hl; let total = 0; for (const t of header.tiles) total += t[2];
    if (total !== header.count || base + total * 12 !== buf.byteLength) throw new Error('osaka24.bin size mismatch');
    return { header, dv, base };
  }
  function mount(o) {
    const Cesium = o.Cesium, viewer = o.viewer, scene = viewer.scene, T0 = performance.now();
    const st = { state: 'loading', count: 0, tiles: 0, prims: 0, mode: 'overview', switches: 0, buildMs: null, firstMs: null, fetchMs: null, bytes: 0, error: null, detailWards: 0 };
    const ATLAS = o.atlas !== undefined ? !!o.atlas : (typeof location !== 'undefined' && /[?&]atlas=1/.test(location.search));
    const bar = document.createElement('div'); bar.id = 'o24fast';
    bar.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:31;max-width:420px;background:#050a18e6;color:#ffd580;font:11px/1.4 sans-serif;padding:4px 8px;border-radius:6px;pointer-events:none';
    document.body.appendChild(bar);
    const info = document.createElement('div'); info.id = 'o24fastinfo';
    info.style.cssText = 'position:fixed;right:8px;bottom:8px;z-index:31;max-width:340px;background:#050a18e6;color:#eef1f3;font:12px/1.4 sans-serif;padding:6px 8px;border-radius:6px;white-space:pre-wrap;display:none';
    document.body.appendChild(info);
    const say = () => { bar.textContent = st.state === 'ready' ? ((ATLAS ? '簡略3D表示（遠景は平面の回転矩形近似・' : '簡略3D表示（回転矩形近似・') + st.count.toLocaleString() + '棟・PLATEAU 2024 CityGML 加工）' + (st.mode === 'detail' ? ' ／ 拡大中: 公式LOD1詳細' : ' ／ 拡大すると公式LOD1詳細に切替')) : st.state === 'loading' ? '簡略3Dを読込中…' : '';
      bar.style.display = bar.textContent ? '' : 'none'; };
    say();
    const prims = []; let data = null, destroyed = false, detail = false;
    // 248: 独立ローダー(o.core)が無い統合経路では、近景(detail)でも遠景を隠さない(公式詳細が未選択/ロード中/失敗でも白抜けにしない)。o.core がある従来経路のみ detail で隠す。
    const HIDE_IN_DETAIL = !!o.core; st.hideInDetail = HIDE_IN_DETAIL; const hd = () => detail && HIDE_IN_DETAIL;
    const FAR_LOD = ATLAS ? false : o.farLod !== undefined ? !!o.farLod : !(typeof location !== 'undefined' && /[?&]fastlod=0/.test(location.search));   // 試験用 ?fastlod=0 で無効化
    const FAR_IN = o.farIn || 16000, FAR_OUT = o.farOut || 12000; let far = false; const roofPrims = [];
    // ?atlas=1: 60万棟でも geometry を作らず、bin の回転矩形を Canvas へ1回描画して地表(地理座標)に貼る遠景(平面近似)。拡大で従来の公式詳細3D。
    let atlasLayer = null;
    const applyShow = () => { const sup = o.suppressWards ? false : !!(o.suppress && o.suppress());   // 246: suppressWards 指定時は区単位(rebuild)で隠すので全体抑止しない
        // 245: 本体が選択区の公式3Dを表示中は遠景を隠して二重描画を避ける(本体側フック。未指定なら従来動作)
      for (const p of prims) p.show = !hd() && !far && !sup; for (const p of roofPrims) p.show = !hd() && far && !sup;
      if (atlasLayer) { if (sup) { atlasLayer.show = false; } else if (!detail) { atlasLayer.show = true; atlasLayer.alpha = 1; } else { atlasLayer._lcHold = true; atlasLayer.alpha = 0.85; } } };
    const DET_IN = o.detailIn || 5500, DET_OUT = o.detailOut || 7500;   // カメラ高度(m)。ヒステリシスで往復のチラつきを防ぐ
    const baseH = Number(o.baseHeight || 0);
    // 簡略形の色: 高さ→色(公式表示と近い青灰系)、面ごとに固定の陰影(法線属性は持たない)
    const APP = new Cesium.Appearance({
      translucent: false, closed: false,
      vertexShaderSource: 'in vec3 position3DHigh;in vec3 position3DLow;in vec2 st;in float batchId;out vec2 v_st;void main(){vec4 p=czm_computePosition();v_st=st;gl_Position=czm_modelViewProjectionRelativeToEye*p;}',
      fragmentShaderSource: 'in vec2 v_st;void main(){float s=v_st.x;vec3 a=vec3(0.56,0.60,0.71);vec3 b=vec3(0.56,0.83,1.0);vec3 c=vec3(1.0,0.71,0.33);vec3 col=s<0.5?mix(a,b,s*2.0):mix(b,c,(s-0.5)*2.0);out_FragColor=vec4(col*v_st.y,1.0);}',
      renderState: { depthTest: { enabled: true }, cull: { enabled: false } } });
    function buildTile(ti, idx0, n, roof, hid) {   // roof=true: 遠景LOD(屋根の4頂点だけ。壁なし。頂点処理を約1/5にする)
      const h = data.header, dv = data.dv, base = data.base + idx0 * 12; const tx = h.tiles[ti][0], tz = h.tiles[ti][1];
      const O = h.origin, rad = Math.PI / 180;
      const cxm = (tx + 0.5) * h.tileSize, czm = (tz + 0.5) * h.tileSize;
      const lon0 = O.centerLon + cxm / (O.metersPerDegree * Math.cos(O.centerLat * rad)), lat0 = O.centerLat - czm / O.metersPerDegree;
      // タイル中心の ENU 接平面。局所 x(東), z(北=-z) を投影式の逆変換と整合する縮尺で東/北[m]へ。
      const E = Cesium.Ellipsoid.WGS84, e2 = 1 - (E.minimumRadius * E.minimumRadius) / (E.maximumRadius * E.maximumRadius), sl = Math.sin(lat0 * rad), cl = Math.cos(lat0 * rad);
      const N = E.maximumRadius / Math.sqrt(1 - e2 * sl * sl), M = E.maximumRadius * (1 - e2) / Math.pow(1 - e2 * sl * sl, 1.5);
      const kE = (Math.PI / 180) * N * cl / (O.metersPerDegree * Math.cos(O.centerLat * rad)), kN = (Math.PI / 180) * M / O.metersPerDegree;
      const vpb = roof ? 4 : 20, ipb = roof ? 6 : 30; let pos = new Float64Array(n * vpb * 3), stt = new Float32Array(n * vpb * 2), idx = new Uint32Array(n * ipb);
      const QP = h.quant.pos, QS = h.quant.size, QH = h.quant.height; let vp = 0, vs = 0, ip = 0, vi = 0;
      const push = (e, nn, u, sx, sy) => { pos[vp++] = e; pos[vp++] = nn; pos[vp++] = u; stt[vs++] = sx; stt[vs++] = sy; return vi++; };
      let kept = 0;
      for (let i = 0; i < n; i++) {
        const r = base + i * 12;
        if (hid && hid.has(dv.getUint8(r + 11))) continue;   // 246: 公式LOD1が ready になった区の棟だけ除く(区単位のLOD代替。他区は残す)
        kept++;
        const x = dv.getUint16(r, true) * QP - h.tileSize / 2, z = dv.getUint16(r + 2, true) * QP - h.tileSize / 2;   // タイル中心基準 [m]
        const w = dv.getUint16(r + 4, true) * QS / 2, d = dv.getUint16(r + 6, true) * QS / 2, hh = dv.getUint16(r + 8, true) * QH;
        const ang = dv.getUint8(r + 10) * Math.PI / 256; const ca = Math.cos(ang), sa = Math.sin(ang);
        const s = Math.min(1, hh / 60);
        // 局所(x,z)での4隅。z は北=負なので north = -z
        const cx = [], cz = [];
        for (const [a, b] of [[-w, -d], [w, -d], [w, d], [-w, d]]) { cx.push(x + a * ca - b * sa); cz.push(z + a * sa + b * ca); }
        const top = baseH + hh, bot = baseH;
        // 屋根(4頂点)
        const t0 = vi; for (let k = 0; k < 4; k++) push(cx[k] * kE, -cz[k] * kN, top, s, 1.0);
        idx[ip++] = t0; idx[ip++] = t0 + 1; idx[ip++] = t0 + 2; idx[ip++] = t0; idx[ip++] = t0 + 2; idx[ip++] = t0 + 3;
        // 壁(4面, 面ごとに固定陰影: 光は北西上方を仮定)。遠景LODでは省略
        if (!roof) for (let k = 0; k < 4; k++) {
          const k2 = (k + 1) & 3; const ex = cx[k2] - cx[k], ez = cz[k2] - cz[k]; const L = Math.hypot(ex, ez) || 1;
          const nx = ez / L, nz = -ex / L;   // 外向き(時計回り仮定)。向きの符号は陰影だけに影響
          const sh = 0.55 + 0.3 * Math.abs(nx * 0.6 + nz * 0.8);
          const b0 = vi; push(cx[k] * kE, -cz[k] * kN, bot, s, sh); push(cx[k2] * kE, -cz[k2] * kN, bot, s, sh); push(cx[k2] * kE, -cz[k2] * kN, top, s, sh); push(cx[k] * kE, -cz[k] * kN, top, s, sh);
          idx[ip++] = b0; idx[ip++] = b0 + 1; idx[ip++] = b0 + 2; idx[ip++] = b0; idx[ip++] = b0 + 2; idx[ip++] = b0 + 3;
        }
      }
      if (kept === 0) return null;
      if (kept < n) { pos = pos.subarray(0, vp); stt = stt.subarray(0, vs); idx = idx.subarray(0, ip); }
      const geometry = new Cesium.Geometry({
        attributes: { position: new Cesium.GeometryAttribute({ componentDatatype: Cesium.ComponentDatatype.DOUBLE, componentsPerAttribute: 3, values: pos }),
          st: new Cesium.GeometryAttribute({ componentDatatype: Cesium.ComponentDatatype.FLOAT, componentsPerAttribute: 2, values: stt }) },
        indices: idx, primitiveType: Cesium.PrimitiveType.TRIANGLES, boundingSphere: Cesium.BoundingSphere.fromVertices(pos) });
      const mm = Cesium.Transforms.eastNorthUpToFixedFrame(Cesium.Cartesian3.fromDegrees(lon0, lat0, 0));
      return new Cesium.Primitive({ geometryInstances: new Cesium.GeometryInstance({ geometry, modelMatrix: mm }), appearance: APP, asynchronous: false, allowPicking: false, releaseGeometryInstances: true, compressVertices: true, show: true });
    }
    // ---- atlas: 回転矩形を Canvas 2D へ(高さ16段階の色ごとに Path2D を1本にして fill)。地理座標(局所x→経度, 局所z→緯度は線形)で正確に貼る。
    async function buildAtlas() {
      const h = data.header, O = h.origin, rad = Math.PI / 180, TS = h.tileSize, QP = h.quant.pos, QS = h.quant.size, QH = h.quant.height;
      let minTx = 1e9, maxTx = -1e9, minTz = 1e9, maxTz = -1e9; for (const t of h.tiles) { minTx = Math.min(minTx, t[0]); maxTx = Math.max(maxTx, t[0]); minTz = Math.min(minTz, t[1]); maxTz = Math.max(maxTz, t[1]); }
      const X0 = minTx * TS, Z0 = minTz * TS, EX = (maxTx + 1) * TS - X0, EZ = (maxTz + 1) * TS - Z0;
      const maxPx = Math.max(512, Math.min(8192, Number(o.atlasPx || (/[?&]atlaspx=(\d+)/.exec(typeof location !== 'undefined' ? location.search : '') || [])[1] || 2048)));
      const sc = maxPx / Math.max(EX, EZ), W = Math.max(1, Math.ceil(EX * sc)), H = Math.max(1, Math.ceil(EZ * sc));
      const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d'); if (!g) throw new Error('canvas 2d unavailable');
      const NB = 16, cols = []; for (let b = 0; b < NB; b++) { const sv = (b + 0.5) / NB; const a = [143, 154, 180], bb = [143, 211, 255], c = [255, 180, 84];
        const m = sv < 0.5 ? a.map((v, i) => v + (bb[i] - v) * sv * 2) : bb.map((v, i) => v + (c[i] - v) * (sv - 0.5) * 2); cols.push('rgb(' + m.map(Math.round).join(',') + ')'); }
      const minPx = 1 / sc;   // 1px未満の棟は1pxに拡げて消えないようにする(遠景の視認性。近似であることは表示で明示)
      let i0 = 0, drawn = 0;
      for (let ti = 0; ti < h.tiles.length && !destroyed; ti++) {
        const n = h.tiles[ti][2], tx = h.tiles[ti][0], tz = h.tiles[ti][1], paths = new Array(NB).fill(null); const base = data.base + i0 * 12, dv = data.dv; i0 += n;
        for (let i = 0; i < n; i++) {
          const r = base + i * 12; const x = tx * TS + dv.getUint16(r, true) * QP - X0, z = tz * TS + dv.getUint16(r + 2, true) * QP - Z0;
          const w = Math.max(dv.getUint16(r + 4, true) * QS, minPx) / 2, d = Math.max(dv.getUint16(r + 6, true) * QS, minPx) / 2, hh = dv.getUint16(r + 8, true) * QH;
          const ang = dv.getUint8(r + 10) * Math.PI / 256, ca = Math.cos(ang) * sc, sa = Math.sin(ang) * sc, cx = x * sc, cz = z * sc;
          const bk = Math.min(NB - 1, Math.floor(Math.min(1, hh / 60) * NB)); const P = paths[bk] || (paths[bk] = new Path2D());
          P.moveTo(cx + -w * ca - -d * sa, cz + -w * sa + -d * ca); P.lineTo(cx + w * ca - -d * sa, cz + w * sa + -d * ca); P.lineTo(cx + w * ca - d * sa, cz + w * sa + d * ca); P.lineTo(cx - w * ca - d * sa, cz - w * sa + d * ca); P.closePath(); drawn++;
        }
        for (let b = 0; b < NB; b++) if (paths[b]) { g.fillStyle = cols[b]; g.fill(paths[b]); }
        if (ti % 8 === 7) await new Promise((r) => setTimeout(r, 0));
      }
      if (destroyed) return;
      st.atlasDrawMs = Math.round(performance.now() - T0);
      // PNG/WebP へ符号化せず Canvas をそのままテクスチャに渡す(SwiftShader で PNG 化に約35秒かかったため)。1タイルだけの独自 ImageryProvider。
      st.atlasBlobMs = Math.round(performance.now() - T0);
      const lon = (x) => O.centerLon + x / (O.metersPerDegree * Math.cos(O.centerLat * rad)), lat = (z) => O.centerLat - z / O.metersPerDegree;
      const rect = Cesium.Rectangle.fromDegrees(lon(X0), lat(Z0 + EZ), lon(X0 + EX), lat(Z0));
      const tiling = new Cesium.GeographicTilingScheme({ rectangle: rect, numberOfLevelZeroTilesX: 1, numberOfLevelZeroTilesY: 1 });
      const credit = new Cesium.Credit('簡略3D: 回転矩形近似(遠景は平面・PLATEAU 2024 CityGML 加工)', true), errorEvent = new Cesium.Event();
      const prov = { rectangle: rect, tilingScheme: tiling, tileWidth: W, tileHeight: H, minimumLevel: 0, maximumLevel: 0, tileDiscardPolicy: undefined, credit, errorEvent, hasAlphaChannel: true, proxy: undefined, ready: true,
        readyEvent: undefined, requestImage: (x, y, level) => (x === 0 && y === 0 && level === 0 ? Promise.resolve(cv) : undefined), pickFeatures: () => undefined, isDestroyed: () => false, destroy() {} };
      st.atlasProvMs = Math.round(performance.now() - T0);
      atlasLayer = scene.imageryLayers.addImageryProvider(prov); atlasLayer._lcOsaka24 = true; atlasLayer.show = !detail; st.atlas = { px: [W, H], metersPerPx: +(1 / sc).toFixed(2), drawn, rect: 'geographic(linear in znorth-neg-v1 local x/z)' };
      scene.imageryLayers.raiseToTop(atlasLayer); scene.requestRender();
    }
    // ---- 246: 区単位の LOD 代替。タイル(1km格子)ごとの Primitive を、公式LOD1 が ready になった区の棟を除いて作り直す(他区の遠景は残す=24区のつながりを保つ)。
    const tileWards = [], tileIdx0 = [], tileSlot = []; let hidIdx = new Set(), hidGen = 0; st.hiddenWards = []; st.rebuilds = 0;
    function indexTileWards(ti, i0, n) { const s = new Set(), dv = data.dv; for (let i = 0; i < n; i++) s.add(dv.getUint8(data.base + (i0 + i) * 12 + 11)); tileWards[ti] = s; tileIdx0[ti] = i0; }
    function dropTile(ti) { const sl = tileSlot[ti]; if (!sl) return; for (const p of [sl.p, sl.rp]) if (p) { try { scene.primitives.remove(p); } catch (e) { /* noop */ } const a = prims.indexOf(p); if (a >= 0) prims.splice(a, 1); const b = roofPrims.indexOf(p); if (b >= 0) roofPrims.splice(b, 1); } tileSlot[ti] = null; }
    function addTile(ti, i0, n) {
      const hid = hidIdx.size ? hidIdx : null, sl = { p: null, rp: null };
      const p = buildTile(ti, i0, n, false, hid); if (p) { p.show = !hd() && !far; scene.primitives.add(p); prims.push(p); sl.p = p; }
      if (FAR_LOD) { const rp = buildTile(ti, i0, n, true, hid); if (rp) { rp.show = !hd() && far; scene.primitives.add(rp); roofPrims.push(rp); sl.rp = rp; } }
      tileSlot[ti] = sl; st.prims = prims.length; st.roofPrims = roofPrims.length;
    }
    /** codes: 公式LOD1 が ready の区コード配列。変化した区を含むタイルだけ作り直す(数タイルずつ譲る)。 */
    async function setHiddenWards(codes) {
      if (!data || st.state !== 'ready') { pendingHide = codes; return; }
      const next = new Set(); for (const c of codes) { const k = data.header.wards.indexOf(String(c)); if (k >= 0) next.add(k); }
      const changed = new Set(); for (const k of next) if (!hidIdx.has(k)) changed.add(k); for (const k of hidIdx) if (!next.has(k)) changed.add(k);
      if (!changed.size) return; hidIdx = next; st.hiddenWards = Array.from(next).map((k) => data.header.wards[k]); const my = ++hidGen;
      let n = 0;
      for (let ti = 0; ti < tileWards.length && !destroyed; ti++) {
        let hit = false; for (const k of changed) if (tileWards[ti] && tileWards[ti].has(k)) { hit = true; break; } if (!hit) continue;
        if (my !== hidGen) return;   // より新しい指定に置き換わった(新しい側が changed を再計算する)
        dropTile(ti); addTile(ti, tileIdx0[ti], data.header.tiles[ti][2]); st.rebuilds++;
        if (++n % 3 === 0) { scene.requestRender(); await new Promise((r) => setTimeout(r, 0)); }
      }
      applyShow(); scene.requestRender();
    }
    let pendingHide = null;
    // 1区の公式LOD1: 視野(カメラ直下付近)の区だけ読み込む。全域表示中は一切要求しない。
    function wardsNearCamera() {
      const h = data.header, O = h.origin, c = viewer.camera.positionCartographic, rad = Math.PI / 180; const camH = c.height;
      const cxm = (c.longitude / rad - O.centerLon) * O.metersPerDegree * Math.cos(O.centerLat * rad), czm = -(c.latitude / rad - O.centerLat) * O.metersPerDegree;
      // 斜視では視線の先を見ているため、カメラ下方だけでなく画面中央の地表点も含める
      const pts = [[cxm, czm]]; try { const ray = viewer.camera.getPickRay(new Cesium.Cartesian2(scene.canvas.clientWidth / 2, scene.canvas.clientHeight / 2)); const g = scene.globe.pick(ray, scene); if (g) { const gc = Cesium.Cartographic.fromCartesian(g); pts.push([(gc.longitude / rad - O.centerLon) * O.metersPerDegree * Math.cos(O.centerLat * rad), -(gc.latitude / rad - O.centerLat) * O.metersPerDegree]); } } catch (e) { /* noop */ }
      const m = Math.max(1500, camH * 0.8), out = [];
      for (const [code, b] of Object.entries(h.wardBBox)) for (const [px, pz] of pts) if (px >= b.minX - m && px <= b.maxX + m && pz >= b.minZ - m && pz <= b.maxZ + m) { out.push(code); break; }
      return out;
    }
    function setMode(d) {
      if (d === detail) return; detail = d; st.mode = d ? 'detail' : 'overview'; st.switches++;
      if (atlasLayer) atlasLayer._lcHold = false;
      applyShow();
      if (o.core) o.core.setTilesShown(d);
      scene.requestRender(); say();
    }
    function tick() {
      if (destroyed || st.state !== 'ready') return;
      const hgt = viewer.camera.positionCartographic.height;
      if (FAR_LOD && !hd()) { const nf = far ? hgt > FAR_OUT : hgt > FAR_IN; if (nf !== far) { far = nf; st.farLod = far; applyShow(); scene.requestRender(); } }
      if (atlasLayer) { const L = scene.imageryLayers; if (L.indexOf(atlasLayer) < L.length - 1) L.raiseToTop(atlasLayer);
        if (detail) { const ts = o.core ? Object.values(o.core.tsets) : []; const done = ts.length > 0 && ts.every((t) => t.tilesLoaded);   // 詳細読込中は遠景を残して白抜けを防ぎ、読込完了で隠す
          if (done) { atlasLayer.show = false; } else { atlasLayer.show = true; atlasLayer.alpha = 0.85; atlasLayer._lcHold = true; scene.requestRender(); } } }
      if (!detail && hgt < DET_IN) { setMode(true); }
      else if (detail && hgt > DET_OUT) { setMode(false); }
      if (detail && o.core) { const ws = wardsNearCamera(); for (const c of ws) o.core.loadWard(c); st.detailWards = Object.keys(o.core.tsets).length; }
    }
    const timer = setInterval(tick, 400);
    function pickBuilding(px) {   // 簡略表示の属性クリック: 画面→光線を高さ刻みで走査し、最前の簡略建物を返す
      if (!data || detail) return null;
      const h = data.header, O = h.origin, rad = Math.PI / 180, ray = viewer.camera.getPickRay(px); if (!ray) return null;
      const QP = h.quant.pos, QS = h.quant.size, QH = h.quant.height; const byKey = data.byKey;
      const cam = viewer.camera.positionWC;
      const g = scene.globe.pick(ray, scene); const far = g ? Cesium.Cartesian3.distance(cam, g) : null; if (far === null) return null;
      for (let dist = Math.max(0, far - 400); dist <= far + 2; dist += 3) {   // 地表交点の手前400m(建物高さ分)だけ前から奥へ
        const p = Cesium.Cartesian3.add(cam, Cesium.Cartesian3.multiplyByScalar(ray.direction, dist, new Cesium.Cartesian3()), new Cesium.Cartesian3());
        const c = Cesium.Cartographic.fromCartesian(p); const lon = c.longitude / rad, lat = c.latitude;
        const x = (lon - O.centerLon) * O.metersPerDegree * Math.cos(O.centerLat * rad), z = -(lat / rad - O.centerLat) * O.metersPerDegree;
        const tx = Math.floor(x / h.tileSize), tz = Math.floor(z / h.tileSize); const t = byKey.get(tx + ',' + tz); if (!t) continue;
        for (let i = 0; i < t.n; i++) { const r = data.base + (t.i0 + i) * 12, dv = data.dv;
          const bx = tx * h.tileSize + dv.getUint16(r, true) * QP, bz = tz * h.tileSize + dv.getUint16(r + 2, true) * QP;
          const w = dv.getUint16(r + 4, true) * QS / 2, d = dv.getUint16(r + 6, true) * QS / 2, hh = dv.getUint16(r + 8, true) * QH; if (c.height > hh + baseH) continue;
          const ang = dv.getUint8(r + 10) * Math.PI / 256, ca = Math.cos(ang), sa = Math.sin(ang); const dx = x - bx, dz = z - bz;
          const u = dx * ca + dz * sa, v = -dx * sa + dz * ca; if (Math.abs(u) <= w && Math.abs(v) <= d) return { tile: t.i0 + i, ward: h.wards[dv.getUint8(r + 11)], height: hh, width: w * 2, depth: d * 2 };
        }
      }
      return null;
    }
    const handler = new Cesium.ScreenSpaceEventHandler(scene.canvas);
    handler.setInputAction((e) => {
      if (detail || st.state !== 'ready') return; const b = pickBuilding(e.position);
      if (b) { info.style.display = 'block'; info.textContent = '【簡略表示の建物】\n区コード: ' + b.ward + '\n高さ: ' + b.height.toFixed(1) + ' m\n外形(回転矩形近似): ' + b.width.toFixed(1) + ' × ' + b.depth.toFixed(1) + ' m\n※ 形状は簡略化。詳細属性は拡大すると公式LOD1で表示'; root.__lastFastPick = b; }
      else { info.style.display = 'none'; root.__lastFastPick = null; }
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK);
    (async () => {
      try {
        const t = performance.now(); const res = await fetch(o.url || './osaka24.bin', { cache: 'force-cache' });
        if (!res.ok) throw new Error('osaka24.bin HTTP ' + res.status);
        const buf = await res.arrayBuffer(); st.fetchMs = Math.round(performance.now() - t); st.bytes = buf.byteLength;
        data = parse(buf); const h = data.header; data.byKey = new Map(); let i0 = 0;
        h.tiles.forEach((t2, ti) => { data.byKey.set(t2[0] + ',' + t2[1], { i0, n: t2[2], ti }); i0 += t2[2]; });
        st.count = h.count; st.tiles = h.tiles.length;
        const tb = performance.now(); i0 = 0;
        if (ATLAS) { await buildAtlas(); st.buildMs = Math.round(performance.now() - tb); st.state = 'ready'; st.readyMs = Math.round(performance.now() - T0); st.firstMs = st.readyMs; scene.requestRender(); say(); if (o.onReady) o.onReady(st); return; }
        // 主スレッドを固めないよう数タイルずつ作って描画へ返す
        for (let ti = 0; ti < h.tiles.length && !destroyed; ti++) {
          const n = h.tiles[ti][2]; indexTileWards(ti, i0, n); addTile(ti, i0, n); i0 += n;
          if (st.firstMs === null) st.firstMs = Math.round(performance.now() - T0);
          if (ti % 6 === 5) { scene.requestRender(); await new Promise((r) => setTimeout(r, 0)); }
        }
        st.buildMs = Math.round(performance.now() - tb); st.state = 'ready'; st.readyMs = Math.round(performance.now() - T0); scene.requestRender(); say();
        if (pendingHide) { const ph = pendingHide; pendingHide = null; setHiddenWards(ph); }
        if (o.onReady) o.onReady(st);
      } catch (e) { st.state = 'error'; st.error = String(e && e.message || e).slice(0, 160); say(); if (o.onFallback) o.onFallback(st.error); }
    })();
    function destroy() { destroyed = true; clearInterval(timer); handler.destroy(); if (atlasLayer) { try { scene.imageryLayers.remove(atlasLayer); } catch (e) { /* noop */ } } for (const p of prims.concat(roofPrims)) { try { scene.primitives.remove(p); } catch (e) { /* noop */ } } bar.remove(); info.remove(); }
    const api = { state: st, prims, setMode, tick, destroy, pickBuilding, isDetail: () => detail, roofPrims, refresh: () => { applyShow(); scene.requestRender(); }, setHiddenWards, bar, info, get data() { return data; } };
    root.__osaka24fast = api; return api;
  }
  root.Osaka24Fast = { mount, parse };
})(typeof window !== 'undefined' ? window : globalThis);
