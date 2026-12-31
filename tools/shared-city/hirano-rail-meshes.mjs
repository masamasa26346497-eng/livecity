// tools/shared-city/hirano-rail-meshes.mjs  [Issue #75 / JR平野駅(大和路線)西側〜東住吉区境の線路沿い3次メッシュ算出。公開OSMデータ(ODbL)をローカル入力として読むだけ・出力は集計]
//   node tools/shared-city/hirano-rail-meshes.mjs --osm /tmp/osm/hirano.json --out <json>
import fs from 'node:fs';
import { wardRings, pointInWard as piw } from '../lib/ward-chunks.js';
import { toWorld, meshCodeOf } from '../lib/plateau2025-jsonl-extract.js';
const pointInWard = (rings, lon, lat) => piw((({ x, z }) => [x, z])(toWorld(lon, lat)), rings);
export const mesh3 = (lat, lon) => meshCodeOf(lat, lon);
const arg = (k) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : null; };
const osm = JSON.parse(fs.readFileSync(arg('osm'), 'utf8'));
const boundary = JSON.parse(fs.readFileSync('data/processed/osaka-city/boundaries/administrative-boundaries.json', 'utf8'));
const H = wardRings(boundary, '27126'), S = wardRings(boundary, '27121'); // 平野区, 東住吉区
const stations = osm.elements.filter((e) => e.type === 'node' && e.tags && e.tags.name === '平野');
const jr = stations.find((s) => !s.tags.operator); // 地下鉄(大阪市高速電気軌道)と区別
const subway = stations.find((s) => /大阪市高速/.test(s.tags.operator || ''));
const ways = osm.elements.filter((e) => e.type === 'way' && /大和路線/.test(e.tags.name || ''));
const pts = ways.flatMap((w) => w.geometry.map((g) => [g.lat, g.lon]));
const dense = []; // 頂点間を補間して全通過メッシュを拾う
for (const w of ways) for (let i = 1; i < w.geometry.length; i++) { const a = w.geometry[i - 1], b = w.geometry[i]; const n = Math.max(1, Math.ceil(Math.hypot(b.lat - a.lat, b.lon - a.lon) / 0.0002)); for (let k = 0; k <= n; k++) dense.push([a.lat + (b.lat - a.lat) * k / n, a.lon + (b.lon - a.lon) * k / n]); }
const wardOf = (lat, lon) => (pointInWard(H.rings, lon, lat) ? 'hirano' : pointInWard(S.rings, lon, lat) ? 'higashisumiyoshi' : 'other');
const lonMin = 135.5200, lonMax = jr.lon + 0.004;
const m = new Map();
for (const [la, lo] of dense) { if (lo < lonMin || lo > lonMax) continue; const c = mesh3(la, lo); const e = m.get(c) || { n: 0, hirano: 0, higashisumiyoshi: 0, other: 0 }; e.n++; e[wardOf(la, lo)]++; m.set(c, e); }
const borderLons = []; let prev = null; for (const [la, lo] of dense.filter(([, lo]) => lo >= lonMin && lo <= lonMax).sort((a, b) => a[1] - b[1])) { const w = wardOf(la, lo); if (prev && prev !== w) borderLons.push({ lon: +lo.toFixed(5), from: prev, to: w }); prev = w; }
const out = { schema: 'livecity-hirano-rail-meshes/1', source: 'OpenStreetMap (ODbL, 公開・ローカル入力のみ。形状は保存しない)', datum: 'WGS84(OSM)=世界測地系。国土地理院/PLATEAUのJGD2011と実用上同一(数cm)',
  jrHirano: { lat: jr.lat, lon: jr.lon, mesh: mesh3(jr.lat, jr.lon), ward: wardOf(jr.lat, jr.lon) }, subwayHirano: subway ? { lat: subway.lat, lon: subway.lon, mesh: mesh3(subway.lat, subway.lon), note: '地下鉄谷町線平野駅。JR平野駅とは別' } : null,
  mapfanApprox: { lat: 34.631, lon: 135.551, mesh: mesh3(34.631, 135.551), diffToOsmM: +(Math.hypot((34.631 - jr.lat) * 111000, (135.551 - jr.lon) * 91000)).toFixed(0) },
  priorRunRange: { latRange: [34.600, 34.608], note: 'JR駅より約3km南' }, railWays: ways.length, railLonSpan: [lonMin, +lonMax.toFixed(4)],
  meshes: [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([c, v]) => ({ mesh: c, ...v })), wardBorderCrossings: borderLons };
fs.writeFileSync(arg('out'), JSON.stringify(out, null, 1)); console.log(JSON.stringify(out, null, 1));
