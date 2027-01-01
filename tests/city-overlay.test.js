import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeCity, verifyCityOverlay, classifyWard, buildLedger } from '../tools/supplement/city-overlay.mjs';
import { JUDGE_VERSION } from '../tools/supplement/run-ward-chunks.mjs';

const man = (o = {}) => ({ schema: 'livecity-supplement-layer-v1', layer: 'supplement', coordinateConvention: 'znorth-neg-v1', tileSize: 500, publishable: false, license: 'unconfirmed', ...o });
const b = (id, sid, x = 0, z = 0) => ({ id, sourceId: sid, fp: [[x, z], [x + 5, z], [x + 5, z + 5]], h: null });
const ward = (code, bs, mo = {}) => ({ code, manifest: man(mo), tiles: [{ tx: 0, tz: 0, buildings: bs }] });

test('区境の同一id/同一sourceIdは1件のみ、同一タイルは1ファイルに連結', () => {
  const r = mergeCity([ward('27107', [b('a', 's1'), b('c', 's3')]), ward('27102', [b('a', 's9'), b('b', 's1'), b('d', 's4')])]);
  // 27102が先(決定的): a,d採用、b は sourceId s1 が未見なので採用 → 3。27107: a は id重複、c採用 → 計4
  assert.equal(r.totals.buildings, 4); assert.equal(r.totals.tiles, 1);
  assert.equal(r.perWard['27107'].dupId, 1);
  const v = verifyCityOverlay({ manifest: r.manifest, tiles: r.tiles }); assert.equal(v.ok, true, JSON.stringify(v));
});
test('sourceId重複(別id)も除外', () => {
  const r = mergeCity([ward('27102', [b('a', 's1')]), ward('27103', [b('z', 's1')])]);
  assert.equal(r.totals.buildings, 1); assert.equal(r.perWard['27103'].dupSource, 1);
});
test('契約不一致・publishable!==false の区は混ぜず rejected', () => {
  const r = mergeCity([ward('27102', [b('a', 's1')]), ward('27103', [b('z', 's2')], { tileSize: 250 }), ward('27104', [b('y', 's3')], { publishable: true })]);
  assert.equal(r.totals.buildings, 1); assert.deepEqual(r.rejected.map((x) => x.code).sort(), ['27103', '27104']);
});
test('verify: 契約違反を検出', () => {
  const r = mergeCity([ward('27102', [b('a', 's1')])]);
  r.manifest.publishable = true; assert.equal(verifyCityOverlay({ manifest: r.manifest, tiles: r.tiles }).ok, false);
});
test('台帳: 未判定/停止/旧判定を補完済みに数えない', () => {
  const ok = { chunksTotal: 2, chunksDone: 2, judgeVersion: JUDGE_VERSION, mergedOverlayCounts: { measuredWithFixedKeys: true, buildings: 3 } };
  assert.equal(classifyWard(ok).state, 'complete-chunks');
  assert.equal(classifyWard({ ...ok, chunksDone: 1, chunksNotJudgeable: 1 }).state, 'partial-lock-gap');
  assert.equal(classifyWard({ ...ok, chunksBlockedConverterSkip: 1 }).state, 'needs-rerun');
  assert.equal(classifyWard({ ...ok, judgeVersion: 'old' }).state, 'stale-judge');
  assert.equal(classifyWard(null).state, 'no-aggregate');
  const l = buildLedger({ codes: ['27102', '27103'], load: (c) => (c === '27102' ? ok : null), exists: () => false });
  assert.equal(l.publishable, false); assert.equal(l.adopted, 0); assert.equal(l.byState['no-aggregate'], 1);
});
test('mergeCity は loadCityOverlay 形式(ファイル名→タイル)も受理(実データ初回で発覚した不具合の回帰)', () => {
  const w = ward('27102', [b('a', 's1')]); const r = mergeCity([{ ...w, tiles: { 'tile_0_0.json': w.tiles[0] } }]);
  assert.equal(r.totals.buildings, 1);
});
