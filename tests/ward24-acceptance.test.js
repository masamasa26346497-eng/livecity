import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRows, toMarkdown, GATES, uniqueOf } from '../tools/supplement/ward24-acceptance.mjs';

const man = { wards: [{ code: '1', name: 'A', repoTiles: { present: false } }, { code: '2', name: 'B', expectedBuildings: { value: 7 }, repoTiles: { present: true, buildings: 7, sets: [{ partial: false, positionGate: { pass: true } }] } }] };
const good = { chunksDone: 3, chunksTotal: 3, adopted: 0, publishable: false, inputs: { x: 1 }, holdResolved: { excluded: 3 }, uniqueInWardOutsideRegressionBbox: { unique: 9, matched: 5, hold: 3, new: 1, holdByReason: { a: 3 } }, inWardTotals: { overtureInWard: 99 }, mergedOverlayCounts: { buildings: 1, duplicateIds: 0, outsideWardCentroid: 0, notClassifiedExcluded: 0 },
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

test('未解決の保留は合格にしない(根拠付き除外のみ差し引く)', () => {
  const g = (a) => buildRows(man, { 2: a })[1].gates.holdUnknown;
  assert.equal(g(good), 'pass');
  assert.equal(g({ ...good, holdResolved: { excluded: 2 } }), 'fail');
  assert.equal(g({ ...good, holdResolved: undefined }), 'fail');
  assert.equal(g({ ...good, chunksNotJudgeable: 1 }), 'fail');
});
test('existing3d/mainConnection: 部分カバレッジ・期待棟数未満は合格にしない', () => {
  const m2 = (rt) => ({ wards: [man.wards[0], { ...man.wards[1], repoTiles: rt }] });
  const r = (rt) => buildRows(m2(rt), { 2: good }, {}, { 2: e2e })[1].gates;
  assert.equal(r(man.wards[1].repoTiles).existing3d, 'pass');
  assert.equal(r(man.wards[1].repoTiles).mainConnection, 'pass');
  const part = { present: true, buildings: 7, sets: [{ partial: true }] };
  assert.equal(r(part).existing3d, 'fail'); assert.equal(r(part).mainConnection, 'fail');
  assert.equal(r({ present: true, buildings: 5, sets: [{ partial: false }] }).existing3d, 'fail');
});

test('0チャンク処理(此花0/43・生野0/15相当)・部分処理は holdUnknown/realEvidence を OK にしない', () => {
  const zero = { ...good, chunksDone: 0, chunksTotal: 43, chunksFailed: 1, chunksNotRun: 42, uniqueInWardOutsideRegressionBbox: { unique: 0, matched: 0, hold: 0, new: 0, holdByReason: {} } };
  const g = buildRows(man, { 2: zero })[1].gates;
  assert.notEqual(g.holdUnknown, 'pass'); assert.notEqual(g.realEvidence, 'pass'); assert.equal(g.supplementChunks, 'fail');
  const part = buildRows(man, { 2: { ...good, chunksDone: 2, chunksTotal: 3 } })[1].gates;
  assert.equal(part.holdUnknown, 'fail'); assert.equal(part.realEvidence, 'fail');
});

test('公式PLATEAU2025から区全域再生成した既存3D: lock全被覆かつ棟欠落0のときだけ existing3d/mainConnection を pass、lock外メッシュ有りは fail', () => {
  const m = { wards: [{ code: '9', name: 'R', repoTiles: { present: false } }] };
  const ex = { conversion: { skipped: 0, buildingsBuilt: 10, inWardN03: 10, uniqueCanonicalIds: 10 }, mainE2E: { buildingState: 'ready', clicks: { tried: 4, panelMatch: 4 }, positionGate: { pass: true } } };
  const full = buildRows(m, {}, {}, {}, { 9: ex }, { 9: { fullyCoveredByLock: true } })[0];
  assert.equal(full.gates.existing3d, 'pass'); assert.equal(full.gates.mainConnection, 'pass'); assert.equal(full.complete, false); // 他ゲートが未測定なので完了にはしない
  const part = buildRows(m, {}, {}, {}, { 9: ex }, { 9: { fullyCoveredByLock: false } })[0];
  assert.equal(part.gates.existing3d, 'fail'); assert.equal(part.gates.mainConnection, 'fail');
  const drop = buildRows(m, {}, {}, {}, { 9: { ...ex, conversion: { ...ex.conversion, skipped: 2 } } }, { 9: { fullyCoveredByLock: true } })[0];
  assert.equal(drop.gates.existing3d, 'fail');
  assert.equal(buildRows(m, {}, {}, {}, {}, {})[0].gates.existing3d, 'unmeasured');
});

test('同一シーン標本は別列に出すだけで、ゲートや完了を合格にしない(全チャンク検証の代わりにならない)', async () => {
  const { buildRows, toMarkdown } = await import('../tools/supplement/ward24-acceptance.mjs');
  const man = { wards: [{ code: '27118', name: '城東区' }] };
  const ss = { '27118': { overlay: { buildings: 587 }, supplement: { sampled: 12, clicked: 12, panelLabelOk: 12 }, existing: { tried: 5, panelMatch: 5 }, toggle: '未測定' } };
  const rows = buildRows(man, {}, {}, {}, {}, {}, {}, ss);
  assert.match(rows[0].sameScene, /標本のみ/); assert.match(rows[0].sameScene, /12\/12標本/); assert.equal(rows[0].complete, false);
  assert.notEqual(rows[0].gates.browserAllChunks, 'pass'); assert.match(toMarkdown(rows), /同一シーン標本\(ゲート外\)/);
  assert.equal(buildRows(man, {}, {}, {}, {}, {}, {}, {})[0].sameScene, '未測定');
});

test('同一シーン標本列は最新のID一致・ON/OFF・ハーネスNGを表示し、ゲートに影響しない', () => {
  const ss = { 2: { overlay: { buildings: 5 }, supplement: { sampled: 63, clicked: 63, idMatch: 62, pickedAsSupplement: 62, panelLabelOk: 63 }, existing: { tried: 5, panelMatch: 5 }, toggle: { restored: true }, ok: false } };
  const r = buildRows(man, { 2: good }, {}, {}, {}, {}, {}, ss)[1];
  assert.match(r.sameScene, /ID一致 62\/63/); assert.match(r.sameScene, /ON-OFF復元OK/); assert.match(r.sameScene, /ハーネスNG/);
  assert.equal(r.complete, false);
});

test('旧anonymize誤キーの集計(notClassifiedExcluded無し)は重複/区外0を未検証にし realEvidence を合格にしない', () => {
  const stale = { ...good, mergedOverlayCounts: { buildings: 1, outsideWardCentroid: 0, duplicateIds: 0 } };
  const r = buildRows(man, { 2: stale }, {}, {})[1];
  assert.match(r.overlayIntegrity, /未検証/); assert.equal(r.gates.realEvidence, 'fail');
  const fixed = buildRows(man, { 2: good }, {}, {})[1];
  assert.match(fixed.overlayIntegrity, /重複0\/区外0/); assert.equal(fixed.gates.realEvidence, 'pass');
});

import fs from 'node:fs';
const __br = buildRows, __tm = toMarkdown;
test('単一チャンク限定再検査は別欄で、ゲートも完了も変えない(Issue77)', () => {
  const man = JSON.parse(fs.readFileSync(new URL('../docs/supplement/ward24-manifest.json', import.meta.url), 'utf8'));
  const code = man.wards[0].code;
  const rows = __br(man, {}, {}, {}, {}, {}, {}, {}, { [code]: [{ chunkId: '1', sampled: 39, idMatch: 37, picked: 37, ok: false }] });
  const r = rows.find((x) => x.code === code);
  assert.match(r.chunkRecheck, /37\/39/);
  assert.match(r.chunkRecheck, /ゲート外/);
  assert.equal(r.complete, false);
  assert.match(__tm(rows), /単一チャンク限定再検査/);
});

import fsw from 'node:fs';
test('検収表: 測定時overlayと現行overlayが違う標本は旧版証跡と明記する(配線)', () => {
  const s = fsw.readFileSync('tools/supplement/ward24-acceptance.mjs', 'utf8');
  assert.match(s, /【旧版証跡】測定時overlay/);
  assert.match(s, /ss\.overlay\.buildings !== mo/);
});
