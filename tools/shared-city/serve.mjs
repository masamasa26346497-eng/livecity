// ローカル静的HTTP 配信アダプタ。node tools/shared-city/serve.mjs [--port 8787] [--cesium <Build/Cesium dir>] [--glb-gzip] [--legacy-cache vercel|long]
//  - /shared-city-pilot/a/<kind>/<hash><ext> : manifest の内容ハッシュ URL → 元ファイル(複製なし)。immutable, ETag, 要求 Accept-Encoding に応じ gzip/br
//  - それ以外は public/ を読み取り専用で配信(従来方式の比較用)。legacy-cache=vercel は vercel.json 既定(max-age=0, must-revalidate)相当。
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import { buildUrlMap, cacheHeaders, pickEncoding, compress, COMPRESSIBLE, sha256 } from './lib.mjs';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..'), PUB = path.join(ROOT, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.json': 'application/json', '.glb': 'model/gltf-binary', '.svg': 'image/svg+xml', '.css': 'text/css' };
export function createServer({ cesiumDir = null, glbGzip = false, legacyCache = 'vercel', onRequest = null } = {}) {
  const manifest = JSON.parse(fs.readFileSync(path.join(PUB, 'shared-city-pilot/manifest.json'), 'utf8'));
  const urlMap = buildUrlMap(manifest, { tilesDir: path.join(PUB, 'mission37b-3dtiles/osaka-sumiyoshi-9tile'), layersDir: path.join(PUB, 'mission37c-layers/osaka-sumiyoshi-9tile') });
  urlMap.set('/shared-city-pilot/a/overview/' + manifest.overview.url.split('/').pop(), { file: path.join(PUB, 'shared-city-pilot/overview.svg'), sha256: manifest.overview.sha256 });
  const stats = { requests: 0, bytes: 0, notModified: 0 };
  const srv = http.createServer((req, res) => {
    const u = decodeURIComponent(req.url.split('?')[0]); let file, etag, hdr = {};
    if (cesiumDir && u.startsWith('/__cesium/')) { file = path.join(cesiumDir, u.slice(10)); hdr = { 'Cache-Control': 'public, max-age=3600' }; if (!file.startsWith(cesiumDir)) { res.writeHead(403); return res.end(); } }
    else if (u.startsWith('/shared-city-pilot/a/')) { const e = urlMap.get(u.replace('/shared-city-pilot', '')) || urlMap.get(u.replace('/shared-city-pilot/', '/')); if (!e) { res.writeHead(404); return res.end(); } file = e.file; etag = '"' + e.sha256.slice(0, 32) + '"'; hdr = cacheHeaders(u.replace('/shared-city-pilot', '')); }
    else { file = path.join(PUB, u === '/' ? 'shared-city-pilot/index.html' : u); if (!file.startsWith(PUB)) { res.writeHead(403); return res.end(); } hdr = /manifest\.json$|shared-city-pilot\//.test(u) ? cacheHeaders('/manifest.json') : legacyCache === 'long' ? { 'Cache-Control': 'public, max-age=3600' } : { 'Cache-Control': 'public, max-age=0, must-revalidate' }; }
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404); return res.end(); }
      etag = etag || '"' + sha256(buf).slice(0, 32) + '"';
      stats.requests++; if (onRequest) onRequest(u);
      const h = { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', ETag: etag, Vary: 'Accept-Encoding', 'Access-Control-Allow-Origin': '*', ...hdr };
      if (req.headers['if-none-match'] === etag) { stats.notModified++; res.writeHead(304, h); return res.end(); }
      const enc = pickEncoding(req.headers['accept-encoding']);
      if (enc && (COMPRESSIBLE.test(file) || (glbGzip && file.endsWith('.glb')))) { buf = compress(buf, enc); h['Content-Encoding'] = enc; }
      h['Content-Length'] = buf.length; stats.bytes += buf.length; res.writeHead(200, h); res.end(buf);
    });
  });
  return { srv, stats, manifest };
}
if (import.meta.url === 'file://' + process.argv[1]) {
  const a = process.argv.slice(2), o = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
  const { srv } = createServer({ cesiumDir: o('cesium', null) && path.resolve(o('cesium')), glbGzip: a.includes('--glb-gzip'), legacyCache: o('legacy-cache', 'vercel') });
  srv.listen(+o('port', 8787), '127.0.0.1', () => console.log('shared-city pilot: http://127.0.0.1:' + srv.address().port + '/shared-city-pilot/index.html?mode=shared'));
}
