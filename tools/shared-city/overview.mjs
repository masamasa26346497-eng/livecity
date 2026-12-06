// 遠景の事前生成軽量地図(固定俯瞰 SVG)。道路/河川/鉄道/公園 + 各タイルのクリック領域(data-tile)。GPU・WebGL 不要。
import fs from 'node:fs'; import path from 'node:path';
const J = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
export function buildOverviewSvg({ layersDir, manifest }) {
  const b = manifest.coordinate.bboxLocal; const W = b.maxX - b.minX, H = b.maxZ - b.minZ;
  const px = (x) => +(x - b.minX).toFixed(0), pz = (z) => +(z - b.minZ).toFixed(0); // z は北が負(znorth-neg-v1) → 画面 y 下向きとそのまま一致
  const pts = (p) => p.map(([x, z]) => `${px(x)},${pz(z)}`).join(' ');
  const L = {}; for (const n of ['roads', 'waterways', 'railways', 'parks']) L[n] = J(path.join(layersDir, n + '.json')).features;
  const rd = { primary: [10, '#e0b050'], secondary: [8, '#d8c890'], tertiary: [6, '#d0d0c8'] };
  const lines = (fs_, color, w, cls) => `<g class="${cls}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round">${fs_.filter((f) => f.p && f.p.length > 1).map((f) => `<polyline points="${pts(f.p)}"/>`).join('')}</g>`;
  const roads = L.roads.filter((r) => ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified'].includes(r.highway));
  const major = roads.filter((r) => ['motorway', 'trunk', 'primary', 'secondary'].includes(r.highway));
  const minor = roads.filter((r) => !major.includes(r));
  const parks = L.parks.filter((f) => f.p && f.p.length > 2).map((f) => `<polygon points="${pts(f.p)}"/>`).join('');
  const cells = manifest.assets.filter((a) => a.kind === 'glb-detail' && a.tile).map((a) => {
    const s = manifest.coordinate.tileSizeM; const x0 = a.tile.tx * s, z0 = a.tile.tz * s;
    return `<rect data-tile="${a.src}" data-buildings="${a.buildings}" x="${px(x0)}" y="${pz(z0)}" width="${s}" height="${s}"/>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" data-schema="shared-city-overview/1" data-bbox-local="${b.minX},${b.minZ},${b.maxX},${b.maxZ}"><rect width="${W}" height="${H}" fill="#1c2430"/><g fill="#27412f">${parks}</g>${lines(minor, '#566074', 3, 'roads-minor')}${lines(major, '#c9a24a', 7, 'roads-major')}${lines(L.railways, '#b8b8c8', 4, 'rail')}${lines(L.waterways, '#3d7fc4', 12, 'water')}<g class="tiles" fill="rgba(255,255,255,0)" stroke="rgba(255,255,255,.25)" stroke-width="2" style="cursor:pointer">${cells}</g></svg>\n`;
}
