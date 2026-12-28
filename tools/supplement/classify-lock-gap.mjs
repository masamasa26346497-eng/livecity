#!/usr/bin/env node
// Issue #77: lock外(PLATEAU 2025 大阪市 source-lock に無い)の「区自身のメッシュ」を、証拠で分類する。読取専用・匿名集計のみ(座標/形状/ID は出さない)。
//   node tools/supplement/classify-lock-gap.mjs --zip-index <names.tsv> [--wards 27104,...] [--overture-release 2026-11-18.0] [--no-overture] --out <新規.json>
// 分類(証拠の強さを区別し、「0棟」とは断定しない):
//   zip-has-mesh                 : 公式原本ZIP索引に当該メッシュがある=lock の設定漏れ(別候補版で取得可能)
//   no-ward-area                 : 区ポリゴンがメッシュ内でほぼ無い(細片)。判定対象の面積が実質無い
//   no-overture-evidence         : 原本ZIPに無く、区内に Overture 建物も無い=水面/空白の可能性が高い(建物0の確定ではない)
//   plateau-absent-overture-present : 原本ZIPに無いが、区内に Overture 建物がある=PLATEAU 側の欠落の疑い(新規とは確定不可。重複照合できる既存が無い)
//   unjudgeable                  : 証拠取得に失敗
import fs from 'node:fs'; import path from 'node:path'; import { spawnSync } from 'node:child_process';
import { wardRings, planWardChunks, pointInWard } from '../lib/ward-chunks.js';
import { meshRectWorld, toWorld } from '../lib/plateau2025-jsonl-extract.js';

export const AREA_MIN_M2 = 20000; // 区ポリゴンがメッシュ内で 2 ha 未満なら細片扱い
export function parseZipIndex(tsv) {
  const m = new Set();
  for (const l of tsv.split('\n')) { const g = /(?:^|\/)(\d{8})_bldg[^/]*\.gml\t/.exec(l); if (g) m.add(g[1]); }
  return m;
}
export function classifyMesh({ inZip, wardAreaM2, overtureInWard }) {
  if (inZip) return 'zip-has-mesh';
  if (!(wardAreaM2 >= AREA_MIN_M2)) return 'no-ward-area';
  if (overtureInWard == null) return 'unjudgeable';
  return overtureInWard > 0 ? 'plateau-absent-overture-present' : 'no-overture-evidence';
}
export function wardAreaInMesh(rings, code, step = 25) {
  const r = meshRectWorld(code); let n = 0;
  for (let x = r.minX + step / 2; x < r.maxX; x += step) for (let z = r.minZ + step / 2; z < r.maxZ; z += step) if (pointInWard([x, z], rings)) n++;
  return n * step * step;
}
export function overtureCentroidsInWard(geojsonText, rings, code) {
  const r = meshRectWorld(code); let tot = 0, inWard = 0;
  const feats = [];
  const t = geojsonText.trim();
  if (t.startsWith('{') && /"FeatureCollection"/.test(t.slice(0, 200))) feats.push(...(JSON.parse(t).features || []));
  else for (const l of t.split('\n')) if (l.trim()) feats.push(JSON.parse(l));
  for (const f of feats) {
    const c = []; (function walk(a) { if (typeof a[0] === 'number') c.push(a); else a.forEach(walk); })(f.geometry?.coordinates || []);
    if (!c.length) continue; const lon = c.reduce((s, p) => s + p[0], 0) / c.length, lat = c.reduce((s, p) => s + p[1], 0) / c.length;
    const w = toWorld(lon, lat); tot++;
    if (w.x >= r.minX && w.x <= r.maxX && w.z >= r.minZ && w.z <= r.maxZ && pointInWard([w.x, w.z], rings)) inWard++;
  }
  return { total: tot, inWardInMesh: inWard };
}
function main() {
  const a = process.argv.slice(2), g = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; };
  const zipIdx = parseZipIndex(fs.readFileSync(g('--zip-index'), 'utf8'));
  const lock = JSON.parse(fs.readFileSync('data/reports/mission79/source-lock.json', 'utf8'));
  const lockMeshes = new Set(lock.entries.filter((e) => e.kind === 'bldg').map((e) => e.mesh));
  const boundary = JSON.parse(fs.readFileSync('data/processed/osaka-city/boundaries/administrative-boundaries.json', 'utf8'));
  const reg = JSON.parse(fs.readFileSync('config/wards/registry.json', 'utf8'));
  const codes = (g('--wards', '27104,27113,27123,27114,27117,27125')).split(',');
  const rel = g('--overture-release', '2026-11-18.0'); const noOv = a.includes('--no-overture');
  const out = { schema: 'livecity.lock-gap-classification/1', zipEntriesBldgMeshes: zipIdx.size, lockBldgMeshes: lockMeshes.size, lockEqualsZip: zipIdx.size === lockMeshes.size && [...zipIdx].every((m) => lockMeshes.has(m)), overtureRelease: rel, wards: [] };
  for (const code of codes) {
    const w = reg.wards.find((x) => x.code === code); const { rings } = wardRings(boundary, code);
    const plan = planWardChunks({ rings, regressionBbox: null, lockMeshes });
    const gaps = plan.chunks.filter((c) => !lockMeshes.has(c.id)); const rows = [];
    for (const ch of gaps) {
      const area = wardAreaInMesh(rings, ch.id); let ov = null, err = null;
      if (!noOv && area >= AREA_MIN_M2 && !zipIdx.has(ch.id)) {
        const tmp = path.join('temp', `lockgap-${ch.id}.geojson`); fs.mkdirSync('temp', { recursive: true });
        const r = spawnSync('uvx', ['overturemaps', 'download', '--bbox', ch.evalBbox.join(','), '-f', 'geojson', '-t', 'building', '-o', tmp, '--release', rel], { encoding: 'utf8', maxBuffer: 1 << 26 });
        if (r.status === 0 && fs.existsSync(tmp)) { ov = overtureCentroidsInWard(fs.readFileSync(tmp, 'utf8'), rings, ch.id); fs.rmSync(tmp); } else err = String(r.stderr || r.error || '').split('\n').slice(-2).join(' ').slice(0, 160);
      }
      rows.push({ mesh: ch.id, inZipIndex: zipIdx.has(ch.id), wardAreaInMeshHa: Math.round(area / 100) / 100, overtureInMeshTotal: ov?.total ?? null, overtureInWardInMesh: ov?.inWardInMesh ?? null, overtureError: err, class: classifyMesh({ inZip: zipIdx.has(ch.id), wardAreaM2: area, overtureInWard: ov ? ov.inWardInMesh : (area >= AREA_MIN_M2 && !zipIdx.has(ch.id) ? null : 0) }) });
    }
    out.wards.push({ ward: w.id, code, ownMeshes: plan.chunks.length, ownOutsideLock: gaps.length, meshes: rows });
  }
  const by = {}; for (const w of out.wards) for (const m of w.meshes) by[m.class] = (by[m.class] || 0) + 1; out.totalsByClass = by;
  out.note = '集計のみ。座標・形状・建物ID・パスは含まない。Overture件数は区ポリゴン内メッシュ内の重心数で、PLATEAU欠落の確定ではない。';
  if (g('--out')) fs.writeFileSync(g('--out'), JSON.stringify(out, null, 1));
  console.log(JSON.stringify(out, null, 1));
}
if (process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname) main();
