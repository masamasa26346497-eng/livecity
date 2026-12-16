#!/usr/bin/env node
// tools/supplement/build-supplement-layer.js  [Issue #65]
// 小範囲補完パイプラインCLI（ネットワーク不要・秘密不要。入力は全て明示指定）。
//   node tools/supplement/build-supplement-layer.js \
//     --existing-dir public/map-data/osaka-city/buildings/osaka-sumiyoshi \
//     --candidates <file> --candidates-format geojson|world \
//     --source osm-v3 --source-version <ver> [--license ODbL-1.0 --license-verified true --attribution <帰属表記>] [--acquired-at ISO] \
//     --out-dir <新規dir(非空不可・既存dirと重ならない)>
//   geojson = WGS84 Polygon/MultiPolygon(Overture/OSM抽出)、world = 旧V3/V4 recovered-index.json 等 {buildings:[{id,ring}]}。
//   入力が取得できない場合は exit 2 と構造化エラー(JSON)を出して終了する（fixtureで代替しない）。
import path from 'node:path';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { isMainModule } from '../lib/paths.js';
import { loadFeatures } from '../audit/building-supplement-audit.js';
import { extractPlateau2025Existing, planScanFromEval } from '../lib/plateau2025-jsonl-extract.js';
import { loadExistingTiles, loadWorldCandidates, buildSupplement, writeSupplement, SupplementInputError } from '../lib/supplement-pipeline.js';

//   既存側の代替入力(正規 PLATEAU 2025 変換前 JSONL。bbox 限定。--existing-dir と排他):
//     --existing-jsonl <file> --converter-report <file> --scan-bbox minLon,minLat,maxLon,maxLat --scan-meshes m1,m2 [--tile-size 200] [--accept-converter-skips true]
//   bbox 外・宣言外メッシュは covered にならず、その近傍の候補は no-existing-coverage で保留される（新規扱いしない）。
export async function run(argv, hooks = {}) {
  const a = {}; for (let i = 0; i < argv.length; i += 2) a[argv[i].replace(/^--/, '')] = argv[i + 1];
  const useJsonl = !!a['existing-jsonl'];
  // 計画のみ: --plan-eval-bbox minLon,minLat,maxLon,maxLat [--tile-size 200] → 必要な走査 bbox と3次メッシュを返す（ファイル不要）
  if (a['plan-eval-bbox']) { const p = planScanFromEval(a['plan-eval-bbox'].split(',').map(Number), a['tile-size'] ? Number(a['tile-size']) : 200); return { counts: { plan: { scanBbox: p.scanBbox, requiredMeshes: p.requiredMeshes, tileSize: p.tileSize } } }; }
  if (useJsonl && !a['eval-bbox'] && !a['scan-bbox']) throw new SupplementInputError('missing-arg', '--eval-bbox（推奨）または --scan-bbox が必要');
  if (useJsonl && a['existing-dir']) throw new SupplementInputError('conflicting-args', '--existing-dir と --existing-jsonl は同時指定不可');
  for (const k of ['candidates', 'source', 'source-version', 'out-dir', ...(useJsonl ? ['converter-report', 'scan-meshes'] : ['existing-dir'])]) if (!a[k]) throw new SupplementInputError('missing-arg', `--${k} required`);
  const fmt = a['candidates-format'] || 'geojson';
  const existing = useJsonl
    ? await extractPlateau2025Existing({ jsonlPath: a['existing-jsonl'], reportPath: a['converter-report'], evalBbox: a['eval-bbox'] ? a['eval-bbox'].split(',').map(Number) : undefined, scanBbox: a['scan-bbox'] ? a['scan-bbox'].split(',').map(Number) : undefined, scanMeshes: a['scan-meshes'].split(',').filter(Boolean), tileSize: a['tile-size'] ? Number(a['tile-size']) : 200, acceptConverterSkips: a['accept-converter-skips'] === 'true', quarantineSelfIntersections: a['quarantine-self-intersections'] === 'true' })
    : loadExistingTiles(a['existing-dir']);
  if (useJsonl && a['eval-bbox'] && existing.stats.judgeableTiles === 0) throw new SupplementInputError('no-judgeable-area', `評価範囲内に判定可能タイル(3×3 近傍が全て走査済み)が 0。--scan-meshes に必要メッシュが不足、または不良メッシュあり。全件 no-existing-coverage になるため中断`, { requiredMeshes: existing.meta.requiredMeshes, declared: a['scan-meshes'], degraded: existing.degradedTiles });

  let candidates, candSha, candInfo = {};
  if (fmt === 'world') { const w = loadWorldCandidates(a.candidates); candidates = w.candidates; candSha = w.sha256; candInfo = { adapter: w.format, declaredCount: w.declaredCount, countMismatch: w.countMismatch }; }
  else if (fmt === 'geojson') {
    try { candSha = crypto.createHash('sha256').update(fs.readFileSync(a.candidates)).digest('hex'); } catch (e) { throw new SupplementInputError('candidates', `cannot read ${a.candidates}: ${e.code || e.message}`); }
    try { candidates = loadFeatures(a.candidates, 'c'); } catch (e) { throw new SupplementInputError('candidates-parse', `invalid GeoJSON: ${a.candidates}`); }
  } else throw new SupplementInputError('bad-format', `--candidates-format must be geojson|world`);
  const ctx = { source: a.source, sourceVersion: a['source-version'], license: a.license, licenseVerified: a['license-verified'] === 'true', attribution: a.attribution, acquiredAt: a['acquired-at'] };
  const result = buildSupplement({ existing, candidates, ctx });
  if (typeof hooks.onResult === 'function') hooks.onResult({ result, existing, ctx }); // 再照合・診断用（形状は呼び出し側メモリ内のみ）
  return writeSupplement({
    outDir: a['out-dir'], result,
    meta: { ctx, tileSize: existing.tileSize, existingDir: a['existing-dir'] ?? null, existingRef: existing.manifestRef, missingTiles: existing.missingTiles, degradedTiles: existing.degradedTiles, existingStats: existing.stats, existingMeta: existing.meta ?? null,
      inputs: { candidates: { file: path.basename(a.candidates), format: fmt, sha256: candSha, count: candidates.length, ...candInfo }, existingTiles: { count: existing.items.length, covered: existing.coveredTiles.size, scope: useJsonl ? 'bbox-limited' : 'tile-dir' } } },
  });
}
if (isMainModule(import.meta.url)) {
  try { const m = await run(process.argv.slice(2)); console.log(JSON.stringify(m.counts, null, 1)); }
  catch (e) {
    if (e instanceof SupplementInputError) { console.error(JSON.stringify({ error: { code: e.code, message: e.message, detail: e.detail } })); process.exit(2); }
    throw e;
  }
}
