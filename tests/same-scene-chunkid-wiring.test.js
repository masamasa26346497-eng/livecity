// verify-ward-same-scene: chunk番号と実メッシュIDの対応(chunkId)記録・ローカル診断の配線(静的テスト。fixture)
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
const src = fs.readFileSync(new URL('../tools/supplement/verify-ward-same-scene.mjs', import.meta.url), 'utf8');
test('chunkId を state.chunks のキーから記録する', () => {
  assert.match(src, /Object\.entries\(cs\.chunks\)\.forEach\(\(\[cid, c\], ci\)/);
  assert.match(src, /k\.chunkId = cid/);
  assert.match(src, /only-chunk-ids/);
});
test('ID入りの診断は --diag-local にのみ出し、公開用 R からは除去する', () => {
  assert.match(src, /delete R\.__localDiag/);
  assert.match(src, /opt\('diag-local'\)/);
  assert.match(src, /pitch:-Math\.PI\/4/);
});
