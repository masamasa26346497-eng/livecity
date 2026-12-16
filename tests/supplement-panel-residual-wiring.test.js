// Issue #77: 補完建物パネルが区グループ切替/解除(clearBuildingPick)で残らないこと、ON/OFFハーネスが adapter の disable/enable を使うことの静的配線テスト。
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
const html = fs.readFileSync(new URL('../public/mission37g-osaka-24ward-mvp.html', import.meta.url), 'utf8');
const fn = (name) => { const i = html.indexOf('function ' + name + '('); assert.ok(i > 0, name); return html.slice(i, i + 1400); };
test('clearBuildingPick は補完パネル(supplementPanelOpen)も閉じる', () => {
  const b = fn('clearBuildingPick'); assert.match(b, /supplementPanelOpen/); assert.match(b, /supplementClick = null/);
});
test('selectSupplementBuilding は開いた印を立て、clearSelection が下ろす', () => {
  assert.match(fn('selectSupplementBuilding'), /supplementPanelOpen = true/);
  assert.match(fn('clearSelection'), /supplementPanelOpen = false/);
});
test('wgSelect/wgClear は clearBuildingPick を呼ぶ', () => {
  assert.match(fn('wgSelect'), /clearBuildingPick\(\)/); assert.match(fn('wgClear'), /clearBuildingPick\(\)/);
});
test('same-scene ハーネスは disable/enable で ON/OFF を測り、groupSwitch を記録する', () => {
  const h = fs.readFileSync(new URL('../tools/supplement/verify-ward-same-scene.mjs', import.meta.url), 'utf8');
  assert.match(h, /__lcSup\.disable\(\)/); assert.match(h, /__lcSup\.enable\(\)/); assert.match(h, /R\.groupSwitch/); assert.match(h, /renderedVsAttrs/);
});
