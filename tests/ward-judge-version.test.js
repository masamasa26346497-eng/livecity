import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
const src = fs.readFileSync(new URL('../tools/supplement/run-ward-chunks.mjs', import.meta.url), 'utf8');
test('judgeVersion が違う state の done/not-judgeable チャンクは再評価される(旧ロジック結果の混在防止)', () => {
  assert.match(src, /export const JUDGE_VERSION = '/);
  assert.match(src, /state\.judgeVersion !== JUDGE_VERSION/);
  assert.match(src, /c\.status === 'done' \|\| c\.status === 'not-judgeable'\)\) \{ delete state\.chunks\[id\]/);
  assert.match(src, /state\.judgeVersion = JUDGE_VERSION/);
});
