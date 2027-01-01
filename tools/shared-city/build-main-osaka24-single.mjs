#!/usr/bin/env node
// 本体 mission37g-osaka-24ward-mvp.html を、ローカルの <script src> と osaka24-core.js をインライン化した単一HTMLにする。
// 実データ・秘密・座標は含まない（コードのみ）。Cesium 1.121.1 は jsDelivr CDN 参照のまま（固定版・Ion不要）。
//   node tools/shared-city/build-main-osaka24-single.mjs [--out public/livecity-osaka24-single.html] [--check]
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { fileURLToPath } from 'node:url';
const a = process.argv.slice(2); const opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const pub = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public');
const out = path.resolve(opt('out', path.join(pub, 'livecity-osaka24-single.html')));
export function buildSingle() {
  let html = fs.readFileSync(path.join(pub, 'mission37g-osaka-24ward-mvp.html'), 'utf8');
  const esc = (t) => t.replace(/<\/script/gi, '<\\/script');
  const inlined = [];
  html = html.replace(/<script\s+src="(?:\.\/)?([^"]+)"([^>]*)><\/script>/g, (m, src) => {
    if (/^https?:/.test(src)) return m;
    const f = path.join(pub, src); if (!fs.existsSync(f)) throw new Error('missing ' + src);
    inlined.push(src); return '<script>/* inlined: ' + src + ' */\n' + esc(fs.readFileSync(f, 'utf8')) + '\n</script>';
  });
  // osaka24-core.js は本体メインスクリプトより前に定義（window.Osaka24 があれば本体側は追加読込しない）
  const core = esc(fs.readFileSync(path.join(pub, 'osaka24-core.js'), 'utf8'));
  const marker = html.indexOf('<script>/* inlined: mission37e-places-ui-kit.js');
  const pos = marker >= 0 ? marker : html.lastIndexOf('<script>');
  html = html.slice(0, pos) + '<script>/* inlined: osaka24-core.js */\n' + core + '\n</script>\n' + html.slice(pos);
  inlined.push('osaka24-core.js');
  // osaka24-fast.js(?fast=1 の全域簡略3D)も同様にインライン化。./osaka24.bin が無ければ何もせず従来表示へ戻る。
  const fast = esc(fs.readFileSync(path.join(pub, 'osaka24-fast.js'), 'utf8'));
  const pos2 = html.indexOf('<script>/* inlined: osaka24-core.js */');
  html = html.slice(0, pos2) + '<script>/* inlined: osaka24-fast.js */\n' + fast + '\n</script>\n' + html.slice(pos2);
  inlined.push('osaka24-fast.js');
  // osaka24-local-overlay.js(補完候補JSONのローカル選択。端末内のみ)もインライン化。
  const lo = esc(fs.readFileSync(path.join(pub, 'osaka24-local-overlay.js'), 'utf8'));
  const pos3 = html.indexOf('<script>/* inlined: osaka24-core.js */');
  html = html.slice(0, pos3) + '<script>/* inlined: osaka24-local-overlay.js */\n' + lo + '\n</script>\n' + html.slice(pos3);
  inlined.push('osaka24-local-overlay.js');
  return { html, inlined };
}
const r = buildSingle();
if (a.includes('--check')) { const cur = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : ''; console.log(cur === r.html ? 'up-to-date' : 'STALE'); process.exit(cur === r.html ? 0 : 1); }
fs.writeFileSync(out, r.html);
console.log(JSON.stringify({ out: path.relative(process.cwd(), out), bytes: Buffer.byteLength(r.html), sha256: crypto.createHash('sha256').update(r.html).digest('hex'), inlined: r.inlined }));
