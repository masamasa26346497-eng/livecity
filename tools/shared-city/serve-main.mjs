// Issue #77 ②: 本体(mission37g-osaka-24ward-mvp.html)の ?ext45=1 / ?shared=1 を隔離 localhost で確認するための読み取り専用サーバ。
//   /ext-3dtiles/index.json            : ext45-adapter 互換(verified=false)
//   /ext-3dtiles/<ward>/…              : 従来経路(論理パス→既存ファイル)。[legacy] として記録
//   /ext-3dtiles/shared-aliases.json   : alias 表(--no-aliases で 404 にして失敗時挙動を検証)
//   /shared-city/a/<kind>/<hash><ext>  : 共通経路(内容ハッシュ→既存ファイル、immutable)。[shared] として記録
//   それ以外は public/ を読み取り専用で配信。書込み・外部送信なし。
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { fileURLToPath, pathToFileURL } from 'node:url';
import { adaptExt45Ward, ext45IndexFrom } from './ext45-adapter.mjs'; import { buildAliasTable, DEFAULT_WARDS } from './build-ext45-aliases.mjs'; import { resolveInside } from './serve.mjs';
const PUB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.json': 'application/json', '.glb': 'model/gltf-binary', '.svg': 'image/svg+xml', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
export function createMainServer({ wards = DEFAULT_WARDS, aliases = true, log = [] } = {}) {
  const { table, files } = buildAliasTable(wards), adapted = wards.map((w) => adaptExt45Ward(w)), index = ext45IndexFrom(adapted);
  // 従来経路: 論理パス→ファイル(alias 表と同一の実ファイル。バイト同一性は検証側が sha256 で確認する)
  const legacy = new Map(); for (const [lp, e] of Object.entries(table.aliases)) legacy.set('/' + lp, files.get('/' + e.url).file);
  const srv = http.createServer((req, res) => {
    let u; try { u = decodeURIComponent(req.url.split('?')[0]); } catch { res.writeHead(400); return res.end(); }
    if (u.includes('\0') || (req.method !== 'GET' && req.method !== 'HEAD')) { res.writeHead(405); return res.end(); }
    const send = (file, cls, extra = {}) => fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404); return res.end(); }
      log.push({ cls, path: u, bytes: buf.length, sha256: crypto.createHash('sha256').update(buf).digest('hex') });
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Content-Length': buf.length, ...extra }); res.end(req.method === 'HEAD' ? undefined : buf);
    });
    const sendJson = (o, cls) => { const b = Buffer.from(JSON.stringify(o)); log.push({ cls, path: u, bytes: b.length }); res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': b.length }); res.end(b); };
    if (u === '/ext-3dtiles/index.json') return sendJson(index, 'index');
    if (u === '/ext-3dtiles/shared-aliases.json') { if (!aliases) { log.push({ cls: 'alias-404', path: u }); res.writeHead(404); return res.end(); } return sendJson(table, 'alias-table'); }
    if (u.startsWith('/shared-city/a/')) { const e = files.get(u.replace('/shared-city', '')); if (!e) { log.push({ cls: 'shared-404', path: u }); res.writeHead(404); return res.end(); } return send(e.file, 'shared', { 'Cache-Control': 'public, max-age=31536000, immutable', ETag: '"' + e.sha256.slice(0, 32) + '"' }); }
    if (u.startsWith('/ext-3dtiles/')) { const f = legacy.get(u); if (!f) { log.push({ cls: 'legacy-404', path: u }); res.writeHead(404); return res.end(); } return send(f, 'legacy', { 'Cache-Control': 'no-cache' }); }
    const f = resolveInside(PUB, u === '/' ? 'mission37g-osaka-24ward-mvp.html' : u); if (!f) { res.writeHead(403); return res.end(); } send(f, 'static', { 'Cache-Control': 'no-cache' });
  });
  return { srv, table, log, legacy, files };
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const a = process.argv.slice(2), { srv } = createMainServer({ aliases: !a.includes('--no-aliases') });
  srv.listen(+(a[a.indexOf('--port') + 1]) || 8788, '127.0.0.1', () => console.log('http://127.0.0.1:' + srv.address().port + '/mission37g-osaka-24ward-mvp.html?ext45=1&shared=1'));
}
