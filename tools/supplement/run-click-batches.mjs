#!/usr/bin/env node
// Issue #77: 区の補完候補を「全件」クリック検査する再開可能バッチランナー。チャンク(メッシュ)単位の短いバッチで verify-ward-same-scene を子プロセス起動し、
// バッチ結果(匿名集計JSON)を --batch-dir に1ファイルずつ保存する。完了済みチャンクは再実行しない(--force で除く)。--budget-min で打切り、次回再開点(pending)を出力する。
//   node tools/supplement/run-click-batches.mjs --ward joto --ward-code 27118 --local-root temp/localroot --layers-root temp/layers-root \
//     --overlay-dir temp/ward-run/ward-27118/overlay-merged --chunk-state temp/ward-run/ward-27118/state.json --batch-dir <dir> --agg-out <新規json> [--batch-size 1] [--budget-min 40] [--point interior] [--skip-chunk-ids a,b (大きいチャンクを後回し。skipは未検査のまま残る)]
// 出力・保存は集計のみ(ID/座標/形状なし)。--diag-local を渡した場合のみ、失敗行のID入り診断を非公開パスへ書く(コミット禁止)。
import fs from 'node:fs'; import path from 'node:path'; import { spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { aggregateBatches } from '../lib/click-batches.js';
const HERE = path.dirname(fileURLToPath(import.meta.url)), a = process.argv.slice(2), opt = (k, d = null) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
for (const k of ['ward', 'local-root', 'overlay-dir', 'chunk-state', 'batch-dir', 'agg-out']) if (!opt(k)) { console.error('missing --' + k); process.exit(2); }
if (fs.existsSync(opt('agg-out'))) { console.error('refusing to overwrite ' + opt('agg-out')); process.exit(2); }
fs.mkdirSync(opt('batch-dir'), { recursive: true });
const st = JSON.parse(fs.readFileSync(opt('chunk-state'), 'utf8')), ids = Object.keys(st.chunks).filter((id) => st.chunks[id].evalBbox).sort();
const man = JSON.parse(fs.readFileSync(path.join(opt('overlay-dir'), 'manifest.json'), 'utf8')); let population = 0; for (const t of man.tiles) population += JSON.parse(fs.readFileSync(path.join(opt('overlay-dir'), t.file), 'utf8')).buildings.length;
const load = () => fs.readdirSync(opt('batch-dir')).filter((f) => f.endsWith('.json')).sort().map((f) => { try { return JSON.parse(fs.readFileSync(path.join(opt('batch-dir'), f), 'utf8')); } catch { return null; } }).filter(Boolean);
const BS = +opt('batch-size', 1), budget = Date.now() + (+opt('budget-min', 40)) * 60000, force = a.includes('--force');
const doneIds = () => new Set(aggregateBatches(load(), { population, chunkIds: ids }).perChunk.filter((r) => r.full).map((r) => r.chunkId));
const skipIds = new Set((opt('skip-chunk-ids', '') || '').split(',').filter(Boolean));
let todo = ids.filter((id) => !skipIds.has(id) && (force || !doneIds().has(id))), ran = 0, timeouts = [];
while (todo.length && Date.now() < budget) {
  const group = todo.splice(0, BS), name = `batch-${Date.now()}-${group.join('_')}.json`, out = path.join(opt('batch-dir'), name);
  const args = [path.join(HERE, 'verify-ward-same-scene.mjs'), '--ward', opt('ward'), '--local-root', opt('local-root'), '--overlay-dir', opt('overlay-dir'), '--chunk-state', opt('chunk-state'), '--per-chunk', '100000', '--only-chunk-ids', group.join(','), '--supplement-only', '--point', opt('point', 'interior'), '--out', out];
  if (opt('layers-root')) args.push('--layers-root', opt('layers-root')); if (opt('diag-local')) args.push('--diag-local', opt('diag-local') + '.' + group.join('_') + '.json');
  const remain = Math.max(60000, budget - Date.now()), r = spawnSync(process.execPath, args, { stdio: ['ignore', 'ignore', 'inherit'], timeout: Math.min(remain, 25 * 60000) });
  ran++; if (r.error || r.status !== 0) { timeouts.push({ chunks: group, error: r.error ? String(r.error.code || r.error.message).slice(0, 60) : 'exit ' + r.status }); if (!fs.existsSync(out)) fs.writeFileSync(out, JSON.stringify({ fatal: 'batch-failed', chunks: group }), { flag: 'wx' }); }
}
const agg = aggregateBatches(load(), { population, chunkIds: ids }); agg.batchesRunThisSession = ran; agg.batchFailures = timeouts; agg.resume = agg.chunksPending.length ? `--ward ${opt('ward')} 同コマンドを再実行(完了チャンクはスキップ)。pending=${agg.chunksPending.length}` : null;
fs.writeFileSync(opt('agg-out'), JSON.stringify(agg, null, 1), { flag: 'wx' }); console.log(JSON.stringify({ ...agg, perChunk: undefined }, null, 1));
