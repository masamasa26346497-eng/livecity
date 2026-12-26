'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), path = require('node:path');
const src = fs.readFileSync(path.join(__dirname, '..', 'tools', 'supplement', 'verify-poi-footprint-scene.mjs'), 'utf8');
test('POI/足元投影ハーネス: 住吉除外・上書き拒否・補正なし・匿名出力', () => {
  assert.match(src, /住吉は対象外/); assert.match(src, /refusing to overwrite/); assert.match(src, /noCorrectionApplied: true/); assert.match(src, /publishable: false/);
  assert.doesNotMatch(src, /poiName|row\.name\s*=|name:\s*r\.name/, 'POI名は出力しない');
});
test('POI/足元投影ハーネス: 遮蔽と座標差を分離し、再開オフセットを持つ', () => {
  assert.match(src, /covered-by-/); assert.match(src, /errM/); assert.match(src, /--poi-offset|poi-offset/); assert.match(src, /fp-offset/);
  assert.match(src, /supStolen/); assert.match(src, /buildingStolen/);
});
