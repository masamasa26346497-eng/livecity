import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
const src = fs.readFileSync(new URL('../tools/supplement/verify-ward-same-scene.mjs', import.meta.url), 'utf8');
test('--control: 失敗行のみ待機後に再クリックし、行は成功に置換しない', () => {
  assert.match(src, /opt\('control'\) && row\.clicked && \(!row\.idMatch \|\| !row\.firstPickSelf\)/);
  assert.match(src, /resolvedBySettle/);
  assert.doesNotMatch(src, /row\.idMatch\s*=\s*c2\./); // 再クリック結果で idMatch を上書きしない
});
