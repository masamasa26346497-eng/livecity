#!/usr/bin/env node
// Issue #77: diagnose-lowconf-pick --switch 1 の出力(区切替前後)を、匿名の件数だけに集計する(生ID・座標なし)。
//   node tools/supplement/aggregate-switch-compare.mjs --ward fukushima --out <新規json> <diag.json> [...]
// 各 json のファイル名は <ward>-<wait>-<run>.json(例 fuk-none-1.json)。wait/run は json 内 perSample.waitMode から取る。
import fs from 'node:fs'; import { isMainModule } from '../lib/paths.js';
export function summarizeView(v) {
  const p = (v && v.nadir && v.nadir.perSample) || [];
  return { tried: p.length, picked: (v && v.nadir && v.nadir.picked) || 0, finalIdMatch: (v && v.nadir && v.nadir.idMatch) || 0,
    firstSelf: p.filter((x) => x.firstId === 'self').length, firstOther: p.filter((x) => x.firstId === 'other').length, firstNone: p.filter((x) => x.firstId === 'none').length,
    firstTilesNotLoaded: p.filter((x) => x.firstTl && x.firstTl.loaded < x.firstTl.n).length, settleTimeouts: p.filter((x) => x.settleTimeout).length };
}
export function aggregate(runs) {
  const by = {};
  for (const r of runs) {
    const mode = ((r.views && r.views.nadir && r.views.nadir.perSample || [])[0] || {}).waitMode || 'unknown';
    const g = (by[mode] = by[mode] || { runs: 0, jsErrors: 0, errors: 0, before: null, after: null, afterReadyMs: [] });
    g.runs++; g.jsErrors += r.jsErrors || 0; if (r.error) g.errors++;
    for (const [k, v] of [['before', summarizeView(r.views)], ['after', summarizeView(r.afterSwitch && r.afterSwitch.views)]]) { g[k] = g[k] || {}; for (const [kk, vv] of Object.entries(v)) g[k][kk] = (g[k][kk] || 0) + vv; }
    if (r.afterSwitch) g.afterReadyMs.push({ building: r.afterSwitch.buildingReadyMs, wardVec: r.afterSwitch.wardVecReadyMs });
  }
  return by;
}
if (isMainModule(import.meta.url)) {
  const a = process.argv.slice(2), opt = (k) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : null; };
  const files = a.filter((x, i) => x.endsWith('.json') && a[i - 1] !== '--out'), out = opt('out');
  if (!out || !files.length || fs.existsSync(out)) { console.error('usage: --ward <w> --out <新規json> <diag.json>...'); process.exit(2); }
  const runs = files.map((f) => JSON.parse(fs.readFileSync(f, 'utf8')));
  fs.writeFileSync(out, JSON.stringify({ schema: 'livecity.switch-compare/1', ward: opt('ward'), env: 'headless Chromium+SwiftShader(実GPUではない)・loopback・本体HTML・真上・同一標本・同一視点', noCorrectionApplied: true, publishable: false, byWait: aggregate(runs) }, null, 1));
  console.log(fs.readFileSync(out, 'utf8'));
}
