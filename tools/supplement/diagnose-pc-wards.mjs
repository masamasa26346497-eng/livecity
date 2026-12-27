#!/usr/bin/env node
// Issue #77 P0: PC上の既存資産(2024由来タイル + 45I道路/河川/鉄道)を、指定区だけ読み取り専用で診断する(既定: 福島27103・西27106。住吉は対象外)。
//   node tools/supplement/diagnose-pc-wards.mjs [--wards fukushima,nishi] [--out <新規json>]
// 既存ツール再利用: inventory-local の defaultRoots / local-wards の discoverLocalWards / diagnose-local-alignment の diagnose。
// 出力は匿名集計のみ(絶対パス・ID・座標・形状なし)。書換え・移動・補正・外部送信なし。--out の親ディレクトリのみ作成する。
// 区が不採用(rejected)でも、attrs があれば診断だけは試みる(診断は読み取りのみで、本体への配信はしない)。
import fs from 'node:fs';
import path from 'node:path';
import { defaultRoots } from '../shared-city/inventory-local.mjs';
import { discoverLocalWards } from '../shared-city/local-wards.mjs';
import { diagnose } from './diagnose-local-alignment.mjs';
import { fitLocalTransform } from './fit-local-transform.mjs';
import { isMainModule } from '../lib/paths.js';

export const DEFAULT_WARDS = ['higashisumiyoshi', 'hirano', 'fukushima', 'nishi']; // 平野駅西(東住吉・平野区境)を優先、福島・西を対照
export const EXCLUDED_WARDS = ['sumiyoshi']; // オーナー指示: 住吉は検証・対照・合否判定から除外

export function diagnosePcWards({ registry, roots, wards = DEFAULT_WARDS, diag = diagnose, fit = fitLocalTransform, polyRings = () => null }) {
  const want = wards.filter((w) => !EXCLUDED_WARDS.includes(w));
  const d = discoverLocalWards({ tilesRoot: roots.tiles, layersRoot: roots.layers, registry });
  const rows = want.map((id) => {
    const w = d.wards.find((x) => x.ward === id);
    if (!w) return { ward: id, status: 'unknown-ward' };
    if (w.status === 'not-found') return { ward: id, status: 'tiles-not-found', reasons: w.reasons };
    const base = { ward: id, localWardsStatus: w.status, localWardsReasons: w.reasons || [] };
    if (!w.layersDir) return { ...base, status: 'layers-missing' }; // 45I が無ければ比較不能(合格にしない)
    try { const r = diag({ wardDir: w.dir, layersDir: w.layersDir, ward: id }); let f = null; try { f = fit({ wardDir: w.dir, layersDir: w.layersDir, ward: id, polyRings: polyRings(id) }); } catch (e) { f = { status: 'error', error: String(e.message).slice(0, 80) }; }
      return { ...base, ...r, fit: f, status: r.status === 'no-buildings' ? 'no-buildings' : 'measured' }; }
    catch (e) { return { ...base, status: 'error', error: String(e.message).slice(0, 120) }; }
  });
  const m = rows.filter((r) => r.status === 'measured');
  return { schema: 'livecity.pc-wards-alignment/1', readOnly: true, noUpload: true, noCorrectionApplied: true, excluded: EXCLUDED_WARDS, wards: rows,
    totals: { requested: want.length, measured: m.length, tilesNotFound: rows.filter((r) => r.status === 'tiles-not-found').length, layersMissing: rows.filter((r) => r.status === 'layers-missing').length,
      frameInconsistent: m.filter((r) => r.verdict.frameConsistent === false).length, roadOffsetDetected: m.filter((r) => r.verdict.roadOffsetNone === false).length, regionInflated: m.filter((r) => r.verdict.regionInflated).length,
      riverMeasured: m.filter((r) => r.verdict.riverMeasured).length } };
}

if (isMainModule(import.meta.url)) {
  const a = process.argv.slice(2), opt = (k, d = null) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
  const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..');
  const registry = JSON.parse(fs.readFileSync(path.join(repo, 'config', 'wards', 'registry.json'), 'utf8'));
  let polys = null; try { polys = JSON.parse(fs.readFileSync(path.join(repo, 'data', 'processed', 'osaka-city', 'boundaries', 'ward-classification-polygons.json'), 'utf8')); } catch { /* optional */ }
  const polyRings = (id) => { const w = polys && polys.wards.find((x) => x.wardId === id); return w ? w.polygons.map((q) => q.outer) : null; };
  const res = diagnosePcWards({ registry, polyRings, roots: defaultRoots(), wards: (opt('wards') || DEFAULT_WARDS.join(',')).split(',').map((s) => s.trim()).filter(Boolean) });
  const out = opt('out'); const txt = JSON.stringify(res, null, 1) + '\n';
  if (out) { fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true }); fs.writeFileSync(out, txt); }
  const t = res.totals; console.log(`[pc-wards] 要求${t.requested}区 / 測定${t.measured} / タイル無し${t.tilesNotFound} / 45I無し${t.layersMissing} / frame不一致${t.frameInconsistent} / 道路相対ずれ検出${t.roadOffsetDetected} / region膨張${t.regionInflated}` + (out ? ' -> ' + out : ''));
  if (!out) process.stdout.write(txt);
}
