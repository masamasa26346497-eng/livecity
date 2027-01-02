'use strict';
// Mission 262: 合成データによる分類ロジック回帰(実データ検証ではない)。
const test = require('node:test'), assert = require('node:assert');
const sq = (x, z, s) => [[x - s, z - s], [x + s, z - s], [x + s, z + s], [x - s, z + s]];
test('候補→BIN 分類・高さ区分・出典別集計。geometryは出力に含まれない', async () => {
  const M = await import('../tools/shared-city/osaka24-candidates-check.mjs');
  const rects = [{ x: 0, z: 0, w: 10, d: 10, h: 10, ang: 0, ward: 0 }];
  const mk = (id, fp, extra = {}) => ({ id, source: 'overture-buildings', sourceVersion: '2026-11-18.0', license: 'unknown', status: 'hold', fp, polys: [[fp]], heightSource: 'unknown', ...extra });
  const doc = { tiles: { t: { buildings: [mk('a', sq(0, 0, 5)), mk('b', sq(100, 0, 5)), mk('c', sq(0, 0, 0.2)), mk('a', sq(300, 0, 5)), mk('d', sq(7, 0, 2), { h: 9, heightSource: 'levels*3m', heightEstimated: true }), mk('e', sq(300, 0, 5), { h: 5, heightSource: 'src', heightEstimated: false })] } } };
  const r = M.check(rects, doc, null, { collect: true });
  assert.equal(r.totals.duplicateId, 1); assert.equal(r.totals.classes.duplicate, 1); assert.equal(r.totals.classes.novel, 2); assert.equal(r.totals.classes.micro, 1);
  assert.equal(r.totals.heightClass.unknown, 3); assert.equal(r.totals.heightClass.estimated, 1); assert.equal(r.totals.heightClass.measured, 1);
  assert.equal(r.bySource['overture-buildings'], 5); assert.equal(r.byLicense.unknown, 5); assert.ok(!('fp' in r.rows[0]));
  assert.equal(M.heightClass({ h: 5, heightSource: 'unknown' }), 'unknown');
});
test('入力なしは合成代用せず終了コード2', () => {
  const x = require('node:child_process').spawnSync(process.execPath, ['tools/shared-city/osaka24-candidates-check.mjs', '--bin', '/nonexist', '--candidates', '/nonexist', '--out', '/tmp/x.json'], { encoding: 'utf8' });
  assert.equal(x.status, 2);
});
