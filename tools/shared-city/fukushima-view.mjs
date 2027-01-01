#!/usr/bin/env node
// 福島区27103 非公開パイロット: R2保存済みアーカイブ → 厳格検証 → 原子的有効化 → 127.0.0.1限定の読取専用ビュー。
// 実R2へは接続しない(S3Backend は loopback のみ許可。このツールに R2 資格情報・URL を渡す経路はない)。
// ブラウザへ渡るのは localhost の本体HTMLと /ext-3dtiles/・/__lc_data/ のみ(秘密・R2 URL なし)。出力は匿名集計のみ。
//   restore --archive <tar.gz> --active-root <dir(git追跡外, 新規/既存)> [--expect-sha256 H] [--out agg.json]
//   restore --mock-s3 ...(fukushima-view-demo.mjs が使用)
//   view    --active-root <dir> [--port N] [--check-only]
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib'; import crypto from 'node:crypto';
import { sha256, contentDigest, MAX_ARCHIVE_BYTES } from './fukushima-pilot.mjs';
import { createMainServer } from './serve-main.mjs';
import { discoverLocalWards, toServerWards } from './local-wards.mjs';
import { loadRegistry } from './ward24.mjs';
import { checkOverlayDir } from '../lib/local-overlay.js';

export const EXPECT = Object.freeze({
  schema: 'livecity-fukushima-pilot/1', wardCode: '27103', pin: '161abb967f8277ef2d0527eef5e2f1412b873ac6',
  existingBuildings: 13412, glb: 31, overlayBuildings: 324, chunks: 13, supplementVersion: '2026-11-18.0',
});
export const LIMITS = Object.freeze({ archiveBytes: 24 * 1024 * 1024, uncompressedBytes: 128 * 1024 * 1024, fileBytes: 64 * 1024 * 1024, entries: 1000, ratio: 40 });
const NAME_OK = /^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/;
const ALLOW_PREFIX = ['existing3d/', 'supplement/'];
const ALLOW_TOP = new Set(['manifest.json', 'existing3d/tileset.json', 'existing3d/source.json', 'existing3d/build-report.json', 'supplement/manifest.json']);
export const KEY_RE = /^_pilot\/osaka-fukushima-27103\/53106534584-1-[0-9a-f]{12}\.tar\.gz$/;
const fail = (code, msg) => Object.assign(new Error(msg), { code });

/** メモリ上の厳格 tar.gz 読取: 展開上限・通常ファイルのみ・重複/不正パス/リンク拒否。ディスクへは何も書かない。 */
export function parseArchive(buf, limits = LIMITS) {
  if (!Buffer.isBuffer(buf) || buf.length === 0 || buf.length > Math.min(limits.archiveBytes, MAX_ARCHIVE_BYTES)) throw fail('archive-size', 'アーカイブサイズが範囲外');
  let tar; try { tar = zlib.gunzipSync(buf, { maxOutputLength: limits.uncompressedBytes }); } catch (e) { throw fail('gunzip', '解凍失敗または解凍上限超過'); }
  if (tar.length / buf.length > limits.ratio) throw fail('ratio', '圧縮率が異常(展開爆弾の疑い)');
  const files = new Map(); let off = 0, total = 0, ended = false;
  while (off + 512 <= tar.length) {
    const h = tar.subarray(off, off + 512); if (h.every((x) => x === 0)) { ended = true; break; }
    const str = (a, l) => h.subarray(a, a + l).toString('utf8').replace(/\0.*$/s, '');
    const want = parseInt(str(148, 8).trim() || '-1', 8); let sum = 0; for (let i = 0; i < 512; i++) sum += (i >= 148 && i < 156) ? 32 : h[i]; if (sum !== want) throw fail('header-checksum', 'tar ヘッダ不正');
    const type = String.fromCharCode(h[156] || 48); if (type !== '0') throw fail('non-regular', '通常ファイル以外(リンク/ディレクトリ等)を拒否: type ' + type);
    const name = (str(345, 155) ? str(345, 155) + '/' : '') + str(0, 100), size = parseInt(str(124, 12).trim() || '0', 8);
    if (!Number.isInteger(size) || size < 0 || size > limits.fileBytes) throw fail('file-size', 'ファイルサイズ不正/上限超過');
    if (!NAME_OK.test(name) || name.split('/').some((s) => s === '.' || s === '..') || !(name === 'manifest.json' || ALLOW_PREFIX.some((p) => name.startsWith(p)))) throw fail('bad-path', '不正/許可外パス拒否');
    if (files.has(name)) throw fail('duplicate', '重複エントリ拒否');
    if (files.size >= limits.entries) throw fail('entries', 'エントリ数上限超過');
    total += size; if (total > limits.uncompressedBytes) throw fail('total-size', '展開後合計が上限超過');
    if (off + 512 + size > tar.length) throw fail('truncated', 'tar 切断');
    files.set(name, Buffer.from(tar.subarray(off + 512, off + 512 + size))); off += 512 + Math.ceil(size / 512) * 512;
  }
  if (!ended) throw fail('no-trailer', 'tar 終端なし(切断/破損)');
  return files;
}

/** manifest・各ハッシュ・固定版/区/件数・build-report・tileset 参照整合性・overlay 契約を検査(全てメモリ上)。集計のみ返す。 */
export function verifyAssets(files, expect = EXPECT) {
  const J = (n) => { const b = files.get(n); if (!b) throw fail('missing', '必須ファイル欠落: ' + n); try { return JSON.parse(b.toString('utf8')); } catch { throw fail('json', 'JSON 不正: ' + n); } };
  const man = J('manifest.json');
  if (man.schema !== expect.schema || man.wardCode !== expect.wardCode) throw fail('identity', '版/区が固定値と不一致');
  if (man.private !== true || man.publishable !== false || man.adopted !== 0) throw fail('rights', '権利ゲート(private/publishable=false/採用0)不一致');
  if (man.generator?.fixedSha !== expect.pin) throw fail('pin', '生成PIN(固定SHA)が不一致');
  const listed = new Map((man.files || []).map((f) => [f.path, f])); if (listed.size !== (man.files || []).length) throw fail('manifest-dup', 'manifest に重複パス');
  const onDisk = new Set([...files.keys()].filter((k) => k !== 'manifest.json'));
  if (onDisk.size !== listed.size || [...onDisk].some((k) => !listed.has(k))) throw fail('file-set', 'manifest とファイル集合が不一致(未登録/欠落)');
  let hashOk = 0; for (const [p, f] of listed) { const b = files.get(p); if (b.length !== f.bytes || sha256(b) !== f.sha256) throw fail('hash', 'ハッシュ/サイズ不一致'); hashOk++; }
  if (contentDigest((man.files || []).map((f) => ({ path: f.path, sha256: f.sha256 }))) !== man.contentDigest) throw fail('digest', 'contentDigest 不一致');
  for (const n of ALLOW_TOP) if (!files.has(n)) throw fail('missing', '必須ファイル欠落: ' + n);
  const c = man.counts || {}; const src = J('existing3d/source.json'), br = J('existing3d/build-report.json'), ts = J('existing3d/tileset.json'), ov = J('supplement/manifest.json');
  if (String(src.wardCode) !== expect.wardCode) throw fail('source-ward', 'source.json の区コード不一致');
  if (c.existingBuildings !== expect.existingBuildings || br.totals?.buildings !== expect.existingBuildings) throw fail('existing-count', '既存棟数が13,412でない');
  if (c.chunksTotal !== expect.chunks || c.chunksDone !== expect.chunks) throw fail('chunks', 'チャンク数不一致');
  if (ov.schema !== 'livecity-supplement-layer-v1' || ov.tileSize !== 200 || ov.publishable !== false) throw fail('overlay-contract', 'overlay 契約/権利不一致');
  if (c.overlayBuildings !== expect.overlayBuildings || ov.counts?.buildings !== expect.overlayBuildings) throw fail('overlay-count', '補完件数が324でない');
  if (ov.source?.version !== expect.supplementVersion || man.sources?.supplement?.version !== expect.supplementVersion) throw fail('overlay-version', '補完の版が固定版でない');
  // tileset 参照整合性
  const uris = []; (function rec(n) { const u = n.content?.uri ?? n.content?.url; if (u) uris.push(u); (n.children || []).forEach(rec); })(ts.root);
  let glb = 0; for (const u of uris) { if (/^[a-z]+:|^\/|\.\./i.test(u)) throw fail('ref-escape', 'tileset 参照がパス逸脱'); if (!files.has('existing3d/' + u)) throw fail('ref-missing', 'tileset 参照先欠落'); if (u.endsWith('.glb')) glb++; }
  const isGlb = (k) => /^existing3d\/(tiles|lod)\/[^/]+\.glb$/.test(k), tilesOnDisk = [...files.keys()].filter(isGlb).length, referenced = new Set(uris.map((u) => 'existing3d/' + u));
  const unref = [...files.keys()].filter((k) => isGlb(k) && !referenced.has(k)).length;
  if (glb !== expect.glb || tilesOnDisk !== expect.glb || unref !== 0) throw fail('glb', 'GLB 件数/未参照が不一致');
  // overlay タイル: 全ファイルが存在し建物合計=324
  let ovB = 0; for (const t of ov.tiles) { const j = JSON.parse((files.get('supplement/' + t.file) || (() => { throw fail('overlay-tile-missing', 'overlay タイル欠落'); })()).toString('utf8')); ovB += (j.buildings || []).length; }
  if (ovB !== expect.overlayBuildings) throw fail('overlay-tile-sum', 'overlay タイル内建物合計が324でない');
  return { files: listed.size, hashOk, existingBuildings: br.totals.buildings, glb, tilesetRefs: uris.length, overlayBuildings: ovB, overlayTiles: ov.tiles.length, publishable: false, contentDigest: man.contentDigest, pin: man.generator.fixedSha };
}

const wr = (root, rel, buf) => { const d = path.join(root, rel); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, buf, { flag: 'wx', mode: 0o644 }); };
/** 検証完了後のみ有効化: staging に書く→ディスク上で再検証→新規名へ rename(既存は上書きしない)→ACTIVE.json を tmp+rename。 */
export function activate(archiveBuf, activeRoot, { expectSha256 = null, expect = EXPECT, cwd = process.cwd() } = {}) {
  checkOverlayDir(activeRoot, cwd);
  const asha = sha256(archiveBuf); if (expectSha256 && asha !== expectSha256) throw fail('archive-sha', 'アーカイブ sha256 が期待値と不一致');
  const files = parseArchive(archiveBuf); const agg = verifyAssets(files, expect);
  fs.mkdirSync(activeRoot, { recursive: true }); const name = 'fukushima-27103-' + asha.slice(0, 12), final = path.join(activeRoot, name);
  if (fs.existsSync(final)) throw fail('exists', '同名の有効化済みディレクトリが既にある(上書き禁止)');
  const stage = fs.mkdtempSync(path.join(activeRoot, '.staging-'));
  try {
    for (const [p, b] of files) { if (p === 'manifest.json') continue; if (p.startsWith('existing3d/')) wr(stage, 'localroot/pc23/fukushima-a1/' + p.slice(11), b); else wr(stage, 'overlay/' + p.slice(11), b); }
    // ディスク上再検証(書込後に各 sha256 を再計算)
    const man = JSON.parse(files.get('manifest.json').toString('utf8')); for (const f of man.files) { const rel = f.path.startsWith('existing3d/') ? 'localroot/pc23/fukushima-a1/' + f.path.slice(11) : 'overlay/' + f.path.slice(11); if (sha256(fs.readFileSync(path.join(stage, rel))) !== f.sha256) throw fail('post-write', '書込後ハッシュ不一致'); }
    wr(stage, 'VERIFIED.json', Buffer.from(JSON.stringify({ schema: 'livecity-fukushima-view/1', archiveSha256: asha, ...agg, verifiedAt: new Date().toISOString() }, null, 1) + '\n'));
    fs.renameSync(stage, final);
  } catch (e) { fs.rmSync(stage, { recursive: true, force: true }); throw e; }
  const tmp = path.join(activeRoot, '.ACTIVE.tmp-' + process.pid); fs.writeFileSync(tmp, JSON.stringify({ dir: name, archiveSha256: asha }) + '\n'); fs.renameSync(tmp, path.join(activeRoot, 'ACTIVE.json'));
  return { dir: name, archiveSha256: asha, archiveBytes: archiveBuf.length, ...agg };
}

/** 有効化済みディレクトリを読取専用ビュー用に再検証して返す(VERIFIED.json と実ファイルの sha256 を再確認)。 */
export function loadActive(activeRoot, { cwd = process.cwd() } = {}) {
  checkOverlayDir(activeRoot, cwd);
  const ptr = JSON.parse(fs.readFileSync(path.join(activeRoot, 'ACTIVE.json'), 'utf8')); if (!/^fukushima-27103-[0-9a-f]{12}$/.test(ptr.dir)) throw fail('pointer', 'ACTIVE.json 不正');
  const dir = path.join(activeRoot, ptr.dir), ver = JSON.parse(fs.readFileSync(path.join(dir, 'VERIFIED.json'), 'utf8'));
  if (ver.publishable !== false || ver.archiveSha256.slice(0, 12) !== ptr.dir.slice(-12)) throw fail('verified', 'VERIFIED 不一致');
  const ovDir = path.join(dir, 'overlay'), manifest = JSON.parse(fs.readFileSync(path.join(ovDir, 'manifest.json'), 'utf8')); const tiles = {};
  for (const t of manifest.tiles) tiles[t.file] = JSON.parse(fs.readFileSync(path.join(ovDir, t.file), 'utf8'));
  const reg = loadRegistry(path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..'));
  const d = discoverLocalWards({ tilesRoot: path.join(dir, 'localroot'), layersRoot: null, registry: reg }), lwards = toServerWards(d);
  return { dir, ver, manifest, tiles, lwards, discovery: { adopted: d.adopted.length, rejected: d.rejected.length } };
}
export function startView(activeRoot, { port = 0, log = [], cesiumDir = null } = {}) {
  const a = loadActive(activeRoot); if (a.lwards.length !== 1 || a.lwards[0].id !== 'fukushima') throw fail('not-adopted', '本体が福島区の既存3Dを採用しなかった');
  const { srv } = createMainServer({ log, capture: true, overlay: { manifest: a.manifest, tiles: a.tiles }, localWards: a.lwards, deriveMeta: true, cesiumDir });
  return new Promise((res) => srv.listen(port, '127.0.0.1', () => res({ srv, port: srv.address().port, active: a })));
}

async function main() {
  const [cmd, ...a] = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
  if (cmd === 'restore') {
    const r = activate(fs.readFileSync(path.resolve(opt('archive'))), path.resolve(opt('active-root')), { expectSha256: opt('expect-sha256', null) });
    if (opt('out')) fs.writeFileSync(path.resolve(opt('out')), JSON.stringify(r, null, 1) + '\n', { flag: 'wx' }); console.log(JSON.stringify(r, null, 1)); return;
  }
  if (cmd === 'view') {
    const root = path.resolve(opt('active-root')); if (a.includes('--check-only')) { const x = loadActive(root); console.log(JSON.stringify({ ok: x.lwards.length === 1, ...x.discovery, overlayBuildings: x.manifest.counts?.buildings, publishable: x.manifest.publishable })); return; }
    const { srv, port } = await startView(root, { port: +opt('port', 8791), cesiumDir: process.env.LC_CESIUM_DIR || null });
    console.log('非公開・この PC のみ(127.0.0.1)。Ctrl+C で停止:\n  http://127.0.0.1:' + port + '/mission37g-osaka-24ward-mvp.html?ext45=1&wardgroups=1&supplement=1\n権利: publishable=false(ライセンス/ODbL未確認)。外部公開・アップロードしません。'); void srv; return;
  }
  console.error('usage: restore|view'); process.exit(2);
}
if (process.argv[1] && import.meta.url === 'file://' + path.resolve(process.argv[1])) main().catch((e) => { console.error('ERR ' + (e.code || '') + ' ' + e.message); process.exit(1); });
