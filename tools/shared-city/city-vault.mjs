// Issue #75 第8段階: 非公開 R2 互換の「版別・内容アドレス・差分保存」と復元。実R2/外部通信は一切しない(このビルドにネットワーク実装は無い)。
//  レイアウト(S3 互換キー): <ns>/objects/<sha256 先頭2>/<sha256>   内容アドレス(版をまたいで重複排除=差分保存)
//                          <ns>/versions/<v>.json                  版 manifest(全ファイルの path/sha256/bytes。これが書かれて初めて「確定」)
//                          <ns>/journal/<v>.json                   アップロード途中記録(再開用。確定前のみ)
//                          <ns>/current.json                       可変ポインタ(切替・切戻し。history を内包し単一CASで更新。旧 history.json は読取互換のみ)
//  不変条件: 全オブジェクトを再取得して sha256 検証した後にだけ版 manifest を書く / ポインタは確定済み+検証済みの版にしか向けない /
//            版 manifest は不変(同一内容の再実行は no-op、別内容は拒否) / 失敗時は旧版・旧ポインタ不変。
//  書込ゲート: 実バックエンドは LIVECITY_VAULT_APPROVED=yes と必要設定名が全て揃わない限り resolveBackend が書込を拒否(既定は dry-run)。
// CLI: node tools/shared-city/city-vault.mjs plan|push|verify|restore|activate|rollback ...  (--help)
import { S3Backend } from './s3-client.mjs';
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { fileURLToPath } from 'node:url';
export const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
export const safeSeg = (s) => typeof s === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(s) && !s.includes('..');
export const safeNs = (ns) => typeof ns === 'string' && ns.split('/').length <= 3 && ns.split('/').every(safeSeg);
const safeRel = (p) => typeof p === 'string' && p && !p.startsWith('/') && !/(^|\/)\.\.(\/|$)/.test(p) && !p.includes('\\') && !p.includes('\0');
export const REQUIRED_CONFIG = ['R2_ACCOUNT_ID', 'R2_BUCKET', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY']; // 設定「名」のみ。値は読まない/出さない
// 公開禁止の拡張子・名前(秘密/鍵/環境)。保存対象に混入したら push 拒否。
const DENY = /(^|\/)(\.env[^/]*|\.git(\/|$)|node_modules(\/|$))|\.(pem|key|p12|pfx)$/i;

export class VaultConflict extends Error { constructor(key) { super('CONFLICT: 並行更新を検出(ポインタ ' + key + ' が読込後に変更された)。何も書かずに中止'); this.code = 'CONFLICT'; } }
/** S3 互換の最小バックエンド(put/get/head/list)。ローカルFS模擬。put は tmp→rename で原子的。 */
export class LocalBackend {
  constructor(dir) { this.dir = path.resolve(dir); this.puts = 0; this.gets = 0; this.heads = 0; this.lists = 0; this.bytesPut = 0; this.failAfterPuts = null; }
  _p(key) { if (!safeRel(key)) throw new Error('unsafe key'); const p = path.join(this.dir, key); if (path.relative(this.dir, p).startsWith('..')) throw new Error('unsafe key'); return p; }
  put(key, buf) { if (this.failAfterPuts != null && this.puts >= this.failAfterPuts) throw new Error('INJECTED put failure'); const p = this._p(key); fs.mkdirSync(path.dirname(p), { recursive: true }); const t = p + '.tmp-' + process.pid + '-' + this.puts; fs.writeFileSync(t, buf); fs.renameSync(t, p); this.puts++; this.bytesPut += buf.length; }
  get(key) { this.gets++; const p = this._p(key); return fs.existsSync(p) ? fs.readFileSync(p) : null; }
  getTagged(key) { const b = this.get(key); return b ? { buf: b, tag: sha256(b) } : null; }
  putIf(key, buf, expectTag) { const cur = this.getTagged(key); if ((cur ? cur.tag : null) !== (expectTag ?? null)) throw new VaultConflict(key); this.put(key, buf); } // 単一プロセス内は await を挟まないので原子的
  head(key) { this.heads++; const p = this._p(key); return fs.existsSync(p) ? { bytes: fs.statSync(p).size } : null; }
  list(prefix) { this.lists++; const out = [], base = this._p(prefix.replace(/\/$/, '') || '.'); const w = (d) => { for (const e of fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }) : []) { const q = path.join(d, e.name); e.isDirectory() ? w(q) : out.push(path.relative(this.dir, q).split(path.sep).join('/')); } }; w(base); return out; }
}
/** バックエンド選択(書込ゲート): 既定/承認なし/設定不足は backend=null で「通信なし dry-run のみ」。承認+設定が揃い endpoint が loopback のときだけ S3Backend を返す(ローカルS3互換サーバー試験用)。
 *  外部 endpoint(既定の R2 URL を含む)は LIVECITY_VAULT_ALLOW_REMOTE=yes が無い限り blocked。値(鍵)は読み出しても出力しない。 */
export function resolveBackend(env = process.env) {
  const approved = env.LIVECITY_VAULT_APPROVED === 'yes', missing = REQUIRED_CONFIG.filter((k) => !env[k]);
  if (!approved) return { backend: null, mode: 'dry-run-only', reason: 'LIVECITY_VAULT_APPROVED=yes が未設定(書込は承認が必要)', missingConfig: missing };
  if (missing.length) return { backend: null, mode: 'dry-run-only', reason: '必要な設定名が不足', missingConfig: missing };
  const endpoint = env.R2_ENDPOINT || `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`;
  try { const backend = new S3Backend({ endpoint, bucket: env.R2_BUCKET, accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY }); return { backend, mode: 'ready-loopback', reason: 'loopback endpoint(ローカルS3互換サーバー)', missingConfig: [] }; }
  catch (e) { return { backend: null, mode: 'blocked', reason: e.message, missingConfig: [] }; }
}

export function scanDir(srcDir) { // 全ファイルを path 昇順でハッシュ。秘密様ファイルは拒否。
  const files = [], denied = []; const w = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : 1)) { const p = path.join(d, e.name), rel = path.relative(srcDir, p).split(path.sep).join('/'); if (e.isSymbolicLink()) { denied.push(rel + ' (symlink)'); continue; } if (e.isDirectory()) { if (DENY.test(rel + '/')) { denied.push(rel); continue; } w(p); } else { if (DENY.test(rel)) { denied.push(rel); continue; } const b = fs.readFileSync(p); files.push({ path: rel, sha256: sha256(b), bytes: b.length }); } } }; w(srcDir); return { files, denied };
}
const objKey = (ns, h) => `${ns}/objects/${h.slice(0, 2)}/${h}`, verKey = (ns, v) => `${ns}/versions/${v}.json`, jrnKey = (ns, v) => `${ns}/journal/${v}.json`;
const manifestHash = (m) => sha256(Buffer.from(JSON.stringify({ ...m, createdAt: undefined })));
const readJ = async (be, key) => { const b = await be.get(key); if (!b) return null; try { return JSON.parse(b.toString('utf8')); } catch { return { __corrupt: true }; } };

/** plan: 通信なし。何を置く/再利用するか。deep=既存オブジェクトを再ハッシュして破損検出(破損は「再アップロード対象」)。 */
export async function plan({ backend, ns, srcDir, deep = false }) {
  if (!safeNs(ns)) throw new Error('unsafe ns'); const { files, denied } = scanDir(srcDir); const byHash = new Map(); for (const f of files) if (!byHash.has(f.sha256)) byHash.set(f.sha256, f);
  const reuse = [], put = [], corrupt = [];
  for (const [h, f] of byHash) { const key = objKey(ns, h), hd = backend ? await backend.head(key) : null; let ok = !!hd && hd.bytes === f.bytes; if (ok && deep) { const b = await backend.get(key); ok = !!b && sha256(b) === h; } if (hd && !ok) corrupt.push(key); (ok ? reuse : put).push(f); }
  const sum = (a) => a.reduce((s, f) => s + f.bytes, 0);
  return { ns, files: files.length, uniqueObjects: byHash.size, totalBytes: sum(files), toPut: put.length, toPutBytes: sum(put), reused: reuse.length, reusedBytes: sum(reuse), corruptExisting: corrupt, denied, estimate: { classA_PUT: put.length + 2, classB_GET_HEAD_verify: byHash.size + 2, note: '実測: ファイル数・バイト数。Class A/B は R2 の操作区分に当てはめた算術(未契約・未接続のため請求実績ではない)' } };
}
/** push: 版を作る。再開可能(journal)・冪等。全オブジェクトを再取得検証してから版 manifest を書く。ポインタは動かさない(activate が別)。 */
export async function push({ backend, ns, version, srcDir, meta = {}, deep = true }) {
  if (!safeNs(ns) || !safeSeg(version)) throw new Error('unsafe ns/version'); const { files, denied } = scanDir(srcDir); if (denied.length) throw new Error('保存対象に秘密/禁止ファイルあり: ' + denied.slice(0, 3).join(','));
  const m = { schema: 'livecity-vault-version/1', ns, version, files, meta, objects: new Set(files.map((f) => f.sha256)).size, bytes: files.reduce((s, f) => s + f.bytes, 0), publishable: false, createdAt: new Date().toISOString() };
  const ex = await readJ(backend, verKey(ns, version)); if (ex) { if (ex.__corrupt) throw new Error('既存版 manifest が破損: 上書きしない'); if (manifestHash(ex) === manifestHash(m)) return { status: 'noop-already-committed', version, put: 0 }; throw new Error('版 ' + version + ' は確定済みで内容が異なる(版は不変。別の版名を使うこと)'); }
  const jr = await readJ(backend, jrnKey(ns, version)); const resumed = !!(jr && !jr.__corrupt); const p0 = backend.puts;
  await backend.put(jrnKey(ns, version), Buffer.from(JSON.stringify({ version, startedAt: jr && jr.startedAt || m.createdAt, expectObjects: m.objects })));
  const seen = new Set(); let put = 0, reused = 0, repaired = 0;
  for (const f of files) { if (seen.has(f.sha256)) continue; seen.add(f.sha256); const key = objKey(ns, f.sha256), hd = await backend.head(key); if (hd && hd.bytes === f.bytes) { if (!deep) { reused++; continue; } const b = await backend.get(key); if (b && sha256(b) === f.sha256) { reused++; continue; } repaired++; } const buf = fs.readFileSync(path.join(srcDir, f.path)); if (sha256(buf) !== f.sha256) throw new Error('取得中に元ファイルが変化: ' + f.path); await backend.put(key, buf); put++; }
  const bad = []; for (const h of seen) { const b = await backend.get(objKey(ns, h)); if (!b || sha256(b) !== h) bad.push(h.slice(0, 12)); } if (bad.length) throw new Error('保存後検証に失敗(版は確定しない): ' + bad.slice(0, 3).join(','));
  try { await backend.putIf(verKey(ns, version), Buffer.from(JSON.stringify(m, null, 1) + '\n'), null); } // 確定: 条件付き新規作成(If-None-Match:*)。同一ns/版名への並行確定で後着が先着を上書きしない
  catch (e) {
    if (e.code !== 'CONFLICT') throw e;
    const w = await readJ(backend, verKey(ns, version)); // 先に確定した者がいる: 同内容なら冪等、異内容は競合
    if (w && !w.__corrupt && manifestHash(w) === manifestHash(m)) return { status: 'noop-already-committed', version, put, raceResolved: true };
    throw new VaultConflict(verKey(ns, version));
  }
  return { status: 'committed', version, resumed, put, reused, repairedCorrupt: repaired, files: files.length, bytes: m.bytes, putOps: backend.puts - p0 };
}
export async function verify({ backend, ns, version, deep = true }) {
  const m = await readJ(backend, verKey(ns, version)); if (!m || m.__corrupt) return { ok: false, errors: ['版 manifest が無い/破損: ' + version] };
  const errs = []; const seen = new Set(); for (const f of m.files) { if (!safeRel(f.path)) { errs.push('不正パス'); continue; } if (seen.has(f.sha256)) continue; seen.add(f.sha256); const key = objKey(ns, f.sha256), hd = await backend.head(key); if (!hd) { errs.push('欠落: ' + f.sha256.slice(0, 12)); continue; } if (hd.bytes !== f.bytes) { errs.push('サイズ不一致: ' + f.sha256.slice(0, 12)); continue; } if (deep) { const b = await backend.get(key); if (!b || sha256(b) !== f.sha256) errs.push('hash 不一致(破損): ' + f.sha256.slice(0, 12)); } }
  return { ok: errs.length === 0, version, files: m.files.length, objects: seen.size, errors: errs };
}
/** restore: 検証付きで destDir へ。全件検証後に rename で確定(失敗時 destDir は作られない)。destDir が既存なら拒否。 */
export async function restore({ backend, ns, version, destDir }) {
  const m = await readJ(backend, verKey(ns, version)); if (!m || m.__corrupt) throw new Error('版 manifest が無い/破損'); const dest = path.resolve(destDir); if (fs.existsSync(dest)) throw new Error('復元先が既に存在(上書きしない)'); const tmp = dest + '.restoring-' + process.pid;
  try { for (const f of m.files) { if (!safeRel(f.path)) throw new Error('不正パス'); const b = await backend.get(objKey(ns, f.sha256)); if (!b) throw new Error('欠落: ' + f.path); if (sha256(b) !== f.sha256 || b.length !== f.bytes) throw new Error('破損検出: ' + f.path); const o = path.join(tmp, f.path); fs.mkdirSync(path.dirname(o), { recursive: true }); fs.writeFileSync(o, b); } fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.renameSync(fs.existsSync(tmp) ? tmp : (fs.mkdirSync(tmp, { recursive: true }), tmp), dest); } catch (e) { fs.rmSync(tmp, { recursive: true, force: true }); throw e; }
  return { restored: true, files: m.files.length, bytes: m.bytes, version };
}
// 可変ポインタ: current.json 1 つだけを条件付き書込(CAS: If-Match / If-None-Match)で更新する。履歴は current.json の `history` に含めるので、
// 「現行」と「履歴」は単一 PUT で原子的に変わる(途中失敗しても直前版を失わない)。旧形式(history.json 別ファイル)は読取互換: current に history が無ければ history.json を初期値にする(以後 history.json は更新しない)。
const readTagged = async (be, key) => { const r = await be.getTagged(key); if (!r) return { obj: null, tag: null }; try { return { obj: JSON.parse(r.buf.toString('utf8')), tag: r.tag }; } catch { return { obj: { __corrupt: true }, tag: r.tag }; } };
const readPointer = async (be, ns) => {
  const c = await readTagged(be, `${ns}/current.json`), cur = c.obj; let h;
  if (cur && !cur.__corrupt && Array.isArray(cur.history)) h = cur.history.slice();
  else { const lh = await readTagged(be, `${ns}/history.json`); h = Array.isArray(lh.obj) ? lh.obj.slice() : []; }
  return { cur, tag: c.tag, history: h };
};
const putCurrent = (be, ns, body, tag) => be.putIf(`${ns}/current.json`, Buffer.from(JSON.stringify(body)), tag);
export async function history(backend, ns) { return (await readPointer(backend, ns)).history; }
export async function activate({ backend, ns, version }) {
  const r = await verify({ backend, ns, version }); if (!r.ok) throw new Error('検証失敗のため切替しない: ' + r.errors.slice(0, 2).join(' | '));
  const { cur, tag, history: h } = await readPointer(backend, ns); if (cur && cur.version === version) return { switched: false, reason: '既に現行' };
  if (cur && !cur.__corrupt) h.push({ version: cur.version, switchedAwayAt: new Date().toISOString() });
  await putCurrent(backend, ns, { version, switchedAt: new Date().toISOString(), cacheControl: 'max-age=60, must-revalidate', history: h }, tag); // 単一 CAS
  return { switched: true, from: cur && cur.version || null, to: version };
}
export async function rollback({ backend, ns }) {
  const { cur, tag, history: h } = await readPointer(backend, ns); const prev = h[h.length - 1]; if (!prev) throw new Error('rollback 先なし');
  const r = await verify({ backend, ns, version: prev.version }); if (!r.ok) throw new Error('旧版が不完全で rollback 不可'); h.pop();
  await putCurrent(backend, ns, { version: prev.version, rolledBackFrom: cur && cur.version, switchedAt: new Date().toISOString(), cacheControl: 'max-age=60, must-revalidate', history: h }, tag);
  return { rolledBack: true, from: cur && cur.version, to: prev.version };
}
export const current = async (backend, ns) => readJ(backend, `${ns}/current.json`);

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const a = process.argv.slice(2), cmd = a[0], opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
  const gate = resolveBackend(); let out;
  try {
    const store = opt('store'); const ns = opt('ns'), version = opt('version');
    if (!store && cmd !== 'plan') { console.error('usage: city-vault.mjs plan|push|verify|restore|activate|rollback --store <localDir> --ns <ns> [--version v] [--src dir] [--dest dir]\n実R2は未接続。--store はローカル模擬ストレージのみ。gate: ' + JSON.stringify(gate)); process.exit(2); }
    const be = !store ? null : store === 's3' ? gate.backend : new LocalBackend(store); if (!be && cmd !== 'plan') { console.error('ERROR: 書込ゲートが閉じています: ' + gate.reason); process.exit(1); }
    if (cmd === 'plan') out = await plan({ backend: be, ns, srcDir: opt('src'), deep: a.includes('--deep') });
    else if (cmd === 'push') out = await push({ backend: be, ns, version, srcDir: opt('src') });
    else if (cmd === 'verify') out = await verify({ backend: be, ns, version });
    else if (cmd === 'restore') out = await restore({ backend: be, ns, version, destDir: opt('dest') });
    else if (cmd === 'activate') out = await activate({ backend: be, ns, version });
    else if (cmd === 'rollback') out = await rollback({ backend: be, ns });
    else { console.error('unknown cmd'); process.exit(2); }
    console.log(JSON.stringify(out, null, 1)); if (out.ok === false) process.exit(1);
  } catch (e) { console.error('ERROR: ' + e.message); process.exit(1); }
}
