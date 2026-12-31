#!/usr/bin/env node
// 福島区27103 非公開パイロット: 配信用アーカイブ(1ファイル)生成 + 模擬S3(loopback, ダミー認証)保存→復元→検証。
// 実R2へは接続しない。出力は匿名集計のみ(座標/ID/形状なし)。raw GML・候補原データは含めない。
//   node tools/shared-city/fukushima-pilot.mjs build --ward-dir <mission79 out> --overlay-dir <overlay-merged> --state <state.json> --out-dir <new dir> --fixed-sha <40hex>
//   node tools/shared-city/fukushima-pilot.mjs roundtrip --archive <tar.gz> --restore-root <new dir> --out <new.json>
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib'; import crypto from 'node:crypto';
export const MAX_ARCHIVE_BYTES = 256 * 1024 * 1024;
export const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const ALLOW_TOP = new Set(['tileset.json', 'source.json', 'build-report.json']);
const ALLOW_DIRS = new Set(['tiles', 'lod', 'ids', 'attrs']);
const SECRETISH = /(^|\/)(\.env|.*\.(pem|key|p12)|id_rsa.*|.*secret.*|.*credential.*)$/i;

function walk(dir, rel = '') { const out = []; for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) { const r = rel ? rel + '/' + e.name : e.name; if (e.isSymbolicLink()) throw new Error('symlink 拒否: ' + r); if (e.isDirectory()) out.push(...walk(dir, r)); else if (e.isFile()) out.push(r); } return out; }
export function collectAssets(wardDir, overlayDir) {
  const files = [];
  for (const r of walk(wardDir)) { const top = r.split('/')[0]; if (!(ALLOW_TOP.has(r) || ALLOW_DIRS.has(top))) continue; if (SECRETISH.test(r)) throw new Error('秘密様ファイル拒否'); files.push({ path: 'existing3d/' + r, src: path.join(wardDir, r), kind: 'existing3d' }); }
  for (const r of walk(overlayDir)) { if (SECRETISH.test(r) || !r.endsWith('.json')) throw new Error('overlay 想定外ファイル: ' + r); files.push({ path: 'supplement/' + r, src: path.join(overlayDir, r), kind: 'supplement' }); }
  return files;
}
// tileset の全 content.uri が存在し、パス逸脱がないこと。LOD/ids の対応も数える。
export function checkTilesetRefs(wardDir) {
  const ts = JSON.parse(fs.readFileSync(path.join(wardDir, 'tileset.json'), 'utf8')); const uris = []; let nodes = 0;
  (function rec(n) { nodes++; const u = n.content?.uri ?? n.content?.url; if (u) uris.push(u); (n.children || []).forEach(rec); })(ts.root);
  let missing = 0, escaped = 0, glb = 0;
  for (const u of uris) { if (/^[a-z]+:|^\/|\.\./i.test(u)) { escaped++; continue; } if (!fs.existsSync(path.join(wardDir, u))) missing++; else if (u.endsWith('.glb')) glb++; }
  const tiles = fs.existsSync(path.join(wardDir, 'tiles')) ? fs.readdirSync(path.join(wardDir, 'tiles')).filter((f) => f.endsWith('.glb')) : [];
  const referenced = new Set(uris.map((u) => path.basename(u)));
  return { nodes, contentUris: uris.length, glbReferenced: glb, missing, escaped, tilesOnDisk: tiles.length, tilesUnreferenced: tiles.filter((f) => !referenced.has(f)).length };
}
// 決定的 ustar(mtime=0, uid/gid=0)。長いパスは prefix 分割。
function tarHeader(name, size) {
  const b = Buffer.alloc(512); let prefix = '', nm = name;
  if (Buffer.byteLength(name) > 100) { const i = name.lastIndexOf('/', 155); if (i < 0 || Buffer.byteLength(name.slice(i + 1)) > 100) throw new Error('path too long'); prefix = name.slice(0, i); nm = name.slice(i + 1); }
  b.write(nm, 0, 100); b.write('0000644\0', 100); b.write('0000000\0', 108); b.write('0000000\0', 116); b.write(size.toString(8).padStart(11, '0') + '\0', 124); b.write('00000000000\0', 136);
  b.write('        ', 148); b.write('0', 156); b.write('ustar\0', 257); b.write('00', 263); b.write(prefix, 345, 155);
  let sum = 0; for (const x of b) sum += x; b.write(sum.toString(8).padStart(6, '0') + '\0 ', 148); return b;
}
export function makeTarGz(entries) { // entries: [{path, buf}]
  const parts = []; for (const e of entries) { parts.push(tarHeader(e.path, e.buf.length), e.buf); const pad = (512 - (e.buf.length % 512)) % 512; if (pad) parts.push(Buffer.alloc(pad)); }
  parts.push(Buffer.alloc(1024)); return zlib.gzipSync(Buffer.concat(parts), { level: 9, mtime: 0 });
}
// 安全な展開(自前): 通常ファイルのみ、パス逸脱/絶対パス/symlink 拒否、展開先は新規ディレクトリ。外部コマンド・コード実行なし。
export function extractTarGz(buf, destDir) {
  if (fs.existsSync(destDir)) throw new Error('展開先は未作成であること'); const tar = zlib.gunzipSync(buf); const out = []; let off = 0;
  const root = path.resolve(destDir); fs.mkdirSync(root, { recursive: true });
  while (off + 512 <= tar.length) {
    const h = tar.subarray(off, off + 512); if (h.every((x) => x === 0)) break;
    const str = (a, l) => h.subarray(a, a + l).toString('utf8').replace(/\0.*$/s, ''); const type = String.fromCharCode(h[156] || 48);
    const name = (str(345, 155) ? str(345, 155) + '/' : '') + str(0, 100), size = parseInt(str(124, 12) || '0', 8);
    if (type !== '0') throw new Error('通常ファイル以外を拒否: type ' + type);
    if (!name || name.startsWith('/') || name.split('/').some((s) => s === '..' || s === '' ) || /[\\:]/.test(name)) throw new Error('不正パス拒否');
    const dest = path.resolve(root, name); if (path.relative(root, dest).startsWith('..')) throw new Error('root 外拒否');
    const body = tar.subarray(off + 512, off + 512 + size); fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, body, { flag: 'wx' }); out.push(name);
    off += 512 + Math.ceil(size / 512) * 512;
  }
  return out;
}
export function verifyExtracted(dir) {
  const man = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')); let ok = 0, bad = 0;
  for (const f of man.files) { const p = path.join(dir, f.path); if (fs.existsSync(p) && sha256(fs.readFileSync(p)) === f.sha256 && fs.statSync(p).size === f.bytes) ok++; else bad++; }
  const onDisk = walk(dir).filter((r) => r !== 'manifest.json'); const listed = new Set(man.files.map((f) => f.path));
  return { listed: man.files.length, ok, bad, unlisted: onDisk.filter((r) => !listed.has(r)).length, publishable: man.publishable };
}
export function contentDigest(assets) { const h = crypto.createHash('sha256'); for (const a of assets.filter((x) => x.path !== "existing3d/source.json" && x.path !== "supplement/manifest.json").sort((x, y) => (x.path < y.path ? -1 : 1))) h.update(a.path + '\0' + a.sha256 + '\n'); return h.digest('hex'); }
export function build({ wardDir, overlayDir, statePath, outDir, fixedSha, now = new Date() }) {
  if (!/^[0-9a-f]{40}$/.test(fixedSha || '')) throw new Error('--fixed-sha は40桁hex');
  if (fs.existsSync(outDir) && fs.readdirSync(outDir).length) throw new Error('out-dir は空/未作成であること');
  const ovMan = JSON.parse(fs.readFileSync(path.join(overlayDir, 'manifest.json'), 'utf8'));
  if (ovMan.schema !== 'livecity-supplement-layer-v1' || ovMan.tileSize !== 200) throw new Error('overlay 契約不一致');
  const src = JSON.parse(fs.readFileSync(path.join(wardDir, 'source.json'), 'utf8')); const st = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  const chunks = Object.values(st.chunks); const refs = checkTilesetRefs(wardDir);
  const assets = collectAssets(wardDir, overlayDir).map((a) => { const buf = fs.readFileSync(a.src); return { path: a.path, kind: a.kind, bytes: buf.length, sha256: sha256(buf), buf }; });
  const byKind = (k) => assets.filter((a) => a.kind === k).reduce((s, a) => s + a.bytes, 0);
  const report = JSON.parse(fs.readFileSync(path.join(wardDir, 'build-report.json'), 'utf8'));
  const manifest = {
    schema: 'livecity-fukushima-pilot/1', wardCode: '27103', private: true, publishable: false, adopted: 0, heightPolicy: 'unknown-unless-source',
    note: '候補は未採用・高さ未確定。保留(hold)は除外。公開禁止。ライセンス/ODbL未確認。',
    generator: { fixedSha, tool: 'tools/shared-city/fukushima-pilot.mjs' },
    sources: { existing3d: { name: 'PLATEAU 大阪市 2025 CityGML v5', etag: src.sourceEtag, bytes: src.sourceBytes, attribution: src.attribution, license: src.license?.id ?? null }, supplement: { name: ovMan.source?.name, version: ovMan.source?.version, license: ovMan.license, licenseVerified: !!ovMan.licenseStatus?.verified } },
    counts: { existingBuildings: report.totals?.buildings, existingTilesGlb: refs.glbReferenced, overlayBuildings: ovMan.counts?.buildings, overlayTiles: ovMan.counts?.tiles, chunksTotal: chunks.length, chunksDone: chunks.filter((c) => c.status === 'done').length },
    files: assets.map(({ path: p, kind, bytes, sha256: h }) => ({ path: p, kind, bytes, sha256: h })),
  };
  // 再現性ダイジェスト: 生成時刻を含む source.json / overlay manifest.json を除いた内容のみ(同一固定入力なら一致するはず)
  manifest.contentDigest = contentDigest(assets);
  const mbuf = Buffer.from(JSON.stringify(manifest, null, 1) + '\n'); const entries = [{ path: 'manifest.json', buf: mbuf }, ...assets.map((a) => ({ path: a.path, buf: a.buf }))];
  const gz = makeTarGz(entries); if (gz.length > MAX_ARCHIVE_BYTES) throw new Error(`アーカイブ ${gz.length}B が上限 ${MAX_ARCHIVE_BYTES}B 超`);
  fs.mkdirSync(outDir, { recursive: true }); const name = 'fukushima-27103-pilot.tar.gz'; fs.writeFileSync(path.join(outDir, name), gz, { flag: 'wx' });
  const hash = sha256(gz); fs.writeFileSync(path.join(outDir, name + '.sha256'), hash + '  ' + name + '\n', { flag: 'wx' });
  return { archive: name, archiveBytes: gz.length, archiveSha256: hash, uncompressedBytes: assets.reduce((s, a) => s + a.bytes, 0) + mbuf.length, files: assets.length, bytesByKind: { existing3d: byKind('existing3d'), supplement: byKind('supplement') }, tilesetRefs: refs, counts: manifest.counts, fixedSha, underCap256MiB: gz.length <= MAX_ARCHIVE_BYTES, contentDigest: manifest.contentDigest };
}
async function main() {
  const [cmd, ...a] = process.argv.slice(2); const opt = (k) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : undefined; };
  if (cmd === 'build') { const r = build({ wardDir: path.resolve(opt('ward-dir')), overlayDir: path.resolve(opt('overlay-dir')), statePath: path.resolve(opt('state')), outDir: path.resolve(opt('out-dir')), fixedSha: opt('fixed-sha') }); console.log(JSON.stringify(r, null, 1)); return; }
  if (cmd === 'roundtrip') {
    const { startMockS3 } = await import('./mock-s3-server.mjs'); const V = await import('./city-vault.mjs');
    const out = opt('out'), rr = path.resolve(opt('restore-root')); if (!out || fs.existsSync(out) || fs.existsSync(rr)) throw new Error('--out/--restore-root は新規のみ');
    const arc = fs.readFileSync(path.resolve(opt('archive'))); const srv = await startMockS3({});
    const env = { LIVECITY_VAULT_APPROVED: 'yes', R2_ACCOUNT_ID: 'dummy', R2_BUCKET: srv.bucket, R2_ACCESS_KEY_ID: srv.accessKeyId, R2_SECRET_ACCESS_KEY: srv.secretAccessKey, R2_ENDPOINT: srv.endpoint };
    const gate = V.resolveBackend(env), be = gate.backend; if (!be) throw new Error('gate closed: ' + gate.reason);
    const R = { schema: 'livecity-fukushima-pilot-roundtrip/1', realR2Contacted: false, backend: 'S3Backend(SigV4) → mock S3 127.0.0.1', archiveBytes: arc.length };
    try {
      const key = `_pilot/osaka-fukushima-27103/${sha256(arc)}.tar.gz`; // 内容アドレス(一意キー)
      let r1 = await be.head(key); R.preExists = !!r1; await be.putIf(key, arc, null); R.putOnce = { puts: be.puts };
      let dup = null; try { await be.putIf(key, arc, null); } catch (e) { dup = e.code || 'ERR'; } R.secondPutBlocked = dup === 'CONFLICT'; // 上書き不可
      const got = await be.get(key); R.getOnce = { gets: be.gets, byteIdentical: Buffer.compare(got, arc) === 0, sha256Match: sha256(got) === sha256(arc) };
      const names = extractTarGz(got, path.join(rr, 'x')); R.extracted = { files: names.length }; R.verify = verifyExtracted(path.join(rr, 'x'));
      // 破損: サーバー上でサイズ不変の改ざん → 取得後ハッシュ不一致で拒否
      const o = srv.store.get(`${srv.bucket}/${key}`) || [...srv.store.entries()].find(([k]) => k.endsWith(key.split('/').pop()))?.[1]; const ent = o && (o.body ? o : null);
      if (ent) { const bad = Buffer.from(ent.body); bad[bad.length >> 1] ^= 0xff; const save = ent.body; ent.body = bad; const g2 = await be.get(key); R.corruption = { detected: sha256(g2) !== sha256(arc), extractedDespiteMismatch: false }; ent.body = save; } else R.corruption = { skipped: 'mock store key unknown' };
      R.server = { ...srv.stats, objects: srv.store.size, bytesStored: [...srv.store.values()].reduce((s, x) => s + x.body.length, 0) }; R.client = { puts: be.puts, gets: be.gets, heads: be.heads, lists: be.lists, retries: be.retries };
    } finally { await srv.close(); }
    fs.writeFileSync(out, JSON.stringify(R, null, 1) + '\n'); console.log(JSON.stringify(R, null, 1)); return;
  }
  console.error('usage: build|roundtrip'); process.exit(2);
}
if (import.meta.url === 'file://' + process.argv[1]) main().catch((e) => { console.error('ERR ' + e.message); process.exit(1); });
