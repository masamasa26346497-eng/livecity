// Issue #77 P0: 区内ゾーン別の道路相対オフセットから、原点違い(定数)/縮尺違い(距離比例)/無し を機械分類する。読み取り専用・補正なし・匿名集計のみ。
// 旧OSMタイルは原点/縮尺を記録していないため、PC の ward24-alignment.json(zoneFingerprint) と trace-legacy-vs-layer-path の仮説表を照合する材料にする。
// 符号: offset=(dx,dz) は「道路を (dx,dz) 動かすと建物重心が中心線に最も多く載る」位置(道路を建物へ寄せる量)。

/** 道路を(dx,dz)動かしたとき、重心が中心線±halfW に入る数が最小の「高原」の重心を返す(同数の最小が広く続くため、角ではなく中心を採る)。 */
function plateauOffset(arr, roadIdx, { range, step, halfW, maxPts }) {
  const k = Math.max(1, Math.floor(arr.length / maxPts)), P = arr.filter((_, i) => i % k === 0), cells = [];
  for (let dx = -range; dx <= range; dx += step) for (let dz = -range; dz <= range; dz += step) {
    let hit = 0; for (const [x, z] of P) { const d = roadIdx.dist(x - dx, z - dz, halfW + 1); if (d !== null && d <= halfW) hit++; }
    cells.push({ dx, dz, hit });
  }
  const min = Math.min(...cells.map((c) => c.hit)), tol = min + Math.max(1, 0.005 * P.length), pl = cells.filter((c) => c.hit <= tol);
  return { dx: pl.reduce((s, c) => s + c.dx, 0) / pl.length, dz: pl.reduce((s, c) => s + c.dz, 0) / pl.length, plateauCells: pl.length, cells: cells.length };
}

const r1 = (v) => Math.round(v * 10) / 10;
/** 点列を zoneM 四方のゾーンに分け、各ゾーンで offsetScan を行う(点数が minPts 未満のゾーンは未測定)。 */
export function zoneOffsets(points, roadIdx, { zoneM = 1500, minPts = 150, range = 24, step = 2 } = {}) {
  const zones = new Map();
  for (const p of points) { const k = Math.floor(p[0] / zoneM) + '_' + Math.floor(p[1] / zoneM); (zones.get(k) || zones.set(k, []).get(k)).push(p); }
  const out = [];
  for (const arr of zones.values()) {
    if (arr.length < minPts) continue;
    const cx = arr.reduce((s, p) => s + p[0], 0) / arr.length, cz = arr.reduce((s, p) => s + p[1], 0) / arr.length;
    const o = plateauOffset(arr, roadIdx, { range, step, halfW: 6, maxPts: 1500 });
    out.push({ cx, cz, n: arr.length, dx: o.dx, dz: o.dz, plateauFrac: o.plateauCells / o.cells });
  }
  return out;
}
const fit = (xs, ys) => { const n = xs.length, mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n; let sxx = 0, sxy = 0; for (let i = 0; i < n; i++) { sxx += (xs[i] - mx) ** 2; sxy += (xs[i] - mx) * (ys[i] - my); } const b = sxx ? sxy / sxx : 0; return { slope: b, intercept: my - b * mx }; };

/** ゾーン別オフセット → 指紋分類。原点(CLAT/CLON)からの距離に比例して増えるなら縮尺違い、ほぼ一定なら原点違い。 */
export function classifyFingerprint(zones, { tolM = 4 } = {}) {
  if (zones.length < 3) return { classification: 'unmeasured', reason: 'zones<3', zones: zones.length };
  const mag = zones.map((z) => Math.hypot(z.dx, z.dz)), maxMag = Math.max(...mag);
  if (maxMag <= tolM) return { classification: 'none', zones: zones.length, maxOffsetM: r1(maxMag), toleranceM: tolM };
  const fx = fit(zones.map((z) => z.cx), zones.map((z) => z.dx)), fz = fit(zones.map((z) => z.cz), zones.map((z) => z.dz));
  const span = (k) => Math.max(...zones.map((z) => z[k])) - Math.min(...zones.map((z) => z[k]));
  const growX = Math.abs(fx.slope) * span('cx'), growZ = Math.abs(fz.slope) * span('cz');   // 区内で傾きにより増える量(m)
  const constX = Math.abs(fx.intercept + fx.slope * zones.reduce((s, z) => s + z.cx, 0) / zones.length);
  const scaleLike = Math.max(growX, growZ) > Math.max(tolM, 0.5 * maxMag);
  const mean = { dx: r1(zones.reduce((s, z) => s + z.dx, 0) / zones.length), dz: r1(zones.reduce((s, z) => s + z.dz, 0) / zones.length) };
  return { classification: scaleLike ? 'scale-like(offset grows with distance)' : 'constant-offset(origin-like)', zones: zones.length, maxOffsetM: r1(maxMag), meanOffsetM: mean, growthAcrossWardM: { x: r1(growX), z: r1(growZ) }, constXApprox: r1(constX),
    hypothesisRef: '原点経度丸め≈1.83m東西一定 / 原点緯度丸め≈0.89m南北一定 / 球面mpd≈4.6-20m原点から遠いほど増加 (docs/supplement/legacy-path-trace/trace.json)', note: '分類は機械判定。OSM側の元データ精度差との区別はできない。補正はしない。' };
}
