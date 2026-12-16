#!/usr/bin/env node
// 24区検収表(匿名・集計のみ)を docs/supplement/ward24-manifest.json と docs/supplement/wards/*.json から生成する。
//   node tools/supplement/ward24-acceptance.mjs --out docs/supplement/ward24-acceptance.md
// 未測定は「未測定」と表示し 0 とは書かない。完了(complete)は「補完チャンク全完了 かつ 本体Chrome検証済み」の区のみで、現時点では保守的に全区 未達とする。
import fs from 'node:fs';
import { isMainModule } from '../lib/paths.js';

const rd = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
export function buildRows(manifest, wardAggs, browser = {}) {
  return manifest.wards.map((w) => {
    const a = wardAggs[w.code] || null, b = browser[w.code] || null;
    const supp = a ? `${a.chunksDone}/${a.chunksTotal}完了` + (a.chunksNotJudgeable ? ` 判定不能${a.chunksNotJudgeable}` : '') + (a.chunksBlockedConverterSkip ? ` converter-skip停止${a.chunksBlockedConverterSkip}` : '') + (a.chunksFailed ? ` 失敗${a.chunksFailed}` : '') + (a.chunksSkippedBudget ? ` 予算skip${a.chunksSkippedBudget}` : '') : '未実行';
    const t = a && a.inWardTotals;
    const complete = !!a && a.chunksDone === a.chunksTotal && !!b && b.ok === true;
    return { code: w.code, name: w.name, repoTileBuildings: w.repoTiles && w.repoTiles.present ? w.repoTiles.buildings : '未確認', supplementChunks: supp,
      overtureInWard: t ? t.overtureInWard : '未測定', matched: t ? t.matchedExisting : '未測定', hold: t ? t.hold : '未測定', provisionalNew: t ? t.provisionalNew : '未測定',
      mergedOverlay: a && a.mergedOverlayCounts ? a.mergedOverlayCounts.buildings : '未測定', browser: b ? `${b.clicked}/${b.attempted}` + (b.ok ? ' ok' : ' NG') : '未検証', complete };
  });
}
export function toMarkdown(rows) {
  const h = '| 区コード | 区 | repo内3D棟数 | 補完チャンク | Overture区内 | 既存一致 | 保留 | 暫定新規 | 統合overlay棟 | 本体Chromeクリック(標本) | 完了判定 |\n|---|---|---|---|---|---|---|---|---|---|---|\n';
  return h + rows.map((r) => `| ${r.code} | ${r.name} | ${r.repoTileBuildings} | ${r.supplementChunks} | ${r.overtureInWard} | ${r.matched} | ${r.hold} | ${r.provisionalNew} | ${r.mergedOverlay} | ${r.browser} | ${r.complete ? '検証済' : '**未達**'} |`).join('\n') + '\n';
}
if (isMainModule(import.meta.url)) {
  const a = process.argv.slice(2), out = a[a.indexOf('--out') + 1];
  const wardAggs = {}; const dir = 'docs/supplement/wards';
  if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) if (f.endsWith('.json')) wardAggs[f.slice(0, -5)] = rd(`${dir}/${f}`);
  const browser = fs.existsSync('docs/supplement/wards-browser.json') ? rd('docs/supplement/wards-browser.json') : {};
  const md = toMarkdown(buildRows(rd('docs/supplement/ward24-manifest.json'), wardAggs, browser));
  if (out) fs.writeFileSync(out, '# 24区検収表(匿名・集計のみ。CI headless SwiftShader＝実GPUではない。住吉/東住吉は別集計のため手動参照)\n\n' + md); else console.log(md);
}
