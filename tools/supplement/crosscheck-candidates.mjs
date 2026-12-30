// 補完候補の canonicalId・高さ・面積/位置を、生Overture(チャンクの overture.geojson)と突合する(匿名集計のみ・ID/座標は出さない)。
// 独立性: 生Overtureは overlay と同じ上流(Overture 同一release)。ID・高さ・形状の「変換経路の健全性」は検証できるが、高さの独立した別出典ではない。
// 独立した高さ出典(PLATEAU 2025 は候補が未収録=定義上存在しない、実測の別データなし)は無し→ independentHeight:'unavailable' と明記する。
import fs from 'node:fs'; import path from 'node:path';
const CLAT = 34.604208, CLON = 135.525020, MPD = 111320;
export const toLocal = (lon, lat) => [(lon - CLON) * MPD * Math.cos(CLAT * Math.PI / 180), -(lat - CLAT) * MPD];
const ringArea = (r) => { let s = 0; for (let i = 0; i < r.length; i++) { const [a, b] = r[i], [c, d] = r[(i + 1) % r.length]; s += a * d - c * b; } return Math.abs(s) / 2; };
const ringCentroid = (r) => { let x = 0, z = 0; for (const p of r) { x += p[0]; z += p[1]; } return [x / r.length, z / r.length]; };
export function rawGeomLocal(g) {
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  const rings = polys.map((p) => p[0].map(([lo, la]) => toLocal(lo, la)));
  return rings.sort((a, b) => ringArea(b) - ringArea(a))[0] || null;
}
export function pickSamples(items, n) { const s = [...items].sort((a, b) => (a.sourceId < b.sourceId ? -1 : 1)); if (s.length <= n) return s; return Array.from({ length: n }, (_, i) => s[Math.floor((i * s.length) / n)]); }
export function crosscheckOne(b, raw) {
  const r = { idMatch: false, prefixOk: false, heightClass: 'raw-missing', areaRelErr: null, centroidOffsetM: null, found: !!raw };
  r.prefixOk = b.id === 'supp:overture-buildings:' + b.sourceId;
  if (!raw) return r;
  const rid = raw.id ?? raw.properties?.id; r.idMatch = rid === b.sourceId;
  const rh = raw.properties?.height, ro = b.h;
  const rawHas = Number.isFinite(rh), ovHas = Number.isFinite(ro);
  r.heightClass = !rawHas && !ovHas ? 'both-unknown' : rawHas && !ovHas ? 'raw-has-overlay-unknown' : !rawHas && ovHas ? 'overlay-has-raw-unknown' : Math.abs(rh - ro) < 0.01 ? 'equal' : 'differ';
  const rl = raw.geometry && rawGeomLocal(raw.geometry), fp = b.fp;
  if (rl && fp && fp.length > 2) { const ra = ringArea(rl), oa = ringArea(fp); r.areaRelErr = ra ? Math.abs(ra - oa) / ra : null; const [x1, z1] = ringCentroid(rl), [x2, z2] = ringCentroid(fp); r.centroidOffsetM = Math.hypot(x1 - x2, z1 - z2); }
  return r;
}
export function aggregate(rows, meta = {}) {
  const c = (f) => rows.filter(f).length, hc = {}; for (const r of rows) hc[r.heightClass] = (hc[r.heightClass] || 0) + 1;
  const ar = rows.map((r) => r.areaRelErr).filter((x) => x != null), co = rows.map((r) => r.centroidOffsetM).filter((x) => x != null);
  const mx = (a) => (a.length ? Math.max(...a) : null);
  return { ...meta, n: rows.length, rawFound: c((r) => r.found), idMatch: c((r) => r.idMatch), prefixOk: c((r) => r.prefixOk), heightClass: hc, areaRelErrMax: mx(ar), areaMeasured: ar.length, centroidOffsetMaxM: mx(co), centroidMeasured: co.length,
    mismatches: rows.length - c((r) => r.idMatch && r.prefixOk && r.found), independentHeight: 'unavailable', independence: 'same-upstream(Overture same release); id/height/geometry pipeline integrity only' };
}
function main() {
  const a = {}; for (let i = 2; i < process.argv.length; i += 2) a[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
  const wd = a['work-dir'], n = Number(a.n || 10); if (!wd || !a.out) throw new Error('--work-dir --out 必須');
  const ov = path.join(wd, 'overlay-merged'), man = JSON.parse(fs.readFileSync(path.join(ov, 'manifest.json'), 'utf8'));
  const all = []; for (const t of man.tiles) all.push(...JSON.parse(fs.readFileSync(path.join(ov, t.file), 'utf8')).buildings);
  const rawIdx = new Map();
  for (const d of fs.readdirSync(wd).filter((x) => x.startsWith('chunk-'))) { const f = path.join(wd, d, 'overture.geojson'); if (!fs.existsSync(f)) continue; for (const ft of JSON.parse(fs.readFileSync(f, 'utf8')).features) rawIdx.set(ft.id ?? ft.properties?.id, ft); }
  const smp = pickSamples(all, n), rows = smp.map((b) => crosscheckOne(b, rawIdx.get(b.sourceId)));
  const dsets = {}; for (const b of smp) for (const d of b.sourceDatasets || []) dsets[d] = (dsets[d] || 0) + 1;
  const out = aggregate(rows, { wardCode: a['ward-code'], overlayBuildings: all.length, rawIndexed: rawIdx.size, sampleSelection: 'sourceId昇順の等間隔(決定的)', sourceDatasets: dsets, heightUnit: 'm(overlay h / Overture properties.height とも)', overlayHeightUnknown: all.filter((b) => !Number.isFinite(b.h)).length, publishable: false, note: 'ID・座標・形状は出力しない。標本のみで全域合格ではない。' });
  fs.mkdirSync(path.dirname(a.out), { recursive: true }); fs.writeFileSync(a.out, JSON.stringify(out, null, 1)); console.log(JSON.stringify(out, null, 1));
}
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) main();
