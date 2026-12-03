/* Mission 45K: 道路・鉄道・河川線のビューポート空間カリング（DOM / Cesium 非依存。Node でテスト可能）。
 * 目的: 区の全 feature を無条件に PolylineCollection へ載せない。視野付近のセルだけを GPU へ載せ、離れたセルは外す。
 * 座標は Live City 局所座標（x=東, z=南が正, m）。入力データは変更しない（読み取りのみ）。
 *
 * 索引: 各線分を「始点のセル」に 1 回だけ割り当てる（重複描画なし）。同じセルに連続する線分は 1 run にまとめ、
 *       run は終点まで含むので、隣接セルの run と端点を共有して途切れない。cell 境界をまたぐ線分は長さ分だけ
 *       セルの外へはみ出すため、選択矩形に余白（margin）を持たせて欠けを防ぐ。 */
(function (root) {
  'use strict';
  const DEFAULTS = { cell: 400, margin: 1.5, hysteresis: 1.5, minRadius: 1200, heightFactor: 1.8, maxBuildVertices: 6000, maxResidentVertices: 250000, maxChunkVertices: 1200 };

  const keyOf = (cx, cz) => cx + ',' + cz;

  /** 225A: セルを小チャンク(原則 max 頂点)へ分ける。長い run は端点 1 点を共有して切る(線は途切れず、重複描画は共有点のみ)。
   *  run の f/st は同一参照を維持。小さい run は丸ごと詰める。1 チャンク = 独立に build/destroy できる単位。 */
  function chunkCell(c, max) {
    if (c.vertices <= max) return [{ runs: c.runs, vertices: c.vertices, cx: c.cx, cz: c.cz }];
    const pieces = [];
    for (const r of c.runs) {
      if (r.pts.length <= max) { pieces.push(r); continue; }
      for (let s = 0; s < r.pts.length - 1; s += max - 1) pieces.push({ f: r.f, st: r.st, pts: r.pts.slice(s, Math.min(s + max, r.pts.length)) });
    }
    const out = []; let cur = null;
    for (const r of pieces) {
      if (!cur || (cur.vertices + r.pts.length > max && cur.runs.length)) { cur = { runs: [], vertices: 0, cx: c.cx, cz: c.cz }; out.push(cur); }
      cur.runs.push(r); cur.vertices += r.pts.length;
    }
    return out;
  }

  /** features: [{p:[[x,z],...], ...}], styleOf(f) → null | {…, maxDist}. → { cells:Map, cell, stats } */
  function buildIndex(features, styleOf, cell, maxChunk) {
    cell = cell || DEFAULTS.cell; maxChunk = maxChunk || DEFAULTS.maxChunkVertices;
    const cells = new Map();
    const stats = { features: 0, segments: 0, runs: 0, vertices: 0, chunks: 0, splitCells: 0 };
    for (const f of features || []) {
      const st = styleOf ? styleOf(f) : {};
      if (!st || !Array.isArray(f.p) || f.p.length < 2) continue;
      stats.features++;
      let cur = null, curKey = null;
      for (let i = 0; i < f.p.length - 1; i++) {
        const a = f.p[i], b = f.p[i + 1];
        const k = keyOf(Math.floor(a[0] / cell), Math.floor(a[1] / cell));
        stats.segments++;
        if (k !== curKey) {
          curKey = k;
          cur = { f, st, pts: [a] };
          let c = cells.get(k); if (!c) { c = { runs: [], vertices: 0, cx: Math.floor(a[0] / cell), cz: Math.floor(a[1] / cell) }; cells.set(k, c); }
          c.runs.push(cur); stats.runs++;
        }
        cur.pts.push(b);
      }
    }
    for (const c of cells.values()) { c.vertices = c.runs.reduce((s, r) => s + r.pts.length, 0); stats.vertices += c.vertices; c.chunks = chunkCell(c, maxChunk); stats.chunks += c.chunks.length; if (c.chunks.length > 1) stats.splitCells++; }
    return { cells, cell, stats };
  }

  /** 228A: buildIndex と同一結果を返す協調版。時間予算(既定 6ms)ごとに yield し、1 本の長大 feature の途中でも譲る。
   *  opt: { budgetMs, checkEvery, yieldFn:()=>Promise, now:()=>ms, isStale:()=>bool, maxChunk }。stale になったら null を返す(以降の処理はしない)。
   *  戻り値に stats.yields / stats.maxSliceMs を追加(同期版の stats とは別キー)。 */
  async function buildIndexAsync(features, styleOf, cell, opt) {
    opt = opt || {};
    cell = cell || DEFAULTS.cell; const maxChunk = opt.maxChunk || DEFAULTS.maxChunkVertices;
    // 229A: budgetMs は数値または関数(()=>ms)。操作中は短く/静止中は長く、のように slice ごとに評価する。
    const budgetOf = typeof opt.budgetMs === 'function' ? opt.budgetMs : () => (opt.budgetMs > 0 ? opt.budgetMs : 6), every = opt.checkEvery > 0 ? opt.checkEvery : 256;
    const now = opt.now || (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
    const yieldFn = opt.yieldFn || (() => new Promise((r) => setTimeout(r, 0)));
    const isStale = opt.isStale || (() => false);
    const cells = new Map();
    const stats = { features: 0, segments: 0, runs: 0, vertices: 0, chunks: 0, splitCells: 0 };
    let yields = 0, maxSlice = 0, sliceStart = now(), tick = 0;
    // 229A: 毎線分の async/Promise 生成が総時間 4 倍の主因だった。同期の判定(shouldYield)で Promise を作らず、譲る時だけ await する。
    const shouldYield = () => {
      if (++tick < every) return false;
      tick = 0;
      return now() - sliceStart >= budgetOf();
    };
    const doYield = async () => {
      const t = now(); if (t - sliceStart > maxSlice) maxSlice = t - sliceStart;
      yields++; await yieldFn(); sliceStart = now();
      return isStale();
    };
    if (isStale()) return null;
    for (const f of features || []) {
      const st = styleOf ? styleOf(f) : {};
      if (!st || !Array.isArray(f.p) || f.p.length < 2) { if (shouldYield() && await doYield()) return null; continue; }
      stats.features++;
      let cur = null, curKey = null;
      for (let i = 0; i < f.p.length - 1; i++) {
        const a = f.p[i], b = f.p[i + 1];
        const k = keyOf(Math.floor(a[0] / cell), Math.floor(a[1] / cell));
        stats.segments++;
        if (k !== curKey) {
          curKey = k;
          cur = { f, st, pts: [a] };
          let c = cells.get(k); if (!c) { c = { runs: [], vertices: 0, cx: Math.floor(a[0] / cell), cz: Math.floor(a[1] / cell) }; cells.set(k, c); }
          c.runs.push(cur); stats.runs++;
        }
        cur.pts.push(b);
        if (shouldYield() && await doYield()) return null;
      }
    }
    for (const c of cells.values()) {
      c.vertices = c.runs.reduce((s, r) => s + r.pts.length, 0); stats.vertices += c.vertices; c.chunks = chunkCell(c, maxChunk); stats.chunks += c.chunks.length; if (c.chunks.length > 1) stats.splitCells++;
      if (shouldYield() && await doYield()) return null;
    }
    const last = now() - sliceStart; if (last > maxSlice) maxSlice = last;
    stats.yields = yields; stats.maxSliceMs = Math.round(maxSlice * 100) / 100;
    return { cells, cell, stats };
  }

  /** カメラ足元（地表注視点）と高度から、描画対象にする地表矩形。 */
  function viewRect(cx, cz, height, opt) {
    const o = Object.assign({}, DEFAULTS, opt || {});
    const r = Math.max(o.minRadius, (height || 0) * o.heightFactor) * o.margin;
    return { minX: cx - r, maxX: cx + r, minZ: cz - r, maxZ: cz + r, cx, cz, r };
  }

  /** 矩形に触れるセル（run の maxDist によるセル単位の距離カリング込み）。→ [{key, cell, dist, keepRuns}] 近い順。 */
  function selectCells(index, rect) {
    const cs = index.cell, out = [];
    const cx0 = Math.floor(rect.minX / cs), cx1 = Math.floor(rect.maxX / cs), cz0 = Math.floor(rect.minZ / cs), cz1 = Math.floor(rect.maxZ / cs);
    const nCells = (cx1 - cx0 + 1) * (cz1 - cz0 + 1);
    const visit = (c, k) => {
      const mx = (c.cx + 0.5) * cs, mz = (c.cz + 0.5) * cs;
      const dist = Math.hypot(mx - rect.cx, mz - rect.cz);
      out.push({ key: k, cell: c, dist });
    };
    if (nCells > index.cells.size) {   // 矩形が索引より大きい: 索引側を走査（巨大矩形でも O(セル数)）
      for (const [k, c] of index.cells) if (c.cx >= cx0 && c.cx <= cx1 && c.cz >= cz0 && c.cz <= cz1) visit(c, k);
    } else {
      for (let x = cx0; x <= cx1; x++) for (let z = cz0; z <= cz1; z++) { const k = keyOf(x, z), c = index.cells.get(k); if (c) visit(c, k); }
    }
    out.sort((a, b) => a.dist - b.dist);
    return out;
  }

  /** 常駐管理。build(key, cell) → handle|null、destroy(handle)。GPU へ載せた cell を LRU + hysteresis で管理する。 */
  function makeResidency(index, build, destroy, opt) {
    const o = Object.assign({}, DEFAULTS, opt || {});
    const res = new Map();   // key -> { handle, vertices, last }
    const st = { builtTotal: 0, droppedTotal: 0, resident: 0, residentVertices: 0, syncs: 0, lastBuilt: 0, lastDropped: 0, deferred: 0 };
    let tick = 0, selCache = null;
    // 225A: 常駐頂点は追加/削除時の差分更新（全件走査しない）。recount は resident 数の同期のみ。
    function recount() { st.resident = res.size; }
    function dropKey(k) { const r = res.get(k); if (!r) return; try { destroy(r.handle); } catch (e) { /* noop */ } res.delete(k); st.residentVertices -= r.vertices; st.droppedTotal++; st.lastDropped++; }
    const chunksOf = (k, c) => { const ch = c.chunks && c.chunks.length ? c.chunks : [c]; return ch.map((x, i) => ({ key: ch.length === 1 ? k : k + '#' + i, cell: x })); };
    /** rect = 構築対象（margin 込み）。buildBudget 超過分は deferred（次回 sync）。canBuild=false なら構築せず破棄だけ行う。 */
    function sync(rect, canBuild, budget) {
      tick++; st.syncs++; st.lastBuilt = 0; st.lastDropped = 0;
      // 226A: セル範囲(整数)とおおよその注視点が同じなら選択/sort/Set を再利用(毎回の全選択を省略)。dist は 1 セル未満の誤差で並びが僅かにずれるのみ。
      const cs0 = index.cell, sk = Math.floor(rect.minX / cs0) + ',' + Math.floor(rect.maxX / cs0) + ',' + Math.floor(rect.minZ / cs0) + ',' + Math.floor(rect.maxZ / cs0);
      let want, wantKeys;
      if (selCache && selCache.k === sk && Math.hypot(selCache.cx - rect.cx, selCache.cz - rect.cz) < cs0 * 0.25) { want = selCache.want; wantKeys = selCache.wantKeys; st.selHits = (st.selHits | 0) + 1; }
      else {
        want = [];
        for (const w of selectCells(index, rect)) for (const ch of chunksOf(w.key, w.cell)) want.push({ key: ch.key, cell: ch.cell, dist: w.dist });
        wantKeys = new Set(want.map((w) => w.key));
        selCache = { k: sk, cx: rect.cx, cz: rect.cz, want, wantKeys }; st.selMisses = (st.selMisses | 0) + 1;
      }
      // 破棄: 構築矩形を hysteresis 倍に広げた外にあるセルだけ（端でのスラッシング防止）
      const hr = { minX: rect.cx - rect.r * o.hysteresis, maxX: rect.cx + rect.r * o.hysteresis, minZ: rect.cz - rect.r * o.hysteresis, maxZ: rect.cz + rect.r * o.hysteresis };
      for (const k of [...res.keys()]) {
        if (wantKeys.has(k)) continue;
        const c = index.cells.get(k.split('#')[0]);
        const inside = c && c.cx * index.cell <= hr.maxX && (c.cx + 1) * index.cell >= hr.minX && c.cz * index.cell <= hr.maxZ && (c.cz + 1) * index.cell >= hr.minZ;
        if (!inside) dropKey(k);
      }
      for (const k of wantKeys) { const r = res.get(k); if (r) r.last = tick; }
      let built = 0, bv = 0, pending = 0, oversize = 0;
      if (canBuild) {
        const maxBV = (budget && budget.vertices) || o.maxBuildVertices, shared = !!(budget && budget.shared);
        for (const w of want) {
          if (res.has(w.key)) continue;
          // 224A: shared 予算は全レイヤー合算（budget.spent）。合算で 1 つは必ず進める（巨大セル単独でも進捗ゼロにならない）が、2 つ目以降は予算/時間内だけ。
          const over = shared ? (budget.spent > 0 && (budget.spent + w.cell.vertices > maxBV || (budget.deadline && performance.now() > budget.deadline))) : bv >= maxBV;
          if (over) { pending++; continue; }   // 1 回の構築頂点数上限（残りは次の sync）
          if (shared && budget.spent === 0 && w.cell.vertices > maxBV) { oversize++; st.oversizeTotal = (st.oversizeTotal | 0) + 1; st.maxCellVertices = Math.max(st.maxCellVertices | 0, w.cell.vertices); }   // 224B: 単独で予算超過する巨大セル(分割は未実装・可視化のみ)
          const handle = build(w.key, w.cell);
          res.set(w.key, { handle, vertices: w.cell.vertices, last: tick }); st.residentVertices += w.cell.vertices;
          bv += w.cell.vertices; built++; st.builtTotal++; if (shared) budget.spent += w.cell.vertices;
        }
      } else pending = want.filter((w) => !res.has(w.key)).length;
      // 常駐頂点の上限: 視野（wantKeys）の外にあるセルから古い順に破棄
      recount();
      if (st.residentVertices > o.maxResidentVertices) {
        const victims = [...res.entries()].filter(([k]) => !wantKeys.has(k)).sort((a, b) => a[1].last - b[1].last);
        for (const [k] of victims) { if (st.residentVertices <= o.maxResidentVertices) break; dropKey(k); recount(); }
      }
      st.lastBuilt = built; st.deferred = pending; recount(); st.chunkBuilt = st.builtTotal;
      // 224B: 視野内(wantKeys)は破棄しないため、視野内だけで上限を超えうる。超過は欠落させず診断のみ(頂点数は GPU bytes ではなく proxy)。
      const overCap = st.residentVertices > o.maxResidentVertices; if (overCap) st.overCapMax = Math.max(st.overCapMax | 0, st.residentVertices);
      return { built, pending, wanted: want.length, vertices: bv, oversize, overCap };
    }
    function clear() { for (const k of [...res.keys()]) dropKey(k); st.residentVertices = 0; selCache = null; recount(); }
    return { sync, clear, stats: st, has: (k) => res.has(k), size: () => res.size };
  }

  /** 224A: 全レイヤー合算の構築予算。vertices=合算頂点上限、ms=壁時計上限(任意)。各 sync に同一オブジェクトを渡す。 */
  function makeBudget(vertices, ms) { return { vertices, shared: true, spent: 0, deadline: ms ? performance.now() + ms : 0 }; }
  /** 224A: 配列を毎回 1 つずつ回して並べ替える（公平な round-robin）。 */
  function rotate(arr, n) { const a = [...arr]; if (!a.length) return a; const k = n % a.length; return a.slice(k).concat(a.slice(0, k)); }

  const api = { DEFAULTS, buildIndex, buildIndexAsync, viewRect, selectCells, makeResidency, makeBudget, rotate };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.LC45K = api;
})(typeof window !== 'undefined' ? window : globalThis);
