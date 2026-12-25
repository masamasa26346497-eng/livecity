#!/usr/bin/env node
// Issue #77: 区の補完候補を「全件」クリック検査する再開可能バッチランナー。チャンク(メッシュ)単位の短いバッチで verify-ward-same-scene を子プロセス起動し、
// バッチ結果(匿名集計JSON)を --batch-dir に1ファイルずつ保存する。完了済みチャンクは再実行しない(--force で除く)。--budget-min で打切り、次回再開点(pending)を出力する。
//   node tools/supplement/run-click-batches.mjs --ward joto --ward-code 27118 --local-root temp/localroot --layers-root temp/layers-root \
//     --overlay-dir temp/ward-run/ward-27118/overlay-merged --chunk-state temp/ward-run/ward-27118/state.json --batch-dir <dir> --agg-out <新規json> [--batch-size 1] [--budget-min 40] [--point interior] [--skip-chunk-ids a,b (大きいチャンクを後回し。skipは未検査のまま残る)] [--slice N (候補単位の小分け: 1バッチN候補。タイムアウトしたら同一チャンクを繰り返さず次へ。完了区間は再開時にスキップ)] [--only-chunk-ids a,b]
// 出力・保存は集計のみ(ID/座標/形状なし)。--diag-local を渡した場合のみ、失敗行のID入り診断を非公開パスへ書く(コミット禁止)。
import fs from 'node:fs'; import path from 'node:path'; import { spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { aggregateBatches } from '../lib/click-batches.js';
import { assignCandidatesToChunks } from '../lib/chunk-assignment.js';
import { CITY_PROJECTION as CP } from '../shared-city/ward24.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url)), a = process.argv.slice(2), opt = (k, d = null) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
if (!opt('layers-root')) console.error('WARN: --layers-root 未指定。道路層が配信されず本体は wardVec.state=no-layers になる(道路同時描画は未検査扱い)。');
for (const k of ['ward', 'local-root', 'overlay-dir', 'chunk-state', 'batch-dir', 'agg-out']) if (!opt(k)) { console.error('missing --' + k); process.exit(2); }
if (fs.existsSync(opt('agg-out'))) { console.error('refusing to overwrite ' + opt('agg-out')); process.exit(2); }
fs.mkdirSync(opt('batch-dir'), { recursive: true });
const st = JSON.parse(fs.readFileSync(opt('chunk-state'), 'utf8')), ids = Object.keys(st.chunks).filter((id) => st.chunks[id].evalBbox).sort();
const man = JSON.parse(fs.readFileSync(path.join(opt('overlay-dir'), 'manifest.json'), 'utf8')); let population = 0; const allCands = []; for (const t of man.tiles) for (const b of JSON.parse(fs.readFileSync(path.join(opt('overlay-dir'), t.file), 'utf8')).buildings) { population++; const r = Array.isArray(b.polys) ? b.polys[0][0] : b.fp; allCands.push({ x: r.reduce((s, p) => s + p[0], 0) / r.length, z: r.reduce((s, p) => s + p[1], 0) / r.length }); }
// 全候補を評価bboxへ決定的に割り当て、未実行チャンクの候補も母数に入れる(匿名: 件数のみ)。
const cosL = Math.cos(CP.clat * Math.PI / 180), asg = assignCandidatesToChunks(allCands, st.chunks, (x, z) => ({ lon: CP.clon + x / (cosL * CP.metersPerDegree), lat: CP.clat - z / CP.metersPerDegree }));
const chunkCandidates = Object.fromEntries(Object.entries(asg.perChunk).map(([k, v]) => [k, v.length])), aggOpts = { population, chunkIds: ids, chunkCandidates, assignedTotal: asg.assigned };
const load = () => fs.readdirSync(opt('batch-dir')).filter((f) => f.endsWith('.json')).sort().map((f) => { try { return JSON.parse(fs.readFileSync(path.join(opt('batch-dir'), f), 'utf8')); } catch { return null; } }).filter(Boolean);
const BS = +opt('batch-size', 1), budget = Date.now() + (+opt('budget-min', 40)) * 60000, force = a.includes('--force');
const doneIds = () => new Set(aggregateBatches(load(), aggOpts).perChunk.filter((r) => r.full).map((r) => r.chunkId));
const skipIds = new Set((opt('skip-chunk-ids', '') || '').split(',').filter(Boolean));
let todo = ids.filter((id) => !skipIds.has(id) && (force || !doneIds().has(id))), ran = 0, timeouts = [];
const SLICE = +opt('slice', 0), onlyIds = new Set((opt('only-chunk-ids', '') || '').split(',').filter(Boolean)); if (onlyIds.size) todo = todo.filter((id) => onlyIds.has(id));
const runOne = (group, extra) => {
  const name = `batch-${Date.now()}-${group.join('_')}${extra.tag || ''}.json`, out = path.join(opt('batch-dir'), name);
  const args = [path.join(HERE, 'verify-ward-same-scene.mjs'), '--ward', opt('ward'), '--local-root', opt('local-root'), '--overlay-dir', opt('overlay-dir'), '--chunk-state', opt('chunk-state'), '--per-chunk', '100000', '--only-chunk-ids', group.join(','), '--supplement-only', '--point', opt('point', 'interior'), '--out', out, ...(extra.args || [])];
  if (a.includes('--control')) args.push('--control'); if (a.includes('--persist-probe')) args.push('--persist-probe'); if (opt('layers-root')) args.push('--layers-root', opt('layers-root')); if (opt('diag-local')) args.push('--diag-local', opt('diag-local') + '.' + group.join('_') + (extra.tag || '') + '.json');
  const remain = Math.max(60000, budget - Date.now()), r = spawnSync(process.execPath, args, { stdio: ['ignore', 'ignore', 'inherit'], timeout: Math.min(remain, 25 * 60000) });
  ran++; if (r.error || r.status !== 0) { timeouts.push({ chunks: group, error: r.error ? String(r.error.code || r.error.message).slice(0, 60) : 'exit ' + r.status, range: extra.range || null }); if (!fs.existsSync(out)) fs.writeFileSync(out, JSON.stringify({ fatal: 'batch-failed', chunks: group, range: extra.range || null }), { flag: 'wx' }); return null; }
  try { return JSON.parse(fs.readFileSync(out, 'utf8')); } catch { return null; }
};
// 完了済み区間(range)を再開時に飛ばすための開始オフセット: 連続して覆われている先頭からの長さ。
const coveredFrom = (id) => { let cover = 0; const parts = []; for (const b of load()) { if (b.fatal) continue; for (const c of (b.perChunk || [])) if (c.chunkId === id && Array.isArray(c.range) && c.sampled === c.range[1] - c.range[0]) parts.push(c.range); } parts.sort((x, y) => x[0] - y[0]); for (const p of parts) if (p[0] <= cover && p[1] > cover) cover = p[1]; return cover; };
while (todo.length && Date.now() < budget) {
  const group = todo.splice(0, SLICE ? 1 : BS);
  if (!SLICE) { runOne(group, {}); continue; }
  let off = coveredFrom(group[0]);
  while (Date.now() < budget) {
    const j = runOne(group, { tag: `-r${off}`, args: ['--candidate-offset', String(off), '--candidate-limit', String(SLICE)], range: [off, off + SLICE] });
    if (!j) break; // タイムアウト/失敗は同一チャンクを繰り返さない(fatal記録済み)。次のチャンクへ。
    const row = (j.perChunk || [])[0]; if (!row || !(row.candidates > 0)) break; off += SLICE; if (off >= row.candidates) break;
  }
}
const agg = aggregateBatches(load(), aggOpts); agg.batchesRunThisSession = ran; agg.batchFailures = timeouts; agg.resume = agg.chunksPending.length ? `--ward ${opt('ward')} 同コマンドを再実行(完了チャンクはスキップ)。pending=${agg.chunksPending.length}` : null;
fs.writeFileSync(opt('agg-out'), JSON.stringify(agg, null, 1), { flag: 'wx' }); console.log(JSON.stringify({ ...agg, perChunk: undefined }, null, 1));
