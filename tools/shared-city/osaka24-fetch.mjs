#!/usr/bin/env node
// Mission 250: 回収済み osaka24.bin を取得・検証して public/osaka24.bin に置く(再現可能手順)。実行時の外部依存を避けるためビルド成果物へ同梱する。
//   node tools/shared-city/osaka24-fetch.mjs --url <URL もしくはローカルパス> --sha256 <期待ハッシュ> [--out public/osaka24.bin]
// 認証ページ(HTML)・ハッシュ不一致・検査不合格は保存しない。認証の回避はしない(ログイン済み環境から取得するかファイルを指定)。
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { verifyBin } from './osaka24-connect.mjs';
const a = process.argv.slice(2), opt = (k) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : undefined; };
const src = opt('url'), want = (opt('sha256') || '').toLowerCase(), out = path.resolve(opt('out') || 'public/osaka24.bin');
if (!src || !want) { console.error('必須: --url と --sha256(台帳/PR80 記載のハッシュ)'); process.exit(2); }
const buf = /^https?:/.test(src) ? Buffer.from(await (async () => { const r = await fetch(src); if (!r.ok) { console.error('HTTP ' + r.status + '（認証が必要な場合はファイルを直接指定）'); process.exit(1); } return r.arrayBuffer(); })()) : fs.readFileSync(src);
const got = crypto.createHash('sha256').update(buf).digest('hex');
if (got !== want) { console.error('SHA256 不一致: ' + got); process.exit(1); }
const v = verifyBin(buf); if (v.problems.length) { console.error('検査不合格: ' + v.problems.join(' / ')); process.exit(1); }
fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, buf);
console.log(`OK ${v.count}棟 / 24区 / ${v.bytes} bytes -> ${out}\n同梱して配信するには .gitignore の public/osaka24.bin を外してコミット(出典: 国土交通省 PLATEAU、利用条件の確認は所有者)。`);
