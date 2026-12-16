import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyRequestUrl, tallyBad } from '../tools/lib/url-class.js';
test('404 URL をパス種別へ分類し、個別IDは出さない', () => {
  const c = (u) => classifyRequestUrl(u).kind;
  assert.equal(c('http://127.0.0.1:1/ext-3dtiles/27118/layers/layers-report.json'), 'ward-layers-report');
  assert.equal(c('http://127.0.0.1:1/ext-3dtiles/27118/layers/waterways.json'), 'ward-vector-layer:waterways');
  assert.equal(c('http://127.0.0.1:1/ext-3dtiles/index.json'), 'ext3dtiles-shared-index');
  assert.equal(c('http://127.0.0.1:1/mission145-data/towns-24.local.json'), 'towns-data');
  assert.equal(c('https://cyberjapandata.gsi.go.jp/xyz/blank/12/3/4.png'), 'external-map-tile');
  const t = {}; tallyBad(t, 404, 'http://127.0.0.1:1/favicon.ico'); tallyBad(t, 404, 'http://127.0.0.1:2/favicon.ico');
  assert.deepEqual(t, { '404 favicon': 2 });
});
