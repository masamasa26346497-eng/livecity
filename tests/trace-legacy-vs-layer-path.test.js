import test from 'node:test';
import assert from 'node:assert/strict';
import { buildingPathEcef, layerPathEcef, toLocalEnu, parallaxLateralM, hypothesisShiftM, HYPOTHESES, traceWard, samplePoints } from '../tools/supplement/trace-legacy-vs-layer-path.mjs';

test('37B building path and viewer layer path agree to <1 mm at far wards and all heights', () => {
  for (const [x, z] of [[-3000, -2500], [-4500, -3800], [5000, 7000], [0, 0]]) for (const h of [0, 1.4, 30, 100]) {
    const a = buildingPathEcef(x, z, h), b = layerPathEcef(x, z, h);
    assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 1e-3);
  }
});
test('a deliberate 5 m east shift is detected by toLocalEnu (detector sanity)', () => {
  const a = layerPathEcef(100, 100, 0), b = layerPathEcef(105, 100, 0);
  const e = toLocalEnu([b[0] - a[0], b[1] - a[1], b[2] - a[2]], 135.525, 34.604);
  assert.ok(Math.abs(e[0] - 5) < 0.05 && Math.abs(e[1]) < 0.05);
});
test('parallax: nadir has none, oblique grows with height', () => {
  assert.ok(Math.abs(parallaxLateralM(100, 90)) < 1e-9);
  assert.ok(parallaxLateralM(100, 45) > parallaxLateralM(30, 45));
});
test('hypothesis fingerprint: origin error is constant, scale error grows with distance', () => {
  const o = HYPOTHESES['origin-lon-rounded-135.525'], s = HYPOTHESES['mpd-spherical-111194.93'];
  const n = Math.hypot(...hypothesisShiftM(-3000, -2000, o)), f = Math.hypot(...hypothesisShiftM(-6000, -4000, o));
  assert.ok(Math.abs(n - f) < 0.05);
  assert.ok(Math.hypot(...hypothesisShiftM(-6000, -4000, s)) > 1.8 * Math.hypot(...hypothesisShiftM(-3000, -2000, s)));
});
test('traceWard on a square ring is anonymous and ~0 for the building/layer paths', () => {
  const ring = [[-3000, -3000], [-1000, -3000], [-1000, -1000], [-3000, -1000], [-3000, -3000]];
  assert.ok(samplePoints([ring], 4).length > 0);
  const t = traceWard([ring], 4);
  assert.ok(t.buildingPathVsLayerPath.horizontalM.max < 0.01);
  assert.ok(!/"[xz]"|coordinates|rings/.test(JSON.stringify(t)));
});
