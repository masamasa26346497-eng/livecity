import test from 'node:test'; import assert from 'node:assert/strict';
import { aggregate, summarizeView } from '../tools/supplement/aggregate-switch-compare.mjs';
const ps = (ids, w) => ids.map((id) => ({ waitMode: w, firstId: id, firstTl: { n: 1, loaded: id === 'self' ? 1 : 0 }, settleTimeout: false }));
test('前後の初回pick内訳を匿名件数で合算し、生IDを含まない', () => {
  const r = { jsErrors: 0, views: { nadir: { picked: 2, idMatch: 1, perSample: ps(['self', 'other'], 'none') } }, afterSwitch: { buildingReadyMs: 5, wardVecReadyMs: 1, views: { nadir: { picked: 2, idMatch: 2, perSample: ps(['self', 'self'], 'none') } } } };
  const g = aggregate([r, r]).none;
  assert.equal(g.runs, 2); assert.equal(g.before.firstOther, 2); assert.equal(g.after.firstSelf, 4); assert.equal(g.after.finalIdMatch, 4);
  assert.equal(summarizeView(undefined).tried, 0); assert.ok(!/pickedId|canonical/.test(JSON.stringify(g)));
});
