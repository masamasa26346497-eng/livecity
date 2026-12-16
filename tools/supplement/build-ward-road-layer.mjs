#!/usr/bin/env node
// Issue #77: 公式 PLATEAU 2025 の tran GML(道路区域 lod1MultiSurface)から、区の道路面レイヤーを生成する。
//   node tools/supplement/build-ward-road-layer.mjs --ward joto --tran <tran GML dir> --ward-dir <2025再生成の区dir(attrs/ を持つ)> [--margin 150] [--layers-out <dir。local-wards の layersRoot/<ward>/layers>] [--report-out <匿名json>]
// 出力(新規のみ・既存は上書きしない): <ward-dir>/layers/roads.json (kind:'area' の面。本体 makeAreaLayer が読む形式)
//                                       <ward-dir>/layers/layers-report.json (本体が 404 で「未配信」と見なす probe ファイル)
// 座標は convert-plateau-tran.js と同じ znorth-neg-v1(原点固定・補正なし)。区の外側は N03 区ポリゴンの bbox+margin で切る(形状は捏造しない)。
// 河川: PLATEAU 2025 大阪市の source-lock は bldg/tran のみで、水域(wtr 等)の公式ソースが無い。waterways.json は作らず status:'source-missing'。
// --report-out には件数・率のみ(ID/座標/形状/パスなし)を書く。
import fs from 'node:fs';
import path from 'node:path';
import { isMainModule } from '../lib/paths.js';
import { ringsFromPolygonXml, validateTranPolygon, roadAttributesFromBlock, latLonToZNorthNeg } from '../convert-plateau-tran.js';

const r1 = (v) => Math.round(v * 10) / 10;
export function pip(x, z, ring) { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, zi] = ring[i], [xj, zj] = ring[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; }
export function inPolygons(polys, x, z) { return polys.some((p) => pip(x, z, p.outer) && !(p.holes || []).some((h) => pip(x, z, h))); }
export function listGml(dir) { const o = []; const w = (d) => { for (const e of fs.readdirSync(d)) { const f = path.join(d, e); fs.statSync(f).isDirectory() ? w(f) : /\.gml$/i.test(e) && o.push(f); } }; if (fs.existsSync(dir)) w(dir); return o.sort(); }

/** tran GML 群 → 道路面 features(area)。区bbox+margin に1頂点でも入る面だけ残す。 */
export function buildRoadFeatures(gmls, proj, box, readFile = (f) => fs.readFileSync(f, 'utf8')) {
  const toXZ = (lat, lon) => latLonToZNorthNeg(lat, lon, proj);
  const st = { gmlFiles: gmls.length, tranRoads: 0, extracted: 0, rejected: {}, droppedOutside: 0, subsurfaceSkipped: 0, duplicateIds: 0, features: 0, holes: 0, vertices: 0 };
  const seen = new Set(), feats = [];
  const inBox = (x, z) => x >= box.minX && x <= box.maxX && z >= box.minZ && z <= box.maxZ;
  for (const f of gmls) {
    const xml = readFile(f);
    for (const rm of xml.matchAll(/<tran:Road\b[\s\S]*?<\/tran:Road>/g)) {
      st.tranRoads++;
      const attr = roadAttributesFromBlock(rm[0]);
      const lm = rm[0].match(/<tran:lod1MultiSurface>[\s\S]*?<\/tran:lod1MultiSurface>/);
      const rej = (k) => { st.rejected[k] = (st.rejected[k] || 0) + 1; };
      if (!lm) { rej('no-lod1'); continue; }
      const rings = ringsFromPolygonXml(lm[0], toXZ, { axisOrder: 'lat lon', dims: 3 });
      const v = validateTranPolygon(rings);
      if (!v.ok) { rej(v.reason); continue; }
      st.extracted++;
      if (attr.surfaceKind === 'subsurface') { st.subsurfaceSkipped++; continue; }
      const id = attr.gmlId || null;
      if (id && seen.has(id)) { st.duplicateIds++; continue; }
      if (id) seen.add(id);
      const outer = rings.exterior[0];
      if (!outer.some(([x, z]) => inBox(x, z))) { st.droppedOutside++; continue; }
      const o = { id: id ? 'tran:' + id : 'tran:' + feats.length, kind: 'area', adminClass: attr.adminClass, p: outer.map(([x, z]) => [r1(x), r1(z)]) };
      const holes = rings.interior.filter((h) => h.length >= 4).map((h) => h.map(([x, z]) => [r1(x), r1(z)]));
      if (holes.length) { o.h = holes; st.holes += holes.length; }
      st.vertices += o.p.length; feats.push(o);
    }
  }
  st.features = feats.length;
  return { features: feats, stats: st };
}

/** 建物重心(attrs の [.,.,x,z])が道路面に入る率。低いほど整合(建物は道路上に無い)。補正は一切しない。 */
export function roadBuildingAlignment(features, points, cell = 100) {
  const grid = new Map(), key = (x, z) => Math.floor(x / cell) + '_' + Math.floor(z / cell);
  for (const f of features) { let a = 1e18, b = -1e18, c = 1e18, d = -1e18; for (const [x, z] of f.p) { a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, z); d = Math.max(d, z); } f._bb = [a, b, c, d]; for (let i = Math.floor(a / cell); i <= Math.floor(b / cell); i++) for (let j = Math.floor(c / cell); j <= Math.floor(d / cell); j++) { const k = i + '_' + j; (grid.get(k) || grid.set(k, []).get(k)).push(f); } }
  let hit = 0;
  for (const [x, z] of points) { const cand = grid.get(key(x, z)) || []; if (cand.some((f) => x >= f._bb[0] && x <= f._bb[1] && z >= f._bb[2] && z <= f._bb[3] && pip(x, z, f.p) && !(f.h || []).some((h) => pip(x, z, h)))) hit++; }
  for (const f of features) delete f._bb;
  return { buildingPoints: points.length, insideRoad: hit, insideRoadPct: points.length ? Math.round((hit / points.length) * 10000) / 100 : null };
}
export function buildingPoints(wardDir) {
  const dir = path.join(wardDir, 'attrs'), pts = [];
  if (!fs.existsSync(dir)) return pts;
  for (const f of fs.readdirSync(dir)) { if (!/^t_-?\d+_-?\d+\.json$/.test(f)) continue; const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); for (const v of Object.values(j.byId || {})) if (Array.isArray(v) && Number.isFinite(v[2]) && Number.isFinite(v[3])) pts.push([v[2], v[3]]); }
  return pts;
}

if (isMainModule(import.meta.url)) {
  const a = process.argv.slice(2), opt = (k, d = null) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
  const ward = opt('ward'), tran = opt('tran'), wardDir = opt('ward-dir'), margin = Number(opt('margin', 150));
  if (!ward || !tran || !wardDir) { console.error('usage: --ward <id> --tran <dir> --ward-dir <dir> [--margin 150] [--report-out <json>]'); process.exit(2); }
  const area = JSON.parse(fs.readFileSync('config/areas/osaka-city.json', 'utf8'));
  const polys = JSON.parse(fs.readFileSync('data/processed/osaka-city/boundaries/ward-classification-polygons.json', 'utf8'));
  const w = polys.wards.find((x) => x.wardId === ward);
  if (!w) { console.error('unknown ward ' + ward); process.exit(2); }
  const b = w.bbox, box = { minX: b.minX - margin, maxX: b.maxX + margin, minZ: b.minZ - margin, maxZ: b.maxZ + margin };
  const gmls = listGml(tran);
  if (!gmls.length) { console.error('no tran GML under --tran'); process.exit(3); }
  const { features, stats } = buildRoadFeatures(gmls, area.projection, box);
  const outDir = opt('layers-out') ? path.resolve(opt('layers-out')) : path.join(wardDir, 'layers');
  if (fs.existsSync(path.join(outDir, 'roads.json'))) { console.error('refusing to overwrite existing layers/roads.json'); process.exit(4); }
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'roads.json'), JSON.stringify({ layer: 'roads', mission: 'issue77-tran', ward, coordinateConvention: 'znorth-neg-v1', coordinateSystem: 'local-meters', bboxLocal: box, count: features.length, features }));
  const align = roadBuildingAlignment(features, buildingPoints(wardDir));
  const report = { mission: 'issue77-tran-roads', ward, wardCode: w.wardCode, generatedAt: new Date().toISOString(), coordinateConvention: 'znorth-neg-v1', source: 'PLATEAU 大阪市 2025 CityGML v5 tran lod1MultiSurface(公式 source-lock)',
    layers: { roads: { status: features.length ? 'ok' : 'empty', features: features.length, ...stats }, waterways: { status: 'source-missing', reason: 'PLATEAU 2025 大阪市 source-lock は bldg/tran のみ(水域の公式ソースなし)' }, parks: { status: 'not-built' }, railways: { status: 'not-built' } }, alignment: align };
  fs.writeFileSync(path.join(outDir, 'layers-report.json'), JSON.stringify(report, null, 2));
  const ro = opt('report-out');
  if (ro) fs.writeFileSync(ro, JSON.stringify({ schema: 'livecity.road-layer-ward/1', ward, wardCode: w.wardCode, provenance: 'measured-in-ci', source: report.source, roads: report.layers.roads, waterways: report.layers.waterways, alignment: { ...align, note: '建物重心が道路面に入る率。低いほど整合(識別変換のまま・補正なし)。河川は未測定' } }, null, 1));
  console.log(JSON.stringify({ ward, features: features.length, tranRoads: stats.tranRoads, alignment: align }));
  if (!features.length) process.exit(5);
}
