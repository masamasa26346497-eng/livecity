#!/usr/bin/env node
// Issue #77: run-ward-chunks.mjs の作業ディレクトリ(temp/ward-run/ward-<code>)から匿名集計(run-all-wards の anonymize)を書き出す。
//   node tools/supplement/aggregate-ward-run.mjs --code 27127 [--dir temp/ward-run] --out docs/supplement/wards/27127.json
// 既存の出力は上書きしない(旧集計は呼び出し側で *.before-*.json に退避)。座標・ID・形状・パスは含めない。
import fs from 'node:fs'; import path from 'node:path';
import { anonymize } from './run-all-wards.mjs';
import { isMainModule } from '../lib/paths.js';
if (isMainModule(import.meta.url)) {
  const a = process.argv.slice(2), g = (k, d = null) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
  const code = g('code'), out = g('out'), dir = path.resolve(g('dir', 'temp/ward-run'), 'ward-' + code);
  if (!code || !out) { console.error('usage: --code <wardCode> --out <new.json>'); process.exit(2); }
  if (fs.existsSync(out)) { console.error('refusing to overwrite ' + out); process.exit(2); }
  const summary = JSON.parse(fs.readFileSync(path.join(dir, 'ward-summary.json'), 'utf8')), state = JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'));
  const o = anonymize(code, summary, state);
  fs.writeFileSync(out, JSON.stringify(o, null, 1) + '\n');
  console.log(JSON.stringify({ code, chunkStatus: o.chunkStatus, overlay: o.mergedOverlayCounts }));
}
