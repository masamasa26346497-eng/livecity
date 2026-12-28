// 福島区の実データを「ローカル模擬 S3 サーバー + S3Backend(SigV4)」経由で保存→別ディレクトリへ復元→全件ハッシュ照合。集計のみ出力(座標/ID/形状なし)。
// ローカルFSバックエンドは使わない。実R2へは接続しない(endpoint は 127.0.0.1 のみ、資格情報はダミー)。
// node tools/shared-city/vault-s3-demo.mjs --work temp/ward-run/fukushima --restore-root /tmp/vault-s3-restore --out <new.json>
import fs from 'node:fs'; import path from 'node:path';
import * as V from './city-vault.mjs'; import { startMockS3 } from './mock-s3-server.mjs';
const a = process.argv.slice(2), opt = (k) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : undefined; };
const work = path.resolve(opt('work')), rr = path.resolve(opt('restore-root')), out = opt('out');
if (!out || fs.existsSync(out)) { console.error('--out は新規ファイルのみ'); process.exit(2); }
if (fs.existsSync(rr)) { console.error('restore-root は未作成であること'); process.exit(2); }
const raw = path.join(work, 'cache-bldg'), ovl = path.join(work, 'overlay-merged'), NSB = opt('ns') || 'osaka-fukushima', NSR = NSB + '/raw', NSP = NSB + '/processed';
const srv = await startMockS3({ pageSize: 5 });
const env = { LIVECITY_VAULT_APPROVED: 'yes', R2_ACCOUNT_ID: 'dummy', R2_BUCKET: srv.bucket, R2_ACCESS_KEY_ID: srv.accessKeyId, R2_SECRET_ACCESS_KEY: srv.secretAccessKey, R2_ENDPOINT: srv.endpoint };
const gate = V.resolveBackend(env), be = gate.backend; if (!be) { console.error('gate closed: ' + gate.reason); await srv.close(); process.exit(1); }
const R = { schema: 'livecity-vault-s3-demo/1', realR2Contacted: false, backend: 'S3Backend(SigV4) → mock S3 127.0.0.1', gateMode: gate.mode, localFsBackendUsed: false };
const snap = () => ({ ...srv.stats }), delta = (b) => Object.fromEntries(Object.entries(srv.stats).map(([k, v]) => [k, v - b[k]]));
const same = (d1, d2) => { const A = V.scanDir(d1).files, B = V.scanDir(d2).files; return { files: A.length, identical: A.length === B.length && A.every((f, i) => f.path === B[i].path && f.sha256 === B[i].sha256 && f.bytes === B[i].bytes) }; };
try {
  R.dryRunNoBackend = { stats: snap(), plan: await V.plan({ backend: null, ns: NSR, srcDir: raw }) }; R.dryRunNoBackend.serverContacted = srv.stats.put + srv.stats.get + srv.stats.head + srv.stats.list > 0;
  let b = snap(); const p1 = await V.push({ backend: be, ns: NSR, version: 'plateau2025-v1', srcDir: raw }); R.push_raw = { put: p1.put, reused: p1.reused, server: delta(b) };
  b = snap(); const p2 = await V.push({ backend: be, ns: NSP, version: 'ovl-v1', srcDir: ovl }); R.push_overlay = { put: p2.put, reused: p2.reused, server: delta(b) };
  R.activate = await V.activate({ backend: be, ns: NSP, version: 'ovl-v1' }); await V.activate({ backend: be, ns: NSR, version: 'plateau2025-v1' });
  b = snap(); const t1 = await V.push({ backend: be, ns: NSR, version: 'plateau2025-v1', srcDir: raw }), t2 = await V.push({ backend: be, ns: NSP, version: 'ovl-v1', srcDir: ovl }); R.duplicateRun = { rawPutDelta: t1.put, overlayPutDelta: t2.put, serverPutDelta: delta(b).put };
  b = snap(); const t3 = await V.push({ backend: be, ns: NSR, version: 'plateau2025-v2-samecontent', srcDir: raw }); R.sameContentNewVersion = { put: t3.put, reused: t3.reused, serverPutDelta: delta(b).put, note: 'manifest のみ新規(内容アドレスで重複排除)' };
  R.verify = { raw: (await V.verify({ backend: be, ns: NSR, version: 'plateau2025-v1' })).ok, overlay: (await V.verify({ backend: be, ns: NSP, version: 'ovl-v1' })).ok };
  fs.mkdirSync(rr, { recursive: true }); b = snap();
  const r1 = await V.restore({ backend: be, ns: NSP, version: 'ovl-v1', destDir: path.join(rr, 'overlay-merged') }), r2 = await V.restore({ backend: be, ns: NSR, version: 'plateau2025-v1', destDir: path.join(rr, 'cache-bldg') });
  R.restore = { overlay: { ...same(ovl, path.join(rr, 'overlay-merged')) }, raw: { ...same(raw, path.join(rr, 'cache-bldg')) }, server: delta(b) };
  // 復元側の破損試験(サーバー上のオブジェクトをサイズ不変で改ざん)
  const man = JSON.parse((await be.get(`${NSP}/versions/ovl-v1.json`)).toString()), f0 = man.files.find((f) => f.bytes > 2), key = `${NSP}/objects/${f0.sha256.slice(0, 2)}/${f0.sha256}`;
  const orig = srv.store.get(key).body, bad = Buffer.from(orig); bad[0] ^= 0xff; srv.store.get(key).body = bad;
  let refused = null; try { await V.restore({ backend: be, ns: NSP, version: 'ovl-v1', destDir: path.join(rr, 'corrupt') }); } catch (e) { refused = true; }
  R.corruption = { deepVerifyOk: (await V.verify({ backend: be, ns: NSP, version: 'ovl-v1' })).ok, restoreRefused: !!refused, destCreated: fs.existsSync(path.join(rr, 'corrupt')) };
  const fx = await V.push({ backend: be, ns: NSP, version: 'ovl-v1-repair', srcDir: ovl }); R.corruption.repairPut = fx.put; R.corruption.afterRepairVerifyOk = (await V.verify({ backend: be, ns: NSP, version: 'ovl-v1' })).ok;
  R.serverTotals = { ...srv.stats, objects: srv.store.size, bytesStored: [...srv.store.values()].reduce((s, o) => s + o.body.length, 0) }; R.clientOps = { puts: be.puts, gets: be.gets, heads: be.heads, lists: be.lists, retries: be.retries, bytesPut: be.bytesPut };
  R.restoredOverlayDir = path.join(rr, 'overlay-merged'); // 実パスは JSON に残さない
  delete R.restoredOverlayDir;
} finally { await srv.close(); }
fs.writeFileSync(out, JSON.stringify(R, null, 1) + '\n'); console.log(JSON.stringify(R, null, 1));
