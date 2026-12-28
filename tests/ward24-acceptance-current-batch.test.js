import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
// Issue #77: 平野の現行overlay(1,414棟)slice バッチ(最新バッチ集計の標本)が検収表に「標本のみ・未検査併記・旧版証跡と別ラベル」で出ること(fixtureではなくリポジトリ内の匿名集計を読む)。
test('27126 current-overlay batch is shown as sample-only with untested count', () => {
  const md = execFileSync('node', ['tools/supplement/ward24-acceptance.mjs'], { encoding: 'utf8' });
  const row = md.split('\n').find((l) => l.startsWith('| 27126'));
  assert.ok(row);
  assert.match(row, /現行overlay 1414棟・標本のみ/);
  assert.match(row, /未検査1217棟/);
  assert.match(row, /クリック197\/ID一致197\/パネル197/);
  assert.match(row, /pickMiss7/);
});
