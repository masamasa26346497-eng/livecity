/* Mission 45P: 公園・水面（面ポリゴン）のビューポート空間カリング（DOM / Cesium 非依存。Node でテスト可能）。
 * 目的: 区の面を全件 1 つの巨大 Primitive にせず、視野付近の「ユニット」だけを小さな Primitive として載せる。
 *   - 小さい面は 400m セルごとにまとめて 1 ユニット（ユニットの bbox = 含まれる面の bbox の和）。
 *   - 大きい面（bbox の一辺が bigSpan 以上。大きな池・河川面など）は単独ユニット。重複描画（半透明の二重塗り）は無い。
 *   - 選択は「ユニット bbox が視野矩形に触れるか」。面の重心ではなく bbox なので、視野内に一部でも入る面は消えない。
 *   - 構築は頂点予算つき（超過分は pending として次回）。破棄は hysteresis 倍の外に出たユニットだけ（端でのスラッシング防止）。
 * 座標は Live City 局所座標（x=東, z=南が正, m）。入力は変更しない。 */
(function (root) {
  'use strict';
  const DEFAULTS = { cell: 400, bigSpan: 600, hysteresis: 1.5, maxBuildVertices: 4000, maxResidentVertices: 150000, deferDropWhileMoving: false, maxUnitVertices: 1500 };

  function bboxOf(ring) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const q of ring) { if (q[0] < x0) x0 = q[0]; if (q[0] > x1) x1 = q[0]; if (q[1] < z0) z0 = q[1]; if (q[1] > z1) z1 = q[1]; }
    return { minX: x0, maxX: x1, minZ: z0, maxZ: z1 };
  }
  const union = (a, b) => (a ? { minX: Math.min(a.minX, b.minX), maxX: Math.max(a.maxX, b.maxX), minZ: Math.min(a.minZ, b.minZ), maxZ: Math.max(a.maxZ, b.maxZ) } : { minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ });
  const touches = (a, r) => a.minX <= r.maxX && a.maxX >= r.minX && a.minZ <= r.maxZ && a.maxZ >= r.minZ;

  /** features: [{p:[[x,z],...], kind:'area', ...}]。→ { units:[{key,bbox,feats,vertices}], stats } */
  function buildIndex(features, opt) {
    const o = Object.assign({}, DEFAULTS, opt || {});
    const cells = new Map(), units = [], st = { features: 0, big: 0, cells: 0, vertices: 0, skipped: 0 };
    for (const f of features || []) {
      if (!f || f.kind !== 'area' || !Array.isArray(f.p) || f.p.length < 3) { st.skipped++; continue; }
      const bb = bboxOf(f.p), nv = f.p.length;
      st.features++; st.vertices += nv;
      if (Math.max(bb.maxX - bb.minX, bb.maxZ - bb.minZ) >= o.bigSpan) {
        units.push({ key: 'b' + units.length, bbox: bb, feats: [f], vertices: nv }); st.big++;
        continue;
      }
      const k = Math.floor((bb.minX + bb.maxX) / 2 / o.cell) + ',' + Math.floor((bb.minZ + bb.maxZ) / 2 / o.cell);
      let u = cells.get(k);
      if (!u) { u = { key: 'c' + k, bbox: null, feats: [], vertices: 0 }; cells.set(k, u); }
      u.feats.push(f); u.vertices += nv; u.bbox = union(u.bbox, bb);
    }
    // 225A: 複数の独立 feature をまとめたセルは feature 境界で分割（各 feature は 1 ユニットにのみ属する=重複なし。単一 feature は切らない）
    st.split = 0;
    for (const u of cells.values()) {
      if (u.vertices <= o.maxUnitVertices || u.feats.length < 2) { units.push(u); continue; }
      let cur = null, n = 0;
      for (const f of u.feats) {
        if (!cur || (cur.vertices + f.p.length > o.maxUnitVertices && cur.feats.length)) { cur = { key: u.key + '#' + n++, bbox: null, feats: [], vertices: 0 }; units.push(cur); }
        cur.feats.push(f); cur.vertices += f.p.length; cur.bbox = union(cur.bbox, bboxOf(f.p));
      }
      st.split++;
    }
    st.cells = cells.size;
    return { units, stats: st, opt: o };
  }

  // 227A: 空間 bin 索引。ユニット bbox が重なる全 bin に登録し、選択時は視野 rect の bin だけを候補にして
  // 厳密な bbox 接触判定(touches)を行う。結果の key 集合・順序は全走査版(selectUnitsLinear)と完全一致する
  // (候補を元の units 順に戻してから距離で安定 sort)。bbox が非常に広いユニットは「巨大」リストで常に候補にする。
  const GRID = { binSize: 800, minUnits: 48, maxBinsPerUnit: 64 };
  const bk = (ix, iz) => ix * 100003 + iz;
  function ensureGrid(index) {
    if (index._grid !== undefined) return index._grid;
    const us = index.units;
    if (us.length < GRID.minUnits) return (index._grid = null);
    const B = GRID.binSize, bins = new Map(), wide = [];
    for (let i = 0; i < us.length; i++) {
      const u = us[i], b = u.bbox;
      if (!b || !isFinite(b.minX + b.maxX + b.minZ + b.maxZ)) return (index._grid = null);   // 不正 bbox は安全側(全走査)
      const x0 = Math.floor(b.minX / B), x1 = Math.floor(b.maxX / B), z0 = Math.floor(b.minZ / B), z1 = Math.floor(b.maxZ / B);
      if ((x1 - x0 + 1) * (z1 - z0 + 1) > GRID.maxBinsPerUnit) { wide.push(i); continue; }
      for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) { const k = bk(x, z); let a = bins.get(k); if (!a) bins.set(k, (a = [])); a.push(i); }
    }
    return (index._grid = { bins, wide, B, mark: new Int32Array(us.length), stamp: 0 });
  }
  function selectUnitsLinear(index, rect) {
    const out = [];
    for (const u of index.units) {
      if (!touches(u.bbox, rect)) continue;
      const mx = Math.min(Math.max(rect.cx, u.bbox.minX), u.bbox.maxX), mz = Math.min(Math.max(rect.cz, u.bbox.minZ), u.bbox.maxZ);
      out.push({ unit: u, dist: Math.hypot(mx - rect.cx, mz - rect.cz) });
    }
    out.sort((a, b) => a.dist - b.dist);
    return out;
  }
  /** rect {minX,maxX,minZ,maxZ,cx,cz}（45K の viewRect と同形）に触れるユニット。近い順。 */
  function selectUnits(index, rect) {
    const g = ensureGrid(index);
    if (!g || !isFinite(rect.minX + rect.maxX + rect.minZ + rect.maxZ)) return selectUnitsLinear(index, rect);
    const B = g.B, x0 = Math.floor(rect.minX / B), x1 = Math.floor(rect.maxX / B), z0 = Math.floor(rect.minZ / B), z1 = Math.floor(rect.maxZ / B);
    if ((x1 - x0 + 1) * (z1 - z0 + 1) > g.bins.size) return selectUnitsLinear(index, rect);   // 視野が広い: bin 走査より全走査が安い
    const st = ++g.stamp, cand = [], us = index.units;
    if (st >= 2147483647) { g.mark.fill(0); g.stamp = 1; }
    const stampNow = g.stamp;
    for (const i of g.wide) { g.mark[i] = stampNow; cand.push(i); }
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
      const a = g.bins.get(bk(x, z)); if (!a) continue;
      for (let j = 0; j < a.length; j++) { const i = a[j]; if (g.mark[i] !== stampNow) { g.mark[i] = stampNow; cand.push(i); } }
    }
    cand.sort((a, b) => a - b);   // 元の units 順 → 距離 sort(安定)で全走査版と同一順序
    const out = [];
    for (const i of cand) {
      const u = us[i]; if (!touches(u.bbox, rect)) continue;
      const mx = Math.min(Math.max(rect.cx, u.bbox.minX), u.bbox.maxX), mz = Math.min(Math.max(rect.cz, u.bbox.minZ), u.bbox.maxZ);
      out.push({ unit: u, dist: Math.hypot(mx - rect.cx, mz - rect.cz) });
    }
    out.sort((a, b) => a.dist - b.dist);
    return out;
  }

  /** 常駐管理。build(unit)→handle、destroy(handle)。1 回の構築は頂点予算まで（最低 1 ユニットは進める）。 */
  function makeResidency(index, build, destroy, opt) {
    const o = Object.assign({}, index.opt, opt || {});
    const res = new Map(); // key -> { handle, vertices, unit }
    const st = { builtTotal: 0, droppedTotal: 0, resident: 0, residentVertices: 0, syncs: 0, lastBuilt: 0, lastDropped: 0, deferred: 0 };
    const recount = () => { st.resident = res.size; };   // 225A: residentVertices は差分更新
    const drop = (k) => { const r = res.get(k); if (!r) return; try { destroy(r.handle); } catch (e) { /* noop */ } res.delete(k); st.residentVertices -= r.vertices; st.droppedTotal++; st.lastDropped++; };
    function sync(rect, canBuild, budget) {
      st.syncs++; st.lastBuilt = 0; st.lastDropped = 0;
      const want = selectUnits(index, rect), wantKeys = new Set(want.map((w) => w.unit.key));
      const hr = { minX: rect.cx - rect.r * o.hysteresis, maxX: rect.cx + rect.r * o.hysteresis, minZ: rect.cz - rect.r * o.hysteresis, maxZ: rect.cz + rect.r * o.hysteresis };
      // A/B（?vcdefer=1）: 操作中（canBuild=false）は破棄も見送り、止まってから外す。既定は従来どおり。
      if (canBuild || !o.deferDropWhileMoving) for (const [k, r] of [...res.entries()]) if (!wantKeys.has(k) && !touches(r.unit.bbox, hr)) drop(k);
      let built = 0, bv = 0, pending = 0, oversize = 0;
      if (canBuild) {
        const maxBV = (budget && budget.vertices) || o.maxBuildVertices, shared = !!(budget && budget.shared);
        for (const w of want) {
          if (res.has(w.unit.key)) continue;
          const over = shared ? (budget.spent > 0 && (budget.spent + w.unit.vertices > maxBV || (budget.deadline && performance.now() > budget.deadline))) : (built > 0 && bv + w.unit.vertices > maxBV);
          if (over) { pending++; continue; }
          if (shared && budget.spent === 0 && w.unit.vertices > maxBV) { oversize++; st.oversizeTotal = (st.oversizeTotal | 0) + 1; st.maxCellVertices = Math.max(st.maxCellVertices | 0, w.unit.vertices); }   // 224B: 巨大面(分割は未実装・可視化のみ)
          res.set(w.unit.key, { handle: build(w.unit), vertices: w.unit.vertices, unit: w.unit }); st.residentVertices += w.unit.vertices;
          bv += w.unit.vertices; built++; st.builtTotal++; if (shared) budget.spent += w.unit.vertices;
        }
      } else pending = want.filter((w) => !res.has(w.unit.key)).length;
      recount();
      if (st.residentVertices > o.maxResidentVertices) {
        for (const [k] of [...res.entries()].filter(([k2]) => !wantKeys.has(k2))) { if (st.residentVertices <= o.maxResidentVertices) break; drop(k); recount(); }
      }
      st.lastBuilt = built; st.deferred = pending;
      const overCap = st.residentVertices > o.maxResidentVertices; if (overCap) st.overCapMax = Math.max(st.overCapMax | 0, st.residentVertices);
      return { built, pending, wanted: want.length, vertices: bv, oversize, overCap };
    }
    function clear() { for (const k of [...res.keys()]) drop(k); st.residentVertices = 0; recount(); }
    return { sync, clear, stats: st, has: (k) => res.has(k), size: () => res.size, handles: () => [...res.values()].map((r) => r.handle) };
  }

  const api = { DEFAULTS, buildIndex, selectUnits, selectUnitsLinear, makeResidency, bboxOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.LC45P = api;
})(typeof window !== 'undefined' ? window : globalThis);
