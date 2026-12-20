// Issue #77: 同一シーン検証ハーネスと overlap の --existing-jsonl の静的/小規模回帰(fixture。実データではない)。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { spawnSync } from 'node:child_process';
const H = fs.readFileSync('tools/supplement/verify-ward-same-scene.mjs', 'utf8');

test('同一シーン検証: overlay はメモリ配信・loopback・上書き拒否・publishable を緩めない', () => {
  assert.match(H, /createMainServer\(\{[^}]*overlay: \{ manifest: man, tiles \}/);
  assert.match(H, /127\.0\.0\.1/); assert.match(H, /refusing to overwrite/);
  assert.doesNotMatch(H, /publishable\s*=\s*true/);
  assert.doesNotMatch(H, /writeFileSync\([^)]*overlay/); // overlay をディスクへ書かない
});
test('check-overlay-overlap --existing-jsonl: 重なりと近接を数え、ID/座標を出力しない', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-'));
  const sq = (x, z, s) => [[x, z], [x + s, z], [x + s, z + s], [x, z + s]];
  fs.writeFileSync(path.join(d, 'manifest.json'), JSON.stringify({ tiles: [{ file: 't.json' }] }));
  fs.writeFileSync(path.join(d, 't.json'), JSON.stringify({ buildings: [{ fp: sq(0, 0, 10) }, { fp: sq(100, 0, 10) }] }));
  fs.writeFileSync(path.join(d, 'e.jsonl'), JSON.stringify({ id: 'secret-id', fp: sq(5, 5, 10) }) + '\n' + JSON.stringify({ id: 'x', fp: sq(110.5, 0, 10) }) + '\n');
  const r = spawnSync(process.execPath, ['tools/supplement/check-overlay-overlap.mjs', '--overlay-dir', d, '--existing-jsonl', path.join(d, 'e.jsonl')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const j = JSON.parse(r.stdout);
  assert.equal(j.candidates, 2); assert.equal(j.overlapGt5pct, 1); assert.equal(j.nearestUnder1m, 1);
  assert.doesNotMatch(r.stdout, /secret-id/);
});

test('wardgroups 同一シーン: 区ベクタ層は区セレクタでなくグループ選択後に vec45i.mounted から読む(wardVec=none の誤読防止)', () => {
  assert.match(H, /__lcWG\.select\(/); assert.match(H, /allowedWards/);
  assert.match(H, /vec45i\.mounted\[/); assert.match(H, /R\.wgVec = wgv/);
});
