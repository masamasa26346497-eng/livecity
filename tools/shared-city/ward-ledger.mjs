// Issue #75 第8段階: 大阪24区の取得元・版・範囲・可用性の台帳。既存の source-lock / registry / N03 境界 / ward24 棚卸し / docs/supplement/wards の集計を「読むだけ」。
// 値の出所を必ず区別: lock(取得元の固定記録) / computed(lock+境界から計算) / reported(過去 run の集計 JSON 記載。ファイルは repo に無い) / measured(repo 内実ファイル) / missing(未取得)。
//   node tools/shared-city/ward-ledger.mjs [--out f.json] [--check-upstream]   --check-upstream だけがネットワークを使う(HEAD/GET の読み取りのみ。既定はオフライン)
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { wardRings, planWardChunks, chunkSizeMB } from '../lib/ward-chunks.js';
import { buildInventory } from './ward24.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..'), rj = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
export const OVERTURE_LOCKED = '2026-11-18.0'; // run-ward-chunks の既定運用版(docs/supplement の全 run が同一版)。自動で最新版に更新しない。


// #77 の検収表(docs/supplement/ward24-acceptance.md)から「lock被覆」「道路層」列を読む(reported。表そのものが正本)。不足6区=「部分(lock外あり)」の区。
export const PARTIAL_WARD_CODES_EXPECTED = ['27104', '27113', '27123', '27114', '27117', '27125']; // 此花・西淀川・淀川・東淀川・旭・住之江(オーナー指定。表と一致することをテストで確認)
export function readAcceptance(root = ROOT) {
  const p = path.join(root, 'docs/supplement/ward24-acceptance.md'); if (!fs.existsSync(p)) return {};
  const out = {}; for (const l of fs.readFileSync(p, 'utf8').split('\n')) { const c = l.split('|').map((x) => x.trim()); if (/^\d{5}$/.test(c[1] || '')) out[c[1]] = { lockCoverage: c[5], roadLayer: c[6], supplementChunks: c[7] }; }
  return out;
}

export function buildLedger(root = ROOT) {
  const lock = rj('data/reports/mission79/source-lock.json'), reg = rj('config/wards/registry.json'), bnd = rj('data/processed/osaka-city/boundaries/administrative-boundaries.json');
  const lockMeshes = new Set(lock.entries.filter((e) => e.kind === 'bldg').map((e) => e.mesh)), inv = buildInventory(root), invBy = new Map(inv.wards.map((w) => [w.id, w]));
  const trLock = new Set(lock.entries.filter((e) => e.kind === 'tran').map((e) => e.mesh)); const acc = readAcceptance(root);
  const sup = {}; const wd = path.join(root, 'docs/supplement/wards'); for (const f of fs.readdirSync(wd)) { const m = /^(\d+)\.json$/.exec(f); if (m) sup[m[1]] = JSON.parse(fs.readFileSync(path.join(wd, f), 'utf8')); }
  for (const f of fs.readdirSync(path.join(root, 'docs/supplement'))) { const m = /^ward-(\d+)-aggregate\.json$/.exec(f); if (m && !sup[m[1]]) sup[m[1]] = JSON.parse(fs.readFileSync(path.join(root, 'docs/supplement', f), 'utf8')); } // 住吉(27120)/東住吉(27121)は wards/ 外の集計
  const wards = reg.wards.map((w) => {
    const { rings, source } = wardRings(bnd, w.code), plan = planWardChunks({ rings, lockMeshes }), planAll = planWardChunks({ rings });
    const need = [...new Set(plan.chunks.flatMap((c) => c.fetchMeshes))], needAll = [...new Set(planAll.chunks.flatMap((c) => c.requiredMeshes))], lockGap = needAll.filter((m) => !lockMeshes.has(m));
    const s = sup[w.code], i = invBy.get(w.id), tranNeed = needAll.filter((m) => trLock.has(m)).length;
    const run = s ? { chunksTotal: s.chunksTotal, done: s.chunksDone, failed: s.chunksFailed, notJudgeable: s.chunksNotJudgeable, notRun: s.chunksNotRun || 0, skippedBudget: s.chunksSkippedBudget || 0, generatedAt: s.generatedAt || null, provenance: 'reported(docs/supplement の ' + w.code + ' 集計 JSON。生成物そのものは repo に無い=履歴であってファイル所在ではない)' } : null;

    const own = plan.chunks.map((c) => c.id), ownOut = own.filter((m) => !lockMeshes.has(m)), a = acc[w.code] || null, tranOwnIn = own.filter((m) => trLock.has(m)).length;
    const layers = { // 層ごとの被覆(出所を区別)。ownMeshes=区ポリゴンと交差するメッシュ(#77 ward-lock-coverage と同定義)。required=隣接区へ張り出す建物のための追加メッシュを含む(別指標)。
      buildingsPlateau2025: { ownMeshes: own.length, ownInLock: own.length - ownOut.length, ownOutsideLock: ownOut.length, requiredMeshes: needAll.length, requiredOutsideLock: lockGap.length, status: ownOut.length === 0 ? 'own-covered' : 'partial', provenance: 'computed(source-lock + N03)' },
      supplementOverture: run ? { chunksTotal: run.chunksTotal, done: run.done, notJudgeable: run.notJudgeable, failed: run.failed, notRun: run.notRun, notJudgeableEqualsOwnOutsideLock: run.notJudgeable === ownOut.length, provenance: 'reported(docs/supplement 集計)' } : { status: 'missing' },
      roadsPlateauTran: { ownMeshes: own.length, ownMeshesWithTranInLock: tranOwnIn, acceptanceRoadLayer: a ? a.roadLayer : 'missing', status: a && /^未生成/.test(a.roadLayer) ? 'not-generated(reported)' : a ? 'generated-locally(reported; repo に生成物なし)' : 'missing', provenance: 'lock(tran) + reported(検収表)' },
      railways: { status: 'missing', note: 'repo 内に区別の鉄道層なし。取得元(国土数値情報 N02/OSM)は別途台帳化が必要' },
      rivers: { status: 'missing', note: '検収表でも河川=ソース無/未測定' } };
    const partialByAcceptance = !!a && /部分/.test(a.lockCoverage);
    const complete = !!run && run.done + run.notJudgeable === run.chunksTotal && !run.failed && !run.notRun && !run.skippedBudget; // 判定不能(lock 外メッシュ)は「未判定」として別枠で数える
    return { id: w.id, code: w.code, name: w.name, namespace: w.datasetId, boundary: { source: source && source.source, referenceDate: source && source.referenceDate, provenance: 'repo 内 N03(measured)' },
      plateau2025: { requiredMeshes: needAll.length, lockCoveredMeshes: need.length, lockGapMeshes: lockGap.length, chunks: plan.chunks.length, expandedMB: chunkSizeMB(lock, need), provenance: 'computed(source-lock + N03 + planWardChunks)' },
      availability: { buildings3dTilesInRepo: i && i.status !== 'not-acquired' ? i.status : 'missing', supplementRun: run ? (complete ? 'complete(reported)' : 'partial(reported)') : 'missing', roads: i && i.tilesets.some((t) => t.path) && invHasLayers(root, w) ? 'measured' : 'missing(repo内に層なし。PLATEAU tran は lock に ' + tranNeed + ' メッシュ有り=取得可能性のみ)', railways: 'missing(repo内に区別の鉄道層なし。取得元は国土数値情報/OSM 等で別途台帳化が必要)', rivers: 'missing(同上。区別の河川層は #77 の道路・河川検収でローカル生成のみ)' },
      layers, acceptance: a ? { ...a, partialByAcceptance, provenance: 'reported(docs/supplement/ward24-acceptance.md)' } : null, supplementRun: run, tiers: { raw: 'PLATEAU 2025 GML(lock の ZIP から Range 取得。repo 外)', processed: 'overlay(Overture 候補。temp のみ・publishable=false・ODbL 未確認)', delivery: '未生成(24区版 3D Tiles は PC 側 ext-3dtiles。CI から未到達)' } };
  });
  const partialWards = wards.filter((w) => w.acceptance && w.acceptance.partialByAcceptance).map((w) => w.code);
  const missing = wards.filter((w) => w.availability.supplementRun !== 'complete(reported)');
  return { schema: 'livecity-ward24-ledger/1', generatedFrom: 'repo read-only (offline)', wards: wards.length,
    sources: { plateau: { package: lock.package, license: lock.license, attribution: lock.attribution, zipUrl: lock.resource.url, etag: lock.http.etag, contentLength: lock.http.contentLength, lastModified: lock.http.lastModified, lockedAt: lock.generatedAt, bldgMeshesInLock: lockMeshes.size, provenance: 'lock(mission79)。ZIP 全体の sha256 は未記録=メッシュ単位の sha256 は取得時に fetch-manifest へ記録' }, n03: { referenceDate: wards[0].boundary.referenceDate, source: wards[0].boundary.source }, overture: { lockedRelease: OVERTURE_LOCKED, license: 'ODbL 1.0 系(Overture buildings。利用条件は CANDIDATE_LICENSE_REVIEW 未確定)', policy: '版固定。最新版を自動で混在させない(upstream 検査は報告のみ)' } },
    totals: { partialWards: { codes: partialWards, names: wards.filter((w) => partialWards.includes(w.code)).map((w) => w.name), matchesOwnerDefinition: JSON.stringify([...partialWards].sort()) === JSON.stringify([...PARTIAL_WARD_CODES_EXPECTED].sort()), ownOutsideLockMeshes: Object.fromEntries(wards.filter((w) => w.layers.buildingsPlateau2025.ownOutsideLock > 0).map((w) => [w.code, w.layers.buildingsPlateau2025.ownOutsideLock])), note: '不足6区=区ポリゴンと交差するメッシュが lock 外。requiredOutsideLock(隣接へ張り出す建物用の追加メッシュ)は別指標で11区以上に出るが、不足6区の定義には使わない' }, wardsWithCompleteSupplementRun: wards.length - missing.length, wardsMissingOrPartial: missing.length, missingIds: missing.map((w) => w.id), wardsWithNotJudgeableChunks: wards.filter((w) => w.supplementRun && w.supplementRun.notJudgeable > 0).map((w) => w.id + ':' + w.supplementRun.notJudgeable), wardsWithoutTilesInRepo: wards.filter((w) => w.availability.buildings3dTilesInRepo === 'missing').length, wardsWithLockGap: wards.filter((w) => w.plateau2025.lockGapMeshes > 0).map((w) => w.id), expandedMBSumPerWard_overlapsCounted: +wards.reduce((s, w) => s + w.plateau2025.expandedMB, 0).toFixed(1), note: '区別合計は隣接区で同一メッシュを重複計上。ユニーク合計は lock 全体(bldg 270 メッシュ)が上限' }, ward: wards };
}
function invHasLayers(root, w) { return false; /* 住吉の 37C 層は ward24 inventory 側で layersDir を持つ。区別 roads の網羅は未計測のため安全側(missing)に倒す */ }

export async function checkUpstream(ledger, fetchImpl = fetch) {
  const o = { checkedAt: new Date().toISOString(), plateauZip: null, ckan: null, overture: null };
  try { const r = await fetchImpl(ledger.sources.plateau.zipUrl, { method: 'HEAD' }); const et = r.headers.get('etag'); o.plateauZip = { status: r.status, etag: et, lockEtag: ledger.sources.plateau.etag, changed: et != null && et !== ledger.sources.plateau.etag, contentLength: +r.headers.get('content-length') || null, lockLength: ledger.sources.plateau.contentLength }; } catch (e) { o.plateauZip = { error: String(e.message).slice(0, 80) }; }
  try { const r = await fetchImpl('https://www.geospatial.jp/ckan/api/3/action/package_show?id=plateau-27100-osaka-shi-2025'); const j = await r.json(); const res = j.result || {}; o.ckan = { status: r.status, metadataModified: res.metadata_modified || null, lockMetadataModified: ledger.sources.plateau.package.metadataModified, changed: !!res.metadata_modified && res.metadata_modified.slice(0, 19) !== ledger.sources.plateau.package.metadataModified.slice(0, 19), resources: (res.resources || []).length }; } catch (e) { o.ckan = { error: String(e.message).slice(0, 80) }; }
  try { const r = await fetchImpl('https://stac.overturemaps.org/catalog.json'); const j = await r.json(); const rel = (j.links || []).filter((l) => l.rel === 'child').map((l) => l.href); o.overture = { status: r.status, latestListed: j.latest || null, childReleases: rel.slice(0, 5), lockedRelease: OVERTURE_LOCKED, newerAvailable: j.latest != null && j.latest !== OVERTURE_LOCKED, autoMix: false }; } catch (e) { o.overture = { error: String(e.message).slice(0, 80) }; }
  return o;
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const a = process.argv.slice(2), opt = (k) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : undefined; }; const L = buildLedger();
  if (a.includes('--check-upstream')) L.upstream = await checkUpstream(L); if (opt('out')) fs.writeFileSync(opt('out'), JSON.stringify(L, null, 1) + '\n'); console.log(JSON.stringify({ totals: L.totals, upstream: L.upstream }, null, 1));
}
