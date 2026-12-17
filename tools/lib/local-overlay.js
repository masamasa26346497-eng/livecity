// tools/lib/local-overlay.js  [Issue #65 / 非公開ローカル重ね表示]
// run-local-compare の出力(manifest + tile_*.json + recheck.json)から、「元GML再照合後も新規候補のまま残ったものだけ」を
// ローカル専用 overlay ディレクトリへ書き出す。hold.json / matched-existing.json / summary.json は含めない。
// fail closed: 再照合が done でなければ作らない。出力先は git 追跡 dir 配下を拒否。権利状態(publishable=false)は変更しない。
import fs from 'node:fs';
import path from 'node:path';
import { SupplementInputError } from './supplement-pipeline.js';

const TRACKED = ['public', 'docs', 'tools', 'tests', 'config', 'data', '.github'];
export function checkOverlayDir(dir, cwd = process.cwd()) {
  const rel = path.relative(cwd, path.resolve(cwd, dir)).split(path.sep);
  if (rel[0] !== '..' && TRACKED.includes(rel[0])) throw new SupplementInputError('overlay-dir-tracked', `overlay dir は git追跡配下(${rel[0]}/)に置けない`, { dir });
}

const KEEP = new Set(['candidate', 'candidate-hold-license']);

/** recheck.json の items から「残った候補」の sourceId 集合を返す。done 以外は中断。 */
export function survivingIds(recheckJson) {
  if (!recheckJson || recheckJson.status !== 'done' || !Array.isArray(recheckJson.items)) throw new SupplementInputError('recheck-not-done', '元GML再照合が done でない（未実施/失敗）。overlayを作らない（初回判定の候補は表示しない）', { status: recheckJson && recheckJson.status });
  const ids = new Set();
  for (const it of recheckJson.items) if (KEEP.has(it.status) && it.sourceId != null) ids.add(String(it.sourceId));
  return ids;
}

/** @returns {{buildings:number, tiles:number, droppedByRecheck:number, outDir:string}} 件数のみ（形状・IDは返さない） */
export function exportOverlay({ runDir, outDir, cwd = process.cwd() }) {
  checkOverlayDir(outDir, cwd);
  const rd = (f) => JSON.parse(fs.readFileSync(path.join(runDir, f), 'utf8'));
  let recheck, manifest;
  try { recheck = rd('recheck.json'); manifest = rd('manifest.json'); } catch (e) { throw new SupplementInputError('overlay-input-missing', 'runDir に manifest.json / recheck.json が無い（再照合未実施）', { runDir, cause: String(e.message).slice(0, 80) }); }
  const keep = survivingIds(recheck);
  if (fs.existsSync(outDir) && fs.readdirSync(outDir).length) throw new SupplementInputError('overlay-out-not-empty', 'overlay dir が非空（上書きしない）', { outDir });
  fs.mkdirSync(outDir, { recursive: true });
  const tiles = []; let total = 0, dropped = 0;
  for (const t of manifest.tiles) {
    if (!/^tile_-?\d+_-?\d+\.json$/.test(t.file)) continue;
    const tile = rd(t.file);
    const buildings = tile.buildings.filter((b) => b.geometry !== null && !b.diagnostic && keep.has(String(b.sourceId ?? b.id)));
    dropped += tile.buildings.length - buildings.length;
    if (!buildings.length) continue;
    fs.writeFileSync(path.join(outDir, t.file), JSON.stringify({ ...tile, count: buildings.length, buildings }));
    tiles.push({ tx: t.tx, tz: t.tz, file: t.file, count: buildings.length }); total += buildings.length;
  }
  const out = { ...manifest, tiles, localPrivateOverlay: true, basis: 'after-citygml-recheck',
    publishable: false, // 権利状態は変更しない（常に false）。表示はloopback限定の明示opt-inでのみ
    counts: { ...manifest.counts, newTiles: tiles.length, newBuildings: total, overlayDroppedByRecheck: dropped },
    note: '非公開ローカル専用。元GML再照合後も残った候補のみ。Git/Preview/公開ディレクトリへ置かないこと。' };
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(out, null, 1));
  return { buildings: total, tiles: tiles.length, droppedByRecheck: dropped, outDir };
}
