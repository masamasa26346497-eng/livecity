#!/usr/bin/env node
// Issue #77: 区内の複数地点で「平行移動」と「回転」を切り分ける(補正はしない。読み取り専用・匿名集計のみ)。
//   node tools/supplement/scan-road-building-regional.mjs --ward-dir <区のattrs親dir> --roads <roads.json> [--zone 1500] [--out <json>]
// 区の建物重心を zone m 四方のゾーンに分け、ゾーンごとに
//   (1) 道路の平行移動 (dx,dz) ±24m/4m刻み、 (2) ゾーン中心まわりの道路の回転 ±3°/0.5°刻み
// の「重心が道路面に入る率」を比べる。最小が (0,0)/0° なら相対ずれ無し。
// 判定: 率は低いほど整合。平行移動の最小と回転の最小がどちらも原点なら 'aligned'、
//       平行移動のみ最小が離れ、回転の最小が原点なら 'translation'、回転の最小が離れれば 'rotation-suspect'、識別不能は 'flat'。
import fs from 'node:fs';
import { buildingPoints, pip } from './build-ward-road-layer.mjs';
import { isMainModule } from '../lib/paths.js';

function makeHit(features, cell = 100) {
  const grid = new Map();
  for (const f of features) {
    let a = 1e18, b = -1e18, c = 1e18, d = -1e18;
    for (const [x, z] of f.p) { a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, z); d = Math.max(d, z); }
    f._bb = [a, b, c, d];
    for (let i = Math.floor(a / cell); i <= Math.floor(b / cell); i++) for (let j = Math.floor(c / cell); j <= Math.floor(d / cell); j++) { const k = i + '_' + j; (grid.get(k) || grid.set(k, []).get(k)).push(f); }
  }
  return (x, z) => (grid.get(Math.floor(x / cell) + '_' + Math.floor(z / cell)) || []).some((f) => x >= f._bb[0] && x <= f._bb[1] && z >= f._bb[2] && z <= f._bb[3] && pip(x, z, f.p) && !(f.h || []).some((h) => pip(x, z, h)));
}

export function classifyZone(t0, tBest, r0, rBest) {
  const flat = (v0, vb) => v0 <= vb * 1.1 + 2;
  if (flat(t0, tBest) && flat(r0, rBest)) return 'aligned';
  if (!flat(t0, tBest) && flat(r0, rBest)) return 'translation';
  if (flat(t0, tBest) && !flat(r0, rBest)) return 'rotation-suspect';
  return 'mixed';
}

export function scanRegional(features, points, zone = 1500, minPts = 300) {
  const hit = makeHit(features);
  const zones = new Map();
  for (const p of points) { const k = Math.floor(p[0] / zone) + '_' + Math.floor(p[1] / zone); (zones.get(k) || zones.set(k, []).get(k)).push(p); }
  const out = [];
  for (const [k, pts] of zones) {
    if (pts.length < minPts) continue;
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cz = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    const sub = pts.length > 4000 ? pts.filter((_, i) => i % Math.ceil(pts.length / 4000) === 0) : pts;
    const cnt = (fn) => { let h = 0; for (const [x, z] of sub) { const [u, v] = fn(x, z); if (hit(u, v)) h++; } return h; };
    // 同率なら原点を優先(原点を先に評価し、厳密に小さい時だけ更新)
    const t0 = cnt((x, z) => [x, z]); let tb = t0, tbest = [0, 0];
    for (let dx = -24; dx <= 24; dx += 4) for (let dz = -24; dz <= 24; dz += 4) {
      const h = cnt((x, z) => [x - dx, z - dz]);
      if (h < tb) { tb = h; tbest = [dx, dz]; }
    }
    const r0 = t0; let rb = r0, rbest = 0;
    for (let d = -3; d <= 3.0001; d += 0.5) {
      const th = d * Math.PI / 180, c = Math.cos(th), s = Math.sin(th);   // 道路を th 回転 = 点を -th 回転
      const h = cnt((x, z) => { const a = x - cx, b = z - cz; return [cx + a * c + b * s, cz - a * s + b * c]; });
      if (h < rb) { rb = h; rbest = d; }
    }
    const n = sub.length, pct = (h) => Math.round(h / n * 10000) / 100;
    out.push({
      zone: k, points: n,
      transAtZeroPct: pct(t0), transBest: { dx: tbest[0], dz: tbest[1], pct: pct(tb), distM: Math.hypot(tbest[0], tbest[1]) },
      rotAtZeroPct: pct(r0), rotBestDeg: rbest, rotBestPct: pct(rb),
      verdict: classifyZone(t0, tb, r0, rb),
    });
  }
  for (const f of features) delete f._bb;
  const verdicts = {};
  for (const z of out) verdicts[z.verdict] = (verdicts[z.verdict] || 0) + 1;
  return { zoneM: zone, zones: out.length, verdicts, detail: out.map(({ zone: _z, ...r }) => r) };
}

if (isMainModule(import.meta.url)) {
  const a = process.argv.slice(2), opt = (k, d = null) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
  const wd = opt('ward-dir'), rp = opt('roads');
  if (!wd || !rp) { console.error('usage: --ward-dir <dir> --roads <roads.json> [--zone 1500] [--out <json>]'); process.exit(2); }
  const roads = JSON.parse(fs.readFileSync(rp, 'utf8'));
  const r = scanRegional(roads.features, buildingPoints(wd), Number(opt('zone', 1500)));
  const out = { schema: 'livecity.road-building-regional-scan/1', ward: roads.ward || null, coordinateConvention: roads.coordinateConvention || null, buildingSource: opt('source', 'plateau-2025-regenerated'), provenance: 'measured-in-ci', ...r };
  if (opt('out')) fs.writeFileSync(opt('out'), JSON.stringify(out, null, 1));
  console.log(JSON.stringify({ ...out, detail: undefined }));
}
