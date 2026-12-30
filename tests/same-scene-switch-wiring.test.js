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
  assert.ok(!/translucen|depthTest|modelMatrix|translate|applyShift|alpha/i.test(blk));
  assert.ok(!/SW\.[a-z]+ = .*\.id\b/.test(blk));
});
test('切替後フェーズのクリックは window 座標(キャンバスのオフセット込み)で行う(1230a のハーネス不具合の回帰)', () => {
  const blk = src.slice(src.indexOf("opt('switch') === '1'"), src.indexOf('R.switchSupplement = SW'));
  assert.match(blk, /wx:rc\.left\+p\.x,wy:rc\.top\+p\.y/);
  assert.match(blk, /click\(q\.wx, q\.wy\)/);
  assert.ok(!/click\(q\.x, q\.y\)|click\(q3\.x, q3\.y\)/.test(blk), 'キャンバス座標のままのクリックが残っている');
});
test('検収表は無効化された旧切替実測(1230a)を採用せず、現行(1230b)だけ表示する', () => {
  const md = fs.readFileSync('docs/supplement/ward24-acceptance.md', 'utf8');
  assert.ok(md.includes('補完クリック(標本12のみ'));
  assert.ok(md.includes('ID一致 前12/12→後12/12'));
  assert.ok(!md.includes('後1/12'));
});
