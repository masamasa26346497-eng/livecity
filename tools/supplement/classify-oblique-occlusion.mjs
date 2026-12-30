#!/usr/bin/env node
// Issue #77: 斜視pickのID不一致を「遮蔽(手前の高い建物)」か「位置ずれ」かブラウザ非依存で切り分ける独立照合。
//   node tools/supplement/classify-oblique-occlusion.mjs --ward-dir <2025再生成dir> --layers-root <dir> --ward <id> --out <新規json> [--n 6] [--pitch 45] [--lateral 12] [--maxd 120]
// measure-road-building-projection.mjs と同じ標本選定(道路面頂点30m以内・h>=8m・等間隔)を使い、
// 各標本の屋根代表点から、カメラ方向(heading0=北向き視線→カメラは南側)へ pitch 度で戻る視線上に、
// 「視線高さ < 建物高さ」かつ視線から横方向 lateral m 以内に代表点がある別建物(=遮蔽候補)があるかを attrs のみで数える。
// 出力は集計のみ(ID/座標なし)。補正・移動なし。代表点は重心近似なので footprint 厳密判定ではない(上限/下限の目安)。
import fs from 'node:fs'; import path from 'node:path';
export function pickSample(cands, N) { const c = cands.slice().sort((p, q) => p.x - q.x || p.z - q.z); const step = Math.max(1, Math.floor(c.length / N)), s = []; for (let i = Math.floor(step / 2); i < c.length && s.length < N; i += step) s.push(c[i]); return s; }
export function occluders(s, all, { pitchDeg = 45, lateral = 12, maxD = 120, ext = 0 } = {}) {
  const t = Math.tan(pitchDeg * Math.PI / 180), out = [];
  for (const b of all) {
    if (b.id === s.id) continue;
    const dz = b.z - s.z, dx = b.x - s.x; // カメラは +z(南)側
    if (dz <= 0 || dz > maxD || Math.abs(dx) > lateral) continue;
    const rayH = s.h + Math.max(0, dz - ext) * t; // ext: 重心から手前縁までの許容(m。大きな建物の footprint 近似) // 視線の高さ(屋根点から南へ dz 進んだ位置)
    if (b.h >= rayH) out.push({ dz, dx, margin: b.h - rayH });
  }
  return out;
}
const isMain = import.meta.url === 'file://' + process.argv[1];
if (isMain) {
  const a = process.argv.slice(2), opt = (k, d = null) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
  const wd = opt('ward-dir'), lr = opt('layers-root'), ward = opt('ward'), out = opt('out'), N = +opt('n', 6);
  if (!wd || !lr || !ward || !out) { console.error('usage'); process.exit(2); }
  if (fs.existsSync(out)) { console.error('refusing to overwrite'); process.exit(2); }
  const roads = JSON.parse(fs.readFileSync(path.join(lr, ward, 'layers', 'roads.json'), 'utf8')).features.filter((f) => f.kind === 'area');
  const G = 40, grid = new Map(); for (const f of roads) for (const q of f.p) { const k = Math.floor(q[0] / G) + ',' + Math.floor(q[1] / G); (grid.get(k) || grid.set(k, []).get(k)).push(q); }
  const near = (x, z) => { let d0 = Infinity; const gx = Math.floor(x / G), gz = Math.floor(z / G); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const q of grid.get((gx + i) + ',' + (gz + j)) || []) d0 = Math.min(d0, Math.hypot(q[0] - x, q[1] - z)); return d0 <= 30; };
  const all = [], cand = [];
  for (const f of fs.readdirSync(path.join(wd, 'attrs'))) { const j = JSON.parse(fs.readFileSync(path.join(wd, 'attrs', f), 'utf8')); for (const [id, v] of Object.entries(j.byId)) { const [h, , x, z] = v; all.push({ id, h, x, z }); if (h >= 8 && h < 200 && near(x, z)) cand.push({ id, h, x, z }); } }
  const sample = pickSample(cand, N), P = +opt('pitch', 45), rows = sample.map((s) => { const o = occluders(s, all, { pitchDeg: P, lateral: +opt('lateral', 12), maxD: +opt('maxd', 120), ext: +opt('ext', 0) }); return { h: s.h, occluderCandidates: o.length, nearestOccluderDz: o.length ? +Math.min(...o.map((e) => e.dz)).toFixed(1) : null, maxMargin: o.length ? +Math.max(...o.map((e) => e.margin)).toFixed(1) : null }; });
  const R = { schema: 'livecity.oblique-occlusion/1', ward, pitchDeg: P, lateralM: +opt('lateral', 12), maxDM: +opt('maxd', 120), extM: +opt('ext', 0), buildings: all.length, candidatesNearRoad: cand.length, sampled: rows.length, rows, withOccluder: rows.filter((r) => r.occluderCandidates > 0).length, note: '代表点(重心近似)ベースの目安。ブラウザ非依存。ID・座標は出さない。' };
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true }); fs.writeFileSync(out, JSON.stringify(R, null, 1)); console.log(JSON.stringify(R));
}
