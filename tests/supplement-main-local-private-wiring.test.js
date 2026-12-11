import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const html = fs.readFileSync('public/mission37g-osaka-24ward-mvp.html', 'utf8');
const capture = fs.readFileSync('tools/supplement/local-overlay/capture.js', 'utf8');

test('本体HTML: 非公開ローカル補完は window.__lcLocalPrivateSupplement が注入されたときだけ（URLパラメータでは緩められない）', () => {
  assert.match(html, /const LP = window\.__lcLocalPrivateSupplement \|\| null;/);
  assert.match(html, /localPrivateAllowUnpublishable: !!LP/);
  assert.doesNotMatch(html, /q\.get\('[a-z]*'\)[^;\n]*localPrivateAllowUnpublishable/, 'URLクエリから allowUnpublishable を決めない');
  assert.match(html, /q\.get\('supplement'\) === '1' \|\| LP/);
});

test('本体HTML: 公開ファイルは __lcLocalPrivateSupplement を定義しない。注入は loopback 確認サーバの capture.js のみ', () => {
  assert.doesNotMatch(html, /window\.__lcLocalPrivateSupplement\s*=/);
  assert.match(capture, /window\.__lcLocalPrivateSupplement = \{ baseUrl: '\/__lc_data\/' \}/);
});

test('adapter: localPrivateAllowUnpublishable は loopback ホストでのみ有効', () => {
  const ad = fs.readFileSync('public/supplement-layer/supplement-cesium-adapter.js', 'utf8');
  assert.match(ad, /allowUnpublishable: localPrivateAllowUnpublishable === true && isLoopbackHost\(hostname\)/);
});
