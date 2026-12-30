import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const src = fs.readFileSync(new URL('../tools/supplement/measure-water-building-scene.mjs', import.meta.url), 'utf8');
test('measure-water-building-scene: settle待機・最前面primitive・水涯線対照が配線されている', () => {
  assert.match(src, /--wait|opt\('wait'/);
  assert.match(src, /tilesLoaded/);
  assert.match(src, /numberOfPendingRequests/);
  assert.match(src, /drillK/);
  assert.match(src, /footprintControl/);
  assert.match(src, /minVertToWaterEdgeM/);
  assert.match(src, /noCorrectionApplied: true/);
});
