import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
test('blank-cause diag: 24区・ブラウザ原因は未測定・採用0', () => {
  const o = JSON.parse(execFileSync('node', ['tools/supplement/diagnose-blank-causes.mjs'], { encoding: 'utf8' }));
  assert.equal(o.wards, 24);
  assert.equal(o.adopted, 0);
  assert.equal(o.publishable, false);
  assert.equal(o.browserCausesMeasured, 0);
  assert.ok(o.rows.every((r) => r.causes.deliveryHttp.startsWith('unmeasured')));
});
