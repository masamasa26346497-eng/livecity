'use strict';
// 第40段階: osaka24-fast.js の遠景LOD(屋根のみ)が、壁を省略するだけで建物数・座標・クリック経路を変えないことの静的確認。
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), path = require('node:path');
const pub = path.resolve(__dirname, '../public');
const src = fs.readFileSync(path.join(pub, 'osaka24-fast.js'), 'utf8'), single = fs.readFileSync(path.join(pub, 'livecity-osaka24-single.html'), 'utf8');
test('遠景LOD: 屋根4頂点/6index、壁のみ省略、同一の座標計算を共有', () => {
  assert.match(src, /roof \? 4 : 20/); assert.match(src, /roof \? 6 : 30/); assert.match(src, /if \(!roof\) for \(let k = 0; k < 4; k\+\+\)/);
  assert.equal((src.match(/function buildTile/g) || []).length, 1, '別実装を作らない(同じ buildTile を roof で切替)');
});
test('ヒステリシス: FAR_IN > FAR_OUT > 詳細切替(DET_OUT)で、詳細モードでは屋根LODは出ない', () => {
  const m = src.match(/o\.farIn \|\| (\d+), FAR_OUT = o\.farOut \|\| (\d+)/), d = src.match(/DET_OUT = o\.detailOut \|\| (\d+)/);
  assert.ok(m && d); assert.ok(+m[1] > +m[2] && +m[2] > +d[1]);
  assert.match(src, /p\.show = !detail && !far/); assert.match(src, /p\.show = !detail && far/);
});
test('?fastlod=0 で無効化でき、pickBuilding は bin から直接計算(LOD非依存)、単一HTMLに反映済み', () => {
  assert.match(src, /fastlod=0/); assert.match(src, /function pickBuilding/);
  assert.ok(single.includes('roof ? 4 : 20'), '単一HTMLは build-main-osaka24-single で再生成済み');
});
