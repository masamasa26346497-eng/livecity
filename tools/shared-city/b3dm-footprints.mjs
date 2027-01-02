#!/usr/bin/env node
// Mission260: 公式PLATEAU 2025 LOD1 3D Tiles(b3dm, Draco)から建物別の概形(approx)を抽出する read-only ツール。
//   node tools/shared-city/b3dm-footprints.mjs --tileset <tileset.json URL> --out out.jsonl [--draco /path/to/node_modules] [--max-tiles N] [--leaf-only]
// 依存 draco3d は repo 依存に追加せず --draco で外部ディレクトリを指す(npm i draco3d を scratch で実行)。
// 出力(1行=1建物): {id(gml_id), fp:[[x,z]..](下端頂点の凸包, znorth-neg-v1 ローカルm), h(頂点高さ範囲), mh(measuredHeight属性), bid(buildingID), approx:true, src:'plateau2025-lod1-b3dm'}
// 座標: CESIUM_RTC 中心(ECEF)+ (glTF y-up→z-up: (x,y,z)->(x,-z,y)) → 測地 → osaka24 原点の局所m。
import fs from 'node:fs'; import { createRequire } from 'node:module'; import path from 'node:path';
const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const O = { lat: 34.604208, lon: 135.52502, mpd: 111320 };
const A = 6378137, F = 1 / 298.257223563, E2 = F * (2 - F);
export function ecefToGeo(x, y, z) { const p = Math.hypot(x, y); let lat = Math.atan2(z, p * (1 - E2)), h = 0; for (let i = 0; i < 6; i++) { const s = Math.sin(lat), N = A / Math.sqrt(1 - E2 * s * s); h = p / Math.cos(lat) - N; lat = Math.atan2(z, p * (1 - E2 * N / (N + h))); } return { lat: lat * 180 / Math.PI, lon: Math.atan2(y, x) * 180 / Math.PI, h }; }
export const toLocal = (lat, lon) => [(lon - O.lon) * Math.cos(O.lat * Math.PI / 180) * O.mpd, -(lat - O.lat) * O.mpd];
export function parseB3dm(buf) {
  if (buf.slice(0, 4).toString() !== 'b3dm') throw new Error('not b3dm');
  const fj = buf.readUInt32LE(12), fb = buf.readUInt32LE(16), bj = buf.readUInt32LE(20), bb = buf.readUInt32LE(24);
  const ft = JSON.parse(buf.slice(28, 28 + fj).toString() || '{}'); let o = 28 + fj + fb;
  const bt = bj ? JSON.parse(buf.slice(o, o + bj).toString()) : {}; o += bj + bb;
  const g = buf.slice(o); if (g.slice(0, 4).toString() !== 'glTF') throw new Error('no glb');
  const jl = g.readUInt32LE(12), gj = JSON.parse(g.slice(20, 20 + jl).toString()); const bin = g.slice(20 + jl + 8);
  return { count: ft.BATCH_LENGTH, bt, gj, bin };
}
export async function extractTile(buf, dracoMod) {
  const { count, bt, gj, bin } = parseB3dm(buf); const out = [];
  const prim = gj.meshes[0].primitives[0], ext = prim.extensions.KHR_draco_mesh_compression, bv = gj.bufferViews[ext.bufferView];
  const rtc = gj.extensions.CESIUM_RTC.center;
  const dec = new dracoMod.Decoder(), db = new dracoMod.DecoderBuffer(); const src = bin.slice(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength); db.Init(new Int8Array(src), src.length);
  const mesh = new dracoMod.Mesh(); const st = dec.DecodeBufferToMesh(db, mesh); if (!st.ok()) throw new Error('draco ' + st.error_msg());
  const n = mesh.num_points();
  const A_ = new dracoMod.DracoFloat32Array(); dec.GetAttributeFloatForAllPoints(mesh, dec.GetAttributeByUniqueId(mesh, ext.attributes.POSITION), A_);
  const pos = new Float32Array(A_.size()); for (let i = 0; i < pos.length; i++) pos[i] = A_.GetValue(i); dracoMod.destroy(A_);
  const batAt = dec.GetAttributeByUniqueId(mesh, ext.attributes._BATCHID), bdt = batAt.data_type(); // 2=uint8,4=uint16,6=uint32,9=float32
  const B_ = bdt === 2 ? new dracoMod.DracoUInt8Array() : bdt === 4 ? new dracoMod.DracoUInt16Array() : bdt === 9 ? new dracoMod.DracoFloat32Array() : new dracoMod.DracoUInt32Array();
  (bdt === 2 ? dec.GetAttributeUInt8ForAllPoints : bdt === 4 ? dec.GetAttributeUInt16ForAllPoints : bdt === 9 ? dec.GetAttributeFloatForAllPoints : dec.GetAttributeUInt32ForAllPoints).call(dec, mesh, batAt, B_);
  const bat = new Uint32Array(B_.size()); for (let i = 0; i < bat.length; i++) bat[i] = B_.GetValue(i); dracoMod.destroy(B_);
  const per = new Map();
  for (let i = 0; i < n; i++) { const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    const g = ecefToGeo(rtc[0] + x, rtc[1] - z, rtc[2] + y); // y-up→z-up は ECEF へ直接ではなく後述の局所補正が必要(下の検証で確認)
    const b = bat[i]; let e = per.get(b); if (!e) per.set(b, e = []); e.push(g); }
  dracoMod.destroy(mesh); dracoMod.destroy(dec); dracoMod.destroy(db);
  for (const [b, pts] of per) {
    let mn = 1e18, mx = -1e18; for (const p of pts) { if (p.h < mn) mn = p.h; if (p.h > mx) mx = p.h; }
    const low = pts.filter((p) => p.h < mn + 0.3).map((p) => toLocal(p.lat, p.lon));
    out.push({ id: bt.gml_id?.[b] ?? null, bid: bt['uro:BuildingIDAttribute_uro:buildingID']?.[b] ?? null, low, h: +(mx - mn).toFixed(2), mh: bt['bldg:measuredHeight']?.[b] ?? null, baseAlt: +mn.toFixed(2) });
  }
  return out;
}

import { fileURLToPath } from 'node:url';
import { fitRect, hull } from './osaka24-fast-pack.mjs';
async function main() {
  const ts = opt('tileset'), out = opt('out'); if (!ts || !out) { console.error('usage: --tileset <url> --out <jsonl> [--draco <node_modules dir>] [--max-tiles N]'); process.exit(2); }
  const req = createRequire(path.resolve(opt('draco', 'node_modules')) + '/x.js'); const draco3d = req('draco3d'); const dm = await draco3d.createDecoderModule({});
  const maxTiles = Number(opt('max-tiles', Infinity)); const leaves = [];
  const walk = async (url, depth) => { const j = await (await fetch(url)).json(); const visit = async (t) => { const u = t.content && (t.content.uri || t.content.url);
    if (u && /\.json$/.test(u) && depth < 8) await walk(new URL(u, url).href, depth + 1); else if (u && !(t.children || []).length) leaves.push(new URL(u, url).href); for (const c of t.children || []) await visit(c); }; await visit(j.root); };
  await walk(ts, 0);
  const seen = new Set(); const ws = fs.createWriteStream(out); const st = { leafTiles: leaves.length, fetched: 0, failed: 0, buildings: 0, dupAcrossTiles: 0, noId: 0 };
  for (const u of leaves.slice(0, maxTiles)) {
    try { const r = await fetch(u); if (!r.ok) throw new Error('HTTP ' + r.status); const recs = await extractTile(Buffer.from(await r.arrayBuffer()), dm); st.fetched++;
      for (const e of recs) { if (!e.id) { st.noId++; continue; } if (seen.has(e.id)) { st.dupAcrossTiles++; continue; } seen.add(e.id); const fp = hull(e.low); if (fp.length < 3) continue;
        ws.write(JSON.stringify({ id: e.id, fp: fp.map((p) => [+p[0].toFixed(2), +p[1].toFixed(2)]), h: e.h, mh: e.mh, bid: e.bid, baseAlt: e.baseAlt, approx: true, footprintSource: 'lod1-bottom-vertices-hull', src: 'plateau2025-lod1-b3dm' }) + '\n'); st.buildings++; } }
    catch (err) { st.failed++; st.lastError = String(err.stack || err).slice(0, 300); }
  }
  ws.end(); console.log(JSON.stringify(st));
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
