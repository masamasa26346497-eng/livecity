import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { classifyResume, summarizePast, buildLedger, toMarkdown } from '../tools/supplement/build-resume-ledger.mjs';

const P = (o) => summarizePast({ chunksTotal: 10, chunksDone: 10, ...o });
test('lock外の判定不能は再実行対象にしない(取得で解けない)', () => {
  const r = classifyResume({ past: P({ chunksDone: 9, chunksNotJudgeable: 1 }) });
  assert.equal(r.state, 'partial-lock-gap'); assert.equal(r.action, 'none-fetchable');
});
test('失敗/予算skip/converter-skip/未実行は needs-rerun', () => {
  for (const k of ['chunksFailed', 'chunksSkippedBudget', 'chunksNotRun', 'chunksBlockedConverterSkip']) {
    assert.equal(classifyResume({ past: P({ chunksDone: 9, [k]: 1 }) }).state, 'needs-rerun', k);
  }
});
test('記録なし・総数0は run、全完了は none(他ゲートは別)', () => {
  assert.equal(classifyResume({ past: null }).state, 'no-record');
  assert.equal(classifyResume({ past: summarizePast({ chunksTotal: 0 }) }).state, 'no-record');
  assert.equal(classifyResume({ past: P({}) }).state, 'complete-chunks');
});
test('台帳: 実測/過去記録/CIファイルを別セクションにし、住吉は台帳のみ・此花は保留2', () => {
  const led = buildLedger({ codes: ['27104', '27117', '27120'],
    lockCov: [{ wardCode: '27117', ward: 'asahi', wardMeshes: 16, inLock: 15, outsideLock: 1 }],
    loadPast: (c) => ({ chunksTotal: 5, chunksDone: 4, chunksNotJudgeable: 1, generatedAt: 'old' }),
    loadThisRun: (c) => (c === '27117' ? { chunksTotal: 16, chunksDone: 15, chunksNotJudgeable: 1, generatedAt: 'new' } : null),
    files: () => ({ present: false, persistsAfterCi: false }) });
  const a = led.wards.find((w) => w.wardCode === '27117');
  assert.equal(a.measuredThisRun.generatedAt, 'new'); assert.equal(a.pastRecord.generatedAt, 'old');
  assert.equal(a.resume.basis, 'measuredThisRun'); assert.equal(a.ciFilesNow.persistsAfterCi, false);
  assert.equal(led.wards.find((w) => w.wardCode === '27120').resume.ledgerOnly, true);
  assert.equal(led.wards.find((w) => w.wardCode === '27104').hold.konohanaPlateauAbsentOvertureHeldBuildings, 2);
  assert.equal(led.publishable, false); assert.equal(led.adopted, 0);
  const s = JSON.stringify(led); assert.ok(!/\/home\/|temp\/ward-run/.test(s), '絶対パス・作業パスを出さない');
  assert.ok(toMarkdown(led).includes('27117'));
});
test('run-all-wards の --keep-cache は値を取らないフラグ判定', () => {
  assert.ok(fs.readFileSync('tools/supplement/run-all-wards.mjs', 'utf8').includes("!args.includes('--keep-cache')"));
});
test('判定ロジック版より前の過去記録で実測が無い区は再集計推奨', () => {
  const led = buildLedger({ codes: ['27123', '27117', '27119'], lockCov: [],
    loadPast: (c) => ({ chunksTotal: 5, chunksDone: 5, generatedAt: c === '27123' ? '2026-12-17T00:00:00Z' : '2026-12-20T00:00:00Z' }),
    loadThisRun: (c) => (c === '27117' ? { chunksTotal: 5, chunksDone: 5, generatedAt: '2026-12-28' } : null), files: () => ({}) });
  assert.deepEqual(led.totals.recountRecommended, ['27123']);
});
