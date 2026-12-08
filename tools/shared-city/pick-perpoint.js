(async()=>{
  // 画面 35 点ごとに「全表示」と「各モデル単独表示」の pick 時間を測り、pick コストが“その画素を通る描画物の数”に依存するかを見る
  const sc = window.__scApi.scene(), prim = sc.primitives, W = innerWidth, H = innerHeight, models = [];
  for (let i = 0; i < prim.length; i++) { const q = prim.get(i); if (q._sceneGraph) models.push(q); else if (q._selectedTiles) for (const t of q._selectedTiles) if (t.content && t.content._model) models.push(t.content._model); }
  const one = (x, y) => { const t0 = performance.now(); const r = sc.pick(new Cesium.Cartesian2(x, y)); return [performance.now() - t0, !!r]; };
  const med = (a) => { const s = [...a].sort((x, y) => x - y); return +s[Math.floor(s.length / 2)].toFixed(2); };
  const pts = []; for (const fy of [.3, .4, .5, .6, .7]) for (const fx of [.2, .3, .4, .5, .6, .7, .8]) pts.push([fx * W, fy * H]);
  const rows = [];
  for (const p of pts) {
    models.forEach((m) => (m.show = true)); one(...p); const all = [], hit = one(...p)[1]; for (let k = 0; k < 3; k++) all.push(one(...p)[0]);
    const per = models.map((m, j) => { models.forEach((mm, jj) => (mm.show = jj === j)); one(...p); return med([one(...p)[0], one(...p)[0], one(...p)[0]]); });
    rows.push({ p: p.map(Math.round), hit, all: med(all), per, nHeavy: per.filter((x) => x > 5).length, sumHeavy: +per.filter((x) => x > 5).reduce((a, b) => a + b, 0).toFixed(1), none: (() => { models.forEach((m) => (m.show = false)); one(...p); return med([one(...p)[0], one(...p)[0], one(...p)[0]]); })() });
  }
  models.forEach((m) => (m.show = true));
  const by = {}; for (const r of rows) { (by[r.nHeavy] = by[r.nHeavy] || []).push(r.all); }
  return { nModels: models.length, rows, allMedianByHeavyCount: Object.fromEntries(Object.entries(by).map(([k, v]) => [k, { n: v.length, med: med(v) }])), overall: med(rows.map((r) => r.all)), noneOverall: med(rows.map((r) => r.none)) }; })()
