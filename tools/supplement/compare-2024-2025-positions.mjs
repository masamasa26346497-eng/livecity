#!/usr/bin/env node
// Issue #77 P0: 同一 gml:id の建物代表点を「旧(2024由来)タイル attrs」と「2025再生成 attrs」で比べ、平行移動(系統差)を実測する。集計のみ。
//   node tools/supplement/compare-2024-2025-positions.mjs --old <attrs dir> --new <attrs dir> [--out <json>]
import fs from 'node:fs';
import path from 'node:path';
import { isMainModule } from '../lib/paths.js';
export function loadReps(dir) {
  const m = new Map();
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.json')) continue;
    const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    if (!j.fields || !j.byId) continue;
    const ix = j.fields.indexOf('repX'), iz = j.fields.indexOf('repZ');
    if (ix < 0 || iz < 0) continue;
    for (const [id, a] of Object.entries(j.byId)) if (Number.isFinite(a[ix]) && Number.isFinite(a[iz])) m.set(id, [a[ix], a[iz]]);
  }
  return m;
}
const q = (s, p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
export function comparePositions(oldM, newM) {
  const dx = [], dz = [], d = [];
  for (const [id, o] of oldM) { const n = newM.get(id); if (!n) continue; dx.push(n[0] - o[0]); dz.push(n[1] - o[1]); d.push(Math.hypot(n[0] - o[0], n[1] - o[1])); }
  const s = (a) => [...a].sort((x, y) => x - y), r = (v) => Math.round(v * 100) / 100;
  if (!d.length) return { old: oldM.size, new: newM.size, matched: 0 };
  const sx = s(dx), sz = s(dz), sd = s(d);
  return { old: oldM.size, new: newM.size, matched: d.length, medianDx: r(q(sx, .5)), medianDz: r(q(sz, .5)), distP50: r(q(sd, .5)), distP90: r(q(sd, .9)), distP99: r(q(sd, .99)), distMax: r(sd[sd.length - 1]), over1m: d.filter((v) => v > 1).length, over5m: d.filter((v) => v > 5).length };
}
if (isMainModule(import.meta.url)) {
  const a = process.argv.slice(2), opt = (k) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : null; };
  if (!opt('old') || !opt('new')) { console.error('usage: --old <attrs> --new <attrs> [--out json]'); process.exit(2); }
  const out = { schema: 'livecity.position-compare-2024-2025/1', provenance: 'measured-in-ci', ...comparePositions(loadReps(opt('old')), loadReps(opt('new'))) };
  if (opt('out')) fs.writeFileSync(opt('out'), JSON.stringify(out, null, 1));
  console.log(JSON.stringify(out));
}
