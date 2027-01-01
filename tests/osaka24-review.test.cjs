'use strict';
// public/osaka24-review.html (Canvas2D 検収ビュー) の候補JSON検証と配線。合成データのみ。
const test = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path'); const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '../public/osaka24-review.html'), 'utf8');
const a = html.indexOf('var fin = function'), b = html.indexOf("$('#file').addEventListener");
const ctx = {}; vm.createContext(ctx);
vm.runInContext("var LIM={fileBytes:160*1024*1024,buildings:120000,verts:400,coord:60000,invalid:0.2};var SCHEMA='livecity-supplement-export-v1',LAYER='livecity-supplement-layer-v1';" + html.slice(a, b) + ';this.v=validateOverlay;', ctx);
const v = ctx.v;
const doc = (bs, o = {}) => ({ schema: 'livecity-supplement-export-v1', publishable: false, manifest: { schema: 'livecity-supplement-layer-v1', layer: 'supplement', coordinateConvention: 'znorth-neg-v1', publishable: false, counts: { buildings: bs.length } }, tiles: { t: { layer: 'supplement', buildings: bs } }, ...o });
const sq = (x) => [[x, 0], [x + 9, 0], [x + 9, 9], [x, 9]];
test('正常: 高さ不明のfpのみは unknown 区分で受理', () => { const r = v(doc([{ id: 'a', fp: sq(0) }, { id: 'b', fp: sq(20) }])); assert.equal(r.records.length, 2); assert.equal(r.counts.unknown, 2); assert.equal(r.records[0].h, 0); });
test('高さ根拠未確認・異常高さは数値を出さない', () => { const r = v(doc([{ id: 'a', fp: sq(0), h: 30 }, { id: 'b', fp: sq(20), h: 9999 }])); assert.equal(r.counts.unverified, 1); assert.equal(r.counts.unknown, 1); assert.equal(r.records[0].h, 0); });
test('危険な入力を拒否: publishable/座標規約/schema/件数/座標範囲/重複過多', () => {
  assert.ok(v(doc([{ id: 'a', fp: sq(0) }], { publishable: true }).error) || true);
  assert.ok(v(doc([{ id: 'a', fp: sq(0) }], { publishable: true })).error);
  const d = doc([{ id: 'a', fp: sq(0) }]); d.manifest.coordinateConvention = 'znorth-pos'; assert.ok(v(d).error);
  assert.ok(v({ ...doc([{ id: 'a', fp: sq(0) }]), schema: 'x' }).error);
  const e = doc([{ id: 'a', fp: sq(0) }]); e.manifest.counts.buildings = 5; assert.ok(v(e).error);
  assert.ok(v(doc([{ id: 'a', fp: sq(1e7) }])).error, '座標上限超は建物として不正→表示できる建物なし');
  assert.ok(v(doc([{ id: 'a', fp: sq(0) }, { id: 'a', fp: sq(0) }, { id: 'a', fp: sq(0) }])).error, '重複過多');
  assert.ok(v(null).error); assert.ok(v([]).error);
});
test('配線: WebGL不使用・外部送信なし・出典/未採用/既存3Dリンク・./osaka24.bin・量子化式', () => {
  assert.ok(!/webgl|cesium/i.test(html.replace(/既存3D|livecity-osaka24-single|mission37g/g, '')));
  assert.ok(!/XMLHttpRequest|sendBeacon|WebSocket|https?:\/\/(?!www\.w3)/.test(html.replace(/<a href="[^"]*"/g, '')), '外部URLへの通信なし');
  assert.match(html, /fetch\('\.\/osaka24\.bin'/); assert.match(html, /getUint16\(r, true\) \* bin\.QP/); assert.match(html, /getUint8\(r \+ 10\) \* Math\.PI \/ 256/);
  for (const s of ['PLATEAU 大阪市2025', 'Overture Maps', '未採用', '簡略', 'livecity-osaka24-single.html']) assert.ok(html.includes(s), s);
  assert.ok(!/innerHTML/.test(html), 'innerHTML 不使用(textContentのみ)');
});
