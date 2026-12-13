// Issue #77: 河川近接ハーネス/ネットワーク種別集計の配線を静的に保護する（実Chrome検証そのものではない。fixture相当）。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const river = fs.readFileSync(new URL('../tools/supplement/verify-river-sites-browser.mjs', import.meta.url), 'utf8');
const exist = fs.readFileSync(new URL('../tools/supplement/verify-existing-click-regression.mjs', import.meta.url), 'utf8');
test('river harness: 上書き拒否・座標補正なし・ID/座標を出力しない', () => {
  assert.match(river, /refusing to overwrite/);
  assert.match(river, /znorth-neg-v1/);
  assert.doesNotMatch(river, /captureScreenshot/);
  assert.doesNotMatch(river, /R\.[a-zA-Z.]*\s*=\s*[^;]*\bs\.(x|z|id)\b/);
});
test('river harness: 投影比・河川描画・pick/クリック・種別別ネットワーク集計を測る', () => {
  for (const k of ['ratio', 'riverPixelsNearRiverPoint', 'findHit', 'supplementClick', 'existing-buildings', 'supplement-overlay']) assert.ok(river.includes(k), k);
});
test('existing click harness: ネットワークを種別別に数える(URLは残さず数字を#に畳む)', () => {
  assert.match(exist, /nkind/); assert.match(exist, /replace\(\/\\d\+\/g, '#'\)/);
});
