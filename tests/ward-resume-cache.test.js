import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { reconcileCacheMeshes, missingGmlMeshes, unionClasses, nonNewIds } from '../tools/lib/ward-chunks.js';

test('reconcileCacheMeshes: 記録だけで実GMLが無いメッシュは取得済みと扱わない（キャッシュ削除後resume）', () => {
  const r = reconcileCacheMeshes(['51357300', '51357301', '51357302'], [{ name: '51357301_bldg_6697.gml', size: 10 }, { name: '51357302_bldg_6697.gml', size: 0 }, { name: 'fetch-manifest.json', size: 5 }]);
  assert.deepEqual(r.cacheMeshes, ['51357301']);
  assert.deepEqual(r.staleRecorded.sort(), ['51357300', '51357302']);
});
test('reconcileCacheMeshes: キャッシュ全削除なら全て再取得対象', () => {
  const r = reconcileCacheMeshes(['51357300'], []);
  assert.deepEqual(r.cacheMeshes, []); assert.equal(r.staleRecorded.length, 1);
});
test('missingGmlMeshes: 申告メッシュに実GMLが欠ければ検出（既存被覆の偽申告を防ぐ）', () => {
  assert.deepEqual(missingGmlMeshes(['51357300', '51357301'], ['51357300_bldg_6697.gml']), ['51357301']);
  assert.deepEqual(missingGmlMeshes(['51357300'], ['51357300_bldg_6697.gml']), []);
});
test('中断なし/中断再開で同一のチャンク分類なら一意集計は一致（分割順序非依存）', () => {
  const c1 = { 'a': 'matched', 'b': 'new', 'c': 'hold:x' }, c2 = { 'b': 'matched', 'd': 'new' }, c3 = { 'e': 'hold:y' };
  const once = unionClasses([c1, c2, c3]);
  const resumed = unionClasses([c3, c1, c2]);
  assert.deepEqual(resumed, once);
  assert.deepEqual([...nonNewIds([c1, c2, c3])].sort(), [...nonNewIds([c3, c2, c1])].sort());
});
test('run-ward-chunks が実GML照合と欠落時停止を配線している', () => {
  const s = fs.readFileSync(new URL('../tools/supplement/run-ward-chunks.mjs', import.meta.url), 'utf8');
  assert.match(s, /reconcileCacheMeshes\(state\.cacheMeshes, onDisk\)/);
  assert.match(s, /cache-incomplete/);
});
