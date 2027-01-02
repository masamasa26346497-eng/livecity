#!/usr/bin/env node
// Mission260: osaka24.bin の軽量fingerprint manifest(形状データ非含有・ハッシュと集計のみ)と、2つのmanifestの比較。
//   作成: node tools/shared-city/osaka24-fingerprint.mjs --bin <osaka24.bin> --out fp.json
//   比較: node tools/shared-city/osaka24-fingerprint.mjs --compare a.json b.json [--out diff.json]
// body順(タイル内順)が違っても一致するよう、レコードを絶対整数座標へ正規化→ソートしてtile/ward単位でhash。
//  exact: 量子化値そのまま / coarse: 位置1m・寸法1m・高さ1m・角度 pi/16 に丸めた値(量子化差・再生成差を吸収)
import fs from 'node:fs'; import crypto from 'node:crypto'; import { fileURLToPath } from 'node:url'; import path from 'node:path';
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
export function fingerprint(buf) {
  const hl = buf.readUInt32LE(0), hdr = JSON.parse(buf.slice(4, 4 + hl).toString('utf8')), base = 4 + hl, n = hdr.count, T = hdr.tileSize, q = hdr.quant;
  const bodyLen = n * 12; if (buf.length - base !== bodyLen) throw new Error(`body長不一致 ${buf.length - base} != ${bodyLen}`);
  const { generatedAt, ...stable } = hdr; // 生成時刻のみ揮発
  const tiles = new Map(), wards = new Map(); let o = base;
  for (const [tx, tz, cnt] of hdr.tiles) {
    const ex = [], co = [], st = { n: cnt, sx: 0, sz: 0, sh: 0, sa: 0 };
    for (let i = 0; i < cnt; i++, o += 12) {
      const x = Math.round(tx * T / q.pos) + buf.readUInt16LE(o), z = Math.round(tz * T / q.pos) + buf.readUInt16LE(o + 2);
      const w = buf.readUInt16LE(o + 4), d = buf.readUInt16LE(o + 6), h = buf.readUInt16LE(o + 8), a = buf[o + 10], wd = buf[o + 11];
      const e = [x, z, w, d, h, a, wd].join(','); ex.push(e);
      const c = [Math.round(x * q.pos), Math.round(z * q.pos), Math.round(w * q.size), Math.round(d * q.size), Math.round(h * q.height), Math.round(a / 16) % 16, wd].join(','); co.push(c);
      st.sx += x * q.pos; st.sz += z * q.pos; st.sh += h * q.height; st.sa += w * q.size * d * q.size;
      let W = wards.get(wd); if (!W) wards.set(wd, W = { ex: [], co: [], n: 0 }); W.ex.push(e); W.co.push(c); W.n++;
    }
    ex.sort(); co.sort();
    tiles.set(tx + ',' + tz, { n: cnt, exact: sha(ex.join('\n')).slice(0, 16), coarse: sha(co.join('\n')).slice(0, 16), sumX: +st.sx.toFixed(1), sumZ: +st.sz.toFixed(1), sumH: +st.sh.toFixed(1), sumArea: +st.sa.toFixed(1) });
  }
  const W = {}; for (const [k, v] of [...wards].sort((a, b) => a[0] - b[0])) { v.ex.sort(); v.co.sort(); W[hdr.wards[k]] = { n: v.n, exact: sha(v.ex.join('\n')).slice(0, 16), coarse: sha(v.co.join('\n')).slice(0, 16) }; }
  return { schema: 'livecity.osaka24.fingerprint/1', count: n, bytes: buf.length, sha256: sha(buf), bodySha256: sha(buf.slice(base)), headerStableSha256: sha(JSON.stringify(stable)), headerGeneratedAt: generatedAt || null, headerSource: hdr.source, synthetic: !!hdr.synthetic, wards: W, tiles: Object.fromEntries(tiles) };
}
export function compare(A, B) {
  const r = { schema: 'livecity.osaka24.fingerprint.diff/1', countA: A.count, countB: B.count, bodyIdentical: A.bodySha256 === B.bodySha256, headerStableIdentical: A.headerStableSha256 === B.headerStableSha256, wards: {}, tiles: { total: 0, exactEqual: 0, coarseEqual: 0, onlyA: 0, onlyB: 0, differ: [] } };
  for (const k of new Set([...Object.keys(A.wards), ...Object.keys(B.wards)])) { const a = A.wards[k], b = B.wards[k]; r.wards[k] = { nA: a?.n ?? 0, nB: b?.n ?? 0, exactEqual: !!a && !!b && a.exact === b.exact, coarseEqual: !!a && !!b && a.coarse === b.coarse }; }
  for (const k of new Set([...Object.keys(A.tiles), ...Object.keys(B.tiles)])) {
    const a = A.tiles[k], b = B.tiles[k]; r.tiles.total++;
    if (!a) { r.tiles.onlyB++; continue; } if (!b) { r.tiles.onlyA++; continue; }
    if (a.exact === b.exact) { r.tiles.exactEqual++; r.tiles.coarseEqual++; } else { if (a.coarse === b.coarse) r.tiles.coarseEqual++; r.tiles.differ.push({ tile: k, nA: a.n, nB: b.n, coarseEqual: a.coarse === b.coarse, dSumH: +(b.sumH - a.sumH).toFixed(1), dSumArea: +(b.sumArea - a.sumArea).toFixed(1) }); }
  }
  r.verdict = r.bodyIdentical ? 'identical-body' : (r.tiles.exactEqual === r.tiles.total && A.count === B.count ? 'same-records-different-order' : (r.tiles.coarseEqual === r.tiles.total ? 'same-within-quantization' : 'records-differ'));
  return r;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2), opt = (k) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : null; };
  let res;
  if (a.includes('--compare')) { const i = a.indexOf('--compare'); res = compare(JSON.parse(fs.readFileSync(a[i + 1], 'utf8')), JSON.parse(fs.readFileSync(a[i + 2], 'utf8'))); }
  else if (opt('bin')) res = fingerprint(fs.readFileSync(opt('bin')));
  else { console.error('usage: --bin <bin> --out fp.json | --compare a.json b.json'); process.exit(2); }
  const s = JSON.stringify(res, null, 1); if (opt('out')) fs.writeFileSync(opt('out'), s); else console.log(s);
  if (res.verdict) console.error('verdict:', res.verdict);
}
