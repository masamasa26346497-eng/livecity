#!/usr/bin/env node
// tools/supplement/run-ward-chunks.mjs  [Issue #77 / 住吉区全域のチャンク処理。非公開・無償・チェックポイント付き]
//   node tools/supplement/run-ward-chunks.mjs --release 2026-11-18.0 [--chunks 51357309,51357319 | --max-chunks 2] [--max-total-mb 1300]
//        [--include-regression] [--work-root temp/ward-run/sumiyoshi] [--dry-run] [--no-overture]
// 流れ: 公式N03境界→3次メッシュ単位チャンク→(PLATEAU 2025 メッシュは共有キャッシュへ resume 取得)→変換→Overture(チャンクbbox)→既存の run-local-compare（元GML再照合込み）→
//       チャンク別overlay→区ポリゴン重心+id重複排除でマージ。結果は <work-root>/state.json（集計のみ）。形状は temp/ 配下のみで Git/artifact/Preview へ出さない。
// 安全: 累計取得 --max-total-mb 超過でチャンクを開始しない / 失敗で停止（再試行しない）/ 完了チャンクは再実行しない / 出力が git追跡dir配下なら拒否 / publishable=false 固定。
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { isMainModule } from '../lib/paths.js';
import { SupplementInputError } from '../lib/supplement-pipeline.js';
import { exportOverlay, checkOverlayDir } from '../lib/local-overlay.js';
import { wardRings, planWardChunks, chunkSizeMB, mergeBuildings, inWardCandidateIds, unionClasses, nonNewIds, reconcileOverlay, reconcileCacheMeshes, missingGmlMeshes } from '../lib/ward-chunks.js';
import { buildOvertureArgs, main as compare } from './run-local-compare.mjs';
import { withBackoff } from '../lib/retry-backoff.js';
import { overlapHeldIdsForChunk } from './overlap-exclude.mjs';
import { concatPreconverted, slimChunkDir } from '../lib/preconverted-concat.js';

/** 取得完了と判定可能を区別する記録。evalTiles=評価範囲が触れるタイル数、judgeableTiles=3×3近傍が全て被覆済みのタイル数。 */
export function judgeSummary(st) {
  const e = Number(st && st.evalTiles), j = Number(st && st.judgeableTiles);
  if (!Number.isFinite(e) || !Number.isFinite(j) || e <= 0) return { evalTiles: null, judgeableTiles: null, judgeableRatio: null, partial: null };
  return { evalTiles: e, judgeableTiles: j, judgeableRatio: Math.round(j / e * 1000) / 1000, partial: j < e };
}
export const JUDGE_VERSION = 'seamfix-1e-4-v1';
export const SUMIYOSHI = { code: '27120', regressionBbox: [135.4928, 34.6047, 135.4972, 34.6083] };
/** 区ごとの回帰bbox(400m評価範囲)。実測で確立済みの区のみ。他区は null(=区全域チャンクのみ。住吉の値や候補を流用しない)。--regression-bbox w,s,e,n で明示指定も可。 */
export function regressionBboxFor(wardCode, arg = null) {
  if (arg) { const v = String(arg).split(',').map(Number); if (v.length !== 4 || v.some((x) => !Number.isFinite(x))) throw new Error('--regression-bbox は w,s,e,n'); return v; }
  return wardCode === SUMIYOSHI.code ? SUMIYOSHI.regressionBbox : null;
}
/** 区別の既定作業ディレクトリ(区間で state/cache/overlay が混ざらない) */
export const defaultWorkRoot = (wardCode) => path.join('temp', 'ward-run', wardCode === SUMIYOSHI.code ? 'sumiyoshi' : 'ward-' + wardCode);
const BOOL = new Set(['include-regression', 'dry-run', 'no-overture', 'quarantine-self-intersections', 'slim-done']);
export function parseArgs(argv) { const a = {}; for (let i = 0; i < argv.length; i++) { const k = argv[i].replace(/^--/, ''); if (BOOL.has(k)) a[k] = true; else a[k] = argv[++i]; } return a; }

const run = (cmd, args, cwd, opt = {}) => {
  const r = spawnSync(cmd, args, { cwd, stdio: opt.capture ? ['ignore', 'pipe', 'inherit'] : ['ignore', 'inherit', 'inherit'], encoding: 'utf8', maxBuffer: 1 << 26 });
  if (r.error || r.status !== 0) throw new SupplementInputError('subprocess-failed', `${path.basename(cmd)} ${args[0] ?? ''} failed (exit ${r.status ?? r.error?.code}); 再試行しない`);
  return r.stdout;
};


// Windows 非管理者では fs.symlinkSync が EPERM になる。symlink → hardlink(権限不要・同一ボリューム) → copy の順に退避する(権限昇格/開発者モード不要)。
// コピー時はサイズ一致を検証する。キャッシュ(cache-bldg)はチャンクをまたいで再利用されるので、リンクが作れない場合のみ容量が増える。
const FALLBACK_CODES = new Set(['EPERM', 'EACCES', 'EXDEV', 'EINVAL', 'ENOTSUP', 'UNKNOWN']);
export function linkOrCopy(src, dst, fsImpl = fs, platform = process.platform) {
  if (platform !== 'win32') { try { fsImpl.symlinkSync(src, dst); return 'symlink'; } catch (e) { if (!FALLBACK_CODES.has(e.code)) throw e; } }
  try { fsImpl.linkSync(src, dst); return 'hardlink'; } catch (e) { if (!FALLBACK_CODES.has(e.code)) throw e; }
  fsImpl.copyFileSync(src, dst);
  if (fsImpl.statSync(src).size !== fsImpl.statSync(dst).size) { try { fsImpl.rmSync(dst, { force: true }); } catch {} throw new SupplementInputError('copy-size-mismatch', 'GMLコピーのサイズ不一致', { file: path.basename(src) }); }
  return 'copy';
}

export async function main(argv, { cwd = process.cwd() } = {}) {
  const a = parseArgs(argv);
  const root = path.resolve(cwd, a['pr74-root'] || '.');
  const wardCode = a['ward-code'] || SUMIYOSHI.code, regBbox = regressionBboxFor(wardCode, a['regression-bbox']);
  const workRoot = path.resolve(cwd, a['work-root'] || defaultWorkRoot(wardCode));
  checkOverlayDir(workRoot, cwd);
  const boundary = JSON.parse(fs.readFileSync(path.resolve(cwd, a.boundary || 'data/processed/osaka-city/boundaries/administrative-boundaries.json'), 'utf8'));
  const lock = JSON.parse(fs.readFileSync(path.join(root, 'data', 'reports', 'mission79', 'source-lock.json'), 'utf8'));
  const { rings, source, wardName } = wardRings(boundary, wardCode);
  const lockMeshes = new Set(lock.entries.filter((e) => e.kind === 'bldg').map((e) => e.mesh));
  const plan = planWardChunks({ rings, regressionBbox: regBbox, lockMeshes });
  const maxTotal = a['max-total-mb'] ? Number(a['max-total-mb']) : 1300;
  fs.mkdirSync(workRoot, { recursive: true });
  const statePath = path.join(workRoot, 'state.json');
  const state = fs.existsSync(statePath) ? JSON.parse(fs.readFileSync(statePath, 'utf8')) : { chunks: {} };
  // 判定ロジックの版(継ぎ目修正 rectInUnion 1e-4m 等)。記録の版が違う state の done/not-judgeable は旧ロジックの結果なので再評価する
  // (福島: 継ぎ目修正後に再判定3チャンクだけ更新され、残り10チャンクが旧結果のまま=暫定新規 281 と全再実行 325 が食い違った原因)。
  if (state.judgeVersion !== JUDGE_VERSION) { let n = 0; for (const [id, c] of Object.entries(state.chunks || {})) if (c && (c.status === 'done' || c.status === 'not-judgeable')) { delete state.chunks[id]; n++; } state.judgeVersion = JUDGE_VERSION; state.chunksInvalidatedByJudgeVersion = (state.chunksInvalidatedByJudgeVersion || 0) + n; }
  const save = () => fs.writeFileSync(statePath, JSON.stringify(state, null, 1));
  const want = a.chunks ? a.chunks.split(',') : plan.chunks.filter((c) => a['include-regression'] || !c.containsRegressionBbox).map((c) => c.id);
  const unknown = want.filter((id) => !plan.chunks.some((c) => c.id === id)); if (unknown.length) throw new SupplementInputError('unknown-chunk', 'チャンク計画に無いID', { unknown });
  const maxChunks = a['max-chunks'] ? Number(a['max-chunks']) : Infinity;
  const planSummary = { ward: wardName, boundary: { source: source && source.source, referenceDate: source && source.referenceDate, kind: 'official-n03' }, wardBbox: plan.wardBbox, chunksTotal: plan.chunks.length,
    unionMeshes: new Set(plan.chunks.flatMap((c) => c.fetchMeshes)).size, unionMB: chunkSizeMB(lock, [...new Set(plan.chunks.flatMap((c) => c.fetchMeshes))]), chunks: plan.chunks.map((c) => ({ id: c.id, mb: chunkSizeMB(lock, c.fetchMeshes), meshes: c.fetchMeshes.length, containsRegressionBbox: c.containsRegressionBbox })) };
  if (a['dry-run']) return { dryRun: true, ...planSummary, selected: want };

  const cache = path.join(workRoot, 'cache-bldg');
  // resume: 記録(state.cacheMeshes)ではなくディスク上の実GMLを真とする（キャッシュ削除後の再開で既存被覆が欠落する不具合の修正）。
  const onDisk = fs.existsSync(cache) ? fs.readdirSync(cache).map((n) => ({ name: n, size: fs.statSync(path.join(cache, n)).size })) : [];
  const rc = reconcileCacheMeshes(state.cacheMeshes, onDisk);
  if (rc.staleRecorded.length) { state.staleCacheMeshesDropped = (state.staleCacheMeshesDropped || 0) + rc.staleRecorded.length; }
  state.cacheMeshes = rc.cacheMeshes; save();
  const cacheMeshes = new Set(rc.cacheMeshes);
  let started = 0;
  for (const id of want) {
    if (state.chunks[id] && (state.chunks[id].status === 'done' || state.chunks[id].status === 'not-judgeable')) continue;
    if (started >= maxChunks) break;
    const ch = plan.chunks.find((c) => c.id === id);
    const need = ch.fetchMeshes.filter((m) => !cacheMeshes.has(m));
    const after = chunkSizeMB(lock, [...cacheMeshes, ...need]);
    if (after > maxTotal) { state.chunks[id] = { status: 'skipped-budget', cacheMBAfter: after, maxTotal }; save(); continue; }
    started++;
    const t0 = Date.now(), dir = path.join(workRoot, 'chunk-' + id), rec = { status: 'running', evalBbox: ch.evalBbox, fetchMeshes: ch.fetchMeshes, requiredMeshes: ch.requiredMeshes, newlyFetchedMB: chunkSizeMB(lock, need) };
    state.chunks[id] = rec; save();
    try {
      if (need.length) run(process.execPath, [path.join(root, 'tools', 'mission79-plateau2025-fetch.mjs'), '--meshes', need.join(','), '--kinds', 'bldg', '--out', cache, '--max-mb', String(maxTotal)], root);
      for (const m of need) cacheMeshes.add(m); state.cacheMeshes = [...cacheMeshes]; save();
      fs.rmSync(dir, { recursive: true, force: true });
      const gml = path.join(dir, 'gml'); fs.mkdirSync(gml, { recursive: true }); fs.mkdirSync(cache, { recursive: true });
      const names = fs.readdirSync(cache).filter((f) => f.endsWith('.gml') && ch.fetchMeshes.includes(f.slice(0, 8)));
      // lock内にこのチャンクを覆う建物メッシュが1つも無い(fetchMeshes=0 等)場合、変換器は 'No GML files found' で失敗していた。
      // これは「取得失敗」ではなく「PLATEAU 2025 lock が覆っていない=未判定」。建物なし(0棟)とも解釈せず not-judgeable として記録し続行する。
      if (!names.length) throw new SupplementInputError('no-judgeable-area', 'lock内に当該チャンクを覆う建物メッシュが無い(判定不能・建物なしとは解釈しない)', { fetchMeshes: ch.fetchMeshes.length });
      // 被覆申告(--declared-meshes)する全メッシュの実GMLが揃っていること。欠けたまま判定すると既存被覆なし=新規と誤分類する。
      const miss = missingGmlMeshes(ch.fetchMeshes, names);
      if (miss.length) throw new SupplementInputError('cache-incomplete', '申告メッシュの実GMLが不足（判定を中止）', { missing: miss.length });
      for (const f of names) linkOrCopy(path.join(cache, f), path.join(gml, f));
      rec.gmlFiles = names.length; rec.fetchComplete = true; // 取得完了(実GML全数)。判定可能タイル数は比較後に rec.judge へ別記録(取得完了≠判定可能)
      const jsonl = path.join(dir, 'existing-2025.jsonl');
      // --preconverted-dir 明示時のみ: 事前変換済み <GML名>.jsonl を連結(報告照合・ID重複排除)。未指定なら従来どおり変換器を実行。
      if (a['preconverted-dir']) { const pc = concatPreconverted({ preDir: path.resolve(cwd, a['preconverted-dir']), gmlNames: names, outJsonl: jsonl }); rec.preconverted = { files: pc.stats.files, converted: pc.stats.converted, duplicateIdsDropped: pc.stats.duplicateIds, quarantined: pc.quarantined }; }
      else run(process.execPath, [path.join(root, 'tools', 'mission36k-convert-citygml-runtime.mjs'), '--input', gml, '--output', jsonl], root);
      const cand = path.join(dir, 'overture.geojson');
      if (!a['no-overture']) {
        const help = run('uvx', ['overturemaps', 'download', '--help'], root, { capture: true });
        // 429(Overture STAC のレート制限)のみ Retry-After 尊重の有限バックオフ(既定4回・上限120秒)。逐次1本のまま(並列化や回避はしない)。他の失敗は再試行しない。
        const oa = buildOvertureArgs({ helpText: help, release: a.release, bbox: ch.evalBbox, out: cand });
        const ov = await withBackoff(async () => { const r = spawnSync('uvx', oa, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 }); return { ok: !r.error && r.status === 0, output: String(r.stderr || '') + String(r.stdout || '') }; }, { maxRetries: Number(a['overture-retries'] ?? 4) });
        rec.overtureAttempts = ov.attempts; rec.overtureWaitsSec = ov.waits.map((w) => Math.round(w / 1000));
        if (!ov.ok) throw new SupplementInputError(ov.rateLimited ? 'overture-rate-limited' : 'subprocess-failed', `uvx overturemaps failed${ov.rateLimited ? ' (HTTP 429 継続: ' + ov.attempts + '試行後に停止)' : ''}`);
      } else if (!fs.existsSync(cand)) throw new SupplementInputError('no-candidates', '--no-overture には事前配置の候補が必要');
      const outDir = path.join(dir, 'compare');
      const summary = await compare(['--eval-bbox', ch.evalBbox.join(','), '--jsonl', jsonl, '--candidates', cand, '--candidates-source-version', a.release, '--gml-dir', gml, '--out-dir', outDir, '--declared-meshes', ch.fetchMeshes.join(','), '--max-mb', String(maxTotal), ...(a['quarantine-self-intersections'] ? ['--quarantine-self-intersections'] : [])], { cwd: root });
      const ov = summary.recheck && summary.recheck.status === 'done' ? exportOverlay({ runDir: outDir, outDir: path.join(dir, 'overlay'), cwd }) : null;
      // 区ポリゴン内（かつ400m回帰bbox外）の件数だけで分類を数え直す。区外(隣接市区)の候補は区の件数に混ぜない。
      const inW = inWardCandidateIds(JSON.parse(fs.readFileSync(cand, 'utf8')), rings, regBbox);
      const rd = (f) => JSON.parse(fs.readFileSync(path.join(outDir, f), 'utf8'));
      const cnt = (items, keyOf) => { const o = {}; let n = 0; for (const it of items) if (inW.ids.has(String(it.sourceId))) { n++; const k = keyOf(it); o[k] = (o[k] || 0) + 1; } return { n, by: o }; };
      const holdW = cnt(rd('hold.json').buildings, (b) => b.decisionReason ?? b.reason ?? 'unknown');
      const matchW = cnt(rd('matched-existing.json').items, (m) => m.reason ?? 'unknown');
      let newW = 0, newHeightUnknown = 0;
      if (ov) { const om = JSON.parse(fs.readFileSync(path.join(dir, 'overlay', 'manifest.json'), 'utf8')); for (const t of om.tiles) for (const b of JSON.parse(fs.readFileSync(path.join(dir, 'overlay', t.file), 'utf8')).buildings) if (inW.ids.has(String(b.sourceId))) { newW++; if (b.h == null) newHeightUnknown++; } }
      // チャンク横断の一意集計用の分類表（非公開・temp配下のみ。IDは出力しない）。regression=400m回帰bbox内（別枠で数える）
      const cls = {}, regCls = {};
      for (const it of rd('hold.json').buildings) { const k = String(it.sourceId); const c = 'hold:' + (it.decisionReason ?? it.reason ?? 'unknown'); if (inW.ids.has(k)) cls[k] = c; else if (inW.regIds.has(k)) regCls[k] = c; }
      for (const it of rd('matched-existing.json').items) { const k = String(it.sourceId); if (inW.ids.has(k)) cls[k] = 'matched'; else if (inW.regIds.has(k)) regCls[k] = 'matched'; }
      if (ov) { const om = JSON.parse(fs.readFileSync(path.join(dir, 'overlay', 'manifest.json'), 'utf8')); for (const t of om.tiles) for (const b of JSON.parse(fs.readFileSync(path.join(dir, 'overlay', t.file), 'utf8')).buildings) { const k = String(b.sourceId); if (inW.ids.has(k)) cls[k] = 'new'; else if (inW.regIds.has(k)) regCls[k] = 'new'; } }
      fs.writeFileSync(path.join(dir, 'classes.json'), JSON.stringify({ cls, regCls }));
      rec.inWard = { overtureInWardOutsideRegression: inW.ids.size, overtureInRegressionBboxExcluded: inW.excludedRegression, overtureOutsideWard: inW.total - inW.ids.size - inW.excludedRegression, hold: holdW, matchedExisting: matchW, provisionalNewAfterRecheck: newW, provisionalNewHeightUnknown: newHeightUnknown };
      if (a['slim-done']) { // 省容量化: 再開/overlay に不要な巨大ファイルのみ(既存輪郭の >5%重なり判定は先に確定して保存してから消す)。このチャンクdir(work配下)以外は触らない。
        const r0 = overlapHeldIdsForChunk(dir); fs.writeFileSync(path.join(dir, 'overlap-held.json'), JSON.stringify({ ids: [...r0.ids], missingExisting: r0.missingExisting }));
        rec.slimFreedMB = Math.round(slimChunkDir(dir) / 1048576); }
      Object.assign(rec, { status: 'done', counts: summary.counts, byStatus: summary.byStatus, holdByReason: summary.holdByReason, matchedByReason: summary.matchedByReason,
        existing2025Extracted: summary.inputs.existing2025.extractedBuildings, judge: judgeSummary(summary.inputs.existing2025.stats), quarantine: { buildings: (summary.inputs.existing2025.stats || {}).quarantinedBuildings || 0, tiles: (summary.inputs.existing2025.stats || {}).quarantinedTiles || 0 }, overtureCandidates: summary.inputs.candidates.count,
        recheck: { status: summary.recheck.status, provisional: summary.recheck.provisional, afterByDecision: summary.recheck.afterSummary && summary.recheck.afterSummary.byDecision, gmlScan: summary.recheck.gmlScan },
        overlayBuildings: ov ? ov.buildings : null, overlayTiles: ov ? ov.tiles : null, droppedByRecheck: ov ? ov.droppedByRecheck : null, seconds: Math.round((Date.now() - t0) / 1000) });
    } catch (e) {
      // 判定可能タイル0（区の端でlock外メッシュに接する細片など）は「失敗」ではなく「判定不能(未判定)」として記録して続行する。0件=新規なし、とは解釈しない。
      // 変換器が棟を落とした(自己交差等): 落ちた棟の近傍を「新規」にしない安全側ガード。受理せず(acceptしない)、このチャンクだけ blocked として記録し区の処理は続行する。0件=新規なし、とは解釈しない。
      if (e instanceof SupplementInputError && e.code === 'converter-skipped') { Object.assign(rec, { status: 'blocked-converter-skip', skippedByReason: e.detail && e.detail.skipped, seconds: Math.round((Date.now() - t0) / 1000) }); save(); continue; }
      if (e instanceof SupplementInputError && e.code === 'no-judgeable-area') { Object.assign(rec, { status: 'not-judgeable', reason: e.code, seconds: Math.round((Date.now() - t0) / 1000) }); save(); continue; }
      Object.assign(rec, { status: 'failed', error: (e.code || 'error') + ': ' + String(e.message).slice(0, 200), seconds: Math.round((Date.now() - t0) / 1000) }); save();
      return { stoppedOnFailure: id, ...finalize() };
    }
    save();
  }
  return finalize();

  function finalize() {
    const done = Object.entries(state.chunks).filter(([, c]) => c.status === 'done').map(([id]) => id);
    const files = [];
    for (const id of done) {
      const od = path.join(workRoot, 'chunk-' + id, 'overlay'); if (!fs.existsSync(path.join(od, 'manifest.json'))) continue;
      for (const t of JSON.parse(fs.readFileSync(path.join(od, 'manifest.json'), 'utf8')).tiles) files.push(JSON.parse(fs.readFileSync(path.join(od, t.file), 'utf8')));
    }
    const cl = done.map((id) => { try { return JSON.parse(fs.readFileSync(path.join(workRoot, 'chunk-' + id, 'classes.json'), 'utf8')); } catch { return null; } }).filter(Boolean);
    const classified = new Set(cl.flatMap((c) => [...Object.keys(c.cls || {}), ...Object.keys(c.regCls || {})]));
    // 既存2025輪郭と >5% 重なる候補は暫定表示から除外(保留維持・昇格/削除なし)。既存輪郭が無いチャンクは件数のみ記録。
    const overlapHeld = new Set(); let overlapMissingExisting = 0;
    for (const id of done) { const cd = path.join(workRoot, 'chunk-' + id), hp = path.join(cd, 'overlap-held.json');
      const r = fs.existsSync(hp) ? (() => { const h = JSON.parse(fs.readFileSync(hp, 'utf8')); return { ids: h.ids, missingExisting: h.missingExisting }; })() : overlapHeldIdsForChunk(cd); for (const x of r.ids) overlapHeld.add(x); overlapMissingExisting += r.missingExisting; }
    const excl = nonNewIds(cl.flatMap((c) => [c.cls, c.regCls])); for (const x of overlapHeld) excl.add(x);
    const m = mergeBuildings(files, rings, excl, classified.size ? classified : null);
    const uniqueInWard = unionClasses(cl.map((c) => c.cls));
    const regression = unionClasses(cl.map((c) => c.regCls));
    const sum = (k) => done.reduce((n, id) => n + (state.chunks[id][k] || 0), 0);
    const byStatus = {}; for (const id of done) for (const [k, v] of Object.entries(state.chunks[id].byStatus || {})) byStatus[k] = (byStatus[k] || 0) + v;
    const merged = path.join(workRoot, 'overlay-merged');
    if (m.kept) {
      fs.rmSync(merged, { recursive: true, force: true }); fs.mkdirSync(merged, { recursive: true });
      // 本体の補完レイヤーは manifest.schema と tileSize を検証する（欠けると 'manifest-schema' で enable に失敗し、全域表示が 0 棟になる: Issue #77 実測で判明）。
      // チャンクのoverlay manifest から層の共通項目（schema/座標系/tileSize/license/出典版）だけを引き継ぐ。入力ハッシュや件数など、チャンク固有の項目は引き継がない。
      const firstDone = done.map((id) => path.join(workRoot, 'chunk-' + id, 'overlay', 'manifest.json')).find((f) => fs.existsSync(f));
      const base = firstDone ? JSON.parse(fs.readFileSync(firstDone, 'utf8')) : {};
      const common = Object.fromEntries(['schema', 'layer', 'defaultEnabled', 'lazyLoad', 'coordinateSystem', 'coordinateConvention', 'tileSize', 'license', 'licenseStatus', 'source'].filter((k) => k in base).map((k) => [k, base[k]]));
      const tiles = []; for (const [k, t] of m.tiles) { const f = `tile_${k}.json`; fs.writeFileSync(path.join(merged, f), JSON.stringify({ tx: t.tx, tz: t.tz, tileSize: base.tileSize, layer: 'supplement', count: t.buildings.length, buildings: t.buildings })); tiles.push({ tx: t.tx, tz: t.tz, file: f, count: t.buildings.length }); }
      fs.writeFileSync(path.join(merged, 'manifest.json'), JSON.stringify({ ...common, counts: { buildings: m.kept, tiles: tiles.length }, tiles, localPrivateOverlay: true, basis: 'after-citygml-recheck', publishable: false, note: '非公開ローカル専用（区ポリゴン重心・id重複排除後）。Git/Preview/公開へ置かない。' }, null, 1));
    }
    const out = { ...planSummary, chunksDone: done.length, chunksFailed: Object.values(state.chunks).filter((c) => c.status === 'failed').length, chunksBlockedConverterSkip: Object.values(state.chunks).filter((c) => c.status === 'blocked-converter-skip').length, chunksNotJudgeable: Object.values(state.chunks).filter((c) => c.status === 'not-judgeable').length, chunksSkippedBudget: Object.values(state.chunks).filter((c) => c.status === 'skipped-budget').length,
      chunksNotRun: plan.chunks.length - Object.keys(state.chunks).length, cacheMB: chunkSizeMB(lock, state.cacheMeshes || []), cacheMeshes: (state.cacheMeshes || []).length,
      uniqueInWardOutsideRegressionBbox: uniqueInWard, regressionBbox400m: regression,
      inWardTotals: (() => { const t = { overtureInWard: 0, hold: 0, matchedExisting: 0, provisionalNew: 0, heightUnknown: 0, holdByReason: {}, matchedByReason: {} }; for (const id of done) { const w = state.chunks[id].inWard; if (!w) continue; t.overtureInWard += w.overtureInWardOutsideRegression; t.hold += w.hold.n; t.matchedExisting += w.matchedExisting.n; t.provisionalNew += w.provisionalNewAfterRecheck; t.heightUnknown += w.provisionalNewHeightUnknown; for (const [k, v] of Object.entries(w.hold.by)) t.holdByReason[k] = (t.holdByReason[k] || 0) + v; for (const [k, v] of Object.entries(w.matchedExisting.by)) t.matchedByReason[k] = (t.matchedByReason[k] || 0) + v; } return t; })(),
      totals: { existing2025ExtractedSumOverChunks: sum('existing2025Extracted'), overtureCandidatesSumOverChunks: sum('overtureCandidates'), byStatus, provisionalAfterRecheckSumOverChunks: sum('overlayBuildings') },
      mergedOverlay: { buildings: m.kept, outsideWardCentroid: m.outsideWard, duplicateIds: m.duplicates, heldByCrossChunkClass: m.heldByUnion, heldByExistingOverlapGt5SourceIds: overlapHeld.size, overlapCheckMissingExistingChunks: overlapMissingExisting, notClassifiedExcluded: m.notClassified, publishable: false, reconcile: reconcileOverlay(cl.map((c) => c.cls), m) }, seconds: sum('seconds') };
    fs.writeFileSync(path.join(workRoot, 'ward-summary.json'), JSON.stringify(out, null, 1));
    return out;
  }
}

if (isMainModule(import.meta.url)) {
  try { console.log(JSON.stringify(await main(process.argv.slice(2)), null, 1)); }
  catch (e) { if (e instanceof SupplementInputError) { console.error(JSON.stringify({ error: { code: e.code, message: e.message, detail: e.detail } })); process.exit(2); } throw e; }
}
