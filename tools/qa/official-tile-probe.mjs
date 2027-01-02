// Mission257: 公式PLATEAU LOD1 の read-only 照合。指定地点(lat,lon)を覆う子タイルを再帰取得し、HTTP/CORS/content を報告する。
// 使い方: node tools/qa/official-tile-probe.mjs --ward 27127 --lat <緯度> --lon <経度> [--radius 150]
// 建物の有無そのもの(b3dm内)は判定しない。座標は利用者が公式/公開資料で確認した値を渡す(本ツールは推測しない)。
import { readFileSync } from 'node:fs';
const a = process.argv.slice(2), o = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const ward = o('ward', '27127'), lat = +o('lat'), lon = +o('lon'), rad = +o('radius', '150');
if (!isFinite(lat) || !isFinite(lon)) { console.error('--lat/--lon 必須'); process.exit(2); }
const src = readFileSync(new URL('../../public/mission256-official-lod1.js', import.meta.url), 'utf8');
const m = src.match(new RegExp("\\['" + ward + "', '[^']+', u\\('([^']+)', '" + ward + "', '([^']+)'\\)\\]"));
if (!m) { console.error('ward 未登録'); process.exit(2); }
const root = `https://assets.cms.plateau.reearth.io/assets/${m[1]}/27100_osaka-shi_city_2025_citygml_1_op_bldg_3dtiles_${ward}_${m[2]}_lod1/tileset.json`;
const dLat = rad / 111320, dLon = rad / (111320 * Math.cos(lat * Math.PI / 180)), R = Math.PI / 180;
const hit = (r) => r && r[0] <= (lon + dLon) * R && r[2] >= (lon - dLon) * R && r[1] <= (lat + dLat) * R && r[3] >= (lat - dLat) * R;
const out = { schema: 'livecity.official.probe/1', ward, at: { lat, lon, radius: rad }, root, tilesets: 0, contents: [], errors: [] };
async function walk(url, depth) {
  const r = await fetch(url); out.tilesets++;
  if (!r.ok) { out.errors.push({ url, status: r.status }); return; }
  const cors = r.headers.get('access-control-allow-origin'); const j = await r.json();
  const visit = async (t) => {
    const reg = t.boundingVolume && t.boundingVolume.region;
    if (reg && !hit(reg)) return;
    const uri = t.content && (t.content.uri || t.content.url);
    if (uri) {
      const u = new URL(uri, url).href;
      if (/\.json$/.test(uri)) { if (depth < 8) await walk(u, depth + 1); }
      else { const h = await fetch(u, { method: 'HEAD' }); out.contents.push({ uri, status: h.status, bytes: +h.headers.get('content-length') || null, cors: h.headers.get('access-control-allow-origin'), geometricError: t.geometricError, regionDeg: reg && reg.map((v, i) => i < 4 ? +(v / R).toFixed(6) : v) }); }
    }
    for (const c of t.children || []) await visit(c);
  };
  out.corsRoot = out.corsRoot || cors; await visit(j.root);
}
try { await walk(root, 0); } catch (e) { out.errors.push({ message: String(e.message || e) }); }
out.verdict = out.contents.length ? (out.contents.every((c) => c.status === 200) ? 'covering-content-reachable(建物有無は未判定)' : 'content-http-error') : 'no-covering-tile';
console.log(JSON.stringify(out, null, 1)); process.exit(out.errors.length ? 1 : 0);
