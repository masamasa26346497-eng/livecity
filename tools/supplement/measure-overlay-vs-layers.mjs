#!/usr/bin/env node
// 補完overlay足元(外周輪郭)と、本体が読む道路面/水面(layers-root の roads.json/waterways.json)の独立位置測定(ブラウザ不要・Node計算のみ)。
//   node tools/supplement/measure-overlay-vs-layers.mjs --overlay-dir <dir> --layers-dir <dir> --out <新規.json> [--scan 24 --step 4]
// 全て znorth-neg-v1 のローカルm。補正・移動はしない。指標: 輪郭内サンプル点が道路面/水面に入る率、頂点が入る率、
// 層を ±scan m 平行移動した時の「道路面内率」が最小になる位置(最小が(0,0)なら相対ずれ兆候なし)。出力は集計のみ(ID/座標/形状なし)。
import fs from 'node:fs';
import path from 'node:path';
const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const ov = opt('overlay-dir'), ly = opt('layers-dir'), out = opt('out'), SC = +opt('scan', 24), ST = +opt('step', 4);
if (!ov || !ly || !out) { console.error('usage: --overlay-dir --layers-dir --out <new.json>'); process.exit(2); }
if (fs.existsSync(out)) { console.error('out exists'); process.exit(2); }
const rd = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const polysOf = (f) => (rd(path.join(ly, f)).features || []).filter((x) => x.kind === 'area' && Array.isArray(x.p) && x.p.length >= 3).map((x) => x.p);
const roads = polysOf('roads.json'), water = polysOf('waterways.json');
const CELL = 50;
function index(polys) { const g = new Map(); polys.forEach((p, i) => { let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const [x, z] of p) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) { const k = cx + ',' + cz; (g.get(k) || g.set(k, []).get(k)).push(i); } }); return { g, polys }; }
const inPoly = (x, z, p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [xi, zi] = p[i], [xj, zj] = p[j]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c; } return c; };
const hit = (ix, x, z) => { for (const i of ix.g.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL)) || []) if (inPoly(x, z, ix.polys[i])) return true; return false; };
const R = index(roads), W = index(water);
const rings = [];
for (const f of fs.readdirSync(ov)) { if (!/^tile_/.test(f)) continue; for (const b of rd(path.join(ov, f)).buildings || []) { const r = b.polys?.[0]?.[0] || b.fp; if (r && r.length >= 3) rings.push(r); } }
const samples = (r) => { let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const [x, z] of r) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } const s = []; for (let x = x0; x <= x1; x += 2) for (let z = z0; z <= z1; z += 2) if (inPoly(x, z, r)) s.push([x, z]); if (!s.length) s.push([r.reduce((u, p) => u + p[0], 0) / r.length, r.reduce((u, p) => u + p[1], 0) / r.length]); return s; };
const S = rings.map(samples);
const frac = (ix, dx, dz) => { let n = 0, h = 0; for (const s of S) for (const [x, z] of s) { n++; if (hit(ix, x - dx, z - dz)) h++; } return n ? h / n : null; };
let rb = 0, wb = 0, rv = 0, wv = 0, nv = 0, sampR = 0, sampW = 0;
rings.forEach((r, i) => { const sr = S[i].filter(([x, z]) => hit(R, x, z)).length / S[i].length, sw = S[i].filter(([x, z]) => hit(W, x, z)).length / S[i].length; if (sr > 0.05) rb++; if (sw > 0.05) wb++; for (const [x, z] of r) { nv++; if (hit(R, x, z)) rv++; if (hit(W, x, z)) wv++; } });
const scan = []; for (let dx = -SC; dx <= SC; dx += ST) for (let dz = -SC; dz <= SC; dz += ST) scan.push({ dx, dz, roadFrac: +frac(R, dx, dz).toFixed(5) });
const base = scan.find((s) => s.dx === 0 && s.dz === 0), min = scan.reduce((m, s) => (s.roadFrac < m.roadFrac ? s : m), scan[0]);
const j = { schema: 'livecity.overlay-vs-layers/1', provenance: 'measured-in-ci', coordinateConvention: 'znorth-neg-v1', footprints: rings.length, roadFaces: roads.length, waterFaces: water.length,
  footprintsWithRoadOverlapGt5pct: rb, footprintsWithWaterOverlapGt5pct: wb, vertexInRoad: rv, vertexInWater: wv, vertices: nv,
  roadSampleFracAtZero: base.roadFrac, roadScan: { rangeM: SC, stepM: ST, minAt: { dx: min.dx, dz: min.dz }, minFrac: min.roadFrac, zeroIsMin: min.dx === 0 && min.dz === 0 || min.roadFrac === base.roadFrac },
  note: '道路/水面との重なり率のみ。補完は輪郭のみ描画で高さ不明。河川中心線は別ゲート(未測定)。一律移動の補正はしていない。' };
fs.writeFileSync(out, JSON.stringify(j, null, 1) + '\n'); console.log(JSON.stringify(j));
