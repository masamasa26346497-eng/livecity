// 依存なしの最小 Mapbox Vector Tile デコーダ(読み取り専用)。gzip なし生 PBF 前提(必要なら zlib で展開)。
import zlib from 'node:zlib';
function rv(b, o) { let r = 0, s = 0, x; do { x = b[o.p++]; r += (x & 127) * 2 ** s; s += 7; } while (x & 128); return r; }
function fields(b, s, e, fn) { const o = { p: s }; while (o.p < e) { const k = rv(b, o), f = k >>> 3, t = k & 7; if (t === 0) fn(f, rv(b, o), null); else if (t === 2) { const l = rv(b, o); fn(f, null, [o.p, o.p + l]); o.p += l; } else if (t === 5) o.p += 4; else if (t === 1) o.p += 8; else throw new Error('wt'); } }
const zz = (n) => (n >>> 1) ^ -(n & 1);
export function decodeMvt(buf) {
  if (buf[0] === 0x1f && buf[1] === 0x8b) buf = zlib.gunzipSync(buf);
  const layers = {};
  fields(buf, 0, buf.length, (f, v, r) => { if (f !== 3) return; let name = '', extent = 4096; const feats = []; const keys = [], vals = [];
    fields(buf, r[0], r[1], (f2, v2, r2) => { if (f2 === 1) name = buf.toString('utf8', r2[0], r2[1]); else if (f2 === 5) extent = v2; else if (f2 === 3) keys.push(buf.toString('utf8', r2[0], r2[1]));
      else if (f2 === 4) { let val = null; fields(buf, r2[0], r2[1], (f3, v3, r3) => { if (f3 === 1) val = buf.toString('utf8', r3[0], r3[1]); else if (f3 >= 2 && f3 <= 7 && v3 !== null) val = v3; else if (f3 === 3 || f3 === 2) val = null; }); vals.push(val); }
      else if (f2 === 2) { let type = 0, tags = [], geom = []; const o = { p: r2[0] };
        while (o.p < r2[1]) { const k = rv(buf, o), ff = k >>> 3, t = k & 7; if (t === 0) { const x = rv(buf, o); if (ff === 3) type = x; } else { const l = rv(buf, o); const end = o.p + l; const a = []; const q = { p: o.p }; while (q.p < end) a.push(rv(buf, q)); if (ff === 2) tags = a; else if (ff === 4) geom = a; o.p = end; } }
        feats.push({ type, tags, geom }); } });
    layers[name] = { extent, keys, vals, feats }; });
  return layers;
}
// 単純ジオメトリ→リング配列(タイル座標)。type 3 のみ。
export function rings(geom) { const out = []; let x = 0, y = 0, cur = null; for (let i = 0; i < geom.length;) { const c = geom[i++], cmd = c & 7, n = c >>> 3; for (let j = 0; j < n; j++) { if (cmd === 7) { if (cur) { out.push(cur); cur = null; } continue; } x += zz(geom[i++]); y += zz(geom[i++]); if (cmd === 1) { if (cur) out.push(cur); cur = [[x, y]]; } else cur.push([x, y]); } } if (cur) out.push(cur); return out; }
