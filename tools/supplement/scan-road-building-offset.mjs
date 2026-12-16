#!/usr/bin/env node
// Issue #77 P0: 建物と道路面の相対「平行移動」を実測する(補正はしない。読み取り専用)。
//   node tools/supplement/scan-road-building-offset.mjs --ward-dir <2025再生成の区dir(attrs/)> --roads <roads.json> [--range 40] [--step 4] [--out <匿名json>]
// 原理(mission45o と同じ): 建物重心は道路面の外にある。道路を(dx,dz)動かしたとき「重心が道路面に入る率」が最小になる位置が真の相対位置。
//   (0,0)が最小(付近)なら相対ずれ無し。最小が別位置なら、その方向・距離が相対ずれ。出力は集計のみ(ID/座標/形状/パスなし)。
import fs from 'node:fs';
import { buildingPoints, pip } from './build-ward-road-layer.mjs';
import { isMainModule } from '../lib/paths.js';

/** points: [[x,z]], features: [{p:[[x,z]],h?:[[..]]}]。道路をずらす代わりに点を逆向きにずらして判定する。 */
export function scanOffsets(features, points, range = 40, step = 4, cell = 100) {
  const grid = new Map();
  for (const f of features) {
    let a = 1e18, b = -1e18, c = 1e18, d = -1e18;
    for (const [x, z] of f.p) { a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, z); d = Math.max(d, z); }
    f._bb = [a, b, c, d];
    for (let i = Math.floor(a / cell); i <= Math.floor(b / cell); i++) for (let j = Math.floor(c / cell); j <= Math.floor(d / cell); j++) { const k = i + '_' + j; (grid.get(k) || grid.set(k, []).get(k)).push(f); }
  }
  const hitAt = (x, z) => (grid.get(Math.floor(x / cell) + '_' + Math.floor(z / cell)) || []).some((f) => x >= f._bb[0] && x <= f._bb[1] && z >= f._bb[2] && z <= f._bb[3] && pip(x, z, f.p) && !(f.h || []).some((h) => pip(x, z, h)));
  const res = [];
  for (let dx = -range; dx <= range; dx += step) for (let dz = -range; dz <= range; dz += step) {
    let hit = 0;
    for (const [x, z] of points) if (hitAt(x - dx, z - dz)) hit++;   // 道路を(+dx,+dz)動かす = 点を(-dx,-dz)動かす
    res.push({ dx, dz, hit });
  }
  for (const f of features) delete f._bb;
  const at0 = res.find((r) => r.dx === 0 && r.dz === 0);
  const best = res.reduce((m, r) => (r.hit < m.hit ? r : m), res[0]);
  const n = Math.max(1, points.length), pct = (h) => Math.round(h / n * 10000) / 100;
  const sorted = [...res].sort((a, b) => a.hit - b.hit);
  return {
    points: points.length, range, step,
    atZero: { hit: at0.hit, pct: pct(at0.hit) },
    best: { dx: best.dx, dz: best.dz, hit: best.hit, pct: pct(best.hit), distM: Math.round(Math.hypot(best.dx, best.dz) * 10) / 10 },
    maxHitPct: pct(Math.max(...res.map((r) => r.hit))),
    // 0 が最小(同率含む)なら相対ずれ無し。最小の 3 位置も出して「平坦(識別不能)」かを判断できるようにする
    zeroIsMinimum: at0.hit <= best.hit, zeroWithin10PctOfMin: at0.hit <= best.hit * 1.1 + 2,
    lowest3: sorted.slice(0, 3).map((r) => ({ dx: r.dx, dz: r.dz, pct: pct(r.hit) })),
  };
}

if (isMainModule(import.meta.url)) {
  const a = process.argv.slice(2), opt = (k, d = null) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
  const wd = opt('ward-dir'), rp = opt('roads');
  if (!wd || !rp) { console.error('usage: --ward-dir <dir> --roads <roads.json> [--range 40] [--step 4] [--out <json>]'); process.exit(2); }
  const roads = JSON.parse(fs.readFileSync(rp, 'utf8'));
  const r = scanOffsets(roads.features, buildingPoints(wd), Number(opt('range', 40)), Number(opt('step', 4)));
  const out = { schema: 'livecity.road-building-offset-scan/1', ward: roads.ward || null, coordinateConvention: roads.coordinateConvention || null, provenance: 'measured-in-ci', ...r };
  if (opt('out')) fs.writeFileSync(opt('out'), JSON.stringify(out, null, 1));
  console.log(JSON.stringify(out));
}
