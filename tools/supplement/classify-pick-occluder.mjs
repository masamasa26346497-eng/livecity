#!/usr/bin/env node
// Issue #77: ID不一致(pick-miss)候補の最前面遮蔽物の分類と、道路/水面/既存建物までの距離(集計のみ)。
//   node tools/supplement/classify-pick-occluder.mjs --diag-local <verify-ward-same-scene の --diag-local json(複数はカンマ区切り)> --layers-root <dir> --ward nishi [--jsonl <区の変換jsonl>] --out <新規json>
// diag-local は ID/座標を含むため temp 等の非公開パスのみ。出力は距離(m)と分類だけで、ID・座標・形状は含まない。補正なし。
import fs from 'node:fs'; import path from 'node:path';
import { distToPoly } from './diagnose-lowconf-pick.mjs';
import { isMainModule } from '../lib/paths.js';

/** drill 文字列の先頭要素を分類: 'sup:' 自己/他補完, 'existing'=既存建物, 'other:xr:poi'=POIマーカー, それ以外=other。 */
export function occluderClass(entry) {
  if (!entry) return 'none';
  if (entry.startsWith('sup:')) return 'supplement';
  if (entry === 'existing') return 'existing-building';
  if (entry.startsWith('other:xr:poi')) return 'poi-marker';
  return 'other-primitive';
}
/** 視点別の最前面(supより前の最初の遮蔽物)。 */
export function frontOccluder(drill) { const i = (drill || []).findIndex((d) => d.startsWith('sup:')); return occluderClass(i > 0 ? drill[0] : (i === 0 ? drill[0] : (drill || [])[0])); }
export function nearestRingDist(features, x, z, kindOK = () => true) { let best = Infinity; for (const f of features) { if (!kindOK(f)) continue; const r = f.p; if (!r) continue; let mn = Infinity; const x0 = Math.min(...r.map((q) => q[0])) - 1e3; if (x < x0) continue; const d = distToPoly(r, x, z); if (d < best) best = d; } return best; }

if (isMainModule(import.meta.url)) {
  const a = process.argv.slice(2), opt = (k, d = null) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
  const out = opt('out'), ward = opt('ward'); if (!opt('diag-local') || !opt('layers-root') || !ward || !out) { console.error('usage: --diag-local a,b --layers-root --ward --out'); process.exit(2); }
  if (ward === 'sumiyoshi') { console.error('住吉は対象外'); process.exit(2); }
  if (fs.existsSync(out)) { console.error('refusing to overwrite'); process.exit(2); }
  const lr = path.resolve(opt('layers-root')), ld = (f) => JSON.parse(fs.readFileSync(path.join(lr, ward, 'layers', f), 'utf8')).features;
  const roads = ld('roads.json').filter((f) => f.kind === 'area'), water = ld('waterways.json').filter((f) => f.kind === 'area');
  const rows = []; for (const f of opt('diag-local').split(',')) rows.push(...JSON.parse(fs.readFileSync(f, 'utf8')));
  const R = { schema: 'livecity.pick-occluder-classification/1', ward, env: 'CI headless SwiftShader(実GPUではない)・loopback。距離は znorth-neg-v1 平面のm。補正なし', rows: rows.length, byFront: {}, items: [], note: 'ID・座標なし。標本は失敗行のみ(全候補ではない)' };
  for (const r of rows) {
    const n = frontOccluder(r.nadir && r.nadir.drill), o = frontOccluder(r.oblique && r.oblique.drill);
    R.byFront['nadir:' + n] = (R.byFront['nadir:' + n] || 0) + 1; R.byFront['oblique45:' + o] = (R.byFront['oblique45:' + o] || 0) + 1;
    const x = r.local && r.local.x, z = r.local && r.local.z, has = Number.isFinite(x) && Number.isFinite(z);
    R.items.push({ heightKnown: !!r.heightKnown, nadirFront: n, nadirDrill: (r.nadir.drill || []).map(occluderClass), oblique45Front: o, oblique45Drill: (r.oblique.drill || []).map(occluderClass), roadAreaDistM: has ? +nearestRingDist(roads, x, z).toFixed(1) : null, waterAreaDistM: has ? +nearestRingDist(water, x, z).toFixed(1) : null, footPx: r.local && r.local.px ? 'screen-center(候補を画面中央に配置)' : null });
  }
  fs.writeFileSync(out, JSON.stringify(R, null, 1), { flag: 'wx' }); console.log(JSON.stringify(R));
}
