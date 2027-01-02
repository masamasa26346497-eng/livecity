#!/usr/bin/env node
// Mission261: PLATEAU(2024 CityGML JSONL)に無い建物輪郭を、独立ソース OSM(ODbL) の建物ポリゴンとの重なりで抽出する私的比較ツール(読み取り専用)。
// 使い方: node tools/shared-city/osm-gap-probe.mjs --jsonl-dir temp/jl --bbox 34.655,135.47,34.745,135.545 --out report.json [--cand-out cand.jsonl] [--osm-json cached.json]
// OSMデータ: © OpenStreetMap contributors, ODbL。候補は publishable:false・採用保留。高さはOSMタグに明示があるものだけ(推定しない)。
import fs from 'node:fs'; import path from 'node:path';
const a = process.argv.slice(2); const opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const [s0, w0, n0, e0] = opt('bbox', '34.655,135.47,34.745,135.545').split(',').map(Number);
const LAT0 = 34.604208, LON0 = 135.52502, MPD = 111320, CL = Math.cos(LAT0 * Math.PI / 180);
const toXZ = (lat, lon) => [(lon - LON0) * CL * MPD, -(lat - LAT0) * MPD];
const CELL = 100;
const area = (p) => { let s = 0; for (let i = 0; i < p.length; i++) { const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length]; s += x1 * y2 - x2 * y1; } return Math.abs(s) / 2; };
const pip = (x, y, p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { if ((p[i][1] > y) !== (p[j][1] > y) && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; } return c; };
const bb = (p) => { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const [x, y] of p) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } return [x0, y0, x1, y1]; };
// 1) PLATEAU 2024 輪郭の格子索引
const grid = new Map(); let nP = 0; const dir = path.resolve(opt('jsonl-dir', 'temp/jl'));
for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl'))) for (const ln of fs.readFileSync(path.join(dir, f), 'utf8').split('\n')) {
  if (!ln) continue; const r = JSON.parse(ln); if (!r.fp || r.fp.length < 3) continue; const b = bb(r.fp); const o = { fp: r.fp, b }; nP++;
  for (let cx = Math.floor(b[0] / CELL); cx <= Math.floor(b[2] / CELL); cx++) for (let cy = Math.floor(b[1] / CELL); cy <= Math.floor(b[3] / CELL); cy++) { const k = cx + ',' + cy; (grid.get(k) || grid.set(k, []).get(k)).push(o); }
}
const covered = (x, y) => { for (const o of grid.get(Math.floor(x / CELL) + ',' + Math.floor(y / CELL)) || []) if (x >= o.b[0] && x <= o.b[2] && y >= o.b[1] && y <= o.b[3] && pip(x, y, o.fp)) return true; return false; };
// 2) OSM 建物(way)
async function loadOsm() {
  const cache = opt('osm-json'); if (cache && fs.existsSync(cache)) return JSON.parse(fs.readFileSync(cache, 'utf8'));
  const ways = new Map(); const T = Number(opt("tile", 0.006)); let err = 0, q = 0; const tdir = path.resolve(opt('tile-cache', 'temp/osm-tiles')); fs.mkdirSync(tdir, { recursive: true });
  for (let la = s0; la < n0; la += T) for (let lo = w0; lo < e0; lo += T) {
    const qq = `[out:json][timeout:90];way["building"](${la},${lo},${Math.min(la + T, n0)},${Math.min(lo + T, e0)});out tags geom;`;
    const tf = path.join(tdir, `${la.toFixed(4)}_${lo.toFixed(4)}.json`); if (fs.existsSync(tf)) { for (const e of JSON.parse(fs.readFileSync(tf, 'utf8'))) ways.set(e.id, e); q++; continue; }
    let ok = false; const got = []; for (let t = 0; t < 2 && !ok; t++) {
      try { const r = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'livecity-research/1.0 (private comparison)' }, body: 'data=' + encodeURIComponent(qq), signal: AbortSignal.timeout(60000) });
        if (!r.ok) throw new Error('HTTP ' + r.status); const j = await r.json(); for (const e of j.elements) if (e.type === 'way' && e.geometry) { const o = { id: e.id, tags: e.tags || {}, g: e.geometry.map((p) => [p.lat, p.lon]) }; ways.set(e.id, o); got.push(o); } ok = true; fs.writeFileSync(tf, JSON.stringify(got)); }
      catch (x) { await new Promise((r) => setTimeout(r, 5000 * (t + 1))); }
    }
    if (!ok) err++; q++; await new Promise((r) => setTimeout(r, 2500));
  }
  const out = { queries: q, failedQueries: err, ways: [...ways.values()] }; if (cache) fs.writeFileSync(cache, JSON.stringify(out)); return out;
}
const osm = await loadOsm();
const NONBLDG = new Set(['roof', 'shed', 'garage', 'garages', 'carport', 'service', 'hut', 'cabin', 'container', 'greenhouse', 'construction', 'ruins', 'collapsed', 'bridge', 'tent', 'kiosk', 'toilets', 'allotment_house', 'ramp', 'silo', 'tank', 'transformer_tower', 'tower']);
const cls = { covered: 0, partial: 0, uncovered: 0 }; const unc = { micro: 0, structure: 0, candidate: 0 }; const cands = []; let n = 0, skippedOut = 0, tagH = 0;
for (const w of osm.ways) {
  if (w.g.length < 4) continue; const p = w.g.map(([la, lo]) => toXZ(la, lo)); const ar = area(p); if (!(ar > 0)) continue;
  const cen = w.g.reduce((s, q) => [s[0] + q[0] / w.g.length, s[1] + q[1] / w.g.length], [0, 0]); if (cen[0] < s0 || cen[0] > n0 || cen[1] < w0 || cen[1] > e0) { skippedOut++; continue; }
  n++; const b = bb(p); let tot = 0, inP = 0, cov = 0; const st = Math.max(1.5, Math.sqrt(ar) / 5);
  for (let x = b[0] + st / 2; x < b[2]; x += st) for (let y = b[1] + st / 2; y < b[3]; y += st) if (pip(x, y, p)) { tot++; if (covered(x, y)) cov++; }
  if (!tot) { const c = p.reduce((s, q) => [s[0] + q[0] / p.length, s[1] + q[1] / p.length], [0, 0]); tot = 1; cov = covered(c[0], c[1]) ? 1 : 0; }
  const f = cov / tot; if (f >= 0.5) { cls.covered++; continue; } if (f >= 0.1) { cls.partial++; continue; }
  cls.uncovered++; const bt = w.tags.building;
  if (ar < 15) { unc.micro++; continue; } if (NONBLDG.has(bt)) { unc.structure++; continue; }
  unc.candidate++; const hv = parseFloat(w.tags.height); const lv = parseFloat(w.tags['building:levels']); if (hv > 0 || lv > 0) tagH++;
  cands.push({ osmWay: w.id, building: bt, areaM2: Math.round(ar), height: hv > 0 ? hv : null, heightSource: hv > 0 ? 'osm:height' : null, levels: lv > 0 ? lv : null, name: w.tags.name || null, fp: p.map(([x, y]) => [+x.toFixed(2), +y.toFixed(2)]), coverageFrac: +f.toFixed(2) });
}
const rep = { schema: 'livecity.osm-gap/1', generatedAt: new Date().toISOString(), bbox: [s0, w0, n0, e0], plateau2024Footprints: nP, osm: { ways: osm.ways.length, evaluated: n, skippedOutsideBbox: skippedOut, overpassQueries: osm.queries, failedQueries: osm.failedQueries }, overlapVsPlateau2024: cls, uncovered: unc, candidatesWithOsmHeightTag: tagH,
  notes: ['OSM way のみ(multipolygon relation は未評価)。', 'candidate=PLATEAU2024に重ならない・面積15㎡以上・非付属構造。実在確認・PLATEAU2025差分との照合前であり、欠損確定ではない。', '高さはOSMタグ明示のみ。無い候補は輪郭のみで推定高さは付けない。', 'OSM © OpenStreetMap contributors, ODbL。採用・公開は帰属表示とShare-Alike(派生DB)条件の確認まで保留。'] };
fs.writeFileSync(opt('out', 'osm-gap-report.json'), JSON.stringify(rep, null, 1));
if (opt('cand-out')) fs.writeFileSync(opt('cand-out'), cands.map((c) => JSON.stringify({ ...c, source: 'OpenStreetMap contributors (ODbL)', publishable: false, adopted: false })).join('\n') + '\n');
console.log(JSON.stringify(rep, null, 1));
