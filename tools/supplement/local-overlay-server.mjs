// tools/supplement/local-overlay-server.mjs  [Issue #65 / 非公開ローカル重ね表示]
// PR74 の public/ をそのまま(無変更で)配信しつつ、住吉区ビューアHTMLに「補完候補 overlay」を実行時に注入する localhost 専用サーバ。
//  - 127.0.0.1 にのみ bind。Host ヘッダが 127.0.0.1/localhost:<port> 以外は 403（DNS rebinding 対策）。GET/HEAD のみ。
//  - 候補データは --overlay-dir の manifest.json / tile_*.json だけを /__lc_data/ で返す（hold.json 等は返さない）。
//  - 注入はこのサーバが返すレスポンスだけ。PR74 のファイル・公開用ディレクトリ・Vercel 配信物は一切変更しない。
//  - 注入するクライアントは localPrivateAllowUnpublishable を loopback 上でのみ有効にする（adapter 側でも loopback 以外は常に false）。
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMainModule } from '../lib/paths.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');
const LAYER_FILES = new Set(['supplement-layer.js', 'supplement-cesium-adapter.js', 'projection.js', 'preview-panel.js']);
const OVERLAY_FILES = new Set(['capture.js', 'client.js']);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.pdf': 'application/pdf', '.woff2': 'font/woff2' };
const VIEWER_NEW = /new\s+Cesium\.Viewer\s*\(/;
const CESIUM_TAG = /<script[^>]+src=["'][^"']*Cesium\.js["'][^>]*><\/script>/i;

/** Cesium.js の直後に capture を、</body> の直前に client を注入。注入点が見つからなければ null（fail closed）。 */
// 固定版 Cesium の CDN URL（PR74 が固定している 1.121.1）。localCesium 指定時だけ同一オリジン配信へ差し替える（版は変えない）。
const CESIUM_CDN = /https:\/\/cdn\.jsdelivr\.net\/npm\/cesium@1\.121\.1\/Build\/Cesium\//g;
export function injectOverlay(html, { localCesium = false } = {}) {
  if (!CESIUM_TAG.test(html) || !/<\/body>/i.test(html)) return null;
  if (!VIEWER_NEW.test(html)) return null; // PR74 が viewer を生成する箇所が見つからなければ fail closed
  if (localCesium) html = html.replace(CESIUM_CDN, '/__lc_cesium/');
  // 凍結された Cesium.Viewer は書き換えず、PR74 自身の `new Cesium.Viewer(...)` 呼出しを記録関数経由にする（生成物は同一インスタンス）。
  html = html.replace(VIEWER_NEW, 'window.__lcNewViewer(Cesium.Viewer,');
  return html.replace(CESIUM_TAG, (m) => m + '\n<script src="/__lc_overlay/capture.js"></script>')
    .replace(/<\/body>/i, '<script type="module" src="/__lc_overlay/client.js"></script>\n</body>');
}

export function hostAllowed(host, port) { return host === `127.0.0.1:${port}` || host === `localhost:${port}`; }

function safeJoin(root, rel) {
  const p = path.resolve(root, '.' + path.posix.normalize('/' + rel));
  return p === root || p.startsWith(root + path.sep) ? p : null;
}

export function createOverlayServer({ pr74Public, overlayDir, evalBbox, htmlName = 'mission37g-osaka-24ward-mvp.html', cesiumDir = null }) {
  const pub = path.resolve(pr74Public), ov = path.resolve(overlayDir), cz = cesiumDir ? path.resolve(cesiumDir) : null;
  const state = { port: 0 };
  const server = http.createServer((req, res) => {
    const send = (code, body, type = 'text/plain; charset=utf-8') => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'cross-origin-resource-policy': 'same-origin' }); res.end(req.method === 'HEAD' ? undefined : body); };
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, 'method not allowed');
    if (!hostAllowed(req.headers.host, state.port)) return send(403, 'forbidden host');
    let u; try { u = new URL(req.url, 'http://x'); } catch { return send(400, 'bad url'); }
    let rel; try { rel = decodeURIComponent(u.pathname); } catch { return send(400, 'bad url'); }
    const file = (p) => { try { return fs.readFileSync(p); } catch { return null; } };
    if (rel.startsWith('/__lc_overlay/')) {
      const n = rel.slice('/__lc_overlay/'.length);
      if (n === 'config.json') return send(200, JSON.stringify({ evalBbox, dataBase: '/__lc_data/', layerBase: '/__lc_layer/' }), MIME['.json']);
      if (!OVERLAY_FILES.has(n)) return send(404, 'not found');
      const b = file(path.join(HERE, 'local-overlay', n)); return b ? send(200, b, MIME['.js']) : send(404, 'not found');
    }
    if (rel.startsWith('/__lc_layer/')) {
      const n = rel.slice('/__lc_layer/'.length);
      if (!LAYER_FILES.has(n)) return send(404, 'not found');
      const b = file(path.join(REPO, 'public', 'supplement-layer', n)); return b ? send(200, b, MIME['.js']) : send(404, 'not found');
    }
    if (rel.startsWith('/__lc_cesium/')) { // 固定版 Cesium(Build/Cesium) のローカル配信。--cesium-dir 指定時のみ。
      if (!cz) return send(404, 'not found');
      const p = safeJoin(cz, rel.slice('/__lc_cesium/'.length)); if (!p) return send(403, 'forbidden');
      const b = file(p); return b ? send(200, b, MIME[path.extname(p).toLowerCase()] || 'application/octet-stream') : send(404, 'not found');
    }
    if (rel.startsWith('/__lc_data/')) {
      const n = rel.slice('/__lc_data/'.length);
      if (!(n === 'manifest.json' || /^tile_-?\d+_-?\d+\.json$/.test(n))) return send(404, 'not found'); // hold/matched/summary は返さない
      const b = file(path.join(ov, n)); return b ? send(200, b, MIME['.json']) : send(404, 'not found');
    }
    if (rel === '/') rel = '/' + htmlName;
    const p = safeJoin(pub, rel);
    if (!p) return send(403, 'forbidden');
    const b = file(p);
    if (!b) return send(404, 'not found');
    const ext = path.extname(p).toLowerCase();
    if (path.basename(p) === htmlName) {
      const html = injectOverlay(b.toString('utf8'), { localCesium: !!cz });
      if (html === null) return send(500, 'overlay 注入点（Cesium.js の script タグ / </body>）が見つからない。PR74 の HTML 構造が変わった。overlay なしでは配信しない');
      return send(200, html, MIME['.html']);
    }
    return send(200, b, MIME[ext] || 'application/octet-stream');
  });
  return { server, listen(port = 8765) { return new Promise((ok, ng) => { server.once('error', ng); server.listen(port, '127.0.0.1', () => { state.port = server.address().port; ok(state.port); }); }); }, close() { return new Promise((ok) => server.close(ok)); } };
}

if (isMainModule(import.meta.url)) {
  const a = {}; const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i += 2) a[argv[i].replace(/^--/, '')] = argv[i + 1];
  if (!a['pr74-root'] || !a['overlay-dir'] || !a['eval-bbox']) { console.error('usage: --pr74-root <PR74 checkout> --overlay-dir <dir> --eval-bbox minLon,minLat,maxLon,maxLat [--port 8765]'); process.exit(2); }
  const s = createOverlayServer({ pr74Public: path.join(a['pr74-root'], 'public'), overlayDir: a['overlay-dir'], evalBbox: a['eval-bbox'].split(',').map(Number) });
  const port = await s.listen(a.port ? Number(a.port) : 8765);
  console.log(`http://127.0.0.1:${port}/  （localhost限定・非公開。Ctrl+C で停止）`);
}
