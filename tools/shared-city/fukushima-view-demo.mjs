#!/usr/bin/env node
// 福島 非公開ビュー経路の通し検証(模擬S3 127.0.0.1・ダミー認証のみ。実R2非接続)。
//   アーカイブを R2 と同じキー形式で模擬S3へ置く → workflow と同じ条件(prefix LIST 最大2・厳格キー形式・サイズ一致・GET1回・sha12)で取得
//   → fukushima-view.activate(厳格検証→原子的有効化)→ startView(127.0.0.1)で配信確認。匿名集計のみ出力。
//   node tools/shared-city/fukushima-view-demo.mjs --archive <tar.gz> --active-root <新規dir> --out <新規json> [--browser-out <新規json>]
import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http'; import cp from 'node:child_process';
import { startMockS3 } from './mock-s3-server.mjs'; import * as V from './city-vault.mjs'; import { sha256 } from './fukushima-pilot.mjs'; import { activate, startView, KEY_RE } from './fukushima-view.mjs';
const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const out = opt('out'), root = path.resolve(opt('active-root') || ''), arch = opt('archive'); if (!out || !arch || !opt('active-root') || fs.existsSync(out) || fs.existsSync(root)) { console.error('usage: --archive --active-root(新規) --out(新規)'); process.exit(2); }
const get = (p, port) => new Promise((res, rej) => http.get({ host: '127.0.0.1', port, path: p }, (r) => { const c = []; r.on('data', (d) => c.push(d)); r.on('end', () => res({ status: r.statusCode, body: Buffer.concat(c) })); }).on('error', rej));
const arc = fs.readFileSync(path.resolve(arch)), srv = await startMockS3({}); const R = { schema: 'livecity-fukushima-view-demo/1', realR2Contacted: false, backend: 'S3Backend(SigV4) → mock S3 127.0.0.1(ダミー認証)', archiveBytes: arc.length };
try {
  const env = { LIVECITY_VAULT_APPROVED: 'yes', R2_ACCOUNT_ID: 'dummy', R2_BUCKET: srv.bucket, R2_ACCESS_KEY_ID: srv.accessKeyId, R2_SECRET_ACCESS_KEY: srv.secretAccessKey, R2_ENDPOINT: srv.endpoint };
  const be = V.resolveBackend(env).backend; if (!be) throw new Error('gate closed');
  const key = `_pilot/osaka-fukushima-27103/53106534584-1-${sha256(arc).slice(0, 12)}.tar.gz`; await be.putIf(key, arc, null);
  // --- workflow(view)と同じ手順: 対象prefixのみLIST(最大2)、1件かつ厳密キー形式・サイズ一致のときだけ GET 1回、sha12検査 ---
  const listed = await be.list('_pilot/osaka-fukushima-27103'); const mine = listed.filter((k) => k.startsWith('_pilot/osaka-fukushima-27103/53106534584-1-'));
  R.list = { matched: mine.length, cap2: mine.length <= 2, keyFormatOk: mine.length === 1 && KEY_RE.test(mine[0]) };
  if (mine.length !== 1 || !KEY_RE.test(mine[0])) throw new Error('stop: 実在確認できない/複数件');
  const hd = await be.head(mine[0]); R.sizeMatchesHead = hd.bytes === arc.length; if (!R.sizeMatchesHead) throw new Error('stop: size');
  const g0 = be.gets, got = await be.get(mine[0]); R.get = { gets: be.gets - g0, sha12Ok: sha256(got).slice(0, 12) === mine[0].slice(-19, -7) };
  if (!R.get.sha12Ok) throw new Error('stop: sha12');
  const act = activate(got, root, { expectSha256: sha256(arc) }); R.activate = act;
  // 2回目の有効化は上書き不可
  try { activate(got, root); R.secondActivateBlocked = false; } catch (e) { R.secondActivateBlocked = e.code === 'exists'; }
  R.stagingLeft = fs.readdirSync(root).filter((n) => n.startsWith('.staging-')).length;
  // --- 127.0.0.1 限定の読取専用ビュー ---
  const v = await startView(root, { port: 0 }); const port = v.port;
  try {
    const bound = v.srv.address(); R.view = { boundAddress: bound.address, loopbackOnly: bound.address === '127.0.0.1', adopted: v.active.discovery.adopted, rejected: v.active.discovery.rejected };
    const idx = JSON.parse((await get('/ext-3dtiles/index.json', port)).body.toString()); R.view.indexHasFukushima = JSON.stringify(idx).includes('fukushima');
    const html = await get('/mission37g-osaka-24ward-mvp.html?ext45=1&supplement=1', port); R.view.htmlStatus = html.status;
    const txt = html.body.toString(); R.view.htmlHasR2OrSecret = /r2\.cloudflarestorage|R2_SECRET|R2_ACCESS|AKIA[0-9A-Z]{8}/.test(txt);
    const ts = await get('/ext-3dtiles/fukushima/tileset.json', port), src = await get('/ext-3dtiles/fukushima/source.json', port); R.view.tilesetStatus = ts.status; R.view.sourceStatus = src.status;
    R.view.traversal = (await get('/ext-3dtiles/fukushima/..%2f..%2fetc/passwd', port)).status; R.view.post = await new Promise((res) => { const q = http.request({ host: '127.0.0.1', port, method: 'POST', path: '/' }, (r) => { r.resume(); res(r.statusCode); }); q.end(); });
  } finally { v.srv.close(); }
  if (opt('browser-out')) { // 本体で既存+補完を同時表示・実クリック(verify-ward-same-scene: startView と同じ discover/serve 経路)
    const lr = path.join(root, JSON.parse(fs.readFileSync(path.join(root, 'ACTIVE.json'), 'utf8')).dir);
    const r = cp.spawnSync('node', ['tools/supplement/verify-ward-same-scene.mjs', '--ward', 'fukushima', '--local-root', path.join(lr, 'localroot'), '--overlay-dir', path.join(lr, 'overlay'), '--samples', opt('samples', '18'), '--existing-clicks', '5', '--out', path.resolve(opt('browser-out'))], { encoding: 'utf8', timeout: 900000 });
    R.browser = { exit: r.status, out: path.basename(opt('browser-out')) };
  }
  R.server = { ...srv.stats, objects: srv.store.size }; R.client = { puts: be.puts, gets: be.gets, heads: be.heads, lists: be.lists, retries: be.retries };
} finally { await srv.close(); }
fs.writeFileSync(out, JSON.stringify(R, null, 1) + '\n', { flag: 'wx' }); console.log(JSON.stringify(R, null, 1));
