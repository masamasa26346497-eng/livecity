#!/usr/bin/env node
// Mission265: 国土地理院ベクトルタイル(experimental_bvmap building)の独立形状を、PLATEAU 2024(CityGML JSONL)+2025(LOD1 b3dm概形)と空間差分し、
// 採用候補(輪郭のみ・高さなし)を区別シャード+manifest として出力する。
// 使い方: node tools/shared-city/gsi-supplement-build.mjs --jsonl-dir temp/jl [--o25-dir temp/o25] [--cache temp/gsi-tiles] --out public/gsi-bvmap [--report docs/mission265/report.json]
// 出典: 国土地理院ベクトルタイル提供実験(国土地理院コンテンツ利用規約=PDL1.0/CC BY4.0互換)。加工: 座標変換・重複除去・差分抽出。高さ属性なし=輪郭のみ(推定しない)。
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
import { decodeMvt, rings } from './mvt-lite.mjs';
const a = process.argv.slice(2); const opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const LAT0 = 34.604208, LON0 = 135.52502, MPD = 111320, CL = Math.cos(LAT0 * Math.PI / 180), Z = 16, CELL = 100, BUF = 79;
const toXZ = (lat, lon) => [(lon - LON0) * CL * MPD, -(lat - LAT0) * MPD];
const pip = (x, y, p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };
const area = (p) => { let s = 0; for (let i = 0; i < p.length; i++) { const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length]; s += x1 * y2 - x2 * y1; } return s / 2; };
const per = (p) => { let s = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; s += Math.hypot(q[0] - p[i][0], q[1] - p[i][1]); } return s; };
const bb = (p) => { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const [x, y] of p) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } return [x0, y0, x1, y1]; };
const wardFile = JSON.parse(fs.readFileSync('data/processed/osaka-city/boundaries/ward-classification-polygons.json', 'utf8')); const wards = wardFile.wards;
const wardOf = (x, y) => { for (const w of wards) { const b = w.bbox; if (x < b.minX || x > b.maxX || y < b.minZ || y > b.maxZ) continue; for (const pg of w.polygons) if (pip(x, y, pg.outer) && !(pg.holes || []).some((h) => pip(x, y, h))) return w.wardCode; } return null; };
// PLATEAU 格子(2024 JSONL + 2025 概形。2025 は ID が 2024 と同じものは重複登録しない=同一IDは2024形状を採用、2025のみのIDだけ追加)
const grid = new Map(); const ids = new Set(); const nP = { y2024: 0, y2025only: 0, y2025total: 0 };
const addFp = (fp) => { const b = bb(fp); const o = { fp, b }; for (let cx = Math.floor(b[0] / CELL); cx <= Math.floor(b[2] / CELL); cx++) for (let cy = Math.floor(b[1] / CELL); cy <= Math.floor(b[3] / CELL); cy++) { const k = cx + ',' + cy; (grid.get(k) || grid.set(k, []).get(k)).push(o); } };
const readJsonl = (f, fn) => { for (const ln of fs.readFileSync(f, 'utf8').split('\n')) if (ln) fn(JSON.parse(ln)); };
const jd = path.resolve(opt('jsonl-dir', 'temp/jl')); for (const f of fs.readdirSync(jd).filter((f) => f.endsWith('.jsonl'))) readJsonl(path.join(jd, f), (r) => { if (!r.fp || r.fp.length < 3 || ids.has(r.id)) return; ids.add(r.id); nP.y2024++; addFp(r.fp); });
const od = opt('o25-dir'); const only25 = []; if (od && fs.existsSync(od)) for (const f of fs.readdirSync(od).filter((f) => /^\d{5}\.jsonl$/.test(f))) readJsonl(path.join(od, f), (r) => { nP.y2025total++; if (!r.fp || r.fp.length < 3 || ids.has(r.id)) return; ids.add(r.id); nP.y2025only++; addFp(r.fp); only25.push(r.id); });
const covered = (x, y) => { for (const o of grid.get(Math.floor(x / CELL) + ',' + Math.floor(y / CELL)) || []) if (x >= o.b[0] && x <= o.b[2] && y >= o.b[1] && y <= o.b[3] && pip(x, y, o.fp)) return true; return false; };
// 近接(重なりは小さいが PLATEAU 建物の真横=微小ずれ/分割)。中心から 1.5m 以内の PLATEAU 外周との距離は使わず、bbox を 1.5m 拡げた範囲の被覆率で曖昧群を出す
const tx = (lon) => Math.floor((lon + 180) / 360 * 2 ** Z), ty = (lat) => Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * 2 ** Z);
const toLL = (x, z) => [LAT0 - z / MPD, LON0 + x / (CL * MPD)];
let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9; for (const w of wards) { minX = Math.min(minX, w.bbox.minX); maxX = Math.max(maxX, w.bbox.maxX); minZ = Math.min(minZ, w.bbox.minZ); maxZ = Math.max(maxZ, w.bbox.maxZ); }
const [laN, loW] = toLL(minX, minZ), [laS, loE] = toLL(maxX, maxZ); const X0 = tx(loW), X1 = tx(loE), Y0 = ty(laN), Y1 = ty(laS); const tiles = []; for (let x = X0; x <= X1; x++) for (let y = Y0; y <= Y1; y++) tiles.push([x, y]);
const cache = path.resolve(opt('cache', 'temp/gsi-tiles')); fs.mkdirSync(cache, { recursive: true }); let fetched = 0, cached = 0, failed = 0;
async function get([x, y]) { const f = path.join(cache, `${Z}_${x}_${y}.pbf`); if (fs.existsSync(f)) { cached++; return fs.readFileSync(f); }
  for (let t = 0; t < 3; t++) { try { const r = await fetch(`https://cyberjapandata.gsi.go.jp/xyz/experimental_bvmap/${Z}/${x}/${y}.pbf`, { headers: { 'user-agent': 'livecity-research/1.0 (private preview)' }, signal: AbortSignal.timeout(30000) }); if (r.status === 404) { fs.writeFileSync(f, Buffer.alloc(0)); return Buffer.alloc(0); } if (!r.ok) throw new Error('HTTP ' + r.status); const b = Buffer.from(await r.arrayBuffer()); fs.writeFileSync(f, b); fetched++; return b; } catch { await new Promise((r) => setTimeout(r, 1500 * (t + 1))); } } failed++; return null; }
const W = () => ({ gsiPolys: 0, plateauCovered: 0, partialHold: 0, microExcluded: 0, waterExcluded: 0, slenderHold: 0, clippedHold: 0, accepted: 0, acceptedAreaM2: 0 });
const per_ = new Map(); const wa = (c) => per_.get(c) || per_.set(c, W()).get(c);
const accepted = new Map(); const held = { partial: [], slender: [], clipped: [] }; const st = { tiles: 0, ringsRaw: 0, notOwnedByTile: 0, outsideWards: 0, lines: 0, ftCodes: {} };
const seenKeys = new Set(); let idx = 0; const conc = Number(opt('conc', 4));
async function worker() { while (idx < tiles.length) { const [x, y] = tiles[idx++]; const buf = await get([x, y]); if (!buf || !buf.length) continue; let L; try { L = decodeMvt(buf); } catch { failed++; continue; } const bl = L.building; if (!bl) continue; st.tiles++;
  const n = 2 ** Z, ex = bl.extent; const pxz = (u, v) => { const lon = (x + u / ex) / n * 360 - 180; const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + v / ex) / n))) * 180 / Math.PI; return toXZ(lat, lon); };
  // 水域(同タイルの waterarea)
  const water = []; if (L.waterarea) for (const ft of L.waterarea.feats) if (ft.type === 3) for (const r of rings(ft.geom)) if (r.length >= 3 && area(r) > 0) water.push(r.map(([u, v]) => pxz(u, v)));
  const inWater = (px, py) => water.some((r) => pip(px, py, r));
  const ki = bl.keys.indexOf('ftCode');
  for (const ft of bl.feats) { if (ft.type === 2) { st.lines++; continue; } if (ft.type !== 3) continue; let ftc = '?'; for (let i = 0; i < ft.tags.length; i += 2) if (ft.tags[i] === ki) ftc = String(bl.vals[ft.tags[i + 1]]); st.ftCodes[ftc] = (st.ftCodes[ftc] || 0) + 1;
    for (const r of rings(ft.geom)) { if (r.length < 3 || area(r) <= 0) continue; st.ringsRaw++;
      const cu = r.reduce((s, q) => [s[0] + q[0] / r.length, s[1] + q[1] / r.length], [0, 0]); if (cu[0] < 0 || cu[0] >= ex || cu[1] < 0 || cu[1] >= ex) { st.notOwnedByTile++; continue; } // 重心が属するタイルだけが所有(バッファ重複の除去)
      const clipped = r.some(([u, v]) => u <= -BUF || v <= -BUF || u >= ex + BUF || v >= ex + BUF);
      const p = r.map(([u, v]) => pxz(u, v)); const c = p.reduce((s, q) => [s[0] + q[0] / p.length, s[1] + q[1] / p.length], [0, 0]); const ar = Math.abs(area(p));
      const key = Math.round(c[0] * 4) + ',' + Math.round(c[1] * 4) + ',' + Math.round(ar); if (seenKeys.has(key)) continue; seenKeys.add(key);
      const w = wardOf(c[0], c[1]); if (!w) { st.outsideWards++; continue; } const o = wa(w); o.gsiPolys++;
      const b0 = bb(p); let tot = 0, cov = 0; const step = Math.max(1.0, Math.sqrt(ar) / 6);
      for (let xx = b0[0] + step / 2; xx < b0[2]; xx += step) for (let yy = b0[1] + step / 2; yy < b0[3]; yy += step) if (pip(xx, yy, p)) { tot++; if (covered(xx, yy)) cov++; } if (!tot) { tot = 1; cov = covered(c[0], c[1]) ? 1 : 0; }
      const f = cov / tot; if (f >= 0.5) { o.plateauCovered++; continue; }
      const rec = { id: 'gsi16-' + x + '-' + y + '-' + Math.round(cu[0]) + '-' + Math.round(cu[1]), ward: w, ftCode: ftc, a: +ar.toFixed(1), c: [+c[0].toFixed(1), +c[1].toFixed(1)], f: +f.toFixed(2), fp: p.map(([px, pz]) => [+px.toFixed(2), +pz.toFixed(2)]) };
      if (f >= 0.1) { o.partialHold++; held.partial.push({ ...rec, fp: undefined }); continue; }
      if (ar < 15) { o.microExcluded++; continue; }
      if (inWater(c[0], c[1])) { o.waterExcluded++; continue; }
      if (ar / (per(p) ** 2) < 0.02) { o.slenderHold++; held.slender.push({ ...rec, fp: undefined }); continue; }
      if (clipped) { o.clippedHold++; held.clipped.push({ ...rec, fp: undefined }); continue; }
      o.accepted++; o.acceptedAreaM2 += ar; (accepted.get(w) || accepted.set(w, []).get(w)).push(rec); } } } }
await Promise.all(Array.from({ length: conc }, worker));
const out = path.resolve(opt('out', 'public/gsi-bvmap')); fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
const shards = []; let total = 0; for (const w of wards) { const list = (accepted.get(w.wardCode) || []).sort((p, q) => p.id < q.id ? -1 : 1); if (!list.length) continue; total += list.length;
  const body = JSON.stringify({ schema: 'livecity.gsi-bvmap-outline-shard/1', ward: w.wardCode, coordinateConvention: 'znorth-neg-v1', heightClass: 'none', b: list.map((r) => ({ id: r.id, a: r.a, ft: r.ftCode, fp: r.fp })) });
  const fn = w.wardCode + '.json'; fs.writeFileSync(path.join(out, fn), body); shards.push({ ward: w.wardCode, name: w.wardName, file: fn, count: list.length, bytes: Buffer.byteLength(body), sha256: crypto.createHash('sha256').update(body).digest('hex') }); }
const manifest = { schema: 'livecity.gsi-bvmap-outline-manifest/1', generatedAt: new Date().toISOString(), coordinateConvention: 'znorth-neg-v1', origin: { lat: LAT0, lon: LON0, mpd: MPD },
  source: { name: '国土地理院ベクトルタイル提供実験 experimental_bvmap (building, z16)', attribution: '出典: 国土地理院ベクトルタイル提供実験(https://maps.gsi.go.jp/development/vt_expt.html)、国土地理院コンテンツ利用規約。座標変換・重複除去・PLATEAU差分抽出を加工して作成', note: '基本測量成果ではない実験提供' },
  height: { class: 'none', note: '高さ属性なし。推定しない。輪郭(平面)のみ。3D建物としては未完成で、建物輪郭追加と3D完成は別集計。' },
  compared: { plateau2024: nP.y2024, plateau2025OnlyIdsAdded: nP.y2025only, plateau2025Total: nP.y2025total }, ownerOnly: true, publishable: false,
  counts: { buildings: total }, shards };
fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 1));
const rows = wards.map((w) => ({ wardCode: w.wardCode, wardName: w.wardName, ...(per_.get(w.wardCode) || W()) })); const tot = rows.reduce((s, r) => { for (const k of Object.keys(W())) s[k] = (s[k] || 0) + r[k]; return s; }, {}); tot.acceptedAreaM2 = Math.round(tot.acceptedAreaM2);
const rep = { schema: 'livecity.gsi-supplement-report/1', generatedAt: manifest.generatedAt, tiles: { requested: tiles.length, fetched, cached, failed, nonEmptyBuilding: st.tiles }, stats: st, plateau: nP, total: tot, wards: rows.map((r) => ({ ...r, acceptedAreaM2: Math.round(r.acceptedAreaM2) })),
  examples: { kita27127: (accepted.get('27127') || []).slice(0, 5).map((r) => ({ id: r.id, a: r.a, c: r.c })), chuo27128: (accepted.get('27128') || []).slice(0, 5).map((r) => ({ id: r.id, a: r.a, c: r.c })) },
  holdSamples: { partial: held.partial.slice(0, 5), slender: held.slender.slice(0, 5), clipped: held.clipped.slice(0, 5) },
  limits: ['PLATEAU との差分は輪郭内サンプル点の被覆率(格子近似)。2025 は LOD1 概形(下端凸包=approx)で、2024と同一IDは2024形状を使用。', 'タイルバッファ重複は重心所有で除去。バッファ端で切れた大型建物は hold(clipped)。', 'ftCode/年次差/仮設・付属建物の区別は未検査。accepted は「PLATEAU に無い GSI 建物輪郭」であり実在確認済みの欠損ではない。', '高さなし。'] };
fs.mkdirSync(path.dirname(path.resolve(opt('report', 'docs/mission265/report.json'))), { recursive: true }); fs.writeFileSync(opt('report', 'docs/mission265/report.json'), JSON.stringify(rep, null, 1)); console.log(JSON.stringify({ tiles: rep.tiles, total: tot, shards: shards.length, bytes: shards.reduce((s, x) => s + x.bytes, 0) }, null, 1));
