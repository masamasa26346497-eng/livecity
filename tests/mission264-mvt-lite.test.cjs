const test = require('node:test'), assert = require('node:assert');
test('mvt-lite: rings decode', async () => {
  const { rings } = await import('../tools/shared-city/mvt-lite.mjs');
  // MoveTo(1) (0,0); LineTo(2) (+10,0),(0,+10); ClosePath
  const g = [9, 0, 0, 18, 20, 0, 0, 20, 15];
  const r = rings(g); assert.equal(r.length, 1); assert.deepEqual(r[0], [[0, 0], [10, 0], [10, 10]]);
});
