import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
const src = fs.readFileSync(new URL('../tools/supplement/diagnose-lowconf-pick.mjs', import.meta.url), 'utf8');
test('--wait none|settle と全標本の匿名perSample記録が配線されている', () => {
  assert.match(src, /opt\('wait', 'none'\)/); assert.match(src, /settleTimeout/); assert.match(src, /perSample/);
  assert.ok(!/perSample[^;]*pickedId/.test(src), 'perSample に生IDを含めない');
});
test('--wait frames|fixed と postRender カウント・カメラ反映記録が配線されている', () => {
  assert.match(src, /'frames', 'fixed'/); assert.match(src, /__prN/); assert.match(src, /firstFrames/); assert.match(src, /firstCam/);
});
