#!/usr/bin/env node
// Mission264: 国土地理院ベクトルタイル(experimental_bvmap, z16 'building' 面)を独立系統として取得し、PLATEAU 2024 JSONL と区別に照合する私的比較ツール(読み取り専用)。
// 使い方: node tools/shared-city/gsi-vt-probe.mjs --jsonl-dir temp/jl --out report.json [--wards 27127,27128] [--cache temp/gsi-tiles] [--conc 4]
// 出典: 国土地理院ベクトルタイル提供実験(国土地理院コンテンツ利用規約。基本測量成果ではない実験提供)。高さ属性なし=輪郭のみ。候補は採用しない・出力に形状を含めない(集計のみ)。
import fs from 'node:fs'; import path from 'node:path';
import { decodeMvt, rings } from './mvt-lite.mjs';
const a = process.argv.slice(2); const opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const LAT0 = 34.604208, LON0 = 135.52502, MPD = 111320, CL = Math.cos(LAT0 * Math.PI / 180), Z = 16, CELL = 100;
const toXZ = (lat, lon) => [(lon - LON0) * CL * MPD, -(lat - LAT0) * MPD];
const pip = (x, y, p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };
const area = (p) => { let s = 0; for (let i = 0; i < p.length; i++) { const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length]; s += x1 * y2 - x2 * y1; } return s / 2; };
const bb = (p) => { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const [x, y] of p) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } return [x0, y0, x1, y1]; };
const wardFile = JSON.parse(fs.readFileSync('data/processed/osaka-city/boundaries/ward-classification-polygons.json', 'utf8'));
const wantW = opt('wards') ? new Set(opt('wards').split(',')) : null;
const wards = wardFile.wards.filter((w) => !wantW || wantW.has(w.wardCode));
const wardOf = (x, y) => { for (const w of wards) { const b = w.bbox; if (x < b.minX || x > b.maxX || y < b.minZ || y > b.maxZ) continue; for (const pg of w.polygons) { if (pip(x, y, pg.outer) && !(pg.holes || []).some((h) => pip(x, y, h))) return w.wardCode; } } return null; };
// PLATEAU 格子
const grid = new Map(); let nP = 0; const dir = path.resolve(opt('jsonl-dir', 'temp/jl'));
for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl'))) for (const ln of fs.readFileSync(path.join(dir, f), 'utf8').split('\n')) { if (!ln) continue; const r = JSON.parse(ln); if (!r.fp || r.fp.length < 3) continue; const o = { fp: r.fp, b: bb(r.fp) }; nP++; for (let cx = Math.floor(o.b[0] / CELL); cx <= Math.floor(o.b[2] / CELL); cx++) for (let cy = Math.floor(o.b[1] / CELL); cy <= Math.floor(o.b[3] / CELL); cy++) { const k = cx + ',' + cy; (grid.get(k) || grid.set(k, []).get(k)).push(o); } }
const covered = (x, y) => { for (const o of grid.get(Math.floor(x / CELL) + ',' + Math.floor(y / CELL)) || []) if (x >= o.b[0] && x <= o.b[2] && y >= o.b[1] && y <= o.b[3] && pip(x, y, o.fp)) return true; return false; };
// 必要タイル: 対象区 bbox → z16 タイル
const tx = (lon) => Math.floor((lon + 180) / 360 * 2 ** Z), ty = (lat) => Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * 2 ** Z);
const toLL = (x, z) => [LAT0 - z / MPD, LON0 + x / (CL * MPD)];
let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9; for (const w of wards) { minX = Math.min(minX, w.bbox.minX); maxX = Math.max(maxX, w.bbox.maxX); minZ = Math.min(minZ, w.bbox.minZ); maxZ = Math.max(maxZ, w.bbox.maxZ); }
const [laN, loW] = toLL(minX, minZ), [laS, loE] = toLL(maxX, maxZ);
const X0 = tx(loW), X1 = tx(loE), Y0 = ty(laN), Y1 = ty(laS); const tiles = []; for (let x = X0; x <= X1; x++) for (let y = Y0; y <= Y1; y++) tiles.push([x, y]);
const cache = path.resolve(opt('cache', 'temp/gsi-tiles')); fs.mkdirSync(cache, { recursive: true });
let fetched = 0, cached = 0, http404 = 0, failed = 0; const bytes = { n: 0 };
async function get([x, y]) { const f = path.join(cache, `${Z}_${x}_${y}.pbf`); if (fs.existsSync(f)) { cached++; return fs.readFileSync(f); }
  for (let t = 0; t < 3; t++) { try { const r = await fetch(`https://cyberjapandata.gsi.go.jp/xyz/experimental_bvmap/${Z}/${x}/${y}.pbf`, { headers: { 'user-agent': 'livecity-research/1.0 (private comparison)' }, signal: AbortSignal.timeout(30000) }); if (r.status === 404) { http404++; fs.writeFileSync(f, Buffer.alloc(0)); return Buffer.alloc(0); } if (!r.ok) throw new Error('HTTP ' + r.status); const b = Buffer.from(await r.arrayBuffer()); bytes.n += b.length; fs.writeFileSync(f, b); fetched++; return b; } catch { await new Promise((r) => setTimeout(r, 1500 * (t + 1))); } } failed++; return null; }
const per = new Map(); const seen = new Set(); const st = { polys: 0, dupEdge: 0, lines: 0, outsideWards: 0, tilesNonEmpty: 0 };
const W = (c) => per.get(c) || per.set(c, { gsiBuildings: 0, coveredByPlateau2024: 0, partial: 0, uncovered: 0, uncoveredMicro: 0, uncoveredCandidate: 0 }).get(c);
const conc = Number(opt('conc', 4)); let idx = 0;
async function worker() { while (idx < tiles.length) { const [x, y] = tiles[idx++]; const b = await get([x, y]); if (!b || !b.length) continue; let L; try { L = decodeMvt(b); } catch { failed++; continue; } const bl = L.building; if (!bl) continue; st.tilesNonEmpty++;
  const n = 2 ** Z, ex = bl.extent; const px = (tx_, ty_) => { const lon = (x + tx_ / ex) / n * 360 - 180; const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + ty_ / ex) / n))) * 180 / Math.PI; return toXZ(lat, lon); };
  for (const ft of bl.feats) { if (ft.type === 2) { st.lines++; continue; } if (ft.type !== 3) continue; const rs = rings(ft.geom); for (const r of rs) { if (r.length < 3 || area(r) <= 0) continue; // 外周のみ(穴は符号が逆)
    const p = r.map(([u, v]) => px(u, v)); const c = p.reduce((s, q) => [s[0] + q[0] / p.length, s[1] + q[1] / p.length], [0, 0]); const ar = Math.abs(area(p)); const key = Math.round(c[0] * 2) + ',' + Math.round(c[1] * 2) + ',' + Math.round(ar / 2); if (seen.has(key)) { st.dupEdge++; continue; } seen.add(key); st.polys++;
    const w = wardOf(c[0], c[1]); if (!w) { st.outsideWards++; continue; } const o = W(w); o.gsiBuildings++; const b0 = bb(p); let tot = 0, cov = 0; const step = Math.max(1.5, Math.sqrt(ar) / 5);
    for (let xx = b0[0] + step / 2; xx < b0[2]; xx += step) for (let yy = b0[1] + step / 2; yy < b0[3]; yy += step) if (pip(xx, yy, p)) { tot++; if (covered(xx, yy)) cov++; } if (!tot) { tot = 1; cov = covered(c[0], c[1]) ? 1 : 0; }
    const f = cov / tot; if (f >= 0.5) o.coveredByPlateau2024++; else if (f >= 0.1) o.partial++; else { o.uncovered++; if (ar < 15) o.uncoveredMicro++; else o.uncoveredCandidate++; } } } } }
await Promise.all(Array.from({ length: conc }, worker));
const rows = wards.map((w) => ({ wardCode: w.wardCode, wardName: w.wardName, ...(per.get(w.wardCode) || { gsiBuildings: 0 }) })); const tot = rows.reduce((s, r) => { for (const k of ['gsiBuildings', 'coveredByPlateau2024', 'partial', 'uncovered', 'uncoveredMicro', 'uncoveredCandidate']) s[k] = (s[k] || 0) + (r[k] || 0); return s; }, {});
const rep = { schema: 'livecity.gsi-vt-probe/1', generatedAt: new Date().toISOString(), source: { name: '国土地理院ベクトルタイル提供実験 experimental_bvmap', layer: 'building', zoom: Z, terms: '国土地理院コンテンツ利用規約(実験提供・基本測量成果ではない)', heightAttr: false }, tiles: { range: [X0, X1, Y0, Y1], requested: tiles.length, fetched, cached, http404, failed, nonEmpty: st.tilesNonEmpty, bytesFetched: bytes.n }, plateau2024Footprints: nP, stats: st, total: tot, wards: rows,
  notes: ['面(type3)のみ。type2 の建物線は件数のみ(st.lines)。タイル境界の重複は重心+面積で除去(近似)。', 'uncoveredCandidate=PLATEAU2024に重ならない・15㎡以上。実在確認・年次差・PLATEAU2025差分前であり欠損確定ではない。', '高さ属性なし。推定しない。形状は出力に含めない。採用0。'] };
fs.writeFileSync(opt('out', 'gsi-vt-report.json'), JSON.stringify(rep, null, 1)); console.log(JSON.stringify({ tiles: rep.tiles, stats: st, total: tot }, null, 1));
