// Issue #77: 24区の状態・不足・数量・データ経路を機械可読な「匿名」manifestにする(ネットワーク不要・読み取り専用)。
//   出力: 区ID/区コード/件数/状態コード/チャンク数/メッシュ数のみ。座標・形状・建物ID・絶対パスは含めない。
//   値は measured(この実行で repo 実ファイルから実測) / reported(既存レポートの記載) / missing(未取得) / not-measured(未測定) を区別し、未検証を0扱いしない。
//   CI から見えるのは repo 内成果のみ。ユーザーPCの23区は launcher の logs/ward24-local-wards.json が唯一の実測経路(別途マージ可: --local-wards)。
// 使い方: node tools/shared-city/ward24-manifest.mjs --out <新規.json> [--local-wards logs/ward24-local-wards.json]
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { buildInventory, discoverTilesets, describeTileset, loadRegistry } from './ward24.mjs';
import { positionGate } from './ward5-main-e2e.mjs';
import { wardRings, planWardChunks } from '../lib/ward-chunks.js';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

export function buildWard24Manifest(root = ROOT, { localWards = null } = {}) {
  const reg = loadRegistry(root), inv = buildInventory(root), found = discoverTilesets(root);
  const polys = readJson(path.join(root, 'public/map-data/osaka-city/boundaries/ward-classification-polygons.json')).wards;
  const boundary = readJson(path.join(root, 'data/processed/osaka-city/boundaries/administrative-boundaries.json'));
  let lockMeshes = null; try { lockMeshes = new Set(readJson(path.join(root, 'data/reports/mission79/source-lock.json')).entries.filter((e) => e.kind === 'bldg').map((e) => e.mesh)); } catch { /* lock 無し */ }
  const lw = localWards ? new Map(localWards.wards.map((w) => [w.ward, w])) : null;
  const wards = reg.wards.map((w) => {
    const iv = inv.wards.find((x) => x.id === w.id) || {};
    const t = (found[w.id] || []);
    // 既存建物: repo 内 tileset と位置ゲート(bbox交差基準)
    const repoTiles = t.map((x) => { const d = describeTileset(x, root), pg = polys.find((p) => p.wardCode === w.code); const g = pg ? positionGate(d, pg.polygons) : null;
      return { tilesetBuildings: d.tilesetBuildings, tiles: d.tilesetTiles, partial: !!x.partial, idSidecarEntries: d.idSidecarEntries, positionGate: g ? { leaves: g.leaves, centerInside: g.centerInside, bboxIntersect: g.bboxIntersect, disjointLeaves: g.disjointLeaves, maxDisjointM: g.maxDisjointM, pass: g.pass } : 'no-ward-polygon' }; });
    // 補完: 区パラメータ化チャンク計画(オフライン。取得はしない)
    let supp; try { const { rings } = wardRings(boundary, w.code); const plan = planWardChunks({ rings, regressionBbox: null, lockMeshes });
      const full = plan.chunks.filter((c) => c.fetchMeshes.length === c.requiredMeshes.length).length, none = plan.chunks.filter((c) => c.fetchMeshes.length === 0).length;
      supp = { boundary: 'official-n03', chunksPlanned: plan.chunks.length, chunksMeshesFullyInLock: lockMeshes ? full : 'lock-missing', chunksMeshesPartialInLock: lockMeshes ? plan.chunks.length - full - none : null, chunksNoMeshInLock: lockMeshes ? none : null, requiredMeshesUnion: new Set(plan.chunks.flatMap((c) => c.requiredMeshes)).size, fetchMeshesUnion: new Set(plan.chunks.flatMap((c) => c.fetchMeshes)).size,
        executed: 0, candidates: 'not-measured', held: 'not-measured', rendered: 'not-measured', clicked: 'not-measured', adopted: 0, publishable: false, note: 'lock外メッシュを含むチャンクは部分判定/判定不能(未判定を0棟と扱わない)' };
    } catch (e) { supp = { boundary: 'unavailable', reason: e.code || 'plan-error', executed: 0, candidates: 'not-measured', adopted: 0, publishable: false }; }
    const l = lw && lw.get(w.id);
    return { id: w.id, code: w.code, name: w.name,
      expectedBuildings: { value: iv.buildingsAllWard ? iv.buildingsAllWard.value : null, provenance: 'reported', note: 'PLATEAU由来の区分類値(旧root574,112棟の分類。574,213とは別母集団)' },
      repoTiles: { present: repoTiles.length > 0, sets: repoTiles, buildings: repoTiles.reduce((s, x) => s + (x.tilesetBuildings || 0), 0), provenance: 'measured' },
      jsonPoc: iv.poc ? { buildings: iv.poc.buildings ?? null } : null,
      localPc: l ? { status: l.status, buildings: l.buildings, reasons: l.reasons, sourceYear: l.checks && l.checks.sourceYear, provenance: 'measured-by-launcher' } : { status: 'not-checked-in-ci', provenance: 'missing', note: 'CIからユーザーPCは読めない。launcher実行時の logs/ward24-local-wards.json が唯一の実測' },
      onScreen: 'not-measured-except-ward5', click: 'not-measured-except-ward5', roadsRivers: 'not-measured', idDuplicates: 'not-measured', windowsGpu: 'not-measured',
      supplement: supp };
  });
  const sum = (f) => wards.reduce((s, w) => s + f(w), 0);
  return { schema: 'livecity-ward24-manifest/1', anonymous: true, coordinateConvention: 'znorth-neg-v1', wardCount: wards.length,
    totals: { wardsWithRepoTiles: wards.filter((w) => w.repoTiles.present).length, repoTileBuildings: sum((w) => w.repoTiles.buildings), wardsWithLocalPcAdopted: wards.filter((w) => w.localPc.status === 'adopted').length, wardsVerifiedComplete: 0,
      supplementChunksPlanned: sum((w) => w.supplement.chunksPlanned || 0), supplementChunksExecuted: sum((w) => w.supplement.executed || 0) },
    note: '24区完成の判定は wardsVerifiedComplete(=全項目が実データで検証済みの区数)のみ。0は「未達」であり、未測定項目を成功扱いしない。', wards };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2), opt = (k) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : null; }; const out = opt('out');
  if (!out) { console.error('--out <new.json>'); process.exit(2); } if (fs.existsSync(out)) { console.error('refusing to overwrite ' + out); process.exit(2); }
  const lwf = opt('local-wards'); const m = buildWard24Manifest(ROOT, { localWards: lwf && fs.existsSync(lwf) ? readJson(lwf) : null });
  fs.writeFileSync(out, JSON.stringify(m, null, 1) + '\n'); console.log(JSON.stringify(m.totals));
}
