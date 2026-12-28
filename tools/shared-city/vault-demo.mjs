// 福島区の実データ(temp/ward-run/fukushima: 元 PLATEAU GML キャッシュ + 生成 overlay)でローカル模擬ストレージの全シナリオを実測する。集計のみ出力(座標/ID/形状なし)。
// node tools/shared-city/vault-demo.mjs --work temp/ward-run/fukushima --store /tmp/vault-store --restore-root /tmp/vault-restore --out <new.json>
import fs from 'node:fs'; import path from 'node:path';
import * as V from './city-vault.mjs';
const a = process.argv.slice(2), opt = (k) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : undefined; };
const work = path.resolve(opt('work')), store = path.resolve(opt('store')), rr = path.resolve(opt('restore-root')), out = opt('out');
if (!out || fs.existsSync(out)) { console.error('--out は新規ファイルのみ'); process.exit(2); }
if (fs.existsSync(store) || fs.existsSync(rr)) { console.error('store/restore-root は空(未作成)であること'); process.exit(2); }
const NSR = 'osaka-fukushima/raw', NSP = 'osaka-fukushima/processed', raw = path.join(work, 'cache-bldg'), ovl = path.join(work, 'overlay-merged');
const be = new V.LocalBackend(store), R = { schema: 'livecity-vault-demo/1', realR2Contacted: false, network: 'none (ローカルFSのみ)', gate: V.resolveBackend({}) }; const t = async (n, f) => { const s = Date.now(), r = await f(); R[n] = { ...r, ms: Date.now() - s }; return r; };
const ops = () => ({ puts: be.puts, gets: be.gets, heads: be.heads, lists: be.lists, bytesPut: be.bytesPut });
R.dryRun = { raw: await V.plan({ backend: be, ns: NSR, srcDir: raw }), processed: await V.plan({ backend: be, ns: NSP, srcDir: ovl }), storeCreatedByDryRun: fs.existsSync(store) };
await t('push1_raw', async () => await V.push({ backend: be, ns: NSR, version: 'plateau2025-v1', srcDir: raw, meta: { source: 'PLATEAU 大阪市2025 CityGML v5 (mission79 lock)' } }));
await t('push1_processed', async () => await V.push({ backend: be, ns: NSP, version: 'ovl-v1', srcDir: ovl, meta: { release: '2026-11-18.0' } }));
R.activate1 = await V.activate({ backend: be, ns: NSP, version: 'ovl-v1' }); R.ops_after_first = ops();
const o1 = ops(); R.push_twice = { raw: await V.push({ backend: be, ns: NSR, version: 'plateau2025-v1', srcDir: raw, meta: { source: 'PLATEAU 大阪市2025 CityGML v5 (mission79 lock)' } }), putsDelta: be.puts - o1.puts };
// 版2 = 版1 + 1 ファイル追加 + 1 ファイル変更(差分保存の実測)。元 overlay は変更せず別ディレクトリへ複製。
const v2 = path.join(rr + '-src-v2'); fs.cpSync(ovl, v2, { recursive: true }); fs.writeFileSync(path.join(v2, 'NOTE.txt'), 'v2 marker'); const mf = path.join(v2, 'manifest.json'); fs.writeFileSync(mf, fs.readFileSync(mf, 'utf8').replace(/\s*$/, '') + '\n');
R.plan_v2 = await V.plan({ backend: be, ns: NSP, srcDir: v2 });
// 失敗注入: push 途中で例外 → 版は確定せず、ポインタは旧版のまま、旧版は検証 OK
be.failAfterPuts = be.puts + 1; let failed = null; try { await V.push({ backend: be, ns: NSP, version: 'ovl-v2', srcDir: v2 }); } catch (e) { failed = e.message; } be.failAfterPuts = null;
R.failure = { error: failed, v2Committed: !!await be.head(`${NSP}/versions/ovl-v2.json`), journalLeft: !!await be.head(`${NSP}/journal/ovl-v2.json`), currentAfterFail: (await V.current(be, NSP)).version, v1Verify: (await V.verify({ backend: be, ns: NSP, version: 'ovl-v1' })).ok };
R.resume = await V.push({ backend: be, ns: NSP, version: 'ovl-v2', srcDir: v2 }); R.activate2 = await V.activate({ backend: be, ns: NSP, version: 'ovl-v2' });
R.rollback = await V.rollback({ backend: be, ns: NSP }); R.currentAfterRollback = (await V.current(be, NSP)).version; R.reactivate2 = await V.activate({ backend: be, ns: NSP, version: 'ovl-v2' }); R.rollback2 = await V.rollback({ backend: be, ns: NSP });
// 別ディレクトリへ復元(検証付き)→ 元と全ファイル一致
fs.mkdirSync(rr, { recursive: true });
const rest = await V.restore({ backend: be, ns: NSP, version: 'ovl-v1', destDir: path.join(rr, 'overlay') }), restRaw = await V.restore({ backend: be, ns: NSR, version: 'plateau2025-v1', destDir: path.join(rr, 'cache-bldg') });
const same = (d1, d2) => { const A = V.scanDir(d1).files, B = V.scanDir(d2).files; return A.length === B.length && A.every((f, i) => f.path === B[i].path && f.sha256 === B[i].sha256); };
R.restore = { overlay: rest, raw: restRaw, overlayIdentical: same(ovl, path.join(rr, 'overlay')), rawIdentical: same(raw, path.join(rr, 'cache-bldg')) };
// 破損試験: オブジェクト 1 つのバイトを書き換え(サイズ不変)→ verify 検出 / restore 拒否(復元先を作らない) / push で自己修復
const man = JSON.parse(await be.get(`${NSP}/versions/ovl-v1.json`)); const f0 = man.files.find((f) => f.bytes > 8), p0 = path.join(store, `${NSP}/objects/${f0.sha256.slice(0, 2)}/${f0.sha256}`);
const bytes = fs.readFileSync(p0); bytes[0] ^= 0xff; fs.writeFileSync(p0, bytes);
const shallow = await V.verify({ backend: be, ns: NSP, version: 'ovl-v1', deep: false }), deep = await V.verify({ backend: be, ns: NSP, version: 'ovl-v1' }); let refused = null; try { await V.restore({ backend: be, ns: NSP, version: 'ovl-v1', destDir: path.join(rr, 'corrupt-restore') }); } catch (e) { refused = e.message; }
let actFail = null; try { await V.activate({ backend: be, ns: NSP, version: 'ovl-v1' }); } catch (e) { actFail = e.message; }
R.corruption = { sizePreserving: true, shallowVerifyOk: shallow.ok, deepVerifyOk: deep.ok, deepErrors: deep.errors.length, restoreRefused: !!refused, destCreated: fs.existsSync(path.join(rr, 'corrupt-restore')), activateRefused: !!actFail, currentUnchanged: (await V.current(be, NSP)).version };
const pl = await V.plan({ backend: be, ns: NSP, srcDir: ovl, deep: true }); R.corruption.planDetected = pl.corruptExisting.length; const fix = await V.push({ backend: be, ns: NSP, version: 'ovl-v1-repair', srcDir: ovl }); R.corruption.repairPush = { put: fix.put, repaired: fix.repairedCorrupt }; R.corruption.afterRepairVerifyOk = (await V.verify({ backend: be, ns: NSP, version: 'ovl-v1' })).ok;
// 承認なし/設定なし → 書込ゲート
R.gates = { noEnv: V.resolveBackend({}).mode, approvedButNoConfig: V.resolveBackend({ LIVECITY_VAULT_APPROVED: 'yes' }).mode, approvedAndConfigured: V.resolveBackend({ LIVECITY_VAULT_APPROVED: 'yes', R2_ACCOUNT_ID: 'x', R2_BUCKET: 'x', R2_ACCESS_KEY_ID: 'x', R2_SECRET_ACCESS_KEY: 'x' }).mode };
// 秘密様ファイル混入の拒否
const bad = rr + '-bad'; fs.mkdirSync(bad); fs.writeFileSync(path.join(bad, '.env'), 'X=1'); let denied = null; try { await V.push({ backend: be, ns: NSP, version: 'bad', srcDir: bad }); } catch (e) { denied = e.message; } R.secretDenied = !!denied;
const list = await be.list('osaka-fukushima'); const sz = (pre) => V.scanDir(store).files.filter((f) => f.path.startsWith(pre)).reduce((s, f) => s + f.bytes, 0);
R.storeMeasured = { objects: list.length, rawBytes: sz('osaka-fukushima/raw'), processedBytes: sz('osaka-fukushima/processed') }; R.ops_total = ops();
fs.writeFileSync(out, JSON.stringify(R, null, 1) + '\n'); console.log(JSON.stringify({ failure: R.failure, resume: R.resume, corruption: R.corruption, restore: { a: R.restore.overlayIdentical, b: R.restore.rawIdentical }, push_twice: R.push_twice, store: R.storeMeasured }, null, 1));
