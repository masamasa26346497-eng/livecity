#!/usr/bin/env node
// Issue #77: 旧経路間の座標差と高さ視差の切り分け(読み取り専用・補正なし・匿名集計のみ)。
//   node tools/supplement/trace-legacy-vs-layer-path.mjs [--wards 27103,27106] [--exclude 27120] [--per-ward 6] [--out <json>]
// 同じ「区内の既知の局所座標(x,z,h)」を、次の2経路へ通して最終ECEFを比べる(PC実データ不要の代替試験):
//   (A) 建物経路 = 37B 変換器そのもの(localToLon/Lat → タイル中心ENU → float32(glTF頂点) → 親子 3D Tiles transform → ECEF)
//   (B) 道路・河川・鉄道経路 = 本体 toCart(Cesium.Cartesian3.fromDegrees と同式、Cesium 楕円体半径)
// さらに
//   (C) 高さ視差: 屋根高 h の点が、斜め視点(ピッチ θ)で足元に対し画面内でどれだけ横にずれて見えるか(データ誤差ではなく見え方)。
//   (D) 仮説表: 旧OSMタイル側の原点/縮尺が違っていた場合に、区内の各点で生じる水平ずれ。誤差の「指紋」(定数=原点違い、距離比例=縮尺違い)。
//        PC の ward24-alignment.json の値と見比べて、どの仮説に近いかを判断するための参考であり、実機の原因を断定しない。
// 出力に座標・ID・形状・パスは含めない(区別の統計量のみ)。
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { wardRings, pointInWard } from '../lib/ward-chunks.js';
import { isMainModule } from '../lib/paths.js';

const require = createRequire(import.meta.url);
const B37 = require('../mission37b-build-3dtiles.cjs');
const D2R = Math.PI / 180;
const CLAT = 34.604208, CLON = 135.525020, MPD = 111320;       // 本体 PROJ(znorth-neg-v1)
const TILE = 500;

// --- (B) Cesium の fromDegrees 同式(WGS84 半径は Cesium の定数) ---
const RAD = [6378137, 6378137, 6356752.3142451793];
const R2 = RAD.map((r) => r * r);
export function cesiumFromDegrees(lon, lat, h) {
  const l = lon * D2R, p = lat * D2R, c = Math.cos(p);
  const n = [c * Math.cos(l), c * Math.sin(l), Math.sin(p)];
  const k = [R2[0] * n[0], R2[1] * n[1], R2[2] * n[2]];
  const g = Math.sqrt(n[0] * k[0] + n[1] * k[1] + n[2] * k[2]);
  return [k[0] / g + n[0] * h, k[1] / g + n[1] * h, k[2] / g + n[2] * h];
}
const viewerLon = (x) => CLON + x / (Math.cos(CLAT * D2R) * MPD);
const viewerLat = (z) => CLAT - z / MPD;
export const layerPathEcef = (x, z, h) => cesiumFromDegrees(viewerLon(x), viewerLat(z), h);

// --- (A) 37B 建物経路 ---
const mulMat = (A, Bm) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += A[k * 4 + r] * Bm[c * 4 + k]; o[c * 4 + r] = s; } return o; };
const apply = (M, v) => [M[0] * v[0] + M[4] * v[1] + M[8] * v[2] + M[12], M[1] * v[0] + M[5] * v[1] + M[9] * v[2] + M[13], M[2] * v[0] + M[6] * v[1] + M[10] * v[2] + M[14]];
/** タイル中心フレーム + 統合(親)フレームを使う 37B の実関数経路。親は 37B と同様 gExt 中心=ここでは近傍4タイル範囲の中心。 */
export function buildingPathEcef(x, z, h) {
  const lon = B37.localToLon(x), lat = B37.localToLat(z);
  const tx = Math.floor(x / TILE), tz = Math.floor(z / TILE);
  const tf = B37.makeFrame(B37.localToLon((tx + 0.5) * TILE), B37.localToLat((tz + 0.5) * TILE));
  const gf = B37.makeFrame(B37.localToLon((tx + 2) * TILE), B37.localToLat((tz + 2) * TILE));   // 親フレーム(統合箱の中心相当。タイルから最大1km)
  const enu = B37.toEnu(tf, lon, lat, h);
  const glb = [Math.fround(enu[0]), Math.fround(enu[2]), Math.fround(-enu[1])];                 // glTF Y-up (E,U,-N)
  const ENUv = [glb[0], -glb[2], glb[1]];                                                         // Cesium が Y-up→Z-up に戻す
  const M = mulMat(B37.frameMatrix(gf), B37.relativeMatrix(gf, tf));
  return apply(M, ENUv);
}

/** 点 p0 の局所 ENU へ ECEF 差ベクトルを射影して [E,N,U] m */
export function toLocalEnu(d, lon, lat) {
  const b = B37.makeFrame(lon, lat).b;
  const dot = (a, c) => a[0] * c[0] + a[1] * c[1] + a[2] * c[2];
  return [dot(b.e, d), dot(b.n, d), dot(b.u, d)];
}

/** (C) 画面平面内の見かけのずれ(m)。オルソ近似。θ=ピッチ(度, 90=真上)。 */
export const parallaxLateralM = (heightM, pitchDeg) => heightM * Math.cos(pitchDeg * D2R);

/** (D) 仮説ごとの水平ずれ(m)。真の局所座標 (x,z) を本体式で経緯度にし、仮説式で作った旧タイルの座標から本体式で戻した場合の差(E,N)。 */
export const HYPOTHESES = {
  'origin-lon-rounded-135.525': { clon: 135.525 },
  'origin-lat-rounded-34.6042': { clat: 34.6042 },
  'origin-lon-135.52502-vs-135.5250': { clon: 135.5250 },
  'mpd-spherical-111194.93': { mpd: 111194.93 },
  'mpd-111319.49': { mpd: 111319.49 },
  'cos-at-point-latitude': { cosAtPoint: true },
};
export function hypothesisShiftM(x, z, hyp) {
  const lon = viewerLon(x), lat = viewerLat(z);
  const clat = hyp.clat ?? CLAT, clon = hyp.clon ?? CLON, mpd = hyp.mpd ?? MPD;
  const c = Math.cos((hyp.cosAtPoint ? lat : clat) * D2R);
  const xo = (lon - clon) * c * mpd, zo = -(lat - clat) * mpd;       // 旧タイルに焼かれた座標
  return [xo - x, zo - z];                                            // 本体はこれをそのまま使うので、この差が水平ずれ(E=+x, S=+z)
}

const quant = (a) => { const s = [...a].sort((p, q) => p - q); const at = (f) => s.length ? s[Math.min(s.length - 1, Math.floor(f * s.length))] : null; return { n: s.length, p50: at(0.5), p90: at(0.9), max: s.length ? s[s.length - 1] : null }; };
const r2 = (v) => v === null ? null : Math.round(v * 100) / 100;
const q2 = (o) => ({ n: o.n, p50: r2(o.p50), p90: r2(o.p90), max: r2(o.max) });

export function samplePoints(rings, perWard) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const r of rings) for (const [x, z] of r) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  const pts = [];
  const n = Math.ceil(Math.sqrt(perWard * 6));
  for (let i = 0; i < n && pts.length < perWard * 4; i++) for (let j = 0; j < n; j++) {
    const p = [x0 + ((i + 0.5) / n) * (x1 - x0), z0 + ((j + 0.5) / n) * (z1 - z0)];
    if (pointInWard(p, rings)) pts.push(p);
  }
  if (pts.length <= perWard) return pts;
  const step = pts.length / perWard;
  return Array.from({ length: perWard }, (_, k) => pts[Math.floor(k * step)]);
}

export function traceWard(rings, perWard = 6) {
  const pts = samplePoints(rings, perWard);
  const heights = [0, 1.4, 30, 100];
  const horiz = [], vert = [], farDist = [];
  const hyp = Object.fromEntries(Object.keys(HYPOTHESES).map((k) => [k, []]));
  for (const [x, z] of pts) {
    for (const h of heights) {
      const a = buildingPathEcef(x, z, h), b = layerPathEcef(x, z, h);
      const e = toLocalEnu([a[0] - b[0], a[1] - b[1], a[2] - b[2]], viewerLon(x), viewerLat(z));
      horiz.push(Math.hypot(e[0], e[1])); vert.push(Math.abs(e[2]));
    }
    farDist.push(Math.hypot(x, z));
    for (const [k, v] of Object.entries(HYPOTHESES)) { const s = hypothesisShiftM(x, z, v); hyp[k].push(Math.hypot(s[0], s[1])); }
  }
  return {
    sampledPoints: pts.length, distFromOriginKm: { min: r2(Math.min(...farDist) / 1000), max: r2(Math.max(...farDist) / 1000) },
    buildingPathVsLayerPath: { horizontalM: q2(quant(horiz)), verticalM: q2(quant(vert)) },
    hypotheses: Object.fromEntries(Object.entries(hyp).map(([k, v]) => [k, q2(quant(v))])),
  };
}

export function parallaxTable() {
  const out = {};
  for (const pitch of [90, 60, 45, 30]) out[`pitch${pitch}`] = Object.fromEntries([['roof1.4m-vs-ground', 1.4], ['roof30m', 30], ['roof100m', 100], ['sentinel29997m', 29997]].map(([k, h]) => [k, r2(parallaxLateralM(h, pitch))]));
  return out;
}

function main() {
  const a = { wards: null, exclude: ['27120'], perWard: 6, out: null, boundary: 'data/processed/osaka-city/boundaries/administrative-boundaries.json' };
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) { const k = argv[i]; if (k === '--wards') a.wards = argv[++i].split(','); else if (k === '--exclude') a.exclude = argv[++i].split(','); else if (k === '--per-ward') a.perWard = Number(argv[++i]); else if (k === '--out') a.out = argv[++i]; else if (k === '--boundary') a.boundary = argv[++i]; }
  const boundary = JSON.parse(fs.readFileSync(a.boundary, 'utf8'));
  const codes = (a.wards || (boundary.records || []).map((r) => r.wardCode)).filter((c) => !a.exclude.includes(c));
  const wards = {};
  for (const c of codes) {
    try { const { rings, wardName } = wardRings(boundary, c); wards[c] = { wardName, ...traceWard(rings, a.perWard) }; } catch (e) { wards[c] = { error: e.code || e.message }; }
  }
  const rep = { schema: 'livecity.legacy-path-trace/1', convention: 'znorth-neg-v1', origin: { clat: CLAT, clon: CLON, mpd: MPD }, excluded: a.exclude, note: 'CI synthetic trace (no PC data). Same local (x,z,h) through the 37B building path and the viewer layer path; no correction applied.', wards, parallaxLateralM: parallaxTable() };
  const s = JSON.stringify(rep, null, 2);
  if (a.out) { fs.mkdirSync(path.dirname(path.resolve(a.out)), { recursive: true }); fs.writeFileSync(a.out, s); console.log('wrote', a.out); } else console.log(s);
}
if (isMainModule(import.meta.url)) main();
