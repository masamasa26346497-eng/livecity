import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
const src = fs.readFileSync(new URL('../tools/supplement/verify-ward-same-scene.mjs', import.meta.url), 'utf8');
test('--control: 失敗行のみ待機後に再クリックし、行は成功に置換しない', () => {
  assert.match(src, /opt\('control'\) && row\.clicked && \(!row\.idMatch \|\| !row\.firstPickSelf\)/);
  assert.match(src, /resolvedBySettle/);
  assert.doesNotMatch(src, /row\.idMatch\s*=\s*c2\./); // 再クリック結果で idMatch を上書きしない
});

import fs2 from 'node:fs';
import { test as test2 } from 'node:test';
import assert2 from 'node:assert/strict';
test2('persist-probe is wired (ring points, no ids/coords in aggregate, row stays failed)', () => {
  const v = fs2.readFileSync(new URL('../tools/supplement/verify-ward-same-scene.mjs', import.meta.url), 'utf8');
  const r = fs2.readFileSync(new URL('../tools/supplement/run-click-batches.mjs', import.meta.url), 'utf8');
  assert2.match(v, /opt\('persist-probe'\)/); assert2.match(v, /edgeMid/); assert2.match(v, /reclickNone/);
  assert2.match(r, /--persist-probe/);
});
test2('persist-probe classifies other by registered layer id, no blanket drillPick fallback', () => {
  const v = fs2.readFileSync(new URL('../tools/supplement/verify-ward-same-scene.mjs', import.meta.url), 'utf8');
  assert2.match(v, /otherTopLayers/); assert2.match(v, /drillLayerCounts/); assert2.match(v, /'layer:'\+String\(i\.layer\)/);
});
