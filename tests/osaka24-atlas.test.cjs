const test = require('node:test'); const assert = require('node:assert'); const fs = require('node:fs'); const path = require('node:path'); const { execFileSync } = require('node:child_process');
const pub = path.join(__dirname, '../public'); const fast = fs.readFileSync(path.join(pub, 'osaka24-fast.js'), 'utf8');
test('atlas は ?atlas=1 のときだけ有効で、atlas 時は建物 geometry を作らず Canvas から1枚の地表画像にする', () => {
  assert.match(fast, /atlas=1/); assert.match(fast, /if \(ATLAS\) \{ await buildAtlas\(\)/);
  const i = fast.indexOf('if (ATLAS) { await buildAtlas()'), j = fast.indexOf('const p = buildTile(ti, i0, n)'); assert.ok(i > 0 && j > i, 'atlas 分岐は buildTile より前で return する');
});
test('atlas は PNG符号化せず Canvas を直接渡し、常に最上位・詳細読込完了まで保持する', () => {
  assert.doesNotMatch(fast, /toBlob|toDataURL/); assert.match(fast, /requestImage/); assert.match(fast, /raiseToTop/); assert.match(fast, /tilesLoaded/);
});
test('本体HTMLが atlas を渡し、単一HTMLは最新', () => {
  assert.match(fs.readFileSync(path.join(pub, 'mission37g-osaka-24ward-mvp.html'), 'utf8'), /atlas: q\.get\('atlas'\) === '1'/);
  execFileSync('node', [path.join(__dirname, '../tools/shared-city/build-main-osaka24-single.mjs'), '--check']);
});
