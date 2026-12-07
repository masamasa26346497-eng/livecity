// 動的タイル選択(視錐台 + 親LODの画面空間誤差)。純関数・DOM/Cesium 非依存(Node テスト可)。
// 座標: ローカル m。x=東, y=高さ, z=南(manifest.coordinate: lat = clat - z/mpd)。
// 方針(legacy の 3D Tiles REPLACE 選択と同じ判断軸を保守側に倒す):
//   1) 視錐台(左右上下 4 平面)と各タイル AABB が交差する → 候補。margin(m)で平面を外側へ押し出し先読み(画面端・移動直後の空白防止)。
//   2) 候補のうち、親 LOD の SSE = parentError*viewH/(2*dist*tan(fovy/2)) > sseMax なら leaf(詳細)を選択。以下なら親 LOD で代替。
//      dist はカメラ→AABB の最短距離(保守的=近く見積もる→詳細側に倒れる)。
//   3) 過剰取得は margin と maxTiles で上限。
(function (root, factory) { if (typeof module === 'object' && module.exports) module.exports = factory(); else root.SharedSelect = factory(); })(globalThis, function () {
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  // camera: {pos:[x,y,z], dir, up, fovy(rad), aspect}。4 側面平面(内向き法線)。光軸が全平面の内側になる向きに揃える
  function planes(cam) {
    const d = norm(cam.dir), r = norm(cross(d, cam.up)), u = norm(cross(r, d)), th = Math.tan(cam.fovy / 2), tw = th * cam.aspect;
    const mk = (a, b) => { const n = norm(cross(a, b)); return dot(n, d) >= 0 ? n : n.map((v) => -v); }; // a,b: 平面内の 2 方向
    const c = (s, t) => [d[0] + r[0] * tw * s + u[0] * th * t, d[1] + r[1] * tw * s + u[1] * th * t, d[2] + r[2] * tw * s + u[2] * th * t]; // 画面角方向
    // 左右平面: 画面左端の縦線(c(-1,±1))を含む。上下平面: 上端の横線(c(±1,1))を含む
    return [mk(c(-1, 1), c(-1, -1)), mk(c(1, 1), c(1, -1)), mk(c(-1, 1), c(1, 1)), mk(c(-1, -1), c(1, -1))];
  }
  function aabbVisible(pl, pos, box, margin) { // box {min:[x,y,z],max:[..]}。全平面で「正側の頂点」が外側(< -margin)なら不可視
    for (const n of pl) { const p = [n[0] >= 0 ? box.max[0] : box.min[0], n[1] >= 0 ? box.max[1] : box.min[1], n[2] >= 0 ? box.max[2] : box.min[2]]; if (dot(n, sub(p, pos)) < -margin) return false; }
    return true;
  }
  function distToAabb(pos, box) { const dx = Math.max(box.min[0] - pos[0], 0, pos[0] - box.max[0]), dy = Math.max(box.min[1] - pos[1], 0, pos[1] - box.max[1]), dz = Math.max(box.min[2] - pos[2], 0, pos[2] - box.max[2]); return Math.hypot(dx, dy, dz); }
  // tiles: [{src, box, parent}]。opts: {margin, sseMax, parentError, viewH, maxTiles, farM}
  function select(cam, tiles, opts) {
    const o = Object.assign({ margin: 60, sseMax: 16, parentError: 40, viewH: 700, maxTiles: 9, farM: 4000 }, opts || {}), pl = planes(cam);
    const leaves = [], lods = [], culled = [];
    const cand = [];
    for (const t of tiles) { const dist = distToAabb(cam.pos, t.box); if (dist > o.farM || !aabbVisible(pl, cam.pos, t.box, o.margin)) { culled.push(t.src); continue; } cand.push({ t, dist }); }
    cand.sort((a, b) => a.dist - b.dist);
    for (const { t, dist } of cand.slice(0, o.maxTiles)) {
      const sse = o.parentError * o.viewH / (2 * Math.max(dist, 1) * Math.tan(cam.fovy / 2));
      if (sse > o.sseMax) leaves.push(t.src); else if (t.parent) lods.push(t.parent); else leaves.push(t.src); // 親が無ければ詳細で代替(欠落させない)
    }
    return { leaves, lods: [...new Set(lods)], culled };
  }
  // manifest の glb-detail から AABB を作る。範囲は名目格子(tx*s..+s)ではなく regionRad(実建物の範囲)から求める:
  // 建物は重心でタイルへ割り当てられるため実範囲は名目格子を数十 m はみ出す(t_-4_-2 は西へ 38m)。名目格子だと画面端の実建物を切り落とす。
  // 変換は manifest.coordinate.projection(lon = clon + x/(cos(clat)*mpd), lat = clat - z/mpd)。regionRad が無ければ名目格子にフォールバック。
  function tilesFromManifest(m) {
    const s = m.coordinate.tileSizeM, P = m.coordinate.projection, D = 180 / Math.PI, kx = Math.cos(P.clat * Math.PI / 180) * P.metersPerDegree;
    return m.assets.filter((a) => a.kind === 'glb-detail').map((a) => {
      const nom = { min: [a.tile.tx * s, 0, a.tile.tz * s], max: [a.tile.tx * s + s, 0, a.tile.tz * s + s] }, r = a.regionRad; let box;
      if (Array.isArray(r) && r.length >= 6 && P) { const x0 = (r[0] * D - P.clon) * kx, x1 = (r[2] * D - P.clon) * kx, zN = (P.clat - r[3] * D) * P.metersPerDegree, zS = (P.clat - r[1] * D) * P.metersPerDegree; box = { min: [Math.min(x0, x1, nom.min[0]), 0, Math.min(zN, zS, nom.min[2])], max: [Math.max(x0, x1, nom.max[0]), r[5] + 20, Math.max(zN, zS, nom.max[2])] }; } // 名目格子との和(欠落側に倒れない)
      else box = { min: nom.min, max: [nom.max[0], (r && r[5] || 100) + 20, nom.max[2]] };
      return { src: a.src, parent: a.parent || null, box };
    });
  }
  // 画面中心の視点(lookAt: 中心 x,z / range / heading(rad, 0=北向き, 時計回り) / pitch(rad, 負=見下ろし))から camera を作る
  function cameraFromLookAt(v, fovy, aspect) {
    const cp = Math.cos(v.pitch), dir = [Math.sin(v.heading) * cp, Math.sin(v.pitch), -Math.cos(v.heading) * cp]; // 北=-z
    const pos = [v.x - dir[0] * v.range, -dir[1] * v.range, v.z - dir[2] * v.range];
    return { pos, dir, up: [0, 1, 0], fovy, aspect };
  }
  // 画面内の描画カバレッジ判定(純関数)。points=地面交点[[x,z]...]、tiles=tilesFromManifest、vis=select結果、shown=いま show 中の src 集合。
  // 点ごとに「その点を含む(かつ可視計画に含まれる)タイル」を探し、期待どおり(leaf 期待→leaf / 親LOD 期待→親LODまたは leaf)なら ok、
  // leaf 期待で親LODのみなら degraded(低詳細で代替)、どちらも無ければ blank(空白)。可視計画外の点は対象外(n に数えない)。
  function coverageState(points, tiles, vis, shown) {
    const L = new Set(vis.leaves), D = new Set(vis.lods), out = { n: 0, ok: 0, degraded: 0, blank: 0, tiles: {} }, rank = { blank: 0, degraded: 1, ok: 2 };
    for (const [x, z] of points) {
      let best = null;
      for (const t of tiles) {
        if (x < t.box.min[0] || x > t.box.max[0] || z < t.box.min[2] || z > t.box.max[2]) continue;
        const wantLeaf = L.has(t.src), wantLod = !wantLeaf && t.parent && D.has(t.parent); if (!wantLeaf && !wantLod) continue;
        const leafOn = shown.has(t.src), lodOn = !!t.parent && shown.has(t.parent);
        const st = wantLeaf ? (leafOn ? 'ok' : lodOn ? 'degraded' : 'blank') : (lodOn || leafOn ? 'ok' : 'blank');
        if (best === null || rank[st] > rank[best.st]) best = { st, src: t.src };
      }
      if (!best) continue; out.n++; out[best.st]++; const prev = out.tiles[best.src]; if (!prev || rank[best.st] < rank[prev]) out.tiles[best.src] = best.st;
    }
    return out;
  }
  return { select, planes, tilesFromManifest, cameraFromLookAt, aabbVisible, distToAabb, coverageState };
});
