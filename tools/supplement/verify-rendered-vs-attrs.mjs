#!/usr/bin/env node
// Issue #77 P0: 「画面に出る建物(GLB頂点→tileset変換→ECEF→測地→znorth-neg-v1 局所座標)」が、同じ建物の attrs 代表点・道路面と
// 相対的にずれていないかを、ビューアに依らず独立に実測する(読み取り専用・集計のみ。建物ID/座標/パスは出さない)。
//   node tools/supplement/verify-rendered-vs-attrs.mjs --tileset <2025再生成の区dir> [--roads <roads.json>] [--max-tiles 12] [--out <json>]
// A) 描画頂点の重心 − attrs(repX,repZ) の中央値 dx,dz(系統的な平行移動の検出。重心と代表点の定義差による散らばりは p50/p90 で見る)
// B) --roads 指定時: 描画頂点(全頂点)が道路面に入る率を、道路を ±range(m) 動かして最小位置を探索(0,0 が最小なら描画も道路と整合)
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { isMainModule } from '../lib/paths.js';
import { pip } from './build-ward-road-layer.mjs';
const require = createRequire(import.meta.url);
const M45 = require('../mission45m-verify-glb-geometry.cjs');
const { readGlb, ecefToGeodetic, geoToLocal, YUP_TO_ZUP, mul, apply } = M45;
const I4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

function leaves(node, anc, out) {
  const a = anc.concat([node.transform || null]);
  if (node.content && node.extras && node.extras.tx !== undefined) out.push({ node, chain: a });
  (node.children || []).forEach((c) => leaves(c, a, out));
}
const chainM = (chain) => chain.reduce((m, t) => (t ? mul(m, t) : m), I4);
const q = (s, p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
const r2 = (v) => Math.round(v * 100) / 100;

export function renderedTile(dir, node, chain) {
  const { tx, tz } = node.extras;
  const ids = JSON.parse(fs.readFileSync(path.join(dir, node.extras.idsUri), 'utf8'));
  const glb = readGlb(fs.readFileSync(path.join(dir, node.content.uri)));
  const attrs = JSON.parse(fs.readFileSync(path.join(dir, 'attrs', `t_${tx}_${tz}.json`), 'utf8'));
  const ix = attrs.fields.indexOf('repX'), iz = attrs.fields.indexOf('repZ');
  const M = mul(chainM(chain), mul(YUP_TO_ZUP, glb.nodeM));
  const byF = new Map();
  for (let i = 0; i < glb.pos.length; i++) {
    const w = apply(M, glb.pos[i]); const g = ecefToGeodetic(w[0], w[1], w[2]); const [x, z] = geoToLocal(g.lon, g.lat);
    const f = glb.fid[i]; (byF.get(f) || byF.set(f, []).get(f)).push([x, z]);
  }
  const rows = [], unmatched = [];
  // id は ids[f](GLB の featureId f と同順)で直接対応づく。呼び出し側は id による突合を使い、重心の最寄り推測に頼らないこと。
  ids.forEach((id, f) => { const vs = byF.get(f), a = attrs.byId[id]; if (!vs || !a) { unmatched.push({ id, reason: !vs ? 'no-glb-vertices-for-feature' : 'no-attrs-row' }); return; } let sx = 0, sz = 0; for (const [x, z] of vs) { sx += x; sz += z; } rows.push({ id, cx: sx / vs.length, cz: sz / vs.length, rx: a[ix], rz: a[iz], vs }); });
  return { rows, unmatched, ids: ids.length, missing: ids.length - rows.length };
}

export function runVerify(dir, opts = {}) {
  const ts = JSON.parse(fs.readFileSync(path.join(dir, 'tileset.json'), 'utf8'));
  const lv = []; leaves(ts.root, [], lv);
  const step = Math.max(1, Math.floor(lv.length / (opts.maxTiles || 12)));
  const picked = lv.filter((_, i) => i % step === 0).slice(0, opts.maxTiles || 12);
  const dxs = [], dzs = [], ds = [], pts = [];
  let feats = 0, missing = 0;
  for (const { node, chain } of picked) {
    const t = renderedTile(dir, node, chain); missing += t.missing;
    for (const r of t.rows) { feats++; dxs.push(r.cx - r.rx); dzs.push(r.cz - r.rz); ds.push(Math.hypot(r.cx - r.rx, r.cz - r.rz)); for (let i = 0; i < r.vs.length; i += 3) pts.push(r.vs[i]); }
  }
  const sx = [...dxs].sort((a, b) => a - b), sz = [...dzs].sort((a, b) => a - b), sd = [...ds].sort((a, b) => a - b);
  const out = { leaves: lv.length, tilesChecked: picked.length, features: feats, missingInAttrs: missing,
    centroidMinusRep: feats ? { medianDx: r2(q(sx, .5)), medianDz: r2(q(sz, .5)), distP50: r2(q(sd, .5)), distP90: r2(q(sd, .9)), distMax: r2(sd[sd.length - 1]) } : null, sampledVertices: pts.length };
  if (opts.roads && pts.length) {
    const feat = opts.roads.features, cell = 100, grid = new Map();
    for (const f of feat) { let a = 1e18, b = -1e18, c = 1e18, d = -1e18; for (const [x, z] of f.p) { a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, z); d = Math.max(d, z); } f._bb = [a, b, c, d]; for (let i = Math.floor(a / cell); i <= Math.floor(b / cell); i++) for (let j = Math.floor(c / cell); j <= Math.floor(d / cell); j++) (grid.get(i + '_' + j) || grid.set(i + '_' + j, []).get(i + '_' + j)).push(f); }
    const hitAt = (x, z) => (grid.get(Math.floor(x / cell) + '_' + Math.floor(z / cell)) || []).some((f) => x >= f._bb[0] && x <= f._bb[1] && z >= f._bb[2] && z <= f._bb[3] && pip(x, z, f.p) && !(f.h || []).some((h) => pip(x, z, h)));
    const range = opts.range || 24, stp = opts.step || 4, res = [];
    for (let dx = -range; dx <= range; dx += stp) for (let dz = -range; dz <= range; dz += stp) { let h = 0; for (const [x, z] of pts) if (hitAt(x - dx, z - dz)) h++; res.push({ dx, dz, pct: r2(h * 100 / pts.length) }); }
    for (const f of feat) delete f._bb;
    const z0 = res.find((r) => r.dx === 0 && r.dz === 0), best = res.reduce((m, r) => (r.pct < m.pct ? r : m), res[0]);
    out.renderedVsRoads = { range, step: stp, atZeroPct: z0.pct, best: { dx: best.dx, dz: best.dz, pct: best.pct }, zeroIsMinimum: z0.pct <= best.pct };
  }
  return out;
}
if (isMainModule(import.meta.url)) {
  const a = process.argv.slice(2), opt = (k) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : null; };
  if (!opt('tileset')) { console.error('usage: --tileset <dir> [--roads roads.json] [--max-tiles 12] [--out json]'); process.exit(2); }
  const roads = opt('roads') ? JSON.parse(fs.readFileSync(opt('roads'), 'utf8')) : null;
  const out = { schema: 'livecity.rendered-vs-attrs/1', provenance: 'measured-in-ci', ward: roads && roads.ward || null, ...runVerify(opt('tileset'), { maxTiles: Number(opt('max-tiles') || 12), roads }) };
  if (opt('out')) fs.writeFileSync(opt('out'), JSON.stringify(out, null, 1));
  console.log(JSON.stringify(out));
}
