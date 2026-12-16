import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRows, toMarkdown, GATES, uniqueOf } from '../tools/supplement/ward24-acceptance.mjs';

const man = { wards: [{ code: '1', name: 'A', repoTiles: { present: false } }, { code: '2', name: 'B', repoTiles: { present: true, buildings: 7 } }] };
const good = { chunksDone: 3, chunksTotal: 3, adopted: 0, publishable: false, inputs: { x: 1 }, uniqueInWardOutsideRegressionBbox: { unique: 9, matched: 5, hold: 3, new: 1, holdByReason: { a: 3 } }, inWardTotals: { overtureInWard: 99 }, mergedOverlayCounts: { buildings: 1 },
  browser: { chunksVerified: 3, chunksOk: 3, attempted: 3, picked: 3, panelShown: 3 } };
const e2e = { buildingState: 'ready', clicks: { tried: 5, panelMatch: 5 }, positionGate: { pass: true }, roadsRiversAlignment: { pass: true } };

test('未測定は0にせず、未実行の区は完了にしない', () => {
  const r = buildRows(man, { 2: good }, {}, {});
  assert.equal(r[0].provisionalNew, '未測定'); assert.equal(r[0].complete, false);
  assert.equal(r[0].gates.supplementChunks, 'unmeasured');
  assert.match(toMarkdown(r), /未達/);
});
test('全ゲートが揃っても windowsGpu 未測定なら完了にしない', () => {
  const r = buildRows(man, { 2: { ...good, overlapExisting: { over50pct: 0 } } }, {}, { 2: e2e })[1];
  for (const k of GATES.filter((k) => k !== 'windowsGpu')) assert.equal(r.gates[k], 'pass', k);
  assert.equal(r.gates.windowsGpu, 'unmeasured'); assert.equal(r.complete, false);
});
test('判定不能/converter-skip/失敗が残る補完チャンクは不合格', () => {
  for (const patch of [{ chunksDone: 2, chunksNotJudgeable: 1 }, { chunksDone: 2, chunksBlockedConverterSkip: 1 }, { chunksDone: 2, chunksFailed: 1 }]) {
    assert.equal(buildRows(man, { 2: { ...good, ...patch } })[1].gates.supplementChunks, 'fail');
  }
});
test('ブラウザ検査の分母: 一部チャンクだけ/0/0 は合格にしない', () => {
  const g = (b) => buildRows(man, { 2: { ...good, browser: b } })[1].gates.browserAllChunks;
  assert.equal(g({ ...good.browser, chunksVerified: 2 }), 'fail');
  assert.equal(g({ chunksVerified: 0, chunksOk: 0, attempted: 0, picked: 0, panelShown: 0 }), 'unmeasured');
  assert.equal(g({ ...good.browser, picked: 2 }), 'fail');
  assert.equal(g(good.browser), 'pass');
});
test('0/0チャンクは合格にしない / 道路河川・重複は未測定なら未測定', () => {
  assert.equal(buildRows(man, { 2: { ...good, chunksTotal: 0, chunksDone: 0 } })[1].gates.supplementChunks, 'unmeasured');
  const r = buildRows(man, { 2: good }, {}, { 2: { ...e2e, roadsRiversAlignment: 'not-measured' } })[1];
  assert.equal(r.gates.roadsRivers, 'unmeasured'); assert.equal(r.gates.overlapExisting, 'unmeasured');
});
test('reported(転記値)は realEvidence を合格にしない / unique は inWardTotals と区別', () => {
  assert.equal(buildRows(man, { 2: { ...good, provenance: 'reported' } })[1].gates.realEvidence, 'unmeasured');
  assert.equal(uniqueOf(good).unique, 9);
  assert.equal(buildRows(man, { 2: good })[1].uniqueInWard, 9);
});
