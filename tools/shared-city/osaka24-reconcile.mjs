#!/usr/bin/env node
// Mission 258: 実BIN(osaka24.bin) と 公式建物一覧(JSONL: {id, fp:[[x,z]..], h, ward?}, znorth-neg-v1 m) の双方向空間照合。読み取り専用。
//   node tools/shared-city/osaka24-reconcile.mjs --bin osaka24.bin --official-dir <dir|file.jsonl> --out report.json [--missing-out missing.jsonl] [--polys ward-classification-polygons.json]
// 分類(公式→BIN): matched(単一BINと輪郭重なり>=50%) / partial(重なり10-50%または複数BIN) / near(重ならないが重心が5m以内) / missing(BINなし)。
// BIN→公式: binOnly(公式と重ならないBIN棟)。missing は「確定欠損候補」: 公式原本が存在しBINに無い。白抜け単独では認定しない。
// 候補(権利未確認)は扱わない: このCLIは候補を読まず、出力にも含めない。missing-out は公式(PDL1.0系, 出典PLATEAU)由来のみ。
import fs from 'node:fs'; import path from 'node:path'; import readline from 'node:readline'; import { fileURLToPath } from 'node:url';
import { decode, TILE, QP, QS, QH, WARD_CODES, makeWardLocator } from './osaka24-fast-pack.mjs';

export function decodeRects(buf) {
  const { header, base, n } = decode(buf); const out = []; let o = base;
  for (const [tx, tz, cnt] of header.tiles) for (let i = 0; i < cnt; i++, o += 12) {
    out.push({ x: tx * TILE + buf.readUInt16LE(o) * QP, z: tz * TILE + buf.readUInt16LE(o + 2) * QP, w: buf.readUInt16LE(o + 4) * QS, d: buf.readUInt16LE(o + 6) * QS,
      h: buf.readUInt16LE(o + 8) * QH, ang: buf.readUInt8(o + 10) / 256 * Math.PI, ward: buf.readUInt8(o + 11) });
  }
  if (out.length !== n) throw new Error('header.count と実レコード数が不一致');
  return { header, rects: out };
}
export const rectPoly = (r) => { const c = Math.cos(r.ang), s = Math.sin(r.ang), a = r.w / 2, b = r.d / 2;
  return [[-a, -b], [a, -b], [a, b], [-a, b]].map(([x, z]) => [r.x + x * c - z * s, r.z + x * s + z * c]); };
export const area = (p) => { let s = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) s += (p[j][0] * p[i][1] - p[i][0] * p[j][1]); return Math.abs(s) / 2; };
// subject(任意多角形) を convex clip(凸多角形) で切る(Sutherland-Hodgman)。clip の向きは自動判定。
export function clipArea(subject, clip) {
  let sgn = 0; for (let i = 0; i < clip.length; i++) { const a = clip[i], b = clip[(i + 1) % clip.length], c = clip[(i + 2) % clip.length]; sgn += (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]); }
  const k = sgn >= 0 ? 1 : -1; let out = subject;
  for (let i = 0; i < clip.length && out.length; i++) {
    const a = clip[i], b = clip[(i + 1) % clip.length]; const inside = (p) => k * ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) >= 0;
    const inter = (p, q) => { const dx = q[0] - p[0], dz = q[1] - p[1], ex = b[0] - a[0], ez = b[1] - a[1], den = dx * ez - dz * ex; const t = den === 0 ? 0 : ((a[0] - p[0]) * ez - (a[1] - p[1]) * ex) / den; return [p[0] + t * dx, p[1] + t * dz]; };
    const inp = out; out = [];
    for (let j = 0; j < inp.length; j++) { const p = inp[j], q = inp[(j + 1) % inp.length];
      if (inside(q)) { if (!inside(p)) out.push(inter(p, q)); out.push(q); } else if (inside(p)) out.push(inter(p, q)); }
  }
  return out.length >= 3 ? area(out) : 0;
}
export const CELL = 50;
export function buildGrid(rects) { const g = new Map();
  rects.forEach((r, i) => { const rad = Math.hypot(r.w, r.d) / 2; for (let gx = Math.floor((r.x - rad) / CELL); gx <= Math.floor((r.x + rad) / CELL); gx++) for (let gz = Math.floor((r.z - rad) / CELL); gz <= Math.floor((r.z + rad) / CELL); gz++) { const k = gx + ',' + gz; (g.get(k) || g.set(k, []).get(k)).push(i); } });
  return g; }
export const candidates = (g, minX, maxX, minZ, maxZ) => { const s = new Set();
  for (let gx = Math.floor(minX / CELL); gx <= Math.floor(maxX / CELL); gx++) for (let gz = Math.floor(minZ / CELL); gz <= Math.floor(maxZ / CELL); gz++) for (const i of g.get(gx + ',' + gz) || []) s.add(i); return s; };

// officials: [{id, fp, h, ward(code|null)}] → 集計
export function reconcile(rects, officials, opt = {}) {
  const near = opt.nearM ?? 5, g = buildGrid(rects), polys = rects.map(rectPoly), binHit = new Uint8Array(rects.length);
  const W = {}; const wa = (c) => W[c] || (W[c] = { official: 0, matched: 0, partial: 0, near: 0, missing: 0, noWard: 0, ambiguousMicro: 0, binOnly: 0, bin: 0 });
  rects.forEach((r) => { wa(WARD_CODES[r.ward]).bin++; });
  const missing = []; const seen = new Set(); let dup = 0;
  for (const o of officials) {
    if (!o.fp || o.fp.length < 3) continue; if (o.id != null) { if (seen.has(o.id)) { dup++; continue; } seen.add(o.id); }
    const A = area(o.fp); const w = wa(o.ward || 'unknown'); w.official++; if (!o.ward) w.noWard++;
    if (!(A > 0.5)) { w.ambiguousMicro++; continue; }   // 0.5㎡未満は判定不能(欠損と数えない)
    let mnx = 1e18, mxx = -1e18, mnz = 1e18, mxz = -1e18, cx = 0, cz = 0; for (const p of o.fp) { mnx = Math.min(mnx, p[0]); mxx = Math.max(mxx, p[0]); mnz = Math.min(mnz, p[1]); mxz = Math.max(mxz, p[1]); cx += p[0]; cz += p[1]; }
    cx /= o.fp.length; cz /= o.fp.length;
    let tot = 0, hits = 0, best = 0, nearHit = false;
    for (const i of candidates(g, mnx - near, mxx + near, mnz - near, mxz + near)) {
      const a = clipArea(o.fp, polys[i]); if (a > 0.05) { tot += a; hits++; best = Math.max(best, a); binHit[i] = 1; }
      else if (Math.hypot(rects[i].x - cx, rects[i].z - cz) <= near + Math.hypot(rects[i].w, rects[i].d) / 2) nearHit = true;
    }
    const ratio = Math.min(1, tot / A);
    if (hits === 1 && ratio >= 0.5) w.matched++; else if (hits >= 1 && ratio >= 0.1) w.partial++; else if (hits >= 1 || nearHit) w.near++;
    else { w.missing++; if (opt.collectMissing) missing.push({ id: o.id, ward: o.ward || null, fp: o.fp, h: o.h, areaM2: +A.toFixed(1), reason: 'no-bin-overlap' }); }
  }
  // BIN→公式: 公式データがある区だけ binOnly を数える(公式未取得の区は判定不能)
  rects.forEach((r, i) => { if (!binHit[i]) { const w = wa(WARD_CODES[r.ward]); if (w.official > 0) w.binOnly++; } });
  const rows = Object.entries(W).map(([code, v]) => ({ ward: code, ...v, checked: v.official > 0,
    coverageRatio: v.official ? +((v.matched + v.partial) / v.official).toFixed(4) : null, status: v.official ? (v.missing ? 'missing-found' : 'no-missing-found') : 'unchecked(公式未取得)' }));
  return { rows, missing, duplicatesDropped: dup };
}
async function* readOfficial(input, locate) {
  const files = fs.statSync(input).isDirectory() ? fs.readdirSync(input).filter((f) => f.endsWith('.jsonl')).map((f) => path.join(input, f)) : [input];
  for (const f of files) { const rl = readline.createInterface({ input: fs.createReadStream(f), crlfDelay: Infinity });
    for await (const line of rl) { if (!line.trim()) continue; let j; try { j = JSON.parse(line); } catch { continue; } if (!j.fp) continue;
      let ward = j.ward ? String(j.ward) : null; if (!ward && locate) { const cx = j.fp.reduce((s, p) => s + p[0], 0) / j.fp.length, cz = j.fp.reduce((s, p) => s + p[1], 0) / j.fp.length; const k = locate(cx, cz); ward = k >= 0 ? WARD_CODES[k] : null; }
      yield { id: j.id, fp: j.fp, h: j.h, ward }; } }
}
async function main() {
  const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
  const bin = opt('bin'), off = opt('official-dir'), out = opt('out');
  if (!bin || !off || !out) { console.error('usage: --bin <osaka24.bin> --official-dir <dir|jsonl> --out <report.json> [--missing-out <jsonl>] [--polys <json>]'); process.exit(2); }
  if (!fs.existsSync(bin) || !fs.existsSync(off)) { console.error('必須入力が見つかりません: bin / official-dir(公式建物JSONL)。合成では代用しません'); process.exit(2); }
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'); const pp = opt('polys', path.join(root, 'data/processed/osaka-city/boundaries/ward-classification-polygons.json'));
  const locate = fs.existsSync(pp) ? makeWardLocator(JSON.parse(fs.readFileSync(pp, 'utf8'))) : null;
  const { header, rects } = decodeRects(fs.readFileSync(bin)); const officials = []; for await (const o of readOfficial(off, locate)) officials.push(o);
  const mo = opt('missing-out'); const r = reconcile(rects, officials, { collectMissing: !!mo });
  if (mo) fs.writeFileSync(mo, r.missing.map((m) => JSON.stringify({ ...m, source: 'PLATEAU 2025 大阪市 建築物モデル(国土交通省 Project PLATEAU)', note: '公式原本にありBINに無い。輪郭・高さは原本値のみ(推定なし)' })).join('\n'));
  const tot = r.rows.reduce((s, x) => { for (const k of ['official', 'matched', 'partial', 'near', 'missing', 'binOnly', 'bin', 'ambiguousMicro']) s[k] = (s[k] || 0) + x[k]; return s; }, {});
  fs.writeFileSync(out, JSON.stringify({ schema: 'livecity.osaka24.reconcile/1', binCount: header.count, officialRead: officials.length, duplicatesDropped: r.duplicatesDropped, totals: tot, wards: r.rows, candidatesUsed: false,
    caveat: '欠損は公式JSONLが渡された区のみ判定。未取得区は unchecked。rendered(実描画)の確認は含まない。' }, null, 1));
  console.log(JSON.stringify({ out, totals: tot, wardsChecked: r.rows.filter((x) => x.checked).length }));
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
