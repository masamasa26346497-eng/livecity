'use strict';
const test = require('node:test'); const assert = require('node:assert'); const fs = require('fs'); const path = require('path');
const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'public/mission37g-osaka-24ward-mvp.html'), 'utf8');
function declutter() {
  const m = html.match(/function declutterLabels[\s\S]*?\n  \}\n/);
  assert.ok(m, 'declutterLabels が見つかる');
  return new Function(m[0] + '; return declutterLabels;')();
}
test('declutterLabels: 重なりを除き優先順で採用、上限を守る', () => {
  const f = declutter();
  const items = [{ i: 0, x: 100, y: 100, w: 60, h: 26, pri: 0 }, { i: 1, x: 110, y: 105, w: 60, h: 26, pri: 10 }, { i: 2, x: 400, y: 300, w: 60, h: 26, pri: 0 }];
  assert.deepStrictEqual(f(items, 60).sort(), [1, 2]);   // 乗換(pri高)が優先、重なる0は除外
  assert.strictEqual(f(items, 1).length, 1);
  const many = Array.from({ length: 247 }, (_, i) => ({ i, x: (i % 19) * 90, y: Math.floor(i / 19) * 40, w: 60, h: 26, pri: -i }));
  assert.strictEqual(f(many, 60).length, 60);
  assert.strictEqual(f(many, 1000).length, 247);          // 重ならなければ全て残る(全消しにしない)
});
test('駅: 未接続では会社名サブラベルを作らず、凡例で1回だけ知らせる', () => {
  assert.ok(/if \(stationData\.connected\) \{[^]*?text: opText/.test(html));
  assert.ok(html.includes('路線情報(運営会社)は未接続です'));
  assert.ok(html.includes("text: '◉ ' + s.name"));        // 駅名は維持
});
test('ward-picker: 既定で閉じ、?cloudpicker=1 で開き、検証/fallback禁止は維持', () => {
  const pk = fs.readFileSync(path.join(ROOT, 'tools/cloud/ward-picker.js'), 'utf8');
  assert.ok(pk.includes("q.get('cloudpicker') === '1'") && pk.includes('aria-expanded') && pk.includes('Escape'));
  assert.ok(!/right:8px;top:8px/.test(pk));
  assert.ok(pk.includes('旧データへは切り替えません') && pk.includes('validateWardManifest'));
  assert.ok(!/osaka_3d_buildings|map-data\//.test(pk));
});
test('banner: 出典/利用条件は常時、詳細(梅田ボタン含む)は折りたたみ', () => {
  const b = fs.readFileSync(path.join(ROOT, 'tools/cloud/build-cloud-preview.mjs'), 'utf8');
  assert.ok(b.includes('id="lc196-detail" style="display:none') && b.includes('lc196-more'));
  assert.ok(b.includes('国土交通省 Project PLATEAU') && b.includes('site-policy') && b.includes('lc196-umeda') && b.includes('provenance'));
});
