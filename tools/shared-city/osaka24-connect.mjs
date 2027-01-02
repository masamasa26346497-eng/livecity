#!/usr/bin/env node
// Mission 246: 実データ保有側(Mac/Windows)で「既存成果の発見 → osaka24.bin 生成 → 検査 → 補完export検査 → 本体のローカル起動」を1コマンドで行う再開可能CLI。
//   node tools/shared-city/osaka24-connect.mjs [--input <全市JSONL>] [--supp <export.json>] [--bin public/osaka24.bin] [--serve] [--force]
// - 合成では代用しない: 入力が無ければ必須ファイルと所在候補を表示して終了(コード2)。ネットワーク取得・再変換は一切しない。
// - 再開可能: 既存 bin が入力より新しく検査を通れば生成をスキップ(--force で再生成)。
// - 出力 bin は git 管理外の public/osaka24.bin (外へ送信しない)。--serve は tools/lod2 ではなく public/ をローカル(127.0.0.1)配信するだけ。
import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http'; import { spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { decode, WARD_CODES } from './osaka24-fast-pack.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 && a[i + 1] && !a[i + 1].startsWith('--') ? a[i + 1] : d; }, has = (k) => a.includes('--' + k);
const PROJ = { centerLat: 34.604208, centerLon: 135.52502, metersPerDegree: 111320 };
const rel = (p) => path.relative(ROOT, p) || p;

export function findJsonlCandidates(root) {   // 既存生成物(mission36k 全市runtime の JSONL)の所在候補。探索のみ(読み取り)
  const dirs = ['temp', 'data/raw/osaka-city', 'data/processed/osaka-city', 'data/work', 'out', 'artifacts'].map((d) => path.join(root, d)), out = [];
  const walk = (d, depth) => { if (depth > 4 || !fs.existsSync(d)) return; for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, depth + 1); else if (/\.jsonl$/i.test(e.name) && fs.statSync(p).size > 1e6) out.push(p); } };
  dirs.forEach((d) => walk(d, 0)); return out;
}
/** bin 検査: 構造・座標規約/原点が本体と一致・24区すべてに棟がある・件数整合。問題リストを返す(空なら合格)。 */
export function verifyBin(buf) {
  const prob = []; let d; try { d = decode(buf); } catch (e) { return { problems: ['ヘッダ読込失敗: ' + e.message] }; }
  const h = d.header, o = h.origin || {};
  if (h.magic !== 'O24B' || h.version !== 1) prob.push('magic/version 不一致');
  if (h.coordinateConvention !== 'znorth-neg-v1') prob.push('座標規約が znorth-neg-v1 ではない');
  if (Math.abs(o.centerLat - PROJ.centerLat) > 1e-6 || Math.abs(o.centerLon - PROJ.centerLon) > 1e-6 || o.metersPerDegree !== PROJ.metersPerDegree) prob.push('原点/縮尺が本体の投影と不一致');
  const tot = (h.tiles || []).reduce((s, t) => s + t[2], 0); if (tot !== h.count || d.base + tot * 12 !== buf.length) prob.push('件数/サイズ不整合');
  const perWard = Object.fromEntries(WARD_CODES.map((c) => [c, (h.wardBBox && h.wardBBox[c] && h.wardBBox[c].n) || 0]));
  const empty = WARD_CODES.filter((c) => !perWard[c]); if (empty.length) prob.push('棟が0の区: ' + empty.join(','));
  if (h.synthetic) prob.push('合成データ(synthetic=true)。実データとして扱えない');
  return { problems: prob, count: h.count, perWard, bytes: buf.length };
}
/** 補完 export 検査(端末内)。ブラウザのローダーと同じ validate を使い、未検査/不正なら採用0。 */
export async function verifySupp(file) {
  const src = fs.readFileSync(path.join(ROOT, 'public/osaka24-local-overlay.js'), 'utf8'); const ctx = { globalThis: {} }; const vm = await import('node:vm'); ctx.globalThis = ctx; vm.createContext(ctx); vm.runInContext(src, ctx);
  const st = fs.statSync(file); if (st.size > ctx.Osaka24LocalOverlay.LIMITS.fileBytes) return { ok: false, error: 'ファイルが大きすぎる' };
  let doc; try { doc = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return { ok: false, error: 'JSON 不正' }; }
  const v = ctx.Osaka24LocalOverlay.validate(doc); if (!v.ok) return { ok: false, error: v.error };
  return { ok: true, counts: v.counts, skipped: v.skipped, note: '検査済み。ただし補完候補は未採用(publishable=false)・自動昇格しない' };
}
async function main() {
  const binOut = path.resolve(ROOT, opt('bin', 'public/osaka24.bin')); const report = { steps: [] }; const step = (n, r) => { report.steps.push({ n, ...r }); console.log(`[${r.ok === false ? 'NG' : 'OK'}] ${n}${r.msg ? ': ' + r.msg : ''}`); };
  const polys = path.join(ROOT, 'data/processed/osaka-city/boundaries/ward-classification-polygons.json');
  if (!fs.existsSync(polys)) { step('区分類ポリゴン', { ok: false, msg: '必須: ' + rel(polys) + ' が無い (N03 由来。リポジトリ同梱のはず)' }); process.exit(2); }
  let input = opt('input');
  if (!input && !(fs.existsSync(binOut) && !has('force'))) {
    const c = findJsonlCandidates(ROOT);
    if (c.length === 1) { input = c[0]; step('入力JSONL自動発見', { msg: rel(input) }); }
    else { step('入力JSONL', { ok: false, msg: c.length ? '候補が複数。--input で指定: ' + c.map(rel).join(' | ') : '見つからない' });
      console.error('\n必須入力: 全市建物JSONL(1行1棟 {id, fp:[[x,z]..], h})。mission36k-convert-citygml-runtime.mjs の全24区出力を連結したもの。\n所在候補: GitHub Actions「mission36k-citywide-runtime-batch」のartifact / ローカルの temp/ data/raw/osaka-city など。\n取得・再変換はこのCLIでは行わない(合成での代用もしない)。\n  node tools/shared-city/osaka24-connect.mjs --input <path/to/all.jsonl>'); process.exit(2); }
  }
  if (input && (has('force') || !fs.existsSync(binOut) || fs.statSync(binOut).mtimeMs < fs.statSync(input).mtimeMs)) {
    const r = spawnSync(process.execPath, [path.join(ROOT, 'tools/shared-city/osaka24-fast-pack.mjs'), '--input', path.resolve(input), '--out', binOut], { stdio: ['ignore', 'pipe', 'inherit'] });
    if (r.status !== 0) { step('bin 生成', { ok: false, msg: 'osaka24-fast-pack 失敗' }); process.exit(1); } step('bin 生成', { msg: r.stdout.toString().trim().slice(0, 300) });
  } else step('bin 生成', { msg: '既存 bin を再利用 (' + rel(binOut) + ')。再生成は --force' });
  const v = verifyBin(fs.readFileSync(binOut)); report.bin = v; step('bin 検査', { ok: !v.problems.length, msg: v.problems.length ? v.problems.join(' / ') : `${v.count}棟 / 24区 / ${(v.bytes / 1048576).toFixed(1)}MB / 原点一致` });
  if (v.problems.length) { console.error('bin が不合格のため本体には接続しない。'); process.exit(1); }
  const supp = opt('supp'); if (supp) { const s = await verifySupp(path.resolve(supp)); report.supp = s; step('補完export検査', { ok: s.ok, msg: s.ok ? JSON.stringify(s.counts) + ' ' + s.note : s.error }); if (!s.ok) console.error('補完は採用0(保留維持)。'); }
  else step('補完export', { msg: '未指定 → 採用0(保留維持)' });
  const q = 'mission37g-osaka-24ward-mvp.html?nobuiltin=1&ext45=1&wardgroups=1&wgdebug=1&perf=1&sharedcity=1' + (supp ? '&supp=1' : '');
  console.log('\n本体URL(ローカル): http://127.0.0.1:8246/' + q + '\n  公式3Dタイル(ext-3dtiles)は従来どおりのローカル配信/Previewが必要。実データの24区完成判定はこの検査だけではできない。');
  fs.writeFileSync(path.join(path.dirname(binOut), '.osaka24-connect-report.json'), JSON.stringify(report, null, 1));
  if (has('serve')) { const pub = path.join(ROOT, 'public'), M = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.bin': 'application/octet-stream', '.glb': 'model/gltf-binary' };
    http.createServer((req, res) => { const p = path.normalize(path.join(pub, decodeURIComponent(req.url.split('?')[0]))); if (!p.startsWith(pub) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': M[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res); }).listen(8246, '127.0.0.1', () => console.log('serving public/ on 127.0.0.1:8246 (Ctrl+C で停止)')); }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
