// tools/lib/preconverted-concat.js [Issue #77] 事前変換済み <GML名>.jsonl を、チャンクの jsonl へ単純連結する(--preconverted-dir 指定時のみ使用)。
// 変換報告 <GML名>.report.json を照合し、合算した stats(files/buildingElements/converted/duplicateIds/skipped)を返す。
// 隔離矩形 <GML名>.quarantine.json は items を結合。ID重複(メッシュ境界の二重収録)は最初の1件だけ残し duplicateIds に加算。
// 形状・IDは出力/ログに出さない。入力は読み取り専用。
import fs from 'node:fs';
import path from 'node:path';
import { SupplementInputError } from './supplement-pipeline.js';

export function concatPreconverted({ preDir, gmlNames, outJsonl }) {
  const stats = { files: 0, buildingElements: 0, converted: 0, duplicateIds: 0, skipped: {}, footprintSources: {}, heightSources: {} };
  const quarantine = [], seen = new Set(), missing = [];
  const add = (o, k, v) => { o[k] = (o[k] || 0) + v; };
  const ws = fs.openSync(outJsonl, 'w');
  try {
    for (const g of gmlNames) {
      const base = path.join(preDir, g), jl = base + '.jsonl', rp = base + '.report.json';
      if (!fs.existsSync(jl) || !fs.existsSync(rp)) { missing.push(g.slice(0, 8)); continue; }
      const rep = JSON.parse(fs.readFileSync(rp, 'utf8')), st = rep.stats || {};
      if (rep.coordinateConvention && rep.coordinateConvention !== 'znorth-neg-v1') throw new SupplementInputError('preconverted-convention', '座標規約が znorth-neg-v1 でない', { mesh: g.slice(0, 8) });
      let lines = 0, kept = 0;
      const buf = [];
      for (const line of fs.readFileSync(jl, 'utf8').split('\n')) {
        if (!line.trim()) continue;
        lines++;
        let id; try { id = JSON.parse(line).id; } catch { throw new SupplementInputError('preconverted-bad-line', '事前変換JSONLに不正行', { mesh: g.slice(0, 8), line: lines }); }
        if (id != null) { if (seen.has(id)) { stats.duplicateIds++; continue; } seen.add(id); }
        buf.push(line); kept++;
      }
      if (buf.length) fs.writeSync(ws, buf.join('\n') + '\n');
      // 報告の converted と実行数の照合(不一致=報告と中身が別物。採用しない)
      if (Number.isFinite(st.converted) && st.converted !== lines) throw new SupplementInputError('preconverted-count-mismatch', '変換報告の converted と JSONL 行数が不一致', { mesh: g.slice(0, 8), reported: st.converted, lines });
      stats.files += st.files ?? 1; stats.buildingElements += st.buildingElements || 0; stats.converted += kept;
      stats.duplicateIds += st.duplicateIds || 0;
      for (const [k, v] of Object.entries(st.skipped || {})) add(stats.skipped, k, v);
      for (const [k, v] of Object.entries(st.footprintSources || {})) add(stats.footprintSources, k, v);
      for (const [k, v] of Object.entries(st.heightSources || {})) add(stats.heightSources, k, v);
      const qp = base + '.quarantine.json';
      if (fs.existsSync(qp)) { try { quarantine.push(...(JSON.parse(fs.readFileSync(qp, 'utf8')).items || [])); } catch {} }
    }
  } finally { fs.closeSync(ws); }
  if (missing.length) throw new SupplementInputError('preconverted-missing', '事前変換(jsonl/report)が不足。旧動作へは黙って戻さない', { missing: missing.length });
  const stem = outJsonl.replace(/\.jsonl$/i, '');
  fs.writeFileSync(stem + '.report.json', JSON.stringify({ mission: 'preconverted-concat', coordinateConvention: 'znorth-neg-v1', stats }, null, 2) + '\n');
  fs.writeFileSync(stem + '.quarantine.json', JSON.stringify({ kind: 'self-intersection-quarantine', coordinateConvention: 'znorth-neg-v1', count: quarantine.length, items: quarantine }) + '\n');
  return { stats, quarantined: quarantine.length };
}

/** done後の省容量化: 再開に不要な巨大ファイル(チャンクdir内の existing-2025.jsonl と gml/ のリンク・コピー)だけ消す。overlay/compare/classes.json/overture は残す。 */
export function slimChunkDir(dir) {
  let freed = 0;
  const j = path.join(dir, 'existing-2025.jsonl');
  // overlap-exclude が既存輪郭を再読込する場合があるため、明示オプション時のみ呼ぶ。
  if (fs.existsSync(j)) { freed += fs.statSync(j).size; fs.rmSync(j, { force: true }); }
  const g = path.join(dir, 'gml');
  if (fs.existsSync(g)) { for (const f of fs.readdirSync(g)) { const p = path.join(g, f); const s = fs.lstatSync(p); if (!s.isSymbolicLink()) freed += s.size; } fs.rmSync(g, { recursive: true, force: true }); }
  return freed;
}
