// R2/CDN 導入準備(ローカル専用・実R2へは一切接続しない。認証情報も扱わない)。S3 互換オブジェクトストアの「キー配置」をローカルディレクトリで再現し、
//   plan   : dry-run(何を置くか/公開ゲート/容量/ヘッダ契約を JSON で出す。ファイルは書かない)
//   stage  : ローカル staging ディレクトリへ immutable asset + 版 manifest を書く(公開ゲート未承認なら既定で拒否 --allow-unapproved-local でローカル試験のみ可)
//   switch : 可変ポインタ(<area>/current.json)を新版へ原子的に切替(tmp→rename)。切替前に全 asset の存在/sha256/件数を検証。履歴を残す
//   rollback: 直前の版へポインタを戻す(旧版 asset は immutable で残っている前提。残っていなければ拒否)
//   verify : staging の全オブジェクトを再ハッシュし、キー(内容ハッシュ)・allowlist・未登録ファイルの混入を検査
// 使い方: node tools/shared-city/r2-layout.mjs <cmd> [--out <dir>] [--version <v>] [--allow-unapproved-local]
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { buildUrlMap, sha256 } from './lib.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..'), PUB = path.join(ROOT, 'public');

// 公開許可済み kind の allowlist(それ以外は inventory にも載せない=fail closed)。新しい kind は明示的に追加するまで遮断される。
export const ALLOW_KINDS = ['glb-detail', 'glb-coarse', 'ids', 'attrs', 'layer', 'tileset', 'meta', 'lod0']; // tileset/meta/lod0: 既存本体(ext45)が読む tileset.json・source/build-report・遠景 LOD0(第6段階で明示追加。他 kind は従来どおり遮断)
export const CONTENT_TYPE = { '.glb': 'model/gltf-binary', '.json': 'application/json', '.svg': 'image/svg+xml' };
export const IMMUTABLE_CC = 'public, max-age=31536000, immutable', MUTABLE_CC = 'public, max-age=60, must-revalidate';
// 推奨 CORS(設定案。実バケットには適用しない)。ローカル検証の * とは別に、本番は許可オリジンを限定する。
export const CORS_PROPOSAL = (origins) => [{ AllowedOrigins: origins, AllowedMethods: ['GET', 'HEAD'], AllowedHeaders: ['Range', 'If-None-Match'], ExposeHeaders: ['ETag', 'Content-Length', 'Content-Range', 'Accept-Ranges'], MaxAgeSeconds: 86400 }];

/** 公開ゲート: manifest.rights.publish が "approved" で始まらない限り blocked(fail closed)。 */
export function publishGate(manifest) { const p = manifest && manifest.rights && manifest.rights.publish; const ok = typeof p === 'string' && /^approved\b/i.test(p); return { ok, reason: ok ? 'approved' : 'rights.publish が承認されていない(' + String(p).slice(0, 60) + ')' }; }
/** 安全なキー: area/version は英数・-_. のみ。.. や区切り文字を含むものは拒否。 */
export const safeSeg = (s) => typeof s === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(s) && !s.includes('..');
export const objectKey = (area, version, url) => `${area}/${version}/${url}`; // url = a/<kind>/<hash16>.<ext>

export function loadMaster(pub = PUB) {
  const manifest = JSON.parse(fs.readFileSync(path.join(pub, 'shared-city-pilot/manifest.json'), 'utf8'));
  const map = buildUrlMap(manifest, { tilesDir: path.join(pub, 'mission37b-3dtiles/osaka-sumiyoshi-9tile'), layersDir: path.join(pub, 'mission37c-layers/osaka-sumiyoshi-9tile') });
  map.set('/' + manifest.overview.url, { file: path.join(pub, 'shared-city-pilot/overview.svg'), sha256: manifest.overview.sha256, bytes: manifest.overview.bytes });
  return { manifest, map };
}
/** inventory: allowlist 内の asset のみ。キー・サイズ・ヘッダ契約を持つ。 */
export function buildInventory({ manifest, map }) {
  const items = [], rejected = [];
  const all = [...manifest.assets.map((a) => ({ kind: a.kind, url: a.url, sha256: a.sha256, bytes: a.bytes })), ...(manifest.overview ? [{ kind: 'overview', url: manifest.overview.url, sha256: manifest.overview.sha256, bytes: manifest.overview.bytes }] : [])];
  for (const a of all) {
    if (!(ALLOW_KINDS.includes(a.kind) || a.kind === 'overview')) { rejected.push({ url: a.url, kind: a.kind, why: 'allowlist 外の kind' }); continue; }
    const e = map.get('/' + a.url); if (!e) { rejected.push({ url: a.url, why: 'ファイル解決不能' }); continue; }
    if (!a.url.startsWith('a/' + a.kind + '/') || !a.url.includes(a.sha256.slice(0, 16))) { rejected.push({ url: a.url, why: 'URL が内容ハッシュ規約に不一致' }); continue; }
    const ext = path.extname(a.url); items.push({ kind: a.kind, url: a.url, file: e.file, sha256: a.sha256, bytes: a.bytes, headers: { 'Content-Type': CONTENT_TYPE[ext] || 'application/octet-stream', 'Cache-Control': IMMUTABLE_CC, 'Access-Control-Allow-Origin': '(bucket CORS で許可オリジンに限定)' } });
  }
  return { items, rejected };
}
export function capacity(items) { const by = {}; let bytes = 0; for (const i of items) { by[i.kind] = by[i.kind] || { n: 0, bytes: 0 }; by[i.kind].n++; by[i.kind].bytes += i.bytes; bytes += i.bytes; } return { objects: items.length, bytes, byKind: by }; }
/** 24区外挿(推定)。measured=住吉実測、assumed=仮定。係数は引数で明示し、結果に「推定」と記録する。 */
export function extrapolate(cap, { wards = 24, scale = 58, versionsKept = 3, sessionsPerMonth = 10000, getsPerSession = 23, cacheHit = 0.9 } = {}) {
  const bytes = cap.bytes * scale, objects = Math.ceil(cap.objects * scale), storedGB = bytes * versionsKept / 1e9;
  const classB = sessionsPerMonth * getsPerSession * (1 - cacheHit);
  return { kind: 'ESTIMATE(推定。住吉実測×scale。scale は #68 の棟数比で未検証)', measured: { sumiyoshiObjects: cap.objects, sumiyoshiBytes: cap.bytes }, assumptions: { wards, scale, versionsKept, sessionsPerMonth, getsPerSession, cacheHit }, objectsPerVersion: objects, bytesPerVersion: bytes, storedGBAllVersions: +storedGB.toFixed(2), classA_putPerFullUpload: objects, classB_perMonth_afterCdn: Math.round(classB), note: '単価・無料枠は要再確認(R2_CDN_PLAN.md)。実R2未接続のため実測 cache hit は無い' };
}

const writeAtomic = (file, data) => { const tmp = file + '.tmp-' + process.pid; fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(tmp, data); fs.renameSync(tmp, file); };
const mpath = (dir, area, v) => path.join(dir, area, 'versions', v + '.json'), ptr = (dir, area) => path.join(dir, area, 'current.json'), hist = (dir, area) => path.join(dir, area, 'history.json');
export function stage({ dir, master, version, allowUnapprovedLocal = false }) {
  const { manifest } = master, area = manifest.area, v = version || manifest.version; if (!safeSeg(area) || !safeSeg(v)) throw new Error('unsafe area/version');
  const gate = publishGate(manifest); if (!gate.ok && !allowUnapprovedLocal) throw new Error('公開ゲート未承認のため stage 拒否: ' + gate.reason);
  const inv = buildInventory(master); if (inv.rejected.length) throw new Error('inventory に拒否項目: ' + JSON.stringify(inv.rejected.slice(0, 3)));
  let put = 0, skip = 0; for (const it of inv.items) { const buf = fs.readFileSync(it.file); if (sha256(buf) !== it.sha256) throw new Error('hash 不一致(元ファイルが manifest と異なる): ' + it.url); const dst = path.join(dir, objectKey(area, v, it.url)); if (fs.existsSync(dst) && sha256(fs.readFileSync(dst)) === it.sha256) { skip++; continue; } writeAtomic(dst, buf); put++; }
  const vm = { ...manifest, version: v, _staged: { localOnly: true, publishGate: gate, objects: inv.items.length } }; writeAtomic(mpath(dir, area, v), JSON.stringify(vm, null, 1) + '\n');
  return { area, version: v, put, skipped: skip, objects: inv.items.length, localOnly: true, publishGate: gate };
}
export function verify({ dir, area, version }) {
  if (!safeSeg(area) || !safeSeg(version)) throw new Error('unsafe area/version'); const vm = JSON.parse(fs.readFileSync(mpath(dir, area, version), 'utf8')); const expected = new Map(); for (const a of vm.assets) expected.set(a.url, a); if (vm.overview) expected.set(vm.overview.url, { ...vm.overview, kind: 'overview' });
  const errs = [], base = path.join(dir, area, version);
  for (const [url, a] of expected) { if (!(ALLOW_KINDS.includes(a.kind) || a.kind === 'overview')) { errs.push('allowlist 外: ' + url); continue; } const f = path.join(dir, objectKey(area, version, url)); if (!fs.existsSync(f)) { errs.push('欠落: ' + url); continue; } if (sha256(fs.readFileSync(f)) !== a.sha256) errs.push('hash 不一致: ' + url); }
  const present = []; const walk = (d) => { for (const e of fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }) : []) { const p = path.join(d, e.name); e.isDirectory() ? walk(p) : present.push(path.relative(base, p).split(path.sep).join('/')); } }; walk(base);
  for (const p of present) if (!expected.has(p)) errs.push('未登録(未公開データ混入の疑い): ' + p);
  return { ok: errs.length === 0, expected: expected.size, present: present.length, errors: errs };
}
export function switchTo({ dir, area, version }) {
  const r = verify({ dir, area, version }); if (!r.ok) throw new Error('検証失敗のため切替しない: ' + r.errors.slice(0, 3).join(' | '));
  let h = []; try { h = JSON.parse(fs.readFileSync(hist(dir, area), 'utf8')); } catch {} let cur = null; try { cur = JSON.parse(fs.readFileSync(ptr(dir, area), 'utf8')); } catch {}
  if (cur && cur.version === version) return { switched: false, reason: '既に現行', version };
  if (cur) h.push({ version: cur.version, switchedAwayAt: new Date().toISOString() }); writeAtomic(hist(dir, area), JSON.stringify(h, null, 1) + '\n');
  const mhash = sha256(fs.readFileSync(mpath(dir, area, version))); writeAtomic(ptr(dir, area), JSON.stringify({ version, manifestSha256: mhash, manifestKey: `${area}/versions/${version}.json`, switchedAt: new Date().toISOString(), headers: { 'Cache-Control': MUTABLE_CC } }, null, 1) + '\n'); // 単一オブジェクト PUT = 原子的
  return { switched: true, from: cur && cur.version, to: version };
}
export function rollback({ dir, area }) {
  let h = []; try { h = JSON.parse(fs.readFileSync(hist(dir, area), 'utf8')); } catch {} const prev = h[h.length - 1]; if (!prev) throw new Error('rollback 先なし');
  const r = verify({ dir, area, version: prev.version }); if (!r.ok) throw new Error('旧版が不完全で rollback 不可: ' + r.errors.slice(0, 2).join(' | '));
  const cur = JSON.parse(fs.readFileSync(ptr(dir, area), 'utf8')); h.pop(); writeAtomic(hist(dir, area), JSON.stringify(h, null, 1) + '\n');
  writeAtomic(ptr(dir, area), JSON.stringify({ version: prev.version, manifestSha256: sha256(fs.readFileSync(mpath(dir, area, prev.version))), manifestKey: `${area}/versions/${prev.version}.json`, switchedAt: new Date().toISOString(), rolledBackFrom: cur.version, headers: { 'Cache-Control': MUTABLE_CC } }, null, 1) + '\n');
  return { rolledBack: true, from: cur.version, to: prev.version };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const a = process.argv.slice(2), cmd = a[0], opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
  const master = loadMaster(), area = master.manifest.area, dir = path.resolve(opt('out', '/tmp/shared-city-r2-staging')); let out;
  try {
    if (cmd === 'plan') { const inv = buildInventory(master), cap = capacity(inv.items); out = { dryRun: true, noNetwork: true, area, version: master.manifest.version, publishGate: publishGate(master.manifest), objects: inv.items.length, rejected: inv.rejected, capacity: cap, extrapolation24: extrapolate(cap), cacheContract: { immutableAssets: IMMUTABLE_CC, mutablePointer: MUTABLE_CC }, corsProposal: CORS_PROPOSAL(['https://<production-domain>', 'https://<preview-domain>']), sampleKeys: inv.items.slice(0, 3).map((i) => objectKey(area, master.manifest.version, i.url)) }; }
    else if (cmd === 'stage') out = stage({ dir, master, version: opt('version'), allowUnapprovedLocal: a.includes('--allow-unapproved-local') });
    else if (cmd === 'verify') out = verify({ dir, area, version: opt('version', master.manifest.version) });
    else if (cmd === 'switch') out = switchTo({ dir, area, version: opt('version', master.manifest.version) });
    else if (cmd === 'rollback') out = rollback({ dir, area });
    else { console.error('usage: r2-layout.mjs plan|stage|verify|switch|rollback [--out dir] [--version v] [--allow-unapproved-local]'); process.exit(2); }
    console.log(JSON.stringify(out, null, 1));
  } catch (e) { console.error('ERROR: ' + e.message); process.exit(1); }
}
