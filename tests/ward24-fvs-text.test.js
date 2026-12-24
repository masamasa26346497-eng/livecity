import test from 'node:test'; import assert from 'node:assert/strict';
import { fvsText } from '../tools/supplement/ward24-acceptance.mjs';
test('欠落フィールドはundefinedと書かず未集計+履歴保持', () => {
  const t = fvsText({ note: '過去分の持続5(1223/1224)は保持。', failedRowsThisBatch: 3 });
  assert.ok(!t.includes('undefined')); assert.ok(t.includes('未集計')); assert.ok(t.includes('成功扱いしない')); assert.ok(t.includes('持続5保持'));
});
test('数値が揃っていれば従来表記・二重加算なし', () => {
  const t = fvsText({ persistentCumulative: 5, persistentThisBatch: 2, transientUnconfirmedThisBatch: 3 });
  assert.ok(t.includes('持続5(累計)') && t.includes('今回持続2') && t.includes('一過性未確定3') && !t.includes('未集計'));
});
