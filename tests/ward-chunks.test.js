// Issue #77: 住吉区全域チャンク計画・チャンク横断の一意集計。fixture/公式境界ファイルのみ（ネットワークなし）。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { wardRings, planWardChunks, pointInWard, inWardCandidateIds, mergeBuildings, unionClasses, nonNewIds } from '../tools/lib/ward-chunks.js';
import { toWorld } from '../tools/lib/plateau2025-jsonl-extract.js';

const boundary = JSON.parse(fs.readFileSync(new URL('../data/processed/osaka-city/boundaries/administrative-boundaries.json', import.meta.url), 'utf8'));
const REG = [135.4928, 34.6047, 135.4972, 34.6083];

test('公式N03境界のみ受理（非公式/別規約は中断）', () => {
  assert.ok(wardRings(boundary, '27120').rings.length >= 1);
  assert.throws(() => wardRings({ records: [{ wardCode: '1', boundaryDataStatus: 'legacy-unverified', officialBoundary: false, geometry: {} }] }, '1'), /official|公式/i);
  assert.throws(() => wardRings(boundary, '99999'), /境界データに無い/);
});

test('住吉区: 実N03境界から15チャンク、400m回帰bboxは1チャンクだけが含む', () => {
  const { rings } = wardRings(boundary, '27120');
  const p = planWardChunks({ rings, regressionBbox: REG });
  assert.equal(p.chunks.length, 15);
  assert.equal(p.chunks.filter((c) => c.containsRegressionBbox).length, 1);
  assert.equal(new Set(p.chunks.map((c) => c.id)).size, 15);
  for (const c of p.chunks) assert.ok(c.evalBbox[0] < c.evalBbox[2] && c.evalBbox[1] < c.evalBbox[3]);
});

test('unionClasses: 境界またぎの重複は1件。分類不一致は保守側（matched>hold>new）', () => {
  const u = unionClasses([{ a: 'new', b: 'matched', c: 'new' }, { a: 'hold:x', b: 'new', d: 'new' }]);
  assert.equal(u.unique, 4);
  assert.equal(u.new, 2); // c,d。aは hold に倒れる
  assert.equal(u.hold, 1);
  assert.equal(u.matched, 1);
  assert.equal(u.idsInMultipleChunks, 2);
  assert.equal(u.classConflicts, 2);
});

test('mergeBuildings: 区外重心を除外しid重複を排除', () => {
  const sq = [[0, 0], [100, 0], [100, 100], [0, 100]];
  const mk = (id, x, z) => ({ id, fp: [[x, z], [x + 2, z], [x + 2, z + 2], [x, z + 2]] });
  const m = mergeBuildings([{ tx: 0, tz: 0, buildings: [mk('s1', 10, 10), mk('s2', 500, 500)] }, { tx: 0, tz: 0, buildings: [mk('s1', 10, 10)] }], [sq]);
  assert.deepEqual([m.kept, m.outsideWard, m.duplicates], [1, 1, 1]);
  assert.ok(pointInWard([50, 50], [sq]) && !pointInWard([150, 50], [sq]));
});

test('inWardCandidateIds: 区外と回帰bbox内を分けて数える', () => {
  const { rings } = wardRings(boundary, '27120');
  const poly = (lon, lat) => ({ type: 'Polygon', coordinates: [[[lon, lat], [lon + 0.0001, lat], [lon + 0.0001, lat + 0.0001], [lon, lat + 0.0001], [lon, lat]]] });
  const gj = { features: [{ id: 'in', geometry: poly(135.505, 34.605) }, { id: 'reg', geometry: poly(135.495, 34.606) }, { id: 'out', geometry: poly(135.45, 34.6) }] };
  assert.ok(pointInWard([toWorld(135.505, 34.605).x, toWorld(135.505, 34.605).z], rings));
  const r = inWardCandidateIds(gj, rings, REG);
  assert.deepEqual([...r.ids], ['in']);
  assert.deepEqual([...r.regIds], ['reg']);
  assert.equal(r.total, 3);
});

import { regressionBboxFor, defaultWorkRoot, SUMIYOSHI } from '../tools/supplement/run-ward-chunks.mjs';
test('Issue #77: 区パラメータ化 — 回帰bboxは住吉のみ、他区へ流用しない/作業ディレクトリは区別', () => {
  assert.deepEqual(regressionBboxFor('27120'), SUMIYOSHI.regressionBbox);
  assert.equal(regressionBboxFor('27121'), null);
  assert.deepEqual(regressionBboxFor('27121', '135.5,34.6,135.51,34.61'), [135.5, 34.6, 135.51, 34.61]);
  assert.throws(() => regressionBboxFor('27121', '1,2,3'));
  assert.notEqual(defaultWorkRoot('27120'), defaultWorkRoot('27121'));
});

import { mergeBuildings as _mb, nonNewIds as _nn } from '../tools/lib/ward-chunks.js';
test('mergeBuildings: 他チャンクで hold/matched の sourceId は暫定overlayから除外(保守側)', () => {
  const rings = [[[-1e6, -1e6], [1e6, -1e6], [1e6, 1e6], [-1e6, 1e6]]];
  const b = (id) => ({ id: 'supp:x:' + id, sourceId: id, fp: [[0, 0], [1, 0], [1, 1]] });
  const files = [{ tx: 0, tz: 0, buildings: [b('A'), b('B')] }, { tx: 0, tz: 0, buildings: [b('A')] }];
  const ex = _nn([{ A: 'new', B: 'new' }, { B: 'hold:x' }]);
  assert.deepEqual([...ex], ['B']);
  const m = _mb(files, rings, ex);
  assert.equal(m.kept, 1); assert.equal(m.heldByUnion, 1); assert.equal(m.duplicates, 1);
});

test('mergeBuildings: 一意集計に無い(未分類)sourceId は、変換後fp重心が区内でも暫定表示から除外する', () => {
  const sq = [[0, 0], [100, 0], [100, 100], [0, 100]];
  const mk = (id, sid, x, z) => ({ id, sourceId: sid, fp: [[x, z], [x + 2, z], [x + 2, z + 2], [x, z + 2]] });
  const m = mergeBuildings([{ tx: 0, tz: 0, buildings: [mk('a', 's1', 10, 10), mk('b', 's2', 20, 20)] }], [sq], null, new Set(['s1']));
  assert.deepEqual([m.kept, m.notClassified], [1, 1]);
  const n = mergeBuildings([{ tx: 0, tz: 0, buildings: [mk('a', 's1', 10, 10)] }], [sq]);
  assert.equal(n.kept, 1);
});

import { reconcileOverlay } from '../tools/lib/ward-chunks.js';
test('reconcileOverlay: overlayと一意新規の差を内訳(区外重心/未出力/逆方向)に分ける', () => {
  const sq = [[0, 0], [100, 0], [100, 100], [0, 100]];
  const mk = (id, sid, x, z) => ({ id, sourceId: sid, fp: [[x, z], [x + 2, z], [x + 2, z + 2], [x, z + 2]] });
  const per = [{ a: 'new', b: 'new', c: 'new', d: 'hold:x' }];
  const m = mergeBuildings([{ tx: 0, tz: 0, buildings: [mk('1', 'a', 10, 10), mk('2', 'b', 500, 500)] }], [sq], nonNewIds(per), new Set(['a', 'b', 'c', 'd']));
  const r = reconcileOverlay(per, m);
  assert.deepEqual([r.uniqueNew, r.inOverlay, r.outsideCentroidOnly, r.notEmittedByRecheck, r.overlayMinusUniqueSourceIds], [3, 1, 1, 1, -2]);
});
