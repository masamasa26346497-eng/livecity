(async()=>{
  // 描画物ごとの境界球(pick ray の cull に使われる)を列挙: Model.boundingSphere、描画命令の boundingVolume、頂点から求めた実の半径
  const sc = window.__scApi.scene(), prim = sc.primitives, models = [];
  for (let i = 0; i < prim.length; i++) { const q = prim.get(i); if (q._sceneGraph) models.push(['prim', q]); else if (q._selectedTiles) for (const t of q._selectedTiles) if (t.content && t.content._model) models.push(['tile', t.content._model, t]); }
  const cg = (c) => { const g = Cesium.Cartographic.fromCartesian(c); return [+Cesium.Math.toDegrees(g.longitude).toFixed(5), +Cesium.Math.toDegrees(g.latitude).toFixed(5), +g.height.toFixed(1)]; };
  const out = models.map(([k, m, t]) => { const bs = m.boundingSphere, sg = m._sceneGraph; const cmds = sg._drawCommands || []; const r = { kind: k, bsRadius: +bs.radius.toFixed(1), bsCenter: cg(bs.center), nCmds: cmds.length, cmdBV: cmds.map((c) => c.boundingVolume ? +c.boundingVolume.radius.toFixed(1) : null), cmdBVcenter: cmds[0] && cmds[0].boundingVolume ? cg(cmds[0].boundingVolume.center) : null, scale: m.scale, minPix: m.minimumPixelSize, maxScale: m.maximumScale, cull: m.cull, forward: m.forwardAxis }; if (t) r.tileBVRadius = +t.boundingSphere.radius.toFixed(1); return r; });
  return { out, sorted: out.map((o) => o.bsRadius).sort((a, b) => a - b) }; })()
