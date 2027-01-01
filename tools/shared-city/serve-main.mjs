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
// Issue #75 第8段階: 検証用の viewer 取得フック(本体は __lcViewer を公開しない)。本体HTMLファイルは変更せず、このサーバの応答だけ書き換える。
//   capture: true → `new Cesium.Viewer(` を window.__lcNewViewer(Cesium.Viewer, に置換し、記録フックを注入。
//   overlay: {manifest, tiles:{name:obj}} → 非公開ローカル補完(loopback限定)。/__lc_data/ で配信し window.__lcLocalPrivateSupplement を注入。overlay 無しなら補完は一切接続されない。
//   noWardgroupMeta/legacy は従来どおり。overlay の実体は呼び出し側(検証ハーネス)がメモリで渡す(ディスク/Git/artifact へ出さない)。
const VIEWER_NEW = /new\s+Cesium\.Viewer\s*\(/, CESIUM_TAG = /<script[^>]+src=["'][^"']*Cesium\.js["'][^>]*><\/script>/i;
export function hookHtml(html, { overlay = false } = {}) {
  if (!VIEWER_NEW.test(html) || !CESIUM_TAG.test(html)) return null;
  const hook = `<script>(function(){window.__lcNewViewer=function(C,...a){const v=new C(...a);window.__lcViewer=v;return v;};${overlay ? "window.__lcLocalPrivateSupplement={baseUrl:'/__lc_data/'};" : ''}})();</script>`;
  return html.replace(VIEWER_NEW, 'window.__lcNewViewer(Cesium.Viewer,').replace(CESIUM_TAG, (m) => m + hook);
}
/** source.json が repo に無い区(住吉9tile)のための「派生メタ」。実在する build-report.json と区レジストリ(27120)だけから作り、derived:true を明示する。
 *  メッシュ番号など repo に無い事実は一切書かない(sourceMeshes は空)。--derive-meta を明示したときだけ有効。仮データで合格扱いにしない。 */
export function derivedSource(ward) {
  return { mission: 'derived', ward: ward.name, wardId: ward.id, wardCode: ward.code, sourceMeshes: [], derived: true,
    derivedFrom: 'build-report.json（既存変換済み tileset の実在レポート）+ 区レジストリ(wardCode)', note: 'repo に source.json が無いため検証サーバが生成した派生メタ。PLATEAU メッシュ番号・生成日時は不明のため記載しない。正規の source.json ではない。' };
}
/** index.json に採用済みローカル区を合流(同じ区IDは local を優先)。verified は false のまま=本体は 'full' 表示しない。 */
export function mergeLocalIndex(index, localWards) {
  const ids = new Set(localWards.map((w) => w.id));
  return { ...index, wards: [...index.wards.filter((w) => !ids.has(w.ward)), ...localWards.map((w) => ({ ward: w.id, wardCode: w.code, buildings: w.buildings }))],
    layersWards: [...index.layersWards.filter((w) => !ids.has(w.ward)), ...localWards.filter((w) => w.layersDir).map((w) => ({ ward: w.id }))] };
}
export function createMainServer({ wards = DEFAULT_WARDS, aliases = true, log = [], capture = false, overlay = null, deriveMeta = false, localWards = [], cesiumDir = null } = {}) {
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
    if (u === '/ext-3dtiles/index.json') return sendJson(localWards.length ? mergeLocalIndex(index, localWards) : index, 'index');
    { // Issue #77: ユーザーPCの検証済み区(local-wards.mjs で採用)を読み取り専用で配信。ハッシュ化・コピーなし。localWards 無指定なら何も変わらない
      const lm = localWards.length && /^\/ext-3dtiles\/([a-z0-9]+)\/(.+)$/.exec(u), lw = lm && localWards.find((x) => x.id === lm[1]);
      if (lw) { const layer = lm[2].startsWith('layers/'); const root = layer ? lw.layersDir : lw.dir; const f = root && resolveInside(root, layer ? lm[2].slice(7) : lm[2]);
        if (!f) { log.push({ cls: 'local-404', path: u }); res.writeHead(404); return res.end(); } return send(f, 'local', { 'Cache-Control': 'no-cache' }); } }
    if (u === '/ext-3dtiles/shared-aliases.json') { if (!aliases) { log.push({ cls: 'alias-404', path: u }); res.writeHead(404); return res.end(); } return sendJson(table, 'alias-table'); }
    if (u.startsWith('/shared-city/a/')) { const e = files.get(u.replace('/shared-city', '')); if (!e) { log.push({ cls: 'shared-404', path: u }); res.writeHead(404); return res.end(); } return send(e.file, 'shared', { 'Cache-Control': 'public, max-age=31536000, immutable', ETag: '"' + e.sha256.slice(0, 32) + '"' }); }
    if (deriveMeta) { const m = /^\/ext-3dtiles\/([a-z0-9-]+)\/source\.json$/.exec(u), w = m && wards.find((x) => x.ward.id === m[1]);
      if (w && !legacy.has(u) && legacy.has('/ext-3dtiles/' + m[1] + '/build-report.json')) return sendJson(derivedSource(w.ward), 'derived-meta'); }
    if (u.startsWith('/ext-3dtiles/')) { const f = legacy.get(u); if (!f) { log.push({ cls: 'legacy-404', path: u }); res.writeHead(404); return res.end(); } return send(f, 'legacy', { 'Cache-Control': 'no-cache' }); }
    if (cesiumDir && u.startsWith('/__cesium/')) { const f = resolveInside(cesiumDir, u.slice('/__cesium/'.length)); if (!f) { log.push({ cls: 'cesium-404', path: u }); res.writeHead(404); return res.end(); } return send(f, 'cesium-local', { 'Cache-Control': 'no-cache' }); }  // --network none 用: 本体が CDN から読む Cesium を同一版のローカルコピーへ(任意指定時のみ)
    if (u.startsWith('/__lc_data/')) { // 非公開ローカル補完(メモリ上の overlay のみ。無ければ404)
      const n = u.slice('/__lc_data/'.length), o = overlay && (n === 'manifest.json' ? overlay.manifest : /^tile_-?\d+_-?\d+\.json$/.test(n) ? overlay.tiles[n] : null);
      if (!o) { log.push({ cls: 'overlay-404', path: u }); res.writeHead(404); return res.end(); } return sendJson(o, 'overlay');
    }
    const f = resolveInside(PUB, u === '/' ? 'mission37g-osaka-24ward-mvp.html' : u); if (!f) { res.writeHead(403); return res.end(); }
    if (capture && path.basename(f) === 'mission37g-osaka-24ward-mvp.html') { return fs.readFile(f, 'utf8', (err, h) => { let t = !err && hookHtml(h, { overlay: !!overlay }); if (t && cesiumDir) t = t.split('https://cdn.jsdelivr.net/npm/cesium@1.121.1/Build/Cesium/').join('/__cesium/'); if (!t) { res.writeHead(500); return res.end('hook point not found'); } const b = Buffer.from(t); log.push({ cls: 'static', path: u, bytes: b.length }); res.writeHead(200, { 'Content-Type': MIME['.html'], 'Content-Length': b.length, 'Cache-Control': 'no-cache' }); res.end(req.method === 'HEAD' ? undefined : b); }); }
    send(f, 'static', { 'Cache-Control': 'no-cache' });
  });
  return { srv, table, log, legacy, files };
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const a = process.argv.slice(2), { srv } = createMainServer({ aliases: !a.includes('--no-aliases') });
  srv.listen(+(a[a.indexOf('--port') + 1]) || 8788, '127.0.0.1', () => console.log('http://127.0.0.1:' + srv.address().port + '/mission37g-osaka-24ward-mvp.html?ext45=1&shared=1'));
}
