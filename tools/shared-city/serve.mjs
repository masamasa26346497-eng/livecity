// ローカル静的HTTP 配信アダプタ。node tools/shared-city/serve.mjs [--port 8787] [--cesium <Build/Cesium dir>] [--glb-gzip] [--legacy-cache vercel|long]
//  - /shared-city-pilot/a/<kind>/<hash><ext> : manifest の内容ハッシュ URL → 元ファイル(複製なし)。immutable, ETag, 要求 Accept-Encoding に応じ gzip/br
//  - それ以外は public/ を読み取り専用で配信(従来方式の比較用)。legacy-cache=vercel は vercel.json 既定(max-age=0, must-revalidate)相当。
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildUrlMap, cacheHeaders, pickEncoding, compress, COMPRESSIBLE, sha256 } from './lib.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..'), PUB = path.join(ROOT, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.json': 'application/json', '.glb': 'model/gltf-binary', '.svg': 'image/svg+xml', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.wasm': 'application/wasm', '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8', '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream', '.woff': 'font/woff', '.woff2': 'font/woff2' };
const ZCAP = 64 * 1024 * 1024; // 圧縮キャッシュの総バイト上限(超過分は最古から破棄)
// root 配下への解決。lexical(path.relative)と realpath(symlink)の両方で逸脱を拒否。秘密/dotfile 等の非配信対象も拒否。
const DENY = /(^|[\\/])(\.[^\\/]*|node_modules|package(-lock)?\.json)([\\/]|$)|\.(env|pem|key|map|mjs|sh)$/i;
export function resolveInside(root, rel) {
  if (rel.includes('\0')) return null;
  const file = path.resolve(root, '.' + path.posix.sep + rel.replace(/^[\\/]+/, ''));
  const r = path.relative(root, file); if (r === '' || r.startsWith('..') || path.isAbsolute(r) || DENY.test(r)) return null;
  try { const real = fs.realpathSync(file), rr = path.relative(fs.realpathSync(root), real); if (rr.startsWith('..') || path.isAbsolute(rr)) return null; return real; } catch { return file; /* 不在は後段で404 */ }
}
export function parseRange(h, size) { const m = /^bytes=(\d*)-(\d*)$/.exec(h || ''); if (!m || (m[1] === '' && m[2] === '')) return null; let a, b; if (m[1] === '') { a = Math.max(0, size - +m[2]); b = size - 1; } else { a = +m[1]; b = m[2] === '' ? size - 1 : Math.min(+m[2], size - 1); } return a <= b && a < size ? { a, b } : 'bad'; }
export function createServer({ cesiumDir = null, glbGzip = false, legacyCache = 'vercel', onRequest = null } = {}) {
  const manifest = JSON.parse(fs.readFileSync(path.join(PUB, 'shared-city-pilot/manifest.json'), 'utf8'));
  const urlMap = buildUrlMap(manifest, { tilesDir: path.join(PUB, 'mission37b-3dtiles/osaka-sumiyoshi-9tile'), layersDir: path.join(PUB, 'mission37c-layers/osaka-sumiyoshi-9tile') });
  urlMap.set('/a/overview/' + manifest.overview.url.split('/').pop(), { file: path.join(PUB, 'shared-city-pilot/overview.svg'), sha256: manifest.overview.sha256 });
  const zcache = new Map(); let zbytes = 0; // 事前圧縮キャッシュ(同期圧縮は同一 etag+enc につき1回のみ。総量は ZCAP で上限)
  const stats = { requests: 0, bytes: 0, notModified: 0 };
  const srv = http.createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD' }); return res.end(); }
    let u; try { u = decodeURIComponent(req.url.split('?')[0]); } catch { res.writeHead(400); return res.end(); }
    if (u.includes('\0')) { res.writeHead(400); return res.end(); }
    let file, etag, hdr = {};
    if (cesiumDir && u.startsWith('/__cesium/')) { file = resolveInside(cesiumDir, u.slice(10)); hdr = { 'Cache-Control': 'public, max-age=3600' }; if (!file) { res.writeHead(403); return res.end(); } }
    else if (u.startsWith('/shared-city-pilot/a/')) { const e = urlMap.get(u.replace('/shared-city-pilot', '')) || urlMap.get(u.replace('/shared-city-pilot/', '/')); if (!e) { res.writeHead(404); return res.end(); } file = e.file; etag = '"' + e.sha256.slice(0, 32) + '"'; hdr = cacheHeaders(u.replace('/shared-city-pilot', '')); }
    else { file = resolveInside(PUB, u === '/' ? 'shared-city-pilot/index.html' : u); if (!file) { res.writeHead(403); return res.end(); } hdr = /manifest\.json$|shared-city-pilot\//.test(u) ? cacheHeaders('/manifest.json') : legacyCache === 'long' ? { 'Cache-Control': 'public, max-age=3600' } : { 'Cache-Control': 'public, max-age=0, must-revalidate' }; }
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404); return res.end(); }
      etag = etag || '"' + sha256(buf).slice(0, 32) + '"';
      stats.requests++; if (onRequest) onRequest(u);
      const h = { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', ETag: etag, Vary: 'Accept-Encoding', 'Access-Control-Allow-Origin': '*', ...hdr };
      if (req.headers['if-none-match'] === etag) { stats.notModified++; res.writeHead(304, h); return res.end(); }
      const enc = pickEncoding(req.headers['accept-encoding']);
      if (enc && (COMPRESSIBLE.test(file) || (glbGzip && file.endsWith('.glb')))) { const ck = etag + enc; let z = zcache.get(ck); if (z) { zcache.delete(ck); zcache.set(ck, z); } else { z = compress(buf, enc); if (z.length <= ZCAP) { zcache.set(ck, z); zbytes += z.length; while (zbytes > ZCAP) { const [k0, v0] = zcache.entries().next().value; zcache.delete(k0); zbytes -= v0.length; } } } buf = z; h['Content-Encoding'] = enc; }
      else { h['Accept-Ranges'] = 'bytes'; const rg = req.headers.range && parseRange(req.headers.range, buf.length);
        if (rg === 'bad') { res.writeHead(416, { 'Content-Range': 'bytes */' + buf.length }); return res.end(); }
        if (rg) { const part = buf.subarray(rg.a, rg.b + 1); h['Content-Range'] = `bytes ${rg.a}-${rg.b}/${buf.length}`; h['Content-Length'] = part.length; stats.bytes += part.length; res.writeHead(206, h); return res.end(req.method === 'HEAD' ? undefined : part); } }
      h['Content-Length'] = buf.length; stats.bytes += buf.length; res.writeHead(200, h); res.end(req.method === 'HEAD' ? undefined : buf);
    });
  });
  stats.zcache = () => ({ entries: zcache.size, bytes: zbytes });
  return { srv, stats, manifest };
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const a = process.argv.slice(2), o = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
  const { srv } = createServer({ cesiumDir: o('cesium', null) && path.resolve(o('cesium')), glbGzip: a.includes('--glb-gzip'), legacyCache: o('legacy-cache', 'vercel') });
  srv.listen(+o('port', 8787), o('host', '127.0.0.1'), () => console.log('shared-city pilot: http://127.0.0.1:' + srv.address().port + '/shared-city-pilot/index.html?mode=shared'));
}
