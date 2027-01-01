#!/usr/bin/env node
// Issue #77 / Mission 244: 24区の「空白」原因の層別診断(匿名・集計のみ)。
// 入力は repo 内の既存集計のみ(台帳・lock被覆・既存3D)。実データ/ブラウザが要る原因は "unmeasured" とし、推測で断定しない。
// 原因: 1 source-absent / 2 conversion-mismatch / 3 delivery-http / 4 lod-cull-lazy / 5 true-non-building / 6 undeterminable
import fs from 'node:fs';
import path from 'node:path';
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const root = arg('--root', 'docs/supplement');
const out = arg('--out', null);
const rd = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
const ledger = rd('city-ledger.json');
const lock = rd('ward-lock-coverage.json');
const lockBy = new Map(lock.wards.map((w) => [w.wardCode, w]));
const rows = [];
for (const r of ledger.rows) {
  const L = lockBy.get(r.wardCode);
  let ex = null;
  try { ex = rd(`existing3d/${r.wardCode}.json`); } catch { /* 未生成 */ }
  const c = r.chunks || {};
  const cause = {
    // 1: lock外メッシュ=PLATEAU2025公式ソースに当該メッシュの建物が「無い/未収録」。0棟とは扱わない(未判定)
    sourceAbsentOrOutsideLock: L ? { meshes: L.outsideLock, of: L.wardMeshes } : 'unmeasured',
    // 2: 変換の不整合(skipped/一意ID不一致/converter-skip停止)
    conversionMismatch: ex ? { skipped: ex.conversion.skipped, idGap: ex.conversion.buildingsBuilt - ex.conversion.uniqueCanonicalIds, converterSkipChunks: c.converterSkip ?? 0 } : 'unmeasured-no-existing3d-aggregate',
    // 3: 配信HTTP失敗は実ブラウザでのみ判定可能
    deliveryHttp: 'unmeasured-needs-browser',
    // 4: カメラLOD/culling/遅延/区境も実ブラウザのOFF/ON比較が必要
    lodCullLazyBoundary: 'unmeasured-needs-browser',
    // 5: 非建物(公園/道路/水面/空地)は 元GML輪郭+土地利用層との照合が必要
    trueNonBuilding: 'unmeasured-needs-landuse-crosscheck',
    // 6: 判定不能チャンク(未被覆。新規扱い禁止)
    undeterminableChunks: c.notJudgeable ?? 0
  };
  rows.push({
    wardCode: r.wardCode, ledgerState: r.state,
    counts: {
      existing: ex ? ex.conversion.buildingsBuilt : null,
      candidateUnique: r.candidates?.uniqueOverture ?? null,
      matchedExisting: r.candidates?.matchedExisting ?? null,
      held: r.candidates?.hold ?? null,
      provisionalNew: r.candidates?.provisionalNew ?? null,
      confirmed: 0, overlay: r.candidates?.overlayBuildings ?? null,
      unjudgedChunks: c.notJudgeable ?? 0, renderedCount: 'unmeasured'
    },
    causes: cause,
    blankPartiallyExplained: !!(L && L.outsideLock > 0) || (c.notJudgeable ?? 0) > 0,
    note: 'outsideLock>0 または 判定不能>0 の区は部分被覆。ブラウザ OFF/ON 比較まで「空白原因確定」ではない'
  });
}
const summary = {
  schema: 'livecity.blank-cause-diag/1', measured: 'repo-aggregates-only', wards: rows.length,
  wardsWithOutsideLock: rows.filter((x) => x.causes.sourceAbsentOrOutsideLock?.meshes > 0).length,
  wardsWithUnjudged: rows.filter((x) => x.causes.undeterminableChunks > 0).length,
  wardsNoExisting3dAggregate: rows.filter((x) => typeof x.causes.conversionMismatch === 'string').length,
  browserCausesMeasured: 0, adopted: 0, publishable: false, rows
};
const s = JSON.stringify(summary, null, 1);
if (out) { if (fs.existsSync(out)) { console.error('out exists'); process.exit(2); } fs.writeFileSync(out, s); }
else console.log(s);
