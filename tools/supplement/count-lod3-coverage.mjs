#!/usr/bin/env node
// Issue #77: LOD3(trafficArea)面の周囲20m以内にある補完候補の件数だけを数える(匿名集計・既存キャッシュのみ・取得なし)。
//   node tools/supplement/count-lod3-coverage.mjs --tran <tran dir> --overlay-dir <merged> --out <新規.json>
import fs from 'node:fs'; import path from 'node:path';
import { isMainModule } from '../lib/paths.js';
import { listGml } from './build-ward-road-layer.mjs';
import { readRoadFaces, indexFaces, classifyOne } from './classify-road-overlap-cause.mjs';
export function countNear(rings, faces3, m = 20) {
  const bb = (r) => { let a = 1e18, b = 1e18, c = -1e18, d = -1e18; for (const [x, z] of r) { a = Math.min(a, x); c = Math.max(c, x); b = Math.min(b, z); d = Math.max(d, z); } return [a, b, c, d]; };
  return rings.map((r) => { const q = bb(r); return faces3.some((f) => f.bb[0] <= q[2] + m && f.bb[2] >= q[0] - m && f.bb[1] <= q[3] + m && f.bb[3] >= q[1] - m); });
}
if (isMainModule(import.meta.url)) {
  const a = process.argv.slice(2), opt = (k) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : null; };
  const tran = opt('tran'), ov = opt('overlay-dir'), out = opt('out'); if (!tran || !ov || !out) { console.error('usage'); process.exit(2); } if (fs.existsSync(out)) { console.error('out exists'); process.exit(2); }
  const proj = JSON.parse(fs.readFileSync('config/areas/osaka-city.json', 'utf8')).projection, gmls = listGml(tran);
  const f1 = readRoadFaces(gmls, proj), ix = indexFaces(f1), f3 = readRoadFaces(gmls, proj, undefined, 'lod3MultiSurface');
  const rings = []; for (const f of fs.readdirSync(ov)) { if (!/^tile_/.test(f)) continue; for (const b of JSON.parse(fs.readFileSync(path.join(ov, f), 'utf8')).buildings || []) { const r = b.polys?.[0]?.[0] || b.fp; if (r && r.length >= 3) rings.push(r); } }
  const near = countNear(rings, f3), cat = rings.map((r) => classifyOne(r, ix, 0.5, null).cat), by = {};
  rings.forEach((_, i) => { if (cat[i]) { by[cat[i]] ||= { holdTotal: 0, withinLod3Coverage: 0 }; by[cat[i]].holdTotal++; if (near[i]) by[cat[i]].withinLod3Coverage++; } });
  const j = { schema: 'livecity.lod3-coverage-count/1', provenance: 'measured-in-ci(既存キャッシュのみ・取得なし)', roadFacesLod1: f1.length, roadFacesLod3: f3.length, candidates: rings.length, candidatesWithinLod3Coverage20m: near.filter(Boolean).length, holdByCategory: by, note: 'LOD3被覆内の件数のみ。ID/座標なし。判定・昇格なし。' };
  fs.writeFileSync(out, JSON.stringify(j, null, 1) + '\n'); console.log(JSON.stringify(j));
}
