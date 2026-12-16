#!/usr/bin/env node
// tools/supplement/run-local-compare.mjs  [Issue #65 / Mission 241F]
// ownerのローカルPC(Windows可)で「評価bbox → 必要メッシュ事前点検 → 2025変換前JSONL → Overture候補 → 差分照合」を1コマンドで実行する入口。
//   node tools/supplement/run-local-compare.mjs --eval-bbox 135.4928,34.6047,135.4972,34.6083 \
//        --pr74-root <PR74 checkout> --candidates-source-version <Overture release> [--out-dir temp/supplement-run/xxx]
// 既存部品を再利用: PR74 の mission79-plateau2025-fetch.mjs / mission36k-convert-citygml-runtime.mjs（spawn、PR74側は無変更）、
//   本PRの extractPlateau2025Existing / buildSupplement / writeSupplement。
// 安全設計:
//  - 取得対象は planScanFromEval が返す必要メッシュのみ。source-lock に無いメッシュ・上限(--max-mb 既定 256 = 実lockの住吉4メッシュ233.52MiBに対する明示上限)超過なら中断（全市DLへ自動移行しない）。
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
import { geomBbox } from '../lib/building-supplement-diff.js';
import { diagnoseHolds, listGmlFiles, scanGmlGeometries, recheckWithSourceGeometry, summarizeCandidateProvenance } from '../lib/citygml-footprint-recheck.js';

const FORBIDDEN_OUT = ['public', 'docs', 'tools', 'tests', 'config', 'data', '.github'];
export const DEFAULT_MAX_MB = 256;
const BOOL = new Set(['offline', 'fetch-candidates', 'dry-run', 'accept-converter-skips', 'quarantine-self-intersections', 'no-recheck']);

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

/** Overture 取得引数の組立。CLIが版指定オプション(--release)を持たない/版未指定なら中断（最新版を指定版と誤記録しない）。 */
export function buildOvertureArgs({ helpText, release, bbox, out }) {
  if (!release || release === 'unspecified') throw new SupplementInputError('overture-release-required', '--candidates-source-version（Overture release）が必要。未指定のまま取得しない');
  if (!/^[0-9A-Za-z._-]+$/.test(release)) throw new SupplementInputError('overture-release-invalid', 'release 文字列が不正', { release });
  if (!/--release\b/.test(helpText || '')) throw new SupplementInputError('overture-release-unsupported', '導入中の overturemaps CLI の download が --release を持たない。最新版が混入し出典を誤記録するため中断。--candidates で版が確定した準備済みGeoJSONを使うこと');
  return ['overturemaps', 'download', `--bbox=${bbox.join(',')}`, '-f', 'geojson', '--type=building', '--release', release, '-o', out];
}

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

/**
 * 暫定候補(candidate / candidate-hold-license)を、取得済み元GMLの完全形状（内周・分棟）で再照合する。
 * GML が無い場合は status:'not-run'（0件ではなく未実施）。GML 読込失敗は status:'error'（握りつぶさない）。
 * 出力 recheck.json は件数・理由・指標のみ（形状を含めない）。採用確定ではない（権利保留・高さ根拠は不変）。
 */
export async function runRecheck({ captured, gmlDir, outDir }) {
  const prov = captured.result.records.filter((r) => r.status === 'candidate' || r.status === 'candidate-hold-license');
  if (!prov.length) return { status: 'not-needed', reason: 'no-provisional-candidates', provisional: 0 };
  if (!gmlDir || !fs.existsSync(gmlDir)) return { status: 'not-run', reason: 'no-gml-dir（取得済みGMLが無い。--gml-dir か取得経路が必要。件数は未計測）', provisional: prov.length };
  try {
    const cands = prov.map((r) => r._cand);
    const boxes = cands.map((c) => geomBbox(c.polys));
    const files = listGmlFiles(gmlDir);
    const { found, stats } = await scanGmlGeometries({ files, focusBoxes: boxes, marginM: 5 });
    const before = new Map(prov.map((r) => [r.sourceId, 'provisional-new']));
    const rc = recheckWithSourceGeometry({ candidates: cands, existingItems: captured.existing.items, gml: found, ctx: captured.ctx, before });
    const out = { status: 'done', provisional: prov.length, provenance: rc.provenance, gmlScan: stats, refined: rc.refinedStats, afterSummary: { byDecision: rc.summary.byDecision, byReason: rc.summary.byReason }, transitions: rc.transitions,
      adoption: 'provisional（権利保留・高さ根拠は不変。採用確定ではない）' };
    fs.writeFileSync(path.join(outDir, 'recheck.json'), JSON.stringify({ ...out, items: rc.results }, null, 1));
    return out;
  } catch (e) {
    if (e instanceof SupplementInputError) return { status: 'error', code: e.code, message: e.message, provisional: prov.length };
    throw e;
  }
}

export async function main(argv,{ cwd = process.cwd() } = {}) {
  const a = parseArgs(argv);
  if (!a['eval-bbox']) throw new SupplementInputError('missing-arg', '--eval-bbox minLon,minLat,maxLon,maxLat が必要');
  const evalBbox = a['eval-bbox'].split(',').map(Number);
  if (evalBbox.length !== 4 || evalBbox.some((v) => !Number.isFinite(v))) throw new SupplementInputError('bad-bbox', '--eval-bbox は数値4つ');
  const tileSize = a['tile-size'] ? Number(a['tile-size']) : 200;
  const plan = planScanFromEval(evalBbox, tileSize);
  if (a.meshes && a.meshes.split(',').sort().join() !== plan.requiredMeshes.join()) throw new SupplementInputError('mesh-mismatch', '--meshes が評価bboxの必要メッシュと一致しない（不足は no-judgeable-area、過剰は取得拡大になるため拒否）', { required: plan.requiredMeshes, given: a.meshes });
  // --declared-meshes: 取得・変換済みと宣言するメッシュ（必要メッシュの部分集合のみ可）。lockに無いメッシュ(区外/PLATEAU未収録)を
  // 「取得済み」と偽らない。宣言外の領域は covered に入らず no-existing-coverage で保留される（新規扱いにしない。fail closed）。
  const meshes = a['declared-meshes'] ? a['declared-meshes'].split(',').filter(Boolean).sort() : plan.requiredMeshes;
  if (a['declared-meshes'] && !meshes.every((m) => plan.requiredMeshes.includes(m))) throw new SupplementInputError('declared-meshes-not-subset', '--declared-meshes が必要メッシュの部分集合でない', { required: plan.requiredMeshes, given: meshes });
  const outDir = a['out-dir'] || path.join('temp', 'supplement-run', new Date().toISOString().replace(/[:.]/g, '-'));
  checkOutDir(outDir, cwd);
  const workDir = a['work-dir'] || path.join(path.dirname(outDir), path.basename(outDir) + '-work');
  checkOutDir(workDir, cwd);
  const offline = !!a.offline;
  // 既定256MiB: 実source-lockで住吉4メッシュの展開合計は244864939B(233.52MiB)。対象メッシュ限定の上限であり全市取得の許可ではない。
  const maxMb = a['max-mb'] ? Number(a['max-mb']) : DEFAULT_MAX_MB;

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
    const h = spawnSync('uvx', ['overturemaps', 'download', '--help'], { cwd, encoding: 'utf8' });
    if (h.error || h.status !== 0) throw new SupplementInputError('subprocess-failed', 'uvx overturemaps download --help failed; 再試行しない');
    sh('uvx', buildOvertureArgs({ helpText: h.stdout, release: a['candidates-source-version'], bbox: evalBbox, out: cand }), cwd);
  }
  const verified = a['license-verified'] === 'true';
  const args = ['--existing-jsonl', jsonl, '--converter-report', report, '--eval-bbox', evalBbox.join(','), '--scan-meshes', meshes.join(','), '--tile-size', String(tileSize),
    '--candidates', cand, '--candidates-format', 'geojson', '--source', a.source || 'overture-buildings', '--source-version', a['candidates-source-version'] || 'unspecified',
    '--out-dir', outDir, '--acquired-at', a['acquired-at'] || new Date().toISOString()];
  if (a.license) args.push('--license', a.license);
  if (verified) args.push('--license-verified', 'true');
  if (a.attribution) args.push('--attribution', a.attribution);
  if (a['accept-converter-skips']) args.push('--accept-converter-skips', 'true');
  if (a['quarantine-self-intersections']) args.push('--quarantine-self-intersections', 'true');
  let captured = null;
  const manifest = await runBuild(args, { onResult: (c) => { captured = c; } });

  // ---- 保留原因の診断 + 元CityGML(内周・分棟)での暫定候補の再照合（閾値・重複防止条件は不変、高さ推測なし） ----
  const gmlDir = a['gml-dir'] ? path.resolve(cwd, a['gml-dir']) : (pre ? path.resolve(cwd, workDir, 'bldg') : null); // 取得ジョブ内で取得済みのGMLを再利用
  const diagnosis = diagnoseHolds(captured.result.records, captured.existing.items);
  const recheck = a['no-recheck'] ? { status: 'skipped', reason: 'no-recheck' } : await runRecheck({ captured, gmlDir, outDir });

  // 新規候補の出典集計。再照合が done なら再照合後の実レコード、そうでなければ初回判定のレコード（basis で区別）。件数のみ。
  const candidateProvenance = recheck.status === 'done' && recheck.provenance
    ? { basis: 'after-recheck', ...recheck.provenance }
    : recheck.status === 'not-needed'
      ? { basis: 'first-pass-no-provisional', ...summarizeCandidateProvenance(captured.result.records) }
      : { basis: 'first-pass-recheck-' + recheck.status, ...summarizeCandidateProvenance(captured.result.records), note: '再照合後ではない（初回判定の候補）' };

  // ---- 結果（実入力に到達した場合のみ measured:true）。形状・秘密は含めない ----
  const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
  const ex = manifest.existingStats || {}; const m = manifest.counts;
  const summary = {
    measured: true, scope: 'bbox-limited（区全体の網羅率ではない。未走査範囲は no-existing-coverage で保留）',
    evalBbox, scanBbox: plan.scanBbox, requiredMeshes: meshes, tileSize, generatedAt: new Date().toISOString(),
    inputs: { existing2025: { file: path.basename(jsonl), sha256: sha(jsonl), extractedBuildings: manifest.inputs.existingTiles.count, coveredTiles: manifest.inputs.existingTiles.covered, stats: ex }, candidates: { file: path.basename(cand), sha256: sha(cand), count: manifest.inputs.candidates.count, source: a.source || 'overture-buildings', sourceVersion: a['candidates-source-version'] || 'unspecified' }, preflight: pre },
    counts: m, ...summarize(outDir, manifest), holdDiagnosis: diagnosis, recheck, candidateProvenance,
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
