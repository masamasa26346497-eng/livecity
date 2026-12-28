import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { parseZipIndex, classifyMesh, overtureCentroidsInWard, wardAreaInMesh } from '../tools/supplement/classify-lock-gap.mjs';
test('parseZipIndex は bldg の gml のメッシュだけ拾う', () => {
  const s = 'udx/bldg/\t0\t0\nudx/bldg/51357309_bldg_6697_op.gml\t1\t2\nudx/tran/51357309_tran_6697_op.gml\t1\t2\ncodelists/a.xml\t1\t1';
  assert.deepEqual([...parseZipIndex(s)], ['51357309']);
});
test('classifyMesh: 証拠別に分け、Overture有でも新規とは断定しない', () => {
  assert.equal(classifyMesh({ inZip: true, wardAreaM2: 1e6, overtureInWard: 5 }), 'zip-has-mesh');
  assert.equal(classifyMesh({ inZip: false, wardAreaM2: 100, overtureInWard: null }), 'no-ward-area');
  assert.equal(classifyMesh({ inZip: false, wardAreaM2: 1e5, overtureInWard: 0 }), 'no-overture-evidence');
  assert.equal(classifyMesh({ inZip: false, wardAreaM2: 1e5, overtureInWard: 2 }), 'plateau-absent-overture-present');
  assert.equal(classifyMesh({ inZip: false, wardAreaM2: 1e5, overtureInWard: null }), 'unjudgeable');
});
test('overtureCentroidsInWard は区リング内の重心だけ数える', () => {
  const rings = [[[-1e5, -1e5], [1e5, -1e5], [1e5, 1e5], [-1e5, 1e5]]];
  const f = (lon, lat) => ({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[lon, lat], [lon + 1e-5, lat], [lon + 1e-5, lat + 1e-5], [lon, lat]]] } });
  const t = JSON.stringify({ type: 'FeatureCollection', features: [f(135.52, 34.6), f(135.52, 34.6)] });
  const r = overtureCentroidsInWard(t, rings, '51357247');
  assert.equal(r.total, 2);
});
test('実データ分類結果: 14メッシュ・原本ZIPとlockは一致・座標/ID非出力', () => {
  const p = 'docs/supplement/lock-gap/classification-1228.json'; if (!fs.existsSync(p)) return;
  const d = JSON.parse(fs.readFileSync(p, 'utf8'));
  assert.equal(d.lockEqualsZip, true);
  assert.equal(d.wards.reduce((n, w) => n + w.meshes.length, 0), 14);
  assert.ok(!/coordinates|featureId|sourceId|[A-Za-z]:\\|\/home\//.test(JSON.stringify(d)));
});
