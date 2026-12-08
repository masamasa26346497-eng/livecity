(async()=>{
  // 構成診断: draw 命令数・頂点数・Model 設定、show するモデル数を変えたときの pick 時間
  const sc = window.__scApi.scene(), prim = sc.primitives, out = {}; const W = innerWidth, H = innerHeight;
  const one = (fx, fy) => { const t0 = performance.now(); sc.pick(new Cesium.Cartesian2(W * fx, H * fy)); return performance.now() - t0; };
  const med = (a) => { const s = [...a].sort((x, y) => x - y); return +s[Math.floor(s.length / 2)].toFixed(2); };
  const timeIt = () => { one(.5, .5); const r = []; for (let i = 0; i < 12; i++) r.push(one(.3 + .04 * i, .5)); return med(r); };
  // モデル群の収集
  const models = []; const addModel = (m, tag) => { if (m && m._sceneGraph) models.push([m, tag]); };
  for (let i = 0; i < prim.length; i++) { const q = prim.get(i); if (q.constructor.name === 'uo' || q._sceneGraph) addModel(q, 'prim'); else if (q._selectedTiles) { out.tilesetSelected = q._selectedTiles.length; for (const t of q._selectedTiles) { const c = t.content; if (c && c._model) addModel(c._model, 'tile:' + (t._header && t._header.content && t._header.content.uri)); } } }
  out.nModels = models.length; out.models = models.map(([m, tag]) => { const sg = m._sceneGraph; let np = 0, nv = 0, ni = 0; const nodes = sg._runtimeNodes || []; for (const n of nodes) for (const rp of (n.runtimePrimitives || [])) { np++; const pr = rp.primitive; nv += pr.attributes && pr.attributes[0] ? pr.attributes[0].count : 0; ni += pr.indices ? pr.indices.count : 0; } return { tag, drawCmds: (sg._drawCommands || m._drawCommands || []).length, nodes: nodes.length, runtimePrims: np, verts: nv, idx: ni, allowPicking: m._allowPicking, cull: m.cull, backFaceCulling: m.backFaceCulling, shadows: m.shadows, silhouetteSize: m.silhouetteSize, colorBlendMode: m.colorBlendMode, hasFeatureTable: !!(m.featureTables || m._featureTables || m._featureTableId !== undefined) }; });
  out.totalDrawCmds = out.models.reduce((a, b) => a + b.drawCmds, 0); out.totalRuntimePrims = out.models.reduce((a, b) => a + b.runtimePrims, 0); out.totalVerts = out.models.reduce((a, b) => a + b.verts, 0);
  out.sceneFlags = { msaa: sc.msaaSamples, fxaa: sc.postProcessStages && sc.postProcessStages.fxaa && sc.postProcessStages.fxaa.enabled, hdr: sc.highDynamicRange, shadows: sc.shadowMap && sc.shadowMap.enabled, globe: !!sc.globe, skyAtmosphere: !!sc.skyAtmosphere, sun: !!sc.sun, moon: !!sc.moon, skyBox: !!sc.skyBox, fog: sc.fog && sc.fog.enabled, resScale: sc.viewer ? 1 : undefined, pixelRatio: window.devicePixelRatio, canvas: [sc.canvas.width, sc.canvas.height], primsTotal: prim.length };
  out.allShown = timeIt();
  // 1 個ずつだけ表示
  const only = []; for (let k = 0; k < models.length; k++) { models.forEach(([m], j) => { m.show = j === k; }); only.push(timeIt()); } out.onlyOneModelMs = only;
  models.forEach(([m]) => (m.show = false)); out.noneShown = timeIt();
  // 累積表示(1..n 個)
  const cum = []; for (let k = 0; k < models.length; k++) { models[k][0].show = true; cum.push(timeIt()); } out.cumulativeMs = cum;
  models.forEach(([m]) => (m.show = true));
  // tileset(legacy)の場合は tileset.show を切り替えて基線
  for (let i = 0; i < prim.length; i++) { const q = prim.get(i); if (q._selectedTiles) { q.show = false; out.tilesetHiddenMs = timeIt(); q.show = true; } }
  out.allShownAfter = timeIt();
  return out; })()
