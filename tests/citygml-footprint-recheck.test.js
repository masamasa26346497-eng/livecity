// 合成 CityGML fixture による単体テスト（実データではない。実PLATEAUの照合結果とは区別する）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PLATEAU_PROJECTION as P } from '../tools/lib/plateau2025-jsonl-extract.js';
import { parseBuildingGeometry, scanGmlGeometries, recheckWithSourceGeometry, diagnoseHolds, listGmlFiles, summarizeCandidateProvenance } from '../tools/lib/citygml-footprint-recheck.js';
import { auditCandidates } from '../tools/lib/building-supplement-diff.js';

// world(x,z) → "lat lon 0"（PLATEAU は lat lon 順）
const ll = ([x, z]) => { const lon = P.centerLon + x / (Math.cos(P.centerLat * Math.PI / 180) * P.metersPerDegree), lat = P.centerLat - z / P.metersPerDegree; return `${lat} ${lon} 0`; };
const ringXml = (r) => `<gml:LinearRing><gml:posList>${[...r, r[0]].map(ll).join(' ')}</gml:posList></gml:LinearRing>`;
const polyXml = (outer, holes = []) => `<gml:surfaceMember><gml:Polygon><gml:exterior>${ringXml(outer)}</gml:exterior>${holes.map((h) => `<gml:interior>${ringXml(h)}</gml:interior>`).join('')}</gml:Polygon></gml:surfaceMember>`;
const bldg = (id, polys) => `<bldg:Building gml:id="${id}"><bldg:lod0FootPrint><gml:MultiSurface>${polys.map(([o, h]) => polyXml(o, h)).join('')}</gml:MultiSurface></bldg:lod0FootPrint></bldg:Building>`;
const sq = (x, z, s) => [[x, z], [x + s, z], [x + s, z + s], [x, z + s]];
const CTX = { source: 'test', sourceVersion: 'v' }; // 権利未確認 → 新規でも candidate-hold-license

test('parseBuildingGeometry: 内周と複数ポリゴン(分棟)を保持する', () => {
  const g = parseBuildingGeometry(bldg('B', [[sq(0, 0, 100), [sq(40, 40, 20)]], [sq(200, 0, 10), []]]));
  assert.equal(g.source, 'lod0FootPrint'); assert.equal(g.parts, 2); assert.equal(g.holes, 1);
  assert.equal(g.polys[0].length, 2); assert.deepEqual(g.polys[1][0].length, 4);   // 閉じ点は除去
});
test('parseBuildingGeometry: footprint が無ければ null（捏造しない）', () => {
  assert.equal(parseBuildingGeometry('<bldg:Building gml:id="X"></bldg:Building>'), null);
});
test('中庭内の別建物: 外周のみ(JSONL相当)では既存一致側、元GMLの内周を使うと新規候補(権利保留のまま)', () => {
  const cand = { id: 'c1', polys: [[sq(45, 45, 10)]] };
  const jsonlOnly = [{ id: 'B1', polys: [[sq(0, 0, 100)]] }];
  const b = recheckWithSourceGeometry({ candidates: [cand], existingItems: jsonlOnly, gml: new Map(), ctx: CTX });
  assert.notEqual(b.results[0].status, 'candidate-hold-license');
  const g = parseBuildingGeometry(bldg('B1', [[sq(0, 0, 100), [sq(40, 40, 20)]]]));
  const a = recheckWithSourceGeometry({ candidates: [cand], existingItems: jsonlOnly, gml: new Map([['B1', g]]), ctx: CTX, before: new Map([['c1', 'provisional-new']]) });
  assert.equal(a.results[0].status, 'candidate-hold-license'); assert.equal(a.results[0].decisionReason, 'no-existing-overlap');
  assert.equal(a.refinedStats.replacedWithHoles, 1);
});
test('分棟: JSONLに無い小ポリゴンに重なる候補は、元GMLでは既存一致になり二重表示しない', () => {
  const small = sq(1200, 0, 10), cand = { id: 'c2', polys: [[small]] };
  const jsonlOnly = [{ id: 'B2', polys: [[sq(1000, 0, 100)]] }];   // 変換器は面積最大の1リングのみ
  const b = recheckWithSourceGeometry({ candidates: [cand], existingItems: jsonlOnly, gml: new Map(), ctx: CTX });
  assert.equal(b.results[0].status, 'candidate-hold-license');
  const g = parseBuildingGeometry(bldg('B2', [[sq(1000, 0, 100), []], [small, []]]));
  const a = recheckWithSourceGeometry({ candidates: [cand], existingItems: jsonlOnly, gml: new Map([['B2', g]]), ctx: CTX });
  assert.equal(a.results[0].status, 'matched-existing'); assert.deepEqual(a.results[0].matchedExistingIds, ['B2']);
  assert.equal(a.refinedStats.replacedMultiPart, 1);
});
test('JSONLに無くGMLにだけある建物は既存側へ追加される（jsonlOnly と added の内訳）', () => {
  const g = parseBuildingGeometry(bldg('B3', [[sq(0, 0, 20), []]]));
  const r = recheckWithSourceGeometry({ candidates: [{ id: 'c3', polys: [[sq(2, 2, 10)]] }], existingItems: [{ id: 'Z', polys: [[sq(500, 500, 20)]] }], gml: new Map([['B3', g]]), ctx: CTX });
  assert.equal(r.refinedStats.addedFromGmlOnly, 1); assert.equal(r.refinedStats.jsonlOnlyNotFoundInGml, 1);
  assert.equal(r.results[0].status, 'matched-existing');
});
test('scanGmlGeometries: ファイル走査・bbox/margin絞込・重複gml:idは先頭のみ・入れ子BuildingPartを1棟として扱う', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'gml-'));
  const nested = `<bldg:Building gml:id="N"><bldg:lod0FootPrint><gml:MultiSurface>${polyXml(sq(0, 0, 10))}</gml:MultiSurface></bldg:lod0FootPrint><bldg:consistsOfBuildingPart><bldg:BuildingPart gml:id="N_p"><bldg:lod0FootPrint><gml:MultiSurface>${polyXml(sq(20, 0, 5))}</gml:MultiSurface></bldg:lod0FootPrint></bldg:BuildingPart></bldg:consistsOfBuildingPart></bldg:Building>`;
  fs.writeFileSync(path.join(d, '51357329_bldg_6697.gml'), `<core:CityModel>${nested}${bldg('N', [[sq(900, 900, 10), []]])}${bldg('FAR', [[sq(5000, 5000, 10), []]])}</core:CityModel>`);
  const files = listGmlFiles(d);
  const { found, stats } = await scanGmlGeometries({ files, focusBoxes: [{ minX: 0, maxX: 30, minZ: 0, maxZ: 10 }], marginM: 5 });
  assert.equal(stats.buildingElements, 3); assert.equal(stats.duplicateIds, 1);
  assert.deepEqual([...found.keys()], ['N']); assert.equal(found.get('N').parts, 2);   // 本体+BuildingPart
});
test('diagnoseHolds: 0.5mm ずれの二重ソース相当は numerically-ambiguous に集計され、緩和・昇格されない（集計のみ）', () => {
  const ex = [{ id: 'E', polys: [[sq(0, 0, 10)]] }], cand = { id: 'c4', polys: [[sq(0.0005, 0, 10)]] };
  const audit = auditCandidates([cand], ex, CTX);
  const recs = audit.records.map((r) => ({ ...r, _cand: cand }));
  assert.equal(recs[0].status, 'hold');                                   // 保留のまま（matched に昇格しない）
  const d = diagnoseHolds(recs, ex);
  assert.equal(d.holds, 1); assert.equal(d.byReason['numerically-ambiguous-boundary'], 1);
  assert.equal(d.ambiguous.ratio['>=0.95'], 1); assert.equal(d.ambiguous.maxVertexDeviation['<1e-3m'], 1);
  assert.equal(d.ambiguous.nearIdenticalRoundingLike, 1);
  assert.ok(!JSON.stringify(d).includes('polys'));                        // 形状を含めない
});
test('summarizeCandidateProvenance: 再照合後の実レコードから出典参照あり/なし・複数出典・更新日あり(件数のみ・ID/座標なし)。0件と区別', () => {
  const ex = [{ id: 'B1', polys: [[sq(0, 0, 100)]] }];
  const cands = [
    { id: 'c1', polys: [[sq(500, 0, 10)]], sourceDatasets: ['OpenStreetMap', 'Microsoft'], sourceRefs: [{ dataset: 'OpenStreetMap', recordId: 'r1', updateTime: '2024-01-01' }, { dataset: 'Microsoft', recordId: 'r2', updateTime: null }] },
    { id: 'c2', polys: [[sq(600, 0, 10)]], sourceDatasets: ['Zenodo'], sourceRefs: [{ dataset: 'Zenodo', recordId: null, updateTime: null }] },
    { id: 'c3', polys: [[sq(700, 0, 10)]] },                                    // 出典なし = 不明
    { id: 'c4', polys: [[sq(10, 10, 20)]], sourceRefs: [{ dataset: 'X', updateTime: '2024-01-01' }] }, // 既存と重なる → 新規候補に数えない
  ];
  const r = recheckWithSourceGeometry({ candidates: cands, existingItems: ex, gml: new Map(), ctx: CTX });
  const p = r.provenance;
  assert.deepEqual(p, { measured: true, newCandidates: 3, withSourceRef: 2, withoutSourceRef: 1, multiSource: 1, withUpdateTime: 1, allRefsHaveUpdateTime: 0 });
  assert.ok(!/c1|r1|r2/.test(JSON.stringify(p)));
  const z = summarizeCandidateProvenance([]);   // 候補0件: 計測済みの0
  assert.equal(z.measured, true); assert.equal(z.newCandidates, 0);
});
test('listGmlFiles:ディレクトリ無し/GML0件は構造化エラー', () => {
  assert.throws(() => listGmlFiles(path.join(os.tmpdir(), 'no-such-dir-xyz')), (e) => e.code === 'gml-dir-read');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'gml0-'));
  assert.throws(() => listGmlFiles(d), (e) => e.code === 'gml-none');
});
