#!/usr/bin/env node
// Mission 251: 既存Cesium本体(mission37g)の静的配信バンドルを再現可能に作る。実データ(PLATEAU 3D Tiles / osaka24.bin / 補完候補)は含めない。
//   node tools/cloud/pack-viewer-bundle.mjs [--out temp/viewer-bundle] [--bin <osaka24.bin> --sha256 <期待ハッシュ>] [--tar]
// --bin を付けると、ハッシュ一致 + verifyBin 合格のときだけ <out>/osaka24.bin に隣接配置する(不合格は失敗)。補完候補(Candidates.json)は受け付けない。
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { execFileSync } from 'node:child_process';
import { copyFacilities, copyPhotoIndex, findForbidden } from './facilities-pack.mjs';
import { verifyBin } from '../shared-city/osaka24-connect.mjs';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const a = process.argv.slice(2), opt = (k) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : undefined; };
const OUT = path.resolve(opt('out') || path.join(ROOT, 'temp/viewer-bundle'));
const HTML = 'mission37g-osaka-24ward-mvp.html';
const EXCLUDE_TOP = new Set(['map-data', '__test__', 'mission37b-3dtiles', 'mission37h-3dtiles', 'mission38e-3dtiles', 'mission40j-3dtiles', 'local-config.js', 'osaka24.bin']);
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
for (const n of fs.readdirSync(path.join(ROOT, 'public'))) {
  if (EXCLUDE_TOP.has(n) || /^osaka_3d_buildings/.test(n) || /\.local\.json$/.test(n) || /^\./.test(n)) continue;
  fs.cpSync(path.join(ROOT, 'public', n), path.join(OUT, n), { recursive: true });
}
const CODE_ONLY = a.includes('--code-only'); // 出典/提供条件が不明な場合用: 施設・写真索引を含めないコードのみ版
const facilities = CODE_ONLY ? null : copyFacilities(path.join(ROOT, 'public'), OUT), photos = CODE_ONLY ? null : copyPhotoIndex(path.join(ROOT, 'public'), OUT);
fs.writeFileSync(path.join(OUT, 'index.html'), `<!doctype html><meta charset="utf-8"><title>Live City viewer bundle</title><meta http-equiv="refresh" content="0;url=/${HTML}?nobuiltin=1&ext45=1&lod2=1&lod2ov=1"><a href="/${HTML}?nobuiltin=1&ext45=1&lod2=1&lod2ov=1">Live City(出典: 国土交通省 Project PLATEAU。加工して作成)</a>`);
let bin = { present: false };
if (opt('bin')) {
  const want = (opt('sha256') || '').toLowerCase(); if (!want) { console.error('--bin には --sha256 が必須'); process.exit(2); }
  const buf = fs.readFileSync(path.resolve(opt('bin')));
  const got = crypto.createHash('sha256').update(buf).digest('hex');
  if (got !== want) { console.error('SHA256 不一致: ' + got); process.exit(1); }
  const v = verifyBin(buf); if (v.problems.length) { console.error('bin 検査不合格: ' + v.problems.join(' / ')); process.exit(1); }
  fs.writeFileSync(path.join(OUT, 'osaka24.bin'), buf); bin = { present: true, count: v.count, bytes: v.bytes, sha256: got };
}
const files = []; (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); e.isDirectory() ? walk(p) : files.push(p); } })(OUT);
const bad = findForbidden(files.filter((f) => !/osaka24\.bin$/.test(f)), OUT);
if (bad.length) { console.error('混入禁止ファイル: ' + bad.slice(0, 5).join(', ')); process.exit(1); }
if (files.some((f) => /Candidates/i.test(f))) { console.error('補完候補が混入'); process.exit(1); }
const manifest = { schema: 'livecity-viewer-bundle-v1', html: HTML, bin, facilities, photos, codeOnly: CODE_ONLY, containsRealTiles: false, containsSupplement: false, files: files.map((f) => ({ p: path.relative(OUT, f), sha256: crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex') })) };
fs.writeFileSync(path.join(OUT, 'BUNDLE-MANIFEST.json'), JSON.stringify(manifest, null, 1));
if (a.includes('--tar')) execFileSync('tar', ['-czf', OUT + '.tgz', '-C', OUT, '.']);
console.log(`OK ${files.length} files / bin.present=${bin.present} -> ${OUT}`);
