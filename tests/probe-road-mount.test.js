import { test } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { nearestStats, judgeVertices, judgePick } from '../tools/supplement/probe-road-mount.mjs';
test('nearestStats/judgeVertices', () => {
  const A = [[0, 0], [10, 0], [10, 5]], B = [[0, 0.1], [10, 0], [10, 5.05]];
  const ab = nearestStats(A, B), ba = nearestStats(B, A);
  assert.ok(ab.max <= 0.11); assert.equal(judgeVertices(ab, ba), 'aligned');
  assert.equal(judgeVertices(nearestStats(A, [[3, 3]]), nearestStats([[3, 3]], A)), 'vertex-diff');
  assert.equal(judgeVertices(null, null), 'no-vertices');
});
test('judgePick は未マウント/未ready/非表示/背後/不可を区別する', () => {
  assert.equal(judgePick({ mounted: false }), 'not-mounted');
  assert.equal(judgePick({ mounted: true, primitiveReady: false }), 'primitive-not-ready');
  assert.equal(judgePick({ mounted: true, primitiveReady: true, visible: false }), 'hidden');
  assert.equal(judgePick({ mounted: true, primitiveReady: true, visible: true, topIsTarget: true }), 'picked-top');
  assert.equal(judgePick({ mounted: true, primitiveReady: true, visible: true, behindTarget: true }), 'picked-behind(occluded)');
  assert.equal(judgePick({ mounted: true, primitiveReady: true, visible: true }), 'mounted-but-not-pickable');
  assert.equal(judgePick({ cause: 'offscreen' }), 'offscreen');
});
test('標本は層内 id のみ(配線)・地表深度不使用', () => {
  const s = fs.readFileSync(new URL('../tools/supplement/probe-road-mount.mjs', import.meta.url), 'utf8');
  assert.match(s, /layerIds\.has\(r\.id\)/); assert.doesNotMatch(s, /pickPosition\(/);
  const h = fs.readFileSync(new URL('../tools/supplement/verify-render-vs-lonlat.mjs', import.meta.url), 'utf8');
  assert.match(h, /roadsInLayer/);
});
