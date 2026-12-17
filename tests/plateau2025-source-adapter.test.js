// PR#74 2025 source.json + footprint GeoJSON adapter の fail-closed 回帰。fixture は合成（実データではない）。NOT_TESTED（実行未承認）。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadPlateau2025Footprints, toExistingInput } from '../tools/lib/plateau2025-source-adapter.js';
import { makeProjection } from '../public/supplement-layer/projection.js';
import { buildSupplement } from '../tools/lib/supplement-pipeline.js';

const P = makeProjection();
const sq = (x, z, s) => [[x, z], [x + s, z], [x + s, z + s], [x, z + s], [x, z]].map(([a, b]) => [P.toLon(a), P.toLat(b)]);
const feat = (id, ring, extra) => ({ type: 'Feature', id, properties: extra || {}, geometry: { type: 'Polygon', coordinates: [ring] } });
function setup(features, counts) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'p25-'));
  fs.writeFileSync(path.join(d, 'source.json'), JSON.stringify({ ward: 'fixture', wardCode: '0', counts }));
  fs.writeFileSync(path.join(d, 'fp.json'), JSON.stringify({ type: 'FeatureCollection', features }));
  return { sourceJsonPath: path.join(d, 'source.json'), footprintsPath: path.join(d, 'fp.json') };
}

test('footprints 無し（件数のみの source.json）は fail closed', () => {
  const s = setup([], { inWard: 1 });
  assert.throws(() => loadPlateau2025Footprints({ sourceJsonPath: s.sourceJsonPath }), (e) => e.code === 'footprints-required');
});

test('件数不一致・重複ID・不正形状は受理しない', () => {
  const s = setup([feat('bldg_a', sq(0, 0, 10)), feat('bldg_a', sq(50, 0, 10)), feat('bldg_b', [[0, 0]])], { inWard: 3 });
  assert.throws(() => loadPlateau2025Footprints(s), (e) => e.code === 'footprints-mismatch' && e.detail.duplicate === 1 && e.detail.invalid === 1);
});

test('整合入力は world 座標へ変換され、既存と重なる候補は新規にならず、離れた候補は新規候補になる', () => {
  // buildSupplement は 候補タイル＋8近傍 がすべて covered のときだけ判定する（fail closed）。
  // coveredTiles は「footprint を 1 棟以上含むタイル」なので、tile(0,0) の周辺 8 タイルにも既存棟を置いて走査済みを表す。
  // 周辺棟は候補（x,z=1..70 付近）から十分遠く、重なり・位置ずれ疑いにならない。coverage 規則自体は緩めていない。
  const ring8 = [];
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) if (dx || dz) ring8.push(feat(`bldg_n${dx}_${dz}`, sq(dx * 200 + 95, dz * 200 + 95, 10)));
  const s = setup([feat('bldg_a', sq(0, 0, 10)), feat('bldg_b', sq(30, 0, 10)), ...ring8], { inWard: 10 });
  const L = loadPlateau2025Footprints(s);
  const [x0, z0] = L.existing[0].polys[0][0][0];
  assert.ok(Math.abs(x0) < 1e-4 && Math.abs(z0) < 1e-4);
  const r = buildSupplement({ existing: toExistingInput(L, 200), ctx: {}, candidates: [
    { id: 'dup', polys: [[[[1, 1], [9, 1], [9, 9], [1, 9]]]] },
    { id: 'far', polys: [[[[60, 60], [70, 60], [70, 70], [60, 70]]]] },
    { id: 'unscanned', polys: [[[[5000, 5000], [5010, 5000], [5010, 5010], [5000, 5010]]]] },
  ] });
  const by = Object.fromEntries(r.records.map((x) => [x._cand.id, x]));
  assert.notEqual(by.dup.status, 'candidate', '既存と重なる候補は新規にしない');
  assert.ok(by.far.status === 'candidate' || by.far.status === 'candidate-hold-license', `far: ${by.far.status}`);
  // 権利未確認(ctx={})なので採用確定にはならない。未走査域は新規にせず保留のまま。
  assert.equal(by.far.status, 'candidate-hold-license');
  assert.equal(by.unscanned.status, 'hold');
  assert.equal(by.unscanned.decisionReason, 'no-existing-coverage');
});
