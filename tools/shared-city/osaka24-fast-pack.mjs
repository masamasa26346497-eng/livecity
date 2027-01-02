#!/usr/bin/env node
// 全市JSONL(mission36k-convert-citygml-runtime.mjs の出力: {id, fp:[[x,z]..], h, ...}) を、
// 1建物=12byte の回転矩形近似バイナリ(osaka24.bin)へ詰める。実データは git に置かない(temp/ に出力)。
//   node tools/shared-city/osaka24-fast-pack.mjs --input temp/all.jsonl --out temp/osaka24.bin [--synthetic N] [--polys <ward-classification-polygons.json>]
// 座標: znorth-neg-v1(北=z負)・原点は config/areas/osaka-city.json の projection と同一(JSONLの値をそのまま使用、変換・補正なし)。
// 形状: 凸包の最小面積外接矩形(回転キャリパ)。点ではなく実建物の簡略形(中心・幅・奥行・角度・高さ)。
// 区: ward-classification-polygons.json(N03 由来)の点内判定(重心)。どの区にも入らない棟は除外して件数を報告。
// 形式: [u32 headerLen][header JSON utf8][records...]。records はタイル(tileSize m 格子)順。
//   record(12B): x u16, z u16 (タイル原点からの 0.02m 単位), w u16, d u16 (0.1m), h u16 (0.1m), angle u8 (π/256 単位), ward u8
import fs from 'node:fs'; import path from 'node:path'; import readline from 'node:readline'; import crypto from 'node:crypto'; import { fileURLToPath } from 'node:url';

export const TILE = 1000, QP = 0.02, QS = 0.1, QH = 0.1;
export const WARD_CODES = ['27102','27103','27104','27106','27107','27108','27109','27111','27113','27114','27115','27116','27117','27118','27119','27120','27121','27122','27123','27124','27125','27126','27127','27128'];

export function hull(pts) {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]); if (p.length < 3) return p;
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = []; for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  const up = []; for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  lo.pop(); up.pop(); return lo.concat(up);
}
// 最小面積外接矩形。戻り: {cx,cz,w,d,ang} w>=d, ang∈[0,π) は w 方向(x軸から z軸向きに測る)
export function fitRect(fp) {
  const H = hull(fp); if (H.length < 3) return null;
  let best = null;
  for (let i = 0; i < H.length; i++) {
    const a = H[i], b = H[(i + 1) % H.length]; const ex = b[0] - a[0], ez = b[1] - a[1]; const L = Math.hypot(ex, ez); if (L < 1e-9) continue;
    const ux = ex / L, uz = ez / L, vx = -uz, vz = ux;
    let u0 = 1e18, u1 = -1e18, v0 = 1e18, v1 = -1e18;
    for (const p of H) { const u = p[0] * ux + p[1] * uz, v = p[0] * vx + p[1] * vz; if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v; }
    const area = (u1 - u0) * (v1 - v0);
    if (!best || area < best.area) best = { area, ux, uz, vx, vz, u0, u1, v0, v1 };
  }
  if (!best) return null;
  const cu = (best.u0 + best.u1) / 2, cv = (best.v0 + best.v1) / 2;
  let w = best.u1 - best.u0, d = best.v1 - best.v0, ang = Math.atan2(best.uz, best.ux);
  if (d > w) { [w, d] = [d, w]; ang += Math.PI / 2; }
  ang = ((ang % Math.PI) + Math.PI) % Math.PI;
  return { cx: cu * best.ux + cv * best.vx, cz: cu * best.uz + cv * best.vz, w, d, ang };
}
function pip(x, z, ring) { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const a = ring[i], b = ring[j]; if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; }
export function makeWardLocator(polys) {
  const W = polys.wards.map((w) => ({ code: w.wardCode, bbox: w.bbox, polys: w.polygons }));
  return (x, z) => { for (let i = 0; i < W.length; i++) { const w = W[i], b = w.bbox; if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
    for (const p of w.polys) if (pip(x, z, p.outer) && !(p.holes || []).some((h) => pip(x, z, h))) { const k = WARD_CODES.indexOf(w.code); return k; } } return -1; };
}
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export function encode(recs, meta) {
  // recs: {x,z (center m), w,d,h,ang,ward}
  const byTile = new Map();
  for (const r of recs) { const tx = Math.floor(r.x / TILE), tz = Math.floor(r.z / TILE), k = tx + ',' + tz; let t = byTile.get(k); if (!t) byTile.set(k, t = { tx, tz, list: [] }); t.list.push(r); }
  const tiles = [...byTile.values()].sort((a, b) => a.tx - b.tx || a.tz - b.tz);
  const body = Buffer.alloc(recs.length * 12); let o = 0; const th = [];
  const wb = {};
  for (const t of tiles) {
    th.push([t.tx, t.tz, t.list.length]);
    for (const r of t.list) {
      body.writeUInt16LE(clamp(Math.round((r.x - t.tx * TILE) / QP), 0, 65535), o);
      body.writeUInt16LE(clamp(Math.round((r.z - t.tz * TILE) / QP), 0, 65535), o + 2);
      body.writeUInt16LE(clamp(Math.round(r.w / QS), 1, 65535), o + 4);
      body.writeUInt16LE(clamp(Math.round(r.d / QS), 1, 65535), o + 6);
      body.writeUInt16LE(clamp(Math.round(r.h / QH), 1, 65535), o + 8);
      body.writeUInt8(clamp(Math.round(r.ang / Math.PI * 256) % 256, 0, 255), o + 10);
      body.writeUInt8(r.ward, o + 11); o += 12;
      const b = wb[r.ward] || (wb[r.ward] = { minX: 1e9, maxX: -1e9, minZ: 1e9, maxZ: -1e9, n: 0 });
      b.minX = Math.min(b.minX, r.x); b.maxX = Math.max(b.maxX, r.x); b.minZ = Math.min(b.minZ, r.z); b.maxZ = Math.max(b.maxZ, r.z); b.n++;
    }
  }
  const header = { magic: 'O24B', version: 1, record: { bytes: 12, fields: 'x u16(0.02m,tile-local) z u16(0.02m) w u16(0.1m) d u16(0.1m) h u16(0.1m) angle u8(pi/256) ward u8' },
    tileSize: TILE, quant: { pos: QP, size: QS, height: QH }, count: recs.length, coordinateConvention: 'znorth-neg-v1',
    origin: { centerLat: 34.604208, centerLon: 135.52502, metersPerDegree: 111320, note: 'config/areas/osaka-city.json projection と同一。x=(lon-centerLon)*cos(centerLat)*mpd, z=-(lat-centerLat)*mpd' },
    wards: WARD_CODES, wardBBox: Object.fromEntries(Object.entries(wb).map(([k, v]) => [WARD_CODES[k], { minX: +v.minX.toFixed(1), maxX: +v.maxX.toFixed(1), minZ: +v.minZ.toFixed(1), maxZ: +v.maxZ.toFixed(1), n: v.n }])),
    tiles: th, simplified: true, source: 'PLATEAU 大阪市 建築物モデル(国土交通省 Project PLATEAU。年度は入力CityGMLに依存し --vintage で明示) を回転矩形に簡略化した加工物', ...meta };
  const hj = Buffer.from(JSON.stringify(header), 'utf8'); const hl = Buffer.alloc(4); hl.writeUInt32LE(hj.length);
  return Buffer.concat([hl, hj, body]);
}
export function decode(buf) {
  const hl = buf.readUInt32LE(0); const header = JSON.parse(buf.slice(4, 4 + hl).toString('utf8')); const base = 4 + hl;
  return { header, base, n: header.count };
}

async function main() {
  const a = process.argv.slice(2); const opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
  const out = opt('out'); if (!out) { console.error('usage: --input <jsonl> --out <bin> [--synthetic N]'); process.exit(2); }
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const polys = JSON.parse(fs.readFileSync(opt('polys', path.join(root, 'data/processed/osaka-city/boundaries/ward-classification-polygons.json')), 'utf8'));
  const loc = makeWardLocator(polys); const recs = []; const st = { read: 0, noFp: 0, noWard: 0, degenerate: 0 };
  const push = (fp, h) => {
    st.read++; if (!fp || fp.length < 3) { st.noFp++; return; }
    const r = fitRect(fp); if (!r || !(r.w > 0)) { st.degenerate++; return; }
    const ward = loc(r.cx, r.cz); if (ward < 0) { st.noWard++; return; }
    recs.push({ x: r.cx, z: r.cz, w: Math.max(r.w, 0.5), d: Math.max(r.d, 0.5), h: Math.max(Number(h) || 3, 1), ang: r.ang, ward });
  };
  const nSyn = Number(opt('synthetic', 0));
  if (nSyn > 0) { // 合成(実データではない)。試験用: 区内の点をランダムに置く
    let s = 12345; const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
    const ws = polys.wards; while (recs.length < nSyn) { const w = ws[Math.floor(rnd() * ws.length)], b = w.bbox; const cx = b.minX + rnd() * (b.maxX - b.minX), cz = b.minZ + rnd() * (b.maxZ - b.minZ);
      const ww = 6 + rnd() * 14, dd = 5 + rnd() * 10, an = rnd() * Math.PI, c = Math.cos(an), sn = Math.sin(an), hh = 3 + rnd() * rnd() * 60;
      const fp = [[-ww / 2, -dd / 2], [ww / 2, -dd / 2], [ww / 2, dd / 2], [-ww / 2, dd / 2]].map(([x, z]) => [cx + x * c - z * sn, cz + x * sn + z * c]); push(fp, hh); }
    st.synthetic = true;
  } else {
    const inp = opt('input'); if (!inp) { console.error('--input required'); process.exit(2); }
    const rl = readline.createInterface({ input: fs.createReadStream(inp), crlfDelay: Infinity });
    for await (const line of rl) { if (!line.trim()) continue; let j; try { j = JSON.parse(line); } catch { st.noFp++; continue; } push(j.fp, j.h); }
  }
  const vin = opt('vintage'); const buf = encode(recs, { generatedAt: new Date().toISOString(), synthetic: !!st.synthetic, ...(vin ? { vintage: vin, source: `PLATEAU ${vin}年度 大阪市 建築物モデル CityGML(国土交通省 Project PLATEAU) を回転矩形に簡略化した加工物` } : {}) });
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true }); fs.writeFileSync(out, buf);
  const perWard = {}; for (const r of recs) perWard[WARD_CODES[r.ward]] = (perWard[WARD_CODES[r.ward]] || 0) + 1;
  console.log(JSON.stringify({ out, bytes: buf.length, bytesPerBuilding: +(buf.length / Math.max(1, recs.length)).toFixed(2), packed: recs.length, ...st, wards: Object.keys(perWard).length, sha256: crypto.createHash('sha256').update(buf).digest('hex') }));
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
