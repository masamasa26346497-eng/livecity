// Issue #77: 道路重なり保留の同一シーンハーネスの静的配線(fixture。実測ではない)
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
const src = fs.readFileSync(new URL('../tools/supplement/verify-road-overlap-scene.mjs', import.meta.url), 'utf8');
test('住吉除外・上書き拒否・補正なし・publishable=false', () => {
  assert.match(src, /wardId === 'sumiyoshi'/); assert.match(src, /refusing to overwrite/); assert.match(src, /noCorrectionApplied: true/); assert.match(src, /publishable: false/);
});
test('真上/斜め45°・既存対照・分類は classifyOne を再利用', () => {
  assert.match(src, /nadir/); assert.match(src, /oblique45/); assert.match(src, /classifyOne/); assert.match(src, /kind: 'existing'/);
});
test('出力行にID・座標を含めない(行は序数・カテゴリ・距離のみ)', () => {
  const rowDef = src.match(/row = \{[^}]*\}/)[0];
  assert.doesNotMatch(rowDef, /\bid\b|\bx:|\bz:|lon|lat/);
  assert.match(src, /delete row\.views\.nadir\.drill/);
});
