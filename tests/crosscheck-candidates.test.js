import test from 'node:test'; import assert from 'node:assert/strict';
import { crosscheckOne, aggregate, pickSamples } from '../tools/supplement/crosscheck-candidates.mjs';
const mk = (id, h) => ({ id: 'supp:overture-buildings:' + id, sourceId: id, h, fp: [[0, 0], [10, 0], [10, 10], [0, 10]] });
const k = 111320 * Math.cos(34.604208 * Math.PI / 180);
const raw = (id, h) => { const ring = [[0, 0], [10, 0], [10, 10], [0, 10]].map(([x, z]) => [135.52502 + x / k, 34.604208 - z / 111320]); return { id, properties: { height: h }, geometry: { type: 'Polygon', coordinates: [ring.concat([ring[0]])] } }; };
test('一致/未発見/高さ分類', () => {
  assert.equal(crosscheckOne(mk('a', null), raw('a')).heightClass, 'both-unknown');
  assert.equal(crosscheckOne(mk('a', null), raw('a', 9)).heightClass, 'raw-has-overlay-unknown');
  assert.equal(crosscheckOne(mk('a', 9), raw('a', 12)).heightClass, 'differ');
  assert.equal(crosscheckOne(mk('a', 9), raw('a', 9)).heightClass, 'equal');
  assert.equal(crosscheckOne(mk('a', 1), null).found, false);
  const r = crosscheckOne(mk('a', null), raw('a')); assert.equal(r.idMatch, true); assert.ok(r.areaRelErr < 0.01);
});
test('標本は決定的・等間隔、集計にID無し、独立高さは unavailable', () => {
  const items = Array.from({ length: 100 }, (_, i) => mk('id' + String(i).padStart(3, '0'), null));
  const s = pickSamples(items, 10); assert.equal(s.length, 10); assert.deepEqual(pickSamples([...items].reverse(), 10).map((x) => x.sourceId), s.map((x) => x.sourceId));
  const ag = aggregate(s.map((b) => crosscheckOne(b, raw(b.sourceId))), { wardCode: 'x' });
  assert.equal(ag.independentHeight, 'unavailable'); assert.ok(!JSON.stringify(ag).includes('id0'));
});
