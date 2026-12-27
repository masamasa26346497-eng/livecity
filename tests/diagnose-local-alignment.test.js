// Issue #77 P0: PC タイル × 45I 道路/河川/鉄道 の読取専用自動診断(fixture。実PCデータではない)。補正はしない・匿名・入力不変。
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { diagnose, frameCheck, makeLineIndex, offsetScan, loadBuildingPoints, tilesetRegionTop } from '../tools/supplement/diagnose-local-alignment.mjs';
import { autoDiagnoseAlignment } from '../tools/shared-city/start-private.mjs';

const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
function legacyTiles(dir, { sentinel = false } = {}) {
  fs.mkdirSync(dir, { recursive: true }); const b = [];
  for (let i = 1; i <= 10; i++) for (let j = 1; j <= 20; j++) b.push({ id: `b${i}_${j}`, fp: [[200 * i, 130 * j], [200 * i + 5, 130 * j], [200 * i + 5, 130 * j + 5]], h: sentinel && i === 1 && j === 1 ? 29997 : 9, repX: 200 * i, repZ: 130 * j }); // 非対称(x間隔200/z間隔130)にして swap 仮説と区別する
  fs.writeFileSync(path.join(dir, 'tile_0_0.json'), JSON.stringify({ tx: 0, tz: 0, tileSize: 500, lod: 1, count: b.length, buildings: b }));
}
function roads(dir, { off = 15, sign = 1, conv = 'znorth-neg-v1' } = {}) {
  fs.mkdirSync(dir, { recursive: true }); const f = [];
  for (let k = 1; k <= 20; k++) { if (k <= 10) f.push({ id: 'v' + k, kind: 'line', p: [[sign * (200 * k + off), 50], [sign * (200 * k + off), 2800]] }); f.push({ id: 'h' + k, kind: 'line', p: [[sign * 50, 130 * k + off], [sign * 2150, 130 * k + off]] }); }
  fs.writeFileSync(path.join(dir, 'roads.json'), JSON.stringify({ layer: 'roads', coordinateConvention: conv, features: f }));
}
const snap = (d) => JSON.stringify(fs.readdirSync(d, { recursive: true }).sort());

test('整合ケース: 相対ずれ無し・同一frame・region正常', () => {
  const w = tmp('w-'), l = tmp('l-'); legacyTiles(w); roads(l);
  const before = snap(w) + snap(l); const r = diagnose({ wardDir: w, layersDir: l, ward: 'x' });
  assert.equal(r.verdict.frameConsistent, true); assert.equal(r.verdict.roadOffsetNone, true); assert.equal(r.verdict.riverMeasured, false);
  assert.equal(r.buildings.points, 200); assert.equal(snap(w) + snap(l), before);
  const s = JSON.stringify(r); assert.ok(!s.includes(w) && !s.includes(l) && !s.includes('b1_1'));
});
test('ずれケース: 建物が道路上に乗る配置は roadOffsetNone が true にならない(false か inconclusive-edge。補正はしない)', () => {
  const w = tmp('w-'), l = tmp('l-'); legacyTiles(w); roads(l, { off: 0 });
  const r = diagnose({ wardDir: w, layersDir: l }); assert.ok([false, 'inconclusive-edge'].includes(r.verdict.roadOffsetNone), String(r.verdict.roadOffsetNone)); assert.notEqual(r.verdict.roadOffsetNone, true); assert.ok(r.offsetRoads.best.distM >= 8); // 最良が探索端なら 'inconclusive-edge'(ずれ断定にしない)
});
test('別world frame: x反転した道路は frame 不一致(bestHypothesis=flipX)', () => {
  const w = tmp('w-'), l = tmp('l-'); legacyTiles(w); roads(l, { sign: -1 });
  const r = diagnose({ wardDir: w, layersDir: l }); assert.equal(r.verdict.frameConsistent, false); assert.equal(r.roadFrame.bestHypothesis, 'flipX');
});
test('座標規約ラベルが znorth-neg-v1 でなければ frame 不合格', () => {
  const w = tmp('w-'), l = tmp('l-'); legacyTiles(w); roads(l, { conv: 'other' });
  assert.equal(diagnose({ wardDir: w, layersDir: l }).verdict.frameConsistent, false);
});
test('region 膨張(sentinel 29997 由来)を検出し、sentinel 件数を数える', () => {
  const w = tmp('w-'); legacyTiles(w, { sentinel: true });
  fs.writeFileSync(path.join(w, 'tileset.json'), JSON.stringify({ root: { boundingVolume: { region: [2.3, 0.6, 2.4, 0.61, 0, 29997] } } }));
  assert.equal(tilesetRegionTop(w).inflated, true); const b = loadBuildingPoints(w); assert.equal(b.sentinel, 1); assert.ok(b.maxH <= 9);
  const l = tmp('l-'); roads(l); assert.equal(diagnose({ wardDir: w, layersDir: l }).verdict.regionInflated, true);
});
test('河川層が空/無しなら riverMeasured=false(合格扱いにしない)', () => {
  const w = tmp('w-'), l = tmp('l-'); legacyTiles(w); roads(l); fs.writeFileSync(path.join(l, 'waterways.json'), JSON.stringify({ coordinateConvention: 'znorth-neg-v1', features: [] }));
  assert.equal(diagnose({ wardDir: w, layersDir: l }).verdict.riverMeasured, false);
});
test('launcher: autoDiagnoseAlignment は匿名ログを書き、層なし区は layers-missing、例外でも止まらない', () => {
  const repo = tmp('repo-'), w = tmp('w-'), l = tmp('l-'); legacyTiles(w); roads(l);
  const d = { wards: [{ ward: 'a', status: 'adopted', dir: w, layersDir: l }, { ward: 'b', status: 'adopted', dir: w, layersDir: null }, { ward: 'c', status: 'rejected' }, { ward: 'e', status: 'adopted', dir: '/nonexistent', layersDir: l }] };
  const s = autoDiagnoseAlignment(repo, d); assert.equal(s.totals.measured, 1); assert.equal(s.wards.find((x) => x.ward === 'e').status, 'no-buildings'); assert.equal(s.totals.layersMissing, 1); assert.equal(s.totals.notAdopted, 1);
  const txt = fs.readFileSync(path.join(repo, 'logs', 'ward24-alignment.json'), 'utf8'); assert.ok(!txt.includes(w) && !txt.includes(l) && !txt.includes(os.tmpdir()));
  assert.equal(autoDiagnoseAlignment(repo, null), null); assert.equal(autoDiagnoseAlignment(repo, d, { diag: () => { throw new Error('boom'); } }).totals.measured, 0);
});
test('launcher: 位置診断は福島・西を先頭に、開始/区ごと進捗/所要時間を出し、区ごとに匿名の途中結果を書く。住吉は対象外', () => {
  const repo = tmp('repo-'), w = tmp('w-'), l = tmp('l-'); legacyTiles(w); roads(l);
  const mk = (ward, code) => ({ ward, code, status: 'adopted', dir: w, layersDir: l });
  const d = { wards: [mk('sumiyoshi', '27120'), mk('kita', '27127'), mk('nishi', '27106'), mk('fukushima', '27103')] };
  const lines = [], order = []; let t = 0;
  const s = autoDiagnoseAlignment(repo, d, { now: () => (t += 1000), log: (m) => lines.push(m), diag: (a) => { order.push(a.ward); const pf = path.join(repo, 'logs', 'ward24-alignment.partial.json'); if (order.length > 1) assert.equal(JSON.parse(fs.readFileSync(pf, 'utf8')).doneWards, order.length - 1); return diagnose(a); } });
  assert.deepEqual(order, ['fukushima', 'nishi', 'kita']);
  assert.equal(s.wards.find((x) => x.ward === 'sumiyoshi').status, 'excluded'); assert.equal(s.totals.excluded, 1); assert.equal(s.totals.measured, 3, JSON.stringify(s.wards.map((x) => [x.ward, x.status])));
  assert.ok(lines[0].includes('開始') && lines.some((x) => x.includes('(1/3) fukushima: 完了')) && lines.some((x) => x.includes('診断完了')));
  const part = JSON.parse(fs.readFileSync(path.join(repo, 'logs', 'ward24-alignment.partial.json'), 'utf8')); assert.equal(part.complete, true); assert.equal(part.doneWards, 3);
  assert.ok(part.wards.every((x) => typeof x.elapsedMs === 'number' || x.status === 'excluded'));
  for (const f of ['ward24-alignment.json', 'ward24-alignment.partial.json']) { const txt = fs.readFileSync(path.join(repo, 'logs', f), 'utf8'); assert.ok(!txt.includes(w) && !txt.includes(l) && !txt.includes(os.tmpdir())); }
  assert.ok(!fs.existsSync(path.join(repo, 'logs', 'ward24-alignment.json.tmp')));
});
test('launcher: 診断が例外でも途中結果に error を残し、次の区へ進む', () => {
  const repo = tmp('repo-'), w = tmp('w-'), l = tmp('l-'); legacyTiles(w); roads(l);
  const d = { wards: [{ ward: 'fukushima', status: 'adopted', dir: w, layersDir: l }, { ward: 'x', status: 'adopted', dir: w, layersDir: l }] };
  const s = autoDiagnoseAlignment(repo, d, { log: () => {}, diag: (a) => { if (a.ward === 'fukushima') throw new Error('boom'); return diagnose(a); } });
  assert.equal(s.wards[0].status, 'error'); assert.equal(s.wards[1].status, 'measured');
});
