#!/usr/bin/env node
// tools/supplement/run-city-offline.mjs [Issue #77 / 24区の補完を オフライン入力で一括生成]
//   node tools/supplement/run-city-offline.mjs --zip temp/osaka.zip --candidates temp/osaka.geojsonseq --out temp/city24 \
//        [--release 2026-11-18.0] [--wards 27118,27127] [--max-chunks N] [--prepare-only] [--no-quarantine]
// 入力: PLATEAU 2025 公式ZIP(source-lock対応) / Overture buildings の GeoJSON Feature 改行区切り(WGS84)。ネットワーク・有料API・秘密は使わない。
// 手順: (1)全区チャンク計画→必要メッシュ(lock内)のbldg GMLをZIPから1回ずつ共有cacheへ展開 (2)候補を1パスで空間索引 (3)PATHにオフライン uvx 代替を差し込み、
//   既存の run-ward-chunks(判定・元GML再照合・保留分離・重心区判定・id重複排除)を区ごとに実行 (4)区別overlay-mergedを1つの全市overlayへ統合し verify。
// 出力は <out>/ 配下のみ(git追跡dir配下は拒否)。publishable=false固定。自動採用しない。再開可能(state.json/索引マーカー/展開サイズ一致)。
// 必要: Node 18+, unzip(CLI), 本repoの tools/config/data/reports/mission79・data/processed/osaka-city/boundaries。Linux/macOS/WSL(PATH差替えは sh)。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMainModule } from '../lib/paths.js';
import { checkOverlayDir } from '../lib/local-overlay.js';
import { wardRings, planWardChunks } from '../lib/ward-chunks.js';
import { extractMeshes, indexCandidates } from '../lib/city-offline.js';
import { WARD_CODES } from './run-all-wards.mjs';
import { main as runWard } from './run-ward-chunks.mjs';
import { mergeCity, loadCityOverlay, verifyCityOverlay } from './city-overlay.mjs';

const BOOL = new Set(['prepare-only', 'no-quarantine', 'merge-only', 'merge-all', 'slim-done']);
export function parseArgs(argv) { const a = {}; for (let i = 0; i < argv.length; i++) { const k = argv[i].replace(/^--/, ''); if (BOOL.has(k)) a[k] = true; else a[k] = argv[++i]; } return a; }

export async function main(argv, { cwd = process.cwd() } = {}) {
  const a = parseArgs(argv);
  for (const k of (a['merge-only'] ? ['out'] : ['zip', 'candidates', 'out'])) if (!a[k]) throw new Error(`--${k} が必要`);
  const zip = path.resolve(cwd, a.zip || '.'), cand = path.resolve(cwd, a.candidates || '.'), out = path.resolve(cwd, a.out), release = a.release || '2026-11-18.0';
  checkOverlayDir(out, cwd);
  for (const f of (a['merge-only'] ? [] : [zip, cand])) if (!fs.existsSync(f)) throw new Error('入力が無い: ' + path.basename(f));
  const wards = a.wards ? a.wards.split(',') : WARD_CODES;
  const bad = wards.filter((w) => !WARD_CODES.includes(w)); if (bad.length) throw new Error('未知の区コード: ' + bad.join(','));
  fs.mkdirSync(out, { recursive: true });
  const lock = JSON.parse(fs.readFileSync(path.join(cwd, 'data/reports/mission79/source-lock.json'), 'utf8'));
  const boundary = JSON.parse(fs.readFileSync(path.join(cwd, 'data/processed/osaka-city/boundaries/administrative-boundaries.json'), 'utf8'));
  const lockMeshes = new Set(lock.entries.filter((e) => e.kind === 'bldg').map((e) => e.mesh));
  // (1) 全区の必要メッシュ(lock内のみ)と、全区の評価bbox和(候補索引の範囲)
  const need = new Set(); let region = [Infinity, Infinity, -Infinity, -Infinity];
  for (const w of wards) {
    const plan = planWardChunks({ rings: wardRings(boundary, w).rings, regressionBbox: null, lockMeshes });
    for (const c of plan.chunks) { for (const m of c.fetchMeshes) need.add(m); const b = c.evalBbox; region = [Math.min(region[0], b[0]), Math.min(region[1], b[1]), Math.max(region[2], b[2]), Math.max(region[3], b[3])]; }
  }
  const mergeOnly = !!a['merge-only'];
  const cacheDir = path.join(out, 'cache-bldg');
  const ex = mergeOnly ? { skipped: 'merge-only', missingInZip: [], sizeMismatch: [] } : extractMeshes({ zip, lock, meshes: [...need], cacheDir });
  console.error('[city-offline] extract ' + JSON.stringify({ ...ex, missingInZip: ex.missingInZip.length, sizeMismatch: ex.sizeMismatch.length }));
  if (ex.missingInZip.length || ex.sizeMismatch.length) throw new Error('ZIPがsource-lockと不整合(欠落/サイズ不一致)。版違いの可能性。中断');
  // (2) 候補索引
  const idxDir = path.join(out, 'cand-index');
  const idx = mergeOnly ? { skipped: 'merge-only', features: 1 } : await indexCandidates({ file: cand, dir: idxDir, region: [region[0] - 0.005, region[1] - 0.005, region[2] + 0.005, region[3] + 0.005] });
  console.error('[city-offline] candidates ' + JSON.stringify(idx));
  if (!idx.features) throw new Error('候補が0件(形式/範囲を確認: GeoJSON Feature 改行区切り, WGS84)');
  if (a['prepare-only']) return { prepared: true, extract: ex, candidates: idx };
  // (3) オフライン uvx 代替をPATH先頭へ
  const bin = path.join(out, 'shim-bin'); fs.mkdirSync(bin, { recursive: true });
  const shim = fileURLToPath(new URL('./city-offline-uvx-shim.mjs', import.meta.url));
  fs.writeFileSync(path.join(bin, 'uvx'), `#!/bin/sh\nexec "${process.execPath}" "${shim}" "$@"\n`, { mode: 0o755 });
  process.env.PATH = bin + path.delimiter + process.env.PATH; process.env.LC_CAND_INDEX = idxDir;
  const wardRun = path.join(out, 'ward-run'), perWard = {}, errors = {};
  for (const w of mergeOnly ? [] : wards) {
    const wr = path.join(wardRun, 'ward-' + w); fs.mkdirSync(wr, { recursive: true });
    const link = path.join(wr, 'cache-bldg'); if (!fs.existsSync(link)) fs.symlinkSync(cacheDir, link, 'dir'); // 共有cache(区間で再展開しない)
    try {
      const s = await runWard(['--ward-code', w, '--work-root', wr, '--release', release, '--max-total-mb', '1000000', '--include-regression', '--pr74-root', '.',
        ...(a['no-quarantine'] ? [] : ['--quarantine-self-intersections']), ...(a['max-chunks'] ? ['--max-chunks', a['max-chunks']] : []),
        ...(a['preconverted-dir'] ? ['--preconverted-dir', a['preconverted-dir']] : []), ...(a['slim-done'] ? ['--slim-done'] : [])], { cwd });
      perWard[w] = { ward: s.ward, chunksTotal: s.chunksTotal, done: s.chunksDone, failed: s.chunksFailed, notJudgeable: s.chunksNotJudgeable, converterSkip: s.chunksBlockedConverterSkip, budgetSkip: s.chunksSkippedBudget, notRun: s.chunksNotRun, stoppedOnFailure: s.stoppedOnFailure ?? null,
        uniqueInWard: s.uniqueInWardOutsideRegressionBbox ?? null, overlayBuildings: s.mergedOverlay?.buildings ?? 0 };
    } catch (e) { errors[w] = String(e.message || e).slice(0, 200); }
  }
  // (4) 全市統合 + verify（既存 city-overlay と同一契約）
  const overlays = [];
  // --merge-all/--merge-only: 一部区だけ更新しても、既に overlay-merged がある全24区を再統合する(無い区は absent として数える。補完済みに数えない)。
  const mergeSet = (mergeOnly || a['merge-all']) ? WARD_CODES : wards;
  for (const w of mergeSet) { const d = path.join(wardRun, 'ward-' + w, 'overlay-merged'); const ov = fs.existsSync(d) ? loadCityOverlay(d) : null; if (ov) overlays.push({ code: w, ...ov }); }
  const cityDir = path.join(out, 'overlay-city'); let merged = null, verify = null;
  if (overlays.length) {
    const r = mergeCity(overlays); fs.rmSync(cityDir, { recursive: true, force: true }); fs.mkdirSync(cityDir, { recursive: true });
    fs.writeFileSync(path.join(cityDir, 'manifest.json'), JSON.stringify(r.manifest));
    for (const [f, o] of Object.entries(r.tiles)) fs.writeFileSync(path.join(cityDir, f), JSON.stringify(o));
    verify = verifyCityOverlay({ manifest: r.manifest, tiles: r.tiles }); merged = { ...r.totals, perWard: r.perWard, rejected: r.rejected };
  }
  const summary = { schema: 'city-offline-summary-v1', release, generatedAt: new Date().toISOString(), publishable: false, adopted: 0, input: { extract: { ...ex, missingInZip: 0, sizeMismatch: 0 }, candidates: idx },
    wards: perWard, errors, cityOverlay: merged, verify, note: '匿名集計のみ。未判定(lock外)/停止/失敗は補完済みに数えない。保留は昇格しない。形状は temp 配下のみ。' };
  fs.writeFileSync(path.join(out, 'city-summary.json'), JSON.stringify(summary, null, 1));
  return summary;
}
if (isMainModule(import.meta.url)) { try { const s = await main(process.argv.slice(2)); console.log(JSON.stringify(s, null, 1)); process.exit(s.verify && !s.verify.ok ? 1 : 0); } catch (e) { console.error(String(e.message || e)); process.exit(2); } }
