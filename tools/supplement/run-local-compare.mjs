#!/usr/bin/env node
// tools/supplement/run-local-compare.mjs  [Issue #65 / Mission 241F]
// ownerのローカルPC(Windows可)で「評価bbox → 必要メッシュ事前点検 → 2025変換前JSONL → Overture候補 → 差分照合」を1コマンドで実行する入口。
//   node tools/supplement/run-local-compare.mjs --eval-bbox 135.4928,34.6047,135.4972,34.6083 \
//        --pr74-root <PR74 checkout> --candidates-source-version <Overture release> [--out-dir temp/supplement-run/xxx]
// 既存部品を再利用: PR74 の mission79-plateau2025-fetch.mjs / mission36k-convert-citygml-runtime.mjs（spawn、PR74側は無変更）、
//   本PRの extractPlateau2025Existing / buildSupplement / writeSupplement。
// 安全設計:
//  - 取得対象は planScanFromEval が返す必要メッシュのみ。source-lock に無いメッシュ・上限(--max-mb 既定 100)超過なら中断（全市DLへ自動移行しない）。
//  - --offline: ネットワーク禁止。--jsonl/--converter-report/--candidates の準備済みローカルファイルだけで全工程を実行。
//  - Overture は評価bboxのみ（--fetch-candidates 指定時に uvx overturemaps を1回だけ実行。失敗しても再試行しない）。
//  - 出力は git追跡ディレクトリ(public/ docs/ tools/ tests/ config/ data/)配下を拒否。既定 temp/（.gitignore済み）。秘密は扱わない。
//  - license 未確認なら候補は candidate-hold-license（公開不可）。実入力に到達した場合のみ summary.json に measured:true。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { isMainModule } from '../lib/paths.js';
import { planScanFromEval } from '../lib/plateau2025-jsonl-extract.js';
import { SupplementInputError } from '../lib/supplement-pipeline.js';
import { run as runBuild } from './build-supplement-layer.js';

const FORBIDDEN_OUT = ['public', 'docs', 'tools', 'tests', 'config', 'data', '.github'];
const BOOL = new Set(['offline', 'fetch-candidates', 'dry-run', 'accept-converter-skips']);

export function parseArgs(argv) {
  const a = {};
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i].replace(/^--/, '');
    if (BOOL.has(k)) a[k] = true; else a[k] = argv[++i];
  }
  return a;
}

export function checkOutDir(outDir, cwd = process.cwd()) {
  const rel = path.relative(cwd, path.resolve(cwd, outDir)).split(path.sep);
  if (rel[0] !== '..' && FORBIDDEN_OUT.includes(rel[0])) throw new SupplementInputError('out-dir-tracked', `--out-dir は git追跡対象配下(${rel[0]}/)に置けない。temp/ か repo外を指定`, { outDir });
}

/** 事前点検: source-lock から必要メッシュのファイル数・サイズ・年度を集計。lockに無いメッシュは中断。 */
export function preflight({ lock, meshes, kinds = ['bldg'], maxMb = 100 }) {
  const ents = lock.entries.filter((e) => kinds.includes(e.kind) && meshes.includes(e.mesh));
  const have = new Set(ents.map((e) => e.mesh));
  const missing = meshes.filter((m) => !have.has(m));
  const compressedMB = +(ents.reduce((n, e) => n + e.compressedBytes, 0) / 1048576).toFixed(2);
  const inflatedMB = +(ents.reduce((n, e) => n + e.uncompressedBytes, 0) / 1048576).toFixed(2);
  const info = { package: lock.package && lock.package.name, metadataModified: lock.package && lock.package.metadataModified, license: lock.license && lock.license.title, requestedMeshes: meshes, files: ents.length, compressedMB, inflatedMB, missingMeshes: missing, maxMb };
  if (missing.length) throw new SupplementInputError('mesh-not-in-lock', '必要メッシュが source-lock に無い。メッシュ追加や全市取得へは自動移行しない', info);
  if (inflatedMB > maxMb) throw new SupplementInputError('size-exceeds-cap', `展開後 ${inflatedMB}MB が --max-mb ${maxMb} を超過。中断`, info);
  return info;
}

const sh = (cmd, args, cwd) => {
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit' });
  if (r.error || r.status !== 0) throw new SupplementInputError('subprocess-failed', `${path.basename(cmd)} ${args[0] ?? ''} failed (exit ${r.status ?? r.error?.code}); 再試行しない`, { cmd: path.basename(cmd) });
};

/** 結果を入力別件数・判定理由別に集計（形状は含めない）。 */
export function summarize(outDir, manifest) {
  const rd = (f) => JSON.parse(fs.readFileSync(path.join(outDir, f), 'utf8'));
  const byStatus = {}, byReason = {};
  const inc = (o, k) => { o[k] = (o[k] || 0) + 1; };
  for (const t of manifest.tiles) for (const b of rd(t.file).buildings) { inc(byStatus, b.status); }
  for (const b of rd('hold.json').buildings) inc(byReason, b.decisionReason ?? b.reason ?? 'unknown');
  const matched = rd('matched-existing.json');
  const mReason = {}; for (const m of matched.items) inc(mReason, m.reason ?? 'unknown');
  return { byStatus, holdByReason: byReason, matchedByReason: mReason };
}

export async function main(argv, { cwd = process.cwd() } = {}) {
  const a = parseArgs(argv);
  if (!a['eval-bbox']) throw new SupplementInputError('missing-arg', '--eval-bbox minLon,minLat,maxLon,maxLat が必要');
  const evalBbox = a['eval-bbox'].split(',').map(Number);
  if (evalBbox.length !== 4 || evalBbox.some((v) => !Number.isFinite(v))) throw new SupplementInputError('bad-bbox', '--eval-bbox は数値4つ');
  const tileSize = a['tile-size'] ? Number(a['tile-size']) : 200;
  const plan = planScanFromEval(evalBbox, tileSize);
  if (a.meshes && a.meshes.split(',').sort().join() !== plan.requiredMeshes.join()) throw new SupplementInputError('mesh-mismatch', '--meshes が評価bboxの必要メッシュと一致しない（不足は no-judgeable-area、過剰は取得拡大になるため拒否）', { required: plan.requiredMeshes, given: a.meshes });
  const meshes = plan.requiredMeshes;
  const outDir = a['out-dir'] || path.join('temp', 'supplement-run', new Date().toISOString().replace(/[:.]/g, '-'));
  checkOutDir(outDir, cwd);
  const workDir = a['work-dir'] || path.join(path.dirname(outDir), path.basename(outDir) + '-work');
  checkOutDir(workDir, cwd);
  const offline = !!a.offline;
  const maxMb = a['max-mb'] ? Number(a['max-mb']) : 100;

  // ---- 2025 既存側: ローカル準備済み or PR74ツールで必要メッシュだけ取得 ----
  let jsonl = a.jsonl, report = a['converter-report'], pre = null;
  if (jsonl) { if (!report) report = jsonl.replace(/\.jsonl$/i, '') + '.report.json'; }
  else {
    if (offline) throw new SupplementInputError('offline-needs-local', '--offline では --jsonl（と .report.json）が必要');
    if (!a['pr74-root']) throw new SupplementInputError('missing-arg', '--pr74-root（PR74のcheckout。source-lockと取得/変換ツールを持つ）または --jsonl が必要');
    const root = path.resolve(a['pr74-root']);
    const lockPath = path.join(root, 'data', 'reports', 'mission79', 'source-lock.json');
    let lock; try { lock = JSON.parse(fs.readFileSync(lockPath, 'utf8')); } catch { throw new SupplementInputError('no-source-lock', `source-lock.json を読めない: ${lockPath}`); }
    pre = preflight({ lock, meshes, maxMb });
    console.error('[preflight] ' + JSON.stringify(pre));
    if (a['dry-run']) return { dryRun: true, plan: { scanBbox: plan.scanBbox, requiredMeshes: meshes }, preflight: pre };
    const bldg = path.resolve(cwd, workDir, 'bldg');
    jsonl = path.resolve(cwd, workDir, 'existing-2025.jsonl'); report = jsonl.replace(/\.jsonl$/i, '') + '.report.json';
    fs.mkdirSync(path.dirname(jsonl), { recursive: true });
    sh(process.execPath, [path.join(root, 'tools', 'mission79-plateau2025-fetch.mjs'), '--meshes', meshes.join(','), '--kinds', 'bldg', '--out', bldg, '--max-mb', String(maxMb)], root);
    sh(process.execPath, [path.join(root, 'tools', 'mission36k-convert-citygml-runtime.mjs'), '--input', bldg, '--output', jsonl], root);
  }
  if (a['dry-run']) return { dryRun: true, plan: { scanBbox: plan.scanBbox, requiredMeshes: meshes }, preflight: pre };

  // ---- 候補: ローカルGeoJSON or Overture(評価bboxのみ) ----
  let cand = a.candidates;
  if (!cand) {
    if (offline || !a['fetch-candidates']) throw new SupplementInputError('missing-arg', '--candidates <geojson> か --fetch-candidates（非offline）が必要');
    cand = path.resolve(cwd, workDir, 'overture-eval-bbox.geojson');
    fs.mkdirSync(path.dirname(cand), { recursive: true });
    sh('uvx', ['overturemaps', 'download', `--bbox=${evalBbox.join(',')}`, '-f', 'geojson', '--type=building', '-o', cand], cwd);
  }
  const verified = a['license-verified'] === 'true';
  const args = ['--existing-jsonl', jsonl, '--converter-report', report, '--eval-bbox', evalBbox.join(','), '--scan-meshes', meshes.join(','), '--tile-size', String(tileSize),
    '--candidates', cand, '--candidates-format', 'geojson', '--source', a.source || 'overture-buildings', '--source-version', a['candidates-source-version'] || 'unspecified',
    '--out-dir', outDir, '--acquired-at', a['acquired-at'] || new Date().toISOString()];
  if (a.license) args.push('--license', a.license);
  if (verified) args.push('--license-verified', 'true');
  if (a.attribution) args.push('--attribution', a.attribution);
  if (a['accept-converter-skips']) args.push('--accept-converter-skips', 'true');
  const manifest = await runBuild(args);

  // ---- 結果（実入力に到達した場合のみ measured:true）。形状・秘密は含めない ----
  const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
  const ex = manifest.existingStats || {}; const m = manifest.counts;
  const summary = {
    measured: true, scope: 'bbox-limited（区全体の網羅率ではない。未走査範囲は no-existing-coverage で保留）',
    evalBbox, scanBbox: plan.scanBbox, requiredMeshes: meshes, tileSize, generatedAt: new Date().toISOString(),
    inputs: { existing2025: { file: path.basename(jsonl), sha256: sha(jsonl), extractedBuildings: manifest.inputs.existingTiles.count, coveredTiles: manifest.inputs.existingTiles.covered, stats: ex }, candidates: { file: path.basename(cand), sha256: sha(cand), count: manifest.inputs.candidates.count, source: a.source || 'overture-buildings', sourceVersion: a['candidates-source-version'] || 'unspecified' }, preflight: pre },
    counts: m, ...summarize(outDir, manifest),
    publishable: manifest.publishable, licenseStatus: manifest.licenseStatus,
    adoption: 'provisional-until-source-geometry-check（JSONLは内周・分棟を持たない。採用確定は元GML形状照合後）',
    note: '出力は非公開ローカル専用。Git/Previewへ置かないこと。',
  };
  fs.writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify(summary, null, 1));
  return summary;
}

if (isMainModule(import.meta.url)) {
  try { const s = await main(process.argv.slice(2)); console.log(JSON.stringify(s, null, 1)); }
  catch (e) {
    if (e instanceof SupplementInputError) { console.error(JSON.stringify({ error: { code: e.code, message: e.message, detail: e.detail } })); process.exit(2); }
    throw e;
  }
}
