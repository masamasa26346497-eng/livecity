import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
// Issue #77: 実クリック検証ハーネスは hit test(elementFromPoint) と pick を分離し、スキップ理由を分類して記録する。
// fixture/配線の回帰のみ（実Chromeでの実測は別）。
const h = fs.readFileSync('tools/supplement/verify-local-overlay-browser.mjs', 'utf8');
const ov = fs.readFileSync('tools/supplement/check-overlay-overlap.mjs', 'utf8');

test('ハーネス: UI遮蔽(hit test)は pick より先に判定し、遮蔽点は採用しない', () => {
  assert.match(h, /document\.elementFromPoint\(X, Y\)/);
  assert.match(h, /if \(r0 !== 'ok'\) \{ occ\+\+;/);
  assert.ok(h.indexOf("r0 !== 'ok'") < h.indexOf('v.scene.pick(new C.Cartesian2'), 'hit test が pick より前');
});

test('ハーネス: skipped の理由を offscreen/occluded/pickMiss/timeout/other に分けて記録する（時間切れを機能不具合に混ぜない）', () => {
  assert.match(h, /const SKIP = \{ offscreen: 0, occluded: 0, pickMiss: 0, timeout: 0, other: 0 \}/);
  assert.match(h, /per-target-timeout/);
  assert.match(h, /clicks\.skipped = SKIP/);
});

test('ハーネス: --fly は標本を画面中央へ据える（座標系 toCart を使い znorth-neg-v1 は変更しない）', () => {
  assert.match(h, /--fly|includes\('--fly'\)/);
  assert.match(h, /window\.__lcSupplement\.toCart\(\$\{pt\.x\}, \$\{pt\.z\}, 0\)/);
});

test('ハーネス/重複集計: ID・座標を出力に含めない', () => {
  assert.doesNotMatch(h, /R\.[a-zA-Z.]*ids?\s*=/);
  assert.doesNotMatch(ov, /console\.log\([^)]*\.id\b/);
});

test('全域マージ manifest は本体レイヤーが検証する schema / tileSize を引き継ぐ（欠けると manifest-schema で0棟表示になる）', () => {
  const rc = fs.readFileSync('tools/supplement/run-ward-chunks.mjs', 'utf8');
  assert.match(rc, /\['schema', 'layer', 'defaultEnabled', 'lazyLoad', 'coordinateSystem', 'coordinateConvention', 'tileSize'/);
  assert.match(rc, /...common, counts:/);
  assert.match(rc, /layer: 'supplement', count: t\.buildings\.length/, 'タイルに layer=supplement が無いと prepareTile が tile-shape で拒否する');
  assert.match(rc, /publishable: false/, 'publishable ゲートは緩めない');
});

import fsDiag from 'node:fs';
test('same-scene ハーネスは不一致の原因分類(drillPick/辺中点probe)を記録し標本を差し替えない', () => {
  const s = fsDiag.readFileSync(new URL('../tools/supplement/verify-ward-same-scene.mjs', import.meta.url), 'utf8');
  assert.match(s, /mismatchDiag/); assert.match(s, /drillPick/); assert.match(s, /edgeProbe/); assert.match(s, /occluded-by-existing/);
});
