// tools/shared-city/hirano-position-check.mjs  [Issue #75 / 平野駅西側〜東住吉区境: 復元済み補完overlayの位置・区境の匿名集計]
//   node tools/shared-city/hirano-position-check.mjs --osm <osm.json> --hirano <overlay-merged> --higashi <overlay-merged> --out <新規json>
// (1) JR大和路線(OSM公開データ)の線路中心線を znorth-neg-v1 へ変換し、補完候補の外周が線路上/3m/10m以内に入る数 (座標変換の整合と、線路上へ誤って載る候補の検出)
// (2) 平野区/東住吉区の候補の canonicalId 重複 と 重心1m以内の近接組 (区切替時の二重表示)  ※欠測(境界での取りこぼし)は候補の生データを保存しないため未測定
// 出力は件数のみ。ID・座標・形状は出さない。道路/既存PLATEAU 3D Tiles はこの2区ぶんがrepo/CIに無く、ここでは測れない。
import fs from 'node:fs'; import path from 'node:path';
import { toWorld } from '../lib/plateau2025-jsonl-extract.js';
const a = process.argv.slice(2), opt = (k) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : undefined; };
const out = opt('out'); if (!out || fs.existsSync(out)) { console.error('--out は新規ファイルのみ'); process.exit(2); }
const osm = JSON.parse(fs.readFileSync(opt('osm'), 'utf8'));
const lines = osm.elements.filter((e) => e.type === 'way' && /大和路線/.test(e.tags.name || '') ).map((w) => w.geometry.map((g) => { const p = toWorld(g.lon, g.lat); return [p.x, p.z]; }));
const load = (d) => { const bs = []; for (const f of fs.readdirSync(d)) if (/^tile_.*\.json$/.test(f)) { const t = JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')); for (const b of t.buildings) bs.push(b); } return bs; };
const ring = (b) => (Array.isArray(b.polys) ? b.polys[0][0] : b.fp);
const cen = (r) => [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length];
const segD = (px, pz, [x1, z1], [x2, z2]) => { const dx = x2 - x1, dz = z2 - z1, l = dx * dx + dz * dz; let t = l ? ((px - x1) * dx + (pz - z1) * dz) / l : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(px - (x1 + t * dx), pz - (z1 + t * dz)); };
const inPoly = (pt, r) => { let ins = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const A = r[i], B = r[j]; if ((A[1] > pt[1]) !== (B[1] > pt[1]) && pt[0] < ((B[0] - A[0]) * (pt[1] - A[1])) / (B[1] - A[1]) + A[0]) ins = !ins; } return ins; };
const dLine = (pt) => { let d = Infinity; for (const l of lines) for (let i = 0; i + 1 < l.length; i++) d = Math.min(d, segD(pt[0], pt[1], l[i], l[i + 1])); return d; };
// 外周と線路の最短距離(頂点→線路, 線路頂点→外周内判定 を併用)
const ringToLine = (r) => { let d = Math.min(...r.map(dLine)); for (const l of lines) for (let i = 0; i + 1 < l.length; i++) { const n = Math.max(1, Math.ceil(Math.hypot(l[i + 1][0] - l[i][0], l[i + 1][1] - l[i][1]) / 1)); for (let k = 0; k <= n; k++) { const p = [l[i][0] + (l[i + 1][0] - l[i][0]) * k / n, l[i][1] + (l[i + 1][1] - l[i][1]) * k / n]; if (inPoly(p, r)) return 0; } } return d; };
const stat = (bs) => { const ds = bs.map((b) => ringToLine(ring(b))); return { buildings: bs.length, onTrack: ds.filter((d) => d === 0).length, within3m: ds.filter((d) => d <= 3).length, within10m: ds.filter((d) => d <= 10).length, within50m: ds.filter((d) => d <= 50).length, minDistM: ds.length ? +Math.min(...ds).toFixed(1) : null }; };
const H = load(opt('hirano')), S = load(opt('higashi'));
const idsH = new Set(H.map((b) => b.id)), idOverlap = S.filter((b) => idsH.has(b.id)).length;
const cH = H.map((b) => cen(ring(b))), cS = S.map((b) => cen(ring(b))); let near1 = 0; for (const p of cS) if (cH.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) <= 1)) near1++;
const R = { schema: 'livecity-hirano-position-check/1', railLines: lines.length, railSource: 'OSM(公開, ODbL)。座標は znorth-neg-v1(補正なし)へ変換', hirano: stat(H), higashisumiyoshi: stat(S), border: { idOverlap, centroidWithin1m: near1 },
  notMeasured: ['既存PLATEAU 3D Tiles(平野区・東住吉区)はrepo/CIに無く、既存+補完+道路の同時描画は未測定', '道路層(平野区・東住吉区)未生成のため道路との整合は未測定', '区境での欠測(取りこぼし)は未測定'] };
fs.writeFileSync(out, JSON.stringify(R, null, 1) + '\n'); console.log(JSON.stringify(R, null, 1));
