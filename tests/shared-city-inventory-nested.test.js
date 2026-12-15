import test from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { inventoryRoots } from '../tools/shared-city/inventory-local.mjs';
import { autoInventory } from '../tools/shared-city/start-private.mjs';

function mk() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inv-'));
  const ward = (rel, n) => { const d = path.join(root, rel); fs.mkdirSync(path.join(d, 'tiles'), { recursive: true });
    fs.writeFileSync(path.join(d, 'tileset.json'), JSON.stringify({ asset: {}, extras: {} }));
    fs.writeFileSync(path.join(d, 'build-report.json'), JSON.stringify({ totals: { buildings: n } }));
    fs.writeFileSync(path.join(d, 'source.json'), '{}'); };
  ward('pc23/higashisumiyoshi-a1', 100); ward('pc23/hirano-a1', 50);
  fs.mkdirSync(path.join(root, 'sumiyoshi-a1')); // 空スタブ
  return root;
}
test('pc23 ネスト構成を検出し、空スタブは件数のみ・未検出を gaps に出す(絶対パス非出力)', () => {
  const root = mk(); const r = inventoryRoots({ tiles: root });
  assert.equal(r.totals.wardsWithTiles, 2); assert.equal(r.totals.buildingsInTilesets, 150);
  assert.ok(r.wards['osaka-higashisumiyoshi'].tiles.buildings === 100);
  assert.equal(r.emptyWardDirs, 1);
  assert.ok(r.gaps.some((g) => /tileset\.json の無い/.test(g)));
  assert.ok(!JSON.stringify(r).includes(root));
});
test('autoInventory は logs/ に匿名JSONを書き、入力を変更しない', () => {
  const root = mk(), repo = fs.mkdtempSync(path.join(os.tmpdir(), 'repo-'));
  const before = JSON.stringify(fs.readdirSync(root, { recursive: true }).sort());
  const r = autoInventory(repo, { tiles: root }); assert.ok(r);
  const txt = fs.readFileSync(path.join(repo, 'logs', 'ward24-inventory.json'), 'utf8');
  assert.ok(!txt.includes(root));
  assert.equal(JSON.stringify(fs.readdirSync(root, { recursive: true }).sort()), before);
});
test('ルート無しでも例外にならない', () => { assert.ok(autoInventory(fs.mkdtempSync(path.join(os.tmpdir(), 'repo-')), { tiles: '/nonexistent-x' })); });
