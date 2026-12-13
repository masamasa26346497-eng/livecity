import test from 'node:test';
import assert from 'node:assert/strict';
import { classify, pip, area, covered } from '../tools/supplement/analyze-overlap-candidates.mjs';
const sq = (x, z, s) => [[x, z], [x + s, z], [x + s, z + s], [x, z + s], [x, z]];
test('完全に覆われた候補は2025既存の重複', () => { const c = sq(0, 0, 10); assert.ok(covered(c, [{ r: sq(-1, -1, 12) }]) > 0.95); assert.equal(classify({ cov24: 0, cov25: 0.9, n25: 1, near25: 0 }), 'duplicate-of-2025-existing'); });
test('複数既存と部分重なりは分棟合棟疑い', () => assert.equal(classify({ cov24: 0.1, cov25: 0.2, n25: 2, near25: 0 }), 'split-or-merge-suspect'));
test('2024のみ重なりは建替/2024由来疑い（採用しない）', () => assert.equal(classify({ cov24: 0.3, cov25: 0, n25: 0, near25: 5 }), 'overlaps-2024-only-possible-rebuild-or-2024-artifact'));
test('接触のみ・不明は保留', () => { assert.equal(classify({ cov24: 0, cov25: 0, n25: 0, near25: 0.3 }), 'adjacent-touching-hold'); assert.equal(classify({ cov24: 0, cov25: 0, n25: 0, near25: 9 }), 'hold-unclear'); });
test('pip/area 基本', () => { assert.ok(pip(sq(0, 0, 4), 2, 2)); assert.ok(!pip(sq(0, 0, 4), 9, 9)); assert.equal(area(sq(0, 0, 4)), 16); });
