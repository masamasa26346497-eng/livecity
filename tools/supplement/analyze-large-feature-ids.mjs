#!/usr/bin/env node
// Issue #77: 区内の巨大フットプリント建物について、tiles/ と lod/ の GLB 内 feature ID 割当を匿名集計で照合する。
//   node tools/supplement/analyze-large-feature-ids.mjs --jsonl <区jsonl> --ward-dir <2025再生成dir> --out <新規json> [--diam-m 200]
// 見るもの: 各GLBのEXT_mesh_features(_FEATURE_ID_0)が propertyTable の件数内か/整数か、巨大建物の canonicalId に割り当てられた頂点の
//   水平外接径(GLB局所)と元輪郭の最大径の比、巨大(>閾値)な feature が巨大建物リスト以外に無いか。ID・座標・形状は出さない。補正なし。
import fs from 'node:fs'; import path from 'node:path';
import { isMainModule } from '../lib/paths.js';
import { maxDiam } from './analyze-large-footprint-tiles.mjs';

export function parseGlb(buf) {
  if (buf.readUInt32LE(0) !== 0x46546C67) throw new Error('not GLB');
  const jl = buf.readUInt32LE(12); const json = JSON.parse(buf.slice(20, 20 + jl).toString('utf8'));
  const bo = 20 + jl + 8; const bin = buf.slice(bo, bo + buf.readUInt32LE(20 + jl)); const v = json.bufferViews;
  const prim = json.meshes[0].primitives[0]; const pt = json.extensions.EXT_structural_metadata.propertyTables[0];
  const p = pt.properties.canonicalId, so = v[p.stringOffsets], sv = v[p.values];
  const ids = []; for (let i = 0; i < pt.count; i++) { const a = bin.readUInt32LE(so.byteOffset + i * 4), b = bin.readUInt32LE(so.byteOffset + (i + 1) * 4); ids.push(bin.slice(sv.byteOffset + a, sv.byteOffset + b).toString('utf8')); }
  const pa = json.accessors[prim.attributes.POSITION], fa = json.accessors[prim.attributes._FEATURE_ID_0];
  return { ids, count: pa.count, pos: v[pa.bufferView].byteOffset, fid: v[fa.bufferView].byteOffset, fidCount: fa.count, declared: prim.extensions.EXT_mesh_features.featureIds[0].featureCount, bin };
}
/** 1GLB の feature ごとの水平外接径(GLB局所の x,z)と頂点数。 */
export function featureExtents(g) {
  const ex = new Map(); let nonInt = 0, oob = 0;
  for (let i = 0; i < g.count; i++) {
    const f = g.bin.readFloatLE(g.fid + i * 4); if (!Number.isInteger(f)) nonInt++; if (f < 0 || f >= g.ids.length) { oob++; continue; }
    const x = g.bin.readFloatLE(g.pos + i * 12), z = g.bin.readFloatLE(g.pos + i * 12 + 8);
    let e = ex.get(f); if (!e) ex.set(f, e = { n: 0, x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity }); e.n++; e.x0 = Math.min(e.x0, x); e.x1 = Math.max(e.x1, x); e.z0 = Math.min(e.z0, z); e.z1 = Math.max(e.z1, z);
  }
  return { ex, nonInt, oob };
}
export const diag = (e) => Math.hypot(e.x1 - e.x0, e.z1 - e.z0);
export function analyze(rows, glbs, diamM) {
  const big = new Map(rows.filter((r) => maxDiam(r.fp) > diamM).map((r) => [r.id, maxDiam(r.fp)]));
  const out = { thresholdDiamM: diamM, largeInJsonl: big.size, glbs: glbs.length, glbMismatchDeclared: 0, glbNonIntegerFid: 0, glbOutOfRangeFid: 0, largeInTileset: 0, perLarge: [], giantFeaturesNotInLargeList: 0, giantFeaturesTotal: 0 };
  const seenLarge = new Set();
  for (const { kind, g } of glbs) {
    if (g.declared !== g.ids.length || g.fidCount !== g.count) out.glbMismatchDeclared++;
    const { ex, nonInt, oob } = featureExtents(g); if (nonInt) out.glbNonIntegerFid++; if (oob) out.glbOutOfRangeFid++;
    for (const [f, e] of ex) { const id = g.ids[f], d = diag(e); if (d > diamM) { out.giantFeaturesTotal++; if (!big.has(id)) out.giantFeaturesNotInLargeList++; }
      if (big.has(id)) { seenLarge.add(id); out.perLarge.push({ ord: [...big.keys()].indexOf(id), kind, glbDiagM: +d.toFixed(1), fpMaxDiamM: +big.get(id).toFixed(1), ratio: +(d / big.get(id)).toFixed(3), verts: e.n }); } }
  }
  out.largeInTileset = seenLarge.size; out.perLarge.sort((a, b) => a.ord - b.ord || a.kind.localeCompare(b.kind)); return out;
}
if (isMainModule(import.meta.url)) {
  const a = process.argv.slice(2), opt = (k, d = null) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
  const out = opt('out'); if (!opt('jsonl') || !opt('ward-dir') || !out) { console.error('usage: --jsonl --ward-dir --out'); process.exit(2); } if (fs.existsSync(out)) { console.error('refusing to overwrite'); process.exit(2); }
  const rows = fs.readFileSync(opt('jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.fp && r.fp.length >= 3);
  const wd = opt('ward-dir'), glbs = [];
  for (const kind of ['tiles', 'lod']) for (const f of fs.readdirSync(path.join(wd, kind))) if (f.endsWith('.glb')) glbs.push({ kind, g: parseGlb(fs.readFileSync(path.join(wd, kind, f))) });
  const R = { schema: 'livecity.large-feature-ids/1', provenance: 'measured-in-ci', summary: analyze(rows, glbs, +opt('diam-m', 200)), noIdsOrCoordinates: true, publishable: false };
  fs.writeFileSync(out, JSON.stringify(R, null, 1)); console.log(JSON.stringify(R.summary));
}
