import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
test('検収表は西の待機比較(none 14/30・settle 30/30)と待機5条件を実証跡から同期する', () => {
  const md = execFileSync('node', ['tools/supplement/ward24-acceptance.mjs'], { encoding: 'utf8' });
  assert.match(md, /待機比較[^|]*none 14\/30/);
  assert.match(md, /待機比較[^|]*settle 30\/30/);
  assert.match(md, /待機5条件[^|]*frames\(30\) 30\/30/);
  assert.match(md, /待機5条件[^|]*none 20\/30/);
  const committed = fs.readFileSync('docs/supplement/ward24-acceptance.md', 'utf8');
  assert.ok(committed.includes('none 14/30'), 'コミット済みの検収表が再生成されていない');
  assert.ok(committed.includes('待機5条件'));
});
test('検収表は福島の区切替前後(道路/水面/既存初回pick)を別キーで同期し、全域合格と書かない', () => {
  const md = execFileSync('node', ['tools/supplement/ward24-acceptance.mjs'], { encoding: 'utf8' });
  assert.match(md, /区切替前後\(標本のみ・ゲート外・全域合格ではない\)[^|]*道路 前\[nadir 6\/6・ID6/);
  assert.match(md, /水面 前\[nadir 12\/12・ID12\][^|]*後\[nadir 12\/12・ID12\]/);
  assert.match(md, /none 前15\/20→後17\/20/);
  assert.match(md, /settle 前20\/20→後20\/20/);
  const committed = fs.readFileSync('docs/supplement/ward24-acceptance.md', 'utf8');
  assert.ok(committed.includes('区切替前後(標本のみ'), 'コミット済みの検収表が再生成されていない');
  assert.ok(committed.includes('完了 0/24'));
});
