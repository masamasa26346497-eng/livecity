import test from 'node:test';
import assert from 'node:assert/strict';
import { makeLineIndex } from '../tools/supplement/diagnose-local-alignment.mjs';
import { zoneOffsets, classifyFingerprint } from '../tools/supplement/alignment-fingerprint.mjs';

// 格子道路(間隔100m)。建物は道路上の点。shift(x,z) で建物位置をずらして「ずれ」を模擬。
const feats = []; for (let i = -40; i <= 40; i++) { feats.push({ p: [[i * 100, -4000], [i * 100, 4000]] }); feats.push({ p: [[-4000, i * 100], [4000, i * 100]] }); }
const idx = makeLineIndex(feats);
const pts = (shift) => { const o = []; for (let x = -3900; x < 3900; x += 100) for (const side of [-12, 12]) for (let z = -3900; z < 3900; z += 20) { const p = [x + side, z]; const s = shift(p); o.push([p[0] + s[0], p[1] + s[1]]); } return o; };

test('ずれ無し → none', () => { assert.equal(classifyFingerprint(zoneOffsets(pts(() => [0, 0]), idx)).classification, 'none'); });
test('一定の東ずれ(原点違い相当) → constant-offset', () => {
  const r = classifyFingerprint(zoneOffsets(pts(() => [8, 0]), idx));
  assert.match(r.classification, /^constant-offset/); assert.ok(r.maxOffsetM >= 6);
});
test('距離比例のずれ(縮尺違い相当) → scale-like', () => {
  const r = classifyFingerprint(zoneOffsets(pts(([x]) => [x * 0.004, 0]), idx));   // x=±3900 で ±15.6m
  assert.match(r.classification, /^scale-like/);
});
test('ゾーン不足は unmeasured(合格扱いしない)', () => { assert.equal(classifyFingerprint([]).classification, 'unmeasured'); });
