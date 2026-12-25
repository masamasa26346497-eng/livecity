import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
const v = fs.readFileSync(new URL('../tools/supplement/verify-ward-same-scene.mjs', import.meta.url), 'utf8');
const r = fs.readFileSync(new URL('../tools/supplement/run-click-batches.mjs', import.meta.url), 'utf8');
test('layers-root 未指定は no-layers として明示される', () => {
  assert.match(v, /R\.layersRootSupplied = !!opt\('layers-root'\)/); assert.match(v, /R\.roadsDrawn/);
  assert.match(r, /WARN: --layers-root 未指定/);
});
