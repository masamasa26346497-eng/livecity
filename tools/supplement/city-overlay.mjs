#!/usr/bin/env node
// tools/supplement/city-overlay.mjs [Issue #77 / 24区の補完 台帳・全市overlay統合・検証]
//   node tools/supplement/city-overlay.mjs ledger --out <新規.json> [--md <新規.md>]
//   node tools/supplement/city-overlay.mjs merge  --out-dir <新規dir> [--work temp/ward-run]
//   node tools/supplement/city-overlay.mjs verify --dir <overlay dir>
// 出力(ledger)は匿名集計のみ。merge/verify が扱う形状は temp/ 配下のみ(Git/artifact/公開へ出さない)。publishable=false 固定。
// 全市overlayは #75 の serve-main の overlay(メモリ) = {manifest, tiles} へそのまま渡せる(loadCityOverlay)。
import fs from 'node:fs';
import path from 'node:path';
import { isMainModule } from '../lib/paths.js';
import { WARD_CODES, isWardComplete } from './run-all-wards.mjs';
import { JUDGE_VERSION } from './run-ward-chunks.mjs';

const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };
const TILE_RE = /^tile_-?\d+_-?\d+\.json$/;

/** 区の状態を分離して分類する。未判定(lock外)・停止・失敗・旧判定を「補完済」と混ぜない。 */
export function classifyWard(agg) {
  if (!agg) return { state: 'no-aggregate', action: 'run' };
  const redo = (agg.chunksFailed || 0) + (agg.chunksSkippedBudget || 0) + (agg.chunksNotRun || 0) + (agg.chunksBlockedConverterSkip || 0);
  const judgeOld = agg.judgeVersion !== JUDGE_VERSION;
  const fixedKeys = !!(agg.mergedOverlayCounts && agg.mergedOverlayCounts.measuredWithFixedKeys);
  if (redo > 0) return { state: 'needs-rerun', action: 'run', reason: `失敗/予算skip/未実行/converter-skip ${redo}` };
  if (!fixedKeys) return { state: 'stale-keys', action: 'run', reason: '旧anonymize誤キー集計(無効)' };
  if (judgeOld) return { state: 'stale-judge', action: 'run', reason: `判定版 ${agg.judgeVersion ?? '記録なし'} != ${JUDGE_VERSION}` };
  if ((agg.chunksNotJudgeable || 0) > 0) return { state: 'partial-lock-gap', action: 'none-fetchable', reason: `lock外 ${agg.chunksNotJudgeable} チャンクは未判定(取得で解けない)` };
  return { state: isWardComplete(agg) ? 'complete-chunks' : 'inconsistent', action: 'none' };
}

export function buildLedger({ codes = WARD_CODES, load, workRoot = 'temp/ward-run', exists = fs.existsSync }) {
  const rows = codes.map((code) => {
    const agg = load(code), c = classifyWard(agg);
    const u = agg?.uniqueInWardOutsideRegressionBbox || {};
    const mc = agg?.mergedOverlayCounts || {};
    return {
      wardCode: code, ward: agg?.ward ?? null, state: c.state, action: c.action, reason: c.reason ?? null,
      chunks: agg ? { total: agg.chunksTotal, done: agg.chunksDone, notJudgeable: agg.chunksNotJudgeable || 0, failed: agg.chunksFailed || 0, budgetSkip: agg.chunksSkippedBudget || 0, notRun: agg.chunksNotRun || 0, converterSkip: agg.chunksBlockedConverterSkip || 0 } : null,
      candidates: agg ? { uniqueOverture: u.unique ?? null, matchedExisting: u.matched ?? null, hold: u.hold ?? null, provisionalNew: u.new ?? null, overlayBuildings: mc.buildings ?? null, excludedOutsideWard: mc.outsideWardCentroid ?? null, excludedDuplicateIds: mc.duplicateIds ?? null, excludedNotClassified: mc.notClassifiedExcluded ?? null, excludedHeldCrossChunk: mc.heldByCrossChunkClass ?? null } : null,
      quarantine: agg?.quarantineTotals ?? null,
      aggregateGeneratedAt: agg?.generatedAt ?? null, judgeVersion: agg?.judgeVersion ?? null,
      overlayOnDiskNow: exists(path.join(workRoot, 'ward-' + code, 'overlay-merged', 'manifest.json')),
      adopted: 0, publishable: false,
    };
  });
  const sum = (f) => rows.reduce((n, r) => n + (f(r) || 0), 0);
  const by = rows.reduce((a, r) => (a[r.state] = (a[r.state] || 0) + 1, a), {});
  return { schema: 'city-supplement-ledger-v1', judgeVersionCurrent: JUDGE_VERSION, wards: rows.length, byState: by,
    totals: { provisionalNew: sum((r) => r.candidates?.provisionalNew), overlayBuildings: sum((r) => r.candidates?.overlayBuildings), hold: sum((r) => r.candidates?.hold), notJudgeableChunks: sum((r) => r.chunks?.notJudgeable), failedOrUnrunChunks: sum((r) => (r.chunks?.failed || 0) + (r.chunks?.budgetSkip || 0) + (r.chunks?.notRun || 0) + (r.chunks?.converterSkip || 0)) },
    adopted: 0, publishable: false, rows,
    note: '台帳は匿名集計のみ。未判定(lock外)と停止は補完済みに数えない。保留は昇格しない。採用確定0(利用条件未確定)。' };
}

export function ledgerMd(l) {
  const L = ['| 区 | 状態 | チャンク done/total | 未判定 | 停止/失敗 | 一意候補 | 既存一致 | 保留 | 暫定新規 | overlay | 除外(区外/重複/未分類) |', '|---|---|---|---|---|---|---|---|---|---|---|'];
  for (const r of l.rows) { const c = r.chunks || {}, k = r.candidates || {}; L.push(`| ${r.wardCode} ${r.ward ?? ''} | ${r.state} | ${c.done ?? '-'}/${c.total ?? '-'} | ${c.notJudgeable ?? '-'} | ${(c.failed || 0) + (c.budgetSkip || 0) + (c.notRun || 0) + (c.converterSkip || 0)} | ${k.uniqueOverture ?? '-'} | ${k.matchedExisting ?? '-'} | ${k.hold ?? '-'} | ${k.provisionalNew ?? '-'} | ${k.overlayBuildings ?? '-'} | ${k.excludedOutsideWard ?? '-'}/${k.excludedDuplicateIds ?? '-'}/${k.excludedNotClassified ?? '-'} |`); }
  return L.join('\n') + '\n';
}

/**
 * 区別 overlay(manifest + tile_*.json)を全市1つへ統合。
 *  - 同一建物id(区境をまたぐ重複)は最初の1件だけ残す(区コード昇順で決定的)。
 *  - 同一 sourceId も1件のみ(区境で別区が同じOverture建物を出した場合)。
 *  - 同じタイル(tx,tz)は区をまたいでも1ファイルに連結(タイル衝突を起こさない)。
 *  - 各区の manifest が schema/tileSize/座標系で不一致なら、その区は取り込まず rejected に記録(混ぜない)。
 */
export function mergeCity(wardOverlays) {
  const seenId = new Set(), seenSrc = new Set(), tiles = new Map(), per = {}, rejected = [];
  let base = null;
  for (const { code, manifest, tiles: tl } of [...wardOverlays].sort((a, b) => a.code.localeCompare(b.code))) {
    if (!manifest || manifest.publishable !== false) { rejected.push({ code, reason: 'manifest-missing-or-publishable-not-false' }); continue; }
    if (!base) base = manifest;
    if (manifest.schema !== base.schema || manifest.tileSize !== base.tileSize || manifest.coordinateConvention !== base.coordinateConvention || manifest.layer !== base.layer) { rejected.push({ code, reason: 'manifest-contract-mismatch' }); continue; }
    const p = per[code] = { in: 0, kept: 0, dupId: 0, dupSource: 0 };
    for (const t of (Array.isArray(tl) ? tl : Object.values(tl || {}))) for (const b of t.buildings || []) {
      p.in++;
      const id = String(b.id ?? b.sourceId), sid = b.sourceId != null ? String(b.sourceId) : null;
      if (seenId.has(id)) { p.dupId++; continue; }
      if (sid && seenSrc.has(sid)) { p.dupSource++; continue; }
      seenId.add(id); if (sid) seenSrc.add(sid); p.kept++;
      const k = `${t.tx}_${t.tz}`;
      (tiles.get(k) || tiles.set(k, { tx: t.tx, tz: t.tz, buildings: [] }).get(k)).buildings.push(b);
    }
  }
  const tileObjs = {}, list = [];
  if (base) for (const [k, t] of tiles) { const f = `tile_${k}.json`; tileObjs[f] = { tx: t.tx, tz: t.tz, tileSize: base.tileSize, layer: 'supplement', count: t.buildings.length, buildings: t.buildings }; list.push({ tx: t.tx, tz: t.tz, file: f, count: t.buildings.length }); }
  const total = list.reduce((n, t) => n + t.count, 0);
  const manifest = base ? { schema: base.schema, coordinateConvention: base.coordinateConvention, tileSize: base.tileSize, layer: base.layer, license: base.license, counts: { buildings: total, tiles: list.length }, tiles: list, localPrivateOverlay: true, cityWide: true, publishable: false, basis: 'after-citygml-recheck', note: '非公開ローカル専用(全市統合)。Git/Preview/公開へ置かない。' } : null;
  return { manifest, tiles: tileObjs, perWard: per, rejected, totals: { buildings: total, tiles: list.length } };
}

/** ディスク上の統合overlayを {manifest,tiles} としてメモリへ読む(serve-main の overlay 引数 = __lcLocalPrivateSupplement 用)。 */
export function loadCityOverlay(dir) {
  const manifest = readJson(path.join(dir, 'manifest.json')); if (!manifest) return null;
  const tiles = {}; for (const n of fs.readdirSync(dir)) if (TILE_RE.test(n)) tiles[n] = readJson(path.join(dir, n));
  return { manifest, tiles };
}

/** 検証: 契約(schema/tileSize/layer/znorth-neg-v1/publishable=false)・件数整合・id重複0・タイル-座標範囲。匿名集計のみ返す。 */
export function verifyCityOverlay(ov, { wardSpan = 60000 } = {}) {
  const errs = [], m = ov?.manifest; if (!m) return { ok: false, errors: ['manifest-missing'] };
  if (m.schema !== 'livecity-supplement-layer-v1') errs.push('schema');
  if (!(m.tileSize > 0)) errs.push('tileSize');
  if (m.layer !== 'supplement') errs.push('layer');
  if (m.coordinateConvention !== "znorth-neg-v1") errs.push("coordinateConvention");
  if (m.publishable !== false) errs.push('publishable-not-false');
  const ids = new Set(); let n = 0, dup = 0, badTile = 0, noFp = 0;
  for (const t of m.tiles || []) {
    const o = ov.tiles[t.file]; if (!o) { errs.push('tile-missing'); continue; }
    if (o.layer !== 'supplement' || o.tx !== t.tx || o.tz !== t.tz) badTile++;
    if (o.count !== (o.buildings || []).length || t.count !== o.count) errs.push('count-mismatch');
    for (const b of o.buildings || []) { n++; const id = String(b.id ?? b.sourceId); if (ids.has(id)) dup++; ids.add(id); if (!b.fp || b.fp.length < 3) noFp++;
      const c = b.fp?.[0]; if (c && (Math.abs(c[0]) > wardSpan || Math.abs(c[1]) > wardSpan)) errs.push('coord-range'); }
  }
  if (n !== m.counts?.buildings) errs.push('manifest-count');
  if (dup) errs.push('duplicate-ids'); if (badTile) errs.push('tile-header'); if (noFp) errs.push('no-footprint');
  return { ok: errs.length === 0, errors: [...new Set(errs)], buildings: n, tiles: (m.tiles || []).length, duplicateIds: dup, badTileHeaders: badTile, withoutFootprint: noFp };
}

function cli() {
  const [cmd, ...rest] = process.argv.slice(2); const get = (k, d) => { const i = rest.indexOf('--' + k); return i >= 0 ? rest[i + 1] : d; };
  if (cmd === 'ledger') {
    const out = get('out'); if (!out) { console.error('--out 必須'); process.exit(2); }
    const l = buildLedger({ load: (c) => readJson(`docs/supplement/wards/${c}.json`), workRoot: get('work', 'temp/ward-run') });
    fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, JSON.stringify(l, null, 1));
    if (get('md')) fs.writeFileSync(get('md'), ledgerMd(l));
    console.log(JSON.stringify({ wards: l.wards, byState: l.byState, totals: l.totals }));
  } else if (cmd === 'merge') {
    const work = get('work', 'temp/ward-run'), outDir = get('out-dir'); if (!outDir) { console.error('--out-dir 必須'); process.exit(2); }
    if (fs.existsSync(outDir) && fs.readdirSync(outDir).length) { console.error('出力先が空ではありません(上書き禁止)'); process.exit(2); }
    const overlays = [], absent = [];
    for (const code of WARD_CODES) { const d = path.join(work, 'ward-' + code, 'overlay-merged'); const ov = fs.existsSync(d) ? loadCityOverlay(d) : null; if (ov) overlays.push({ code, ...ov }); else absent.push(code); }
    const r = mergeCity(overlays); if (!r.manifest) { console.error(JSON.stringify({ error: 'no-overlay', absent })); process.exit(1); }
    fs.mkdirSync(outDir, { recursive: true }); fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(r.manifest));
    for (const [f, o] of Object.entries(r.tiles)) fs.writeFileSync(path.join(outDir, f), JSON.stringify(o));
    const v = verifyCityOverlay({ manifest: r.manifest, tiles: r.tiles });
    console.log(JSON.stringify({ merged: r.totals, wardsMerged: Object.keys(r.perWard).length, wardsAbsentOnDisk: absent, rejected: r.rejected, perWard: r.perWard, verify: v }));
    process.exit(v.ok ? 0 : 1);
  } else if (cmd === 'verify') {
    const ov = loadCityOverlay(get('dir', '')); const v = verifyCityOverlay(ov); console.log(JSON.stringify(v)); process.exit(v.ok ? 0 : 1);
  } else if (cmd === 'serve') { // 127.0.0.1 のみ。全市overlayを #75 の __lcLocalPrivateSupplement(メモリ配信)へ渡す。公開・外部送信なし。
    const ov = loadCityOverlay(get('dir', '')); const v = verifyCityOverlay(ov);
    if (!v.ok) { console.error(JSON.stringify({ refused: true, verify: v })); process.exit(1); }
    import('../shared-city/serve-main.mjs').then(({ createMainServer }) => {
      const { srv } = createMainServer({ capture: true, overlay: ov });
      srv.listen(+get('port', 8790), '127.0.0.1', () => console.log('http://127.0.0.1:' + srv.address().port + '/mission37g-osaka-24ward-mvp.html?ext45=1&supplement=1  (buildings=' + v.buildings + ', 非公開・publishable=false)'));
    });
  } else { console.error('usage: ledger|merge|verify|serve'); process.exit(2); }
}
if (isMainModule(import.meta.url)) cli();
