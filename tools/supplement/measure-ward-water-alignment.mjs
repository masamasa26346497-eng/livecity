#!/usr/bin/env node
// Issue #77: 区の建物重心と、国土地理院 optimal_bvmap-v1 WA(水域面。既存承認済み tools/cloud/gsi-water-layers.mjs)の相対位置を測る。
//   node tools/supplement/measure-ward-water-alignment.mjs --ward fukushima --ward-dir <2025再生成の区dir> --out <json> [--layers-out <dir>]
// 補正はしない。znorth-neg-v1 のまま。出力は件数・率・分位のみ(ID/座標/形状なし)。GSI の取得失敗は成功扱いにしない。
import fs from 'node:fs';
import path from 'node:path';
import { buildWaterLayer, makeTileSource } from '../cloud/gsi-water-layers.mjs';
import { buildingPoints, pip } from './build-ward-road-layer.mjs';
import { scanRegional } from './scan-road-building-regional.mjs';
import { isMainModule } from '../lib/paths.js';

const q = (arr, p) => (arr.length ? Math.round(arr[Math.min(arr.length - 1, Math.floor(p * arr.length))] * 10) / 10 : null);

/** 点→水面外周(穴含む)の最短距離(m)。cell で粗い格子索引。 */
export function nearestWaterDistances(features, points, maxM = 150, cell = 100) {
  const grid = new Map(); const segs = [];
  for (const f of features) for (const ring of [f.p, ...(f.h || [])]) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) segs.push([ring[j], ring[i]]);
  segs.forEach((s, idx) => { const [a, b] = s; for (let i = Math.floor((Math.min(a[0], b[0]) - maxM) / cell); i <= Math.floor((Math.max(a[0], b[0]) + maxM) / cell); i++) for (let j = Math.floor((Math.min(a[1], b[1]) - maxM) / cell); j <= Math.floor((Math.max(a[1], b[1]) + maxM) / cell); j++) { const k = i + '_' + j; (grid.get(k) || grid.set(k, []).get(k)).push(idx); } });
  const dseg = (x, z, [a, b]) => { const dx = b[0] - a[0], dz = b[1] - a[1], l = dx * dx + dz * dz; let t = l ? ((x - a[0]) * dx + (z - a[1]) * dz) / l : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz); };
  const out = [];
  for (const [x, z] of points) { let d = Infinity; for (const idx of grid.get(Math.floor(x / cell) + '_' + Math.floor(z / cell)) || []) d = Math.min(d, dseg(x, z, segs[idx])); if (d <= maxM) out.push(d); }
  return out.sort((a, b) => a - b);
}

export function measureWater(features, points) {
  const inside = points.filter(([x, z]) => features.some((f) => pip(x, z, f.p) && !(f.h || []).some((h) => pip(x, z, h)))).length;
  const d = nearestWaterDistances(features, points);
  return { buildings: points.length, waterFeatures: features.length, centroidInWater: inside, centroidInWaterPct: points.length ? Math.round(inside / points.length * 10000) / 100 : null,
    within150m: d.length, within50m: d.filter((v) => v <= 50).length, within20m: d.filter((v) => v <= 20).length, nearestP50M: q(d, 0.5), nearestP90M: q(d, 0.9) };
}

if (isMainModule(import.meta.url)) {
  const a = process.argv.slice(2), opt = (k, d = null) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
  const ward = opt('ward'), wardDir = opt('ward-dir');
  if (!ward || !wardDir) { console.error('usage: --ward <id> --ward-dir <dir> [--out <json>] [--layers-out <dir>]'); process.exit(2); }
  const polys = JSON.parse(fs.readFileSync('data/processed/osaka-city/boundaries/ward-classification-polygons.json', 'utf8'));
  const w = polys.wards.find((x) => x.wardId === ward);
  if (!w) { console.error('unknown ward ' + ward); process.exit(2); }
  const outDir = path.resolve(opt('layers-out', path.join('temp', 'water-' + ward)));
  const rep = await buildWaterLayer({ source: makeTileSource(), ward, wardCode: w.wardCode, wardPolygons: w.polygons, outDir });
  if (rep.status !== 'ok') { console.log(JSON.stringify({ ward, water: rep, note: '水面0件。0扱いせず未測定' })); process.exit(0); }
  const feats = JSON.parse(fs.readFileSync(path.join(outDir, 'waterways.json'), 'utf8')).features;
  const pts = buildingPoints(wardDir);
  const m = measureWater(feats, pts);
  const reg = scanRegional(feats, pts, 1500, 300);
  const out = { schema: 'livecity.water-building-alignment/1', ward, wardCode: w.wardCode, provenance: 'measured-in-ci', coordinateConvention: 'znorth-neg-v1', buildingSource: 'plateau-2025-regenerated',
    waterSource: 'GSI optimal_bvmap-v1 z16 WA (水域面。河川中心線ではない)', waterLayer: rep, measure: m, regional: reg, regionalNote: '水面に対する走査は縮退指標。zone判定は位置ずれの根拠にしない。', note: '水面ポリゴンの精度(GSI)と建物重心定義の差を含む。補正なし。実GPU・斜め視点は未測定。' };
  if (opt('out')) fs.writeFileSync(opt('out'), JSON.stringify(out, null, 1));
  console.log(JSON.stringify({ ...out, regional: { ...reg, detail: undefined } }));
}
