import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
const src = fs.readFileSync(new URL('../tools/supplement/diagnose-lowconf-pick.mjs', import.meta.url), 'utf8');
test('--wait none|settle と全標本の匿名perSample記録が配線されている', () => {
  assert.match(src, /opt\('wait', 'none'\)/); assert.match(src, /settleTimeout/); assert.match(src, /perSample/);
  assert.ok(!/perSample[^;]*pickedId/.test(src), 'perSample に生IDを含めない');
});
test('--wait frames|fixed と postRender カウント・カメラ反映記録が配線されている', () => {
  assert.match(src, /'frames', 'fixed'/); assert.match(src, /__prN/); assert.match(src, /firstFrames/); assert.match(src, /firstCam/);
});
test('--switch 1 は区の解除→再選択後に同じ標本・視点・待機で再測定し、postRender リスナを二重登録しない', () => {
  assert.match(src, /opt\('switch', '0'\) === '1'/); assert.match(src, /R\.afterSwitch = \{/); assert.match(src, /await runPass\(R\.afterSwitch\.views\)/);
  assert.equal((src.match(/postRender\.addEventListener/g) || []).length, 1, 'postRender リスナは1箇所のみ');
});
