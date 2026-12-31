import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
const src = fs.readFileSync(new URL('../tools/supplement/run-ward-chunks.mjs', import.meta.url), 'utf8');
test('judgeVersion が違う state の done/not-judgeable チャンクは再評価される(旧ロジック結果の混在防止)', () => {
  assert.match(src, /export const JUDGE_VERSION = '/);
  assert.match(src, /state\.judgeVersion !== JUDGE_VERSION/);
  assert.match(src, /c\.status === 'done' \|\| c\.status === 'not-judgeable'\)\) \{ delete state\.chunks\[id\]/);
  assert.match(src, /state\.judgeVersion = JUDGE_VERSION/);
});
import { judgeSummary } from '../tools/supplement/run-ward-chunks.mjs';
import { rectInUnion } from '../tools/lib/plateau2025-jsonl-extract.js';
test('judgeSummary: 取得完了と判定可能タイル数を区別し、不明は null(0扱いしない)', () => {
  assert.deepEqual(judgeSummary({ evalTiles: 10, judgeableTiles: 10 }), { evalTiles: 10, judgeableTiles: 10, judgeableRatio: 1, partial: false });
  assert.equal(judgeSummary({ evalTiles: 10, judgeableTiles: 7 }).partial, true);
  assert.equal(judgeSummary({}).partial, null);
  assert.equal(judgeSummary(undefined).judgeableTiles, null);
});
test('rectInUnion: メッシュ継ぎ目の極薄(1e-6m)隙間は被覆扱い、実際の欠落(1m)は未被覆のまま(入力欠損を判定可能にしない)', () => {
  const t = { minX: 0, maxX: 200, minZ: 0, maxZ: 200 };
  const A = { minX: -50, maxX: 100, minZ: -50, maxZ: 250 };
  assert.equal(rectInUnion(t, [A, { minX: 100 + 1e-6, maxX: 300, minZ: -50, maxZ: 250 }]), true);
  assert.equal(rectInUnion(t, [A, { minX: 101, maxX: 300, minZ: -50, maxZ: 250 }]), false);
  assert.equal(rectInUnion(t, [A]), false);
});
