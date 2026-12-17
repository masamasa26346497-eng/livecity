#!/usr/bin/env node
// 建物(旧2024タイル)と、本体が読む OSM 由来の鉄道線・公園面との「データ上の」重なりを集計する。
// 目的: 「線路・緑地に建物が重なって見える」が座標ずれか、元データ(OSM と PLATEAU の定義差)による重なりかを区別する基準値を作る。
//   node tools/supplement/check-building-vs-rail-park.mjs --buildings <tilesDir> --layers <dir(railways.json,parks.json)> [--out new.json]
// 集計のみ。ID・座標は出さない。座標は変更しない。重なりは (0,0) 平行移動を中心に ±16m 走査して、平行移動で率が下がるか(=ずれ)も見る。
import fs from 'node:fs';
import path from 'node:path';
const a = process.argv.slice(2); const opt = (k) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : undefined; };
const BD = opt('buildings'), LD = opt('layers'), out = opt('out');
if (!BD || !LD) { console.error('usage: --buildings dir --layers dir [--out new.json]'); process.exit(2); }
const rd = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const ring = (b) => (Array.isArray(b.polys) ? b.polys[0][0] : b.fp);
const bs = []; for (const f of fs.readdirSync(BD)) if (/^tile_.*\.json$/.test(f)) for (const b of rd(path.join(BD, f)).buildings || []) { const r = ring(b); if (r && r.length >= 3) bs.push(r); }
const rail = rd(path.join(LD, 'railways.json')), park = rd(path.join(LD, 'parks.json'));
const lb = rail.bboxLocal;
const cen = (r) => { let x = 0, z = 0; for (const p of r) { x += p[0]; z += p[1]; } return [x / r.length, z / r.length]; };
const inLayer = (c) => c[0] >= lb.minX && c[0] <= lb.maxX && c[1] >= lb.minZ && c[1] <= lb.maxZ;
const pip = (x, z, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > z) !== (r[j][1] > z) && x < (r[j][0] - r[i][0]) * (z - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
const segD = (x, z, p, q) => { const dx = q[0] - p[0], dz = q[1] - p[1], l = dx * dx + dz * dz; let t = l ? ((x - p[0]) * dx + (z - p[1]) * dz) / l : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(x - (p[0] + t * dx), z - (p[1] + t * dz)); };
const lines = (rail.features || []).filter((f) => f.kind === 'line').map((f) => f.p);
const parks = (park.features || []).filter((f) => f.kind === 'area' && f.p).map((f) => f.p);
const cs = bs.map(cen).filter(inLayer);
function rate(dx, dz) { let r = 0, p = 0; for (const c of cs) { const x = c[0] - dx, z = c[1] - dz; if (parks.some((q) => pip(x, z, q))) p++; let d = 1e9; for (const l of lines) for (let i = 0; i + 1 < l.length; i++) d = Math.min(d, segD(x, z, l[i], l[i + 1])); if (d <= 3) r++; } return { rail3m: r, inPark: p }; }
const base = rate(0, 0); const scan = []; let min = { ...base, dx: 0, dz: 0 };
for (let dx = -16; dx <= 16; dx += 8) for (let dz = -16; dz <= 16; dz += 8) { const v = rate(dx, dz); scan.push({ dx, dz, ...v }); const s = v.rail3m + v.inPark; if (s < min.rail3m + min.inPark) min = { ...v, dx, dz }; }
const res = { schema: 'livecity.building-vs-rail-park/1', buildingsInLayerBBox: cs.length, parkPolygons: parks.length, railLines: lines.length, atZeroShift: base, minOverShift: min, coordinateShiftApplied: false, note: '建物重心が鉄道線3m以内/公園面内。±16m の走査で最小が(0,0)でなければずれの兆候。集計のみ' };
console.log(JSON.stringify(res, null, 1));
if (out) { if (fs.existsSync(out)) { console.error('refuse overwrite'); process.exit(3); } fs.writeFileSync(out, JSON.stringify(res, null, 1)); }
