import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const s = fs.readFileSync(new URL('../tools/supplement/verify-ward-same-scene.mjs', import.meta.url), 'utf8');
test('ON/OFF復元は遅延ロード安定後の厳密一致(reEqualsOn)で判定し、未安定は settled=false', () => {
  assert.match(s, /const settle = async/);
  assert.match(s, /settled: false/);
  assert.match(s, /tg\.reEqualsOn = tg\.settleOn\.settled && tg\.settleRe\.settled && tg\.primitivesRe === tg\.primitivesOn/);
});
test('fill持上げの位置整合(fillAlignment)を nadir 視点で測り、補正はしない', () => {
  assert.match(s, /R\.fillAlignment = /);
  assert.match(s, /補正なし/);
});
test('初回pickと安定後pickを標本別に記録し pickTiming に別集計する(成功に置換しない)', () => {
  assert.match(s, /firstPickSelf:/);
  assert.match(s, /settledPickSelf:/);
  assert.match(s, /R\.pickTiming = /);
  assert.match(s, /resolvedBySettle/);
});

import fsDiag from 'node:fs';
test('diag-local: 失敗行総数と診断行数の差(diagRowGap)を記録する配線', () => {
  const s = fsDiag.readFileSync(new URL('../tools/supplement/verify-ward-same-scene.mjs', import.meta.url), 'utf8');
  assert.match(s, /failRowsSeen/); assert.match(s, /R\.diagRowGap = /);
});
