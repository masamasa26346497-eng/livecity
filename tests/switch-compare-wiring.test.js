import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
for (const f of ['measure-water-building-scene', 'measure-road-building-projection']) {
  test(`${f}: --switch は同一標本・同一視点で afterSwitch を再測定し状態リセットを記録する`, () => {
    const s = fs.readFileSync(`tools/supplement/${f}.mjs`, 'utf8');
    assert.match(s, /runPass\(R\.views\)/);
    assert.match(s, /opt\('switch', '0'\) === '1'/);
    assert.match(s, /R\.stateWhileCleared/);
    assert.match(s, /R\.afterSwitch = \{/);
    assert.match(s, /runPass\(R\.afterSwitch\.views\)/);
    assert.doesNotMatch(s, /modelMatrix\s*=|translate\(/); // 補正を掛けない
  });
}
