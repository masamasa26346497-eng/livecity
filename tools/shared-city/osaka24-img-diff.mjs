#!/usr/bin/env node
// 第41段階: 同一視点のスクリーンショット(PNG)2枚/2ディレクトリの画素差を集計する(画像はGitに保存しない。集計値のみ出力)。
//   node tools/shared-city/osaka24-img-diff.mjs <基準dir|png> <比較dir|png> [--out <json>]   dir は同名PNGを突き合わせる
// 依存なしの最小PNGデコーダ(8bit・非インターレース・RGB/RGBA)。Chrome の Page.captureScreenshot 出力専用。
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib'; import { fileURLToPath } from 'node:url';
export function decodePng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not png');
  let off = 8, w = 0, h = 0, ct = 0; const idat = [];
  while (off < buf.length) { const len = buf.readUInt32BE(off), type = buf.toString('ascii', off + 4, off + 8), d = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); if (d[8] !== 8 || d[12] !== 0) throw new Error('unsupported png (bitdepth/interlace)'); ct = d[9]; } else if (type === 'IDAT') idat.push(d); else if (type === 'IEND') break; off += 12 + len; }
  const bpp = ct === 6 ? 4 : ct === 2 ? 3 : 0; if (!bpp) throw new Error('unsupported color type ' + ct);
  const raw = zlib.inflateSync(Buffer.concat(idat)), stride = w * bpp, out = Buffer.alloc(h * stride); let p = 0;
  for (let y = 0; y < h; y++) { const f = raw[p++], row = y * stride;
    for (let x = 0; x < stride; x++) { const a = x >= bpp ? out[row + x - bpp] : 0, b = y ? out[row - stride + x] : 0, c = x >= bpp && y ? out[row - stride + x - bpp] : 0; let v = raw[p++];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1; else if (f === 4) { const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c), pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; v += pr; }
      out[row + x] = v & 255; } }
  return { w, h, bpp, data: out };
}
export function diffPng(A, B, thr = 16) {
  const a = decodePng(A), b = decodePng(B); if (a.w !== b.w || a.h !== b.h) return { error: 'size mismatch', a: [a.w, a.h], b: [b.w, b.h] };
  let sum = 0, over = 0, maxd = 0; const n = a.w * a.h;
  for (let i = 0; i < n; i++) { let m = 0; for (let k = 0; k < 3; k++) { const d = Math.abs(a.data[i * a.bpp + k] - b.data[i * b.bpp + k]); sum += d; if (d > m) m = d; } if (m > thr) over++; if (m > maxd) maxd = m; }
  return { pixels: n, meanAbsDiff: +(sum / (n * 3)).toFixed(4), overThresholdPct: +(over * 100 / n).toFixed(4), threshold: thr, maxChannelDiff: maxd };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [x, y] = process.argv.slice(2, 4); const oi = process.argv.indexOf('--out'); const res = {};
  if (fs.statSync(x).isDirectory()) { for (const f of fs.readdirSync(x).filter((f) => f.endsWith('.png'))) { const g = path.join(y, f); res[f] = fs.existsSync(g) ? diffPng(fs.readFileSync(path.join(x, f)), fs.readFileSync(g)) : { error: 'missing' }; } }
  else res[path.basename(x)] = diffPng(fs.readFileSync(x), fs.readFileSync(y));
  console.log(JSON.stringify(res, null, 1)); if (oi > 0) fs.writeFileSync(process.argv[oi + 1], JSON.stringify(res, null, 1));
}
