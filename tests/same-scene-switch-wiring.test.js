import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const src = fs.readFileSync('tools/supplement/verify-ward-same-scene.mjs', 'utf8');
test('same-scene ハーネスは --switch 1 で補完クリックを区切替前後に同一標本・同一待機で測り、切替前の行を置換しない(配線)', () => {
  assert.match(src, /opt\('switch'\) === '1'/);
  assert.match(src, /s\.value='';s\.dispatchEvent\(new Event\('change'\)\)/, '区の選択解除');
  assert.match(src, /R\.switchSupplement = SW/);
  assert.match(src, /SW\.before = tally\(idx\.map\(\(i\) => rows\[i\]\)\)/, '切替前は標本ループの行を使う');
  for (const k of ['firstPickSelf', 'settledPickSelf', 'idMatch', 'panelLabel', 'realMisfire']) assert.ok(src.includes(k));
  assert.ok(src.indexOf("opt('switch') === '1'") < src.indexOf("if (a.includes('--supplement-only')) {"), '--supplement-only の打切りより前に切替測定を行う');
});
test('切替測定は座標補正・透過選択を行わない(ID/座標は出力しない)', () => {
  const blk = src.slice(src.indexOf("opt('switch') === '1'"), src.indexOf('R.switchSupplement = SW'));
  assert.ok(!/translucen|depthTest|offset|shift/i.test(blk));
  assert.ok(!/SW\.[a-z]+ = .*\.id\b/.test(blk));
});
