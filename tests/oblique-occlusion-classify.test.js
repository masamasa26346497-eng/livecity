import test from 'node:test'; import assert from 'node:assert'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const src = (f) => fs.readFileSync(path.join(__dirname, '..', 'tools', 'supplement', f), 'utf8');
test('classify-oblique-occlusion: occluders は南側(+z)で視線より高い建物のみ数える', async () => {
  const { occluders, pickSample } = await import('../tools/supplement/classify-oblique-occlusion.mjs');
  const s = { id: 's', h: 10, x: 0, z: 0 };
  const all = [s, { id: 'a', h: 50, x: 3, z: 30 }, { id: 'b', h: 20, x: 3, z: 30 }, { id: 'c', h: 90, x: 3, z: -30 }, { id: 'd', h: 90, x: 40, z: 30 }];
  const o = occluders(s, all, { pitchDeg: 45, lateral: 12, maxD: 120 });
  assert.strictEqual(o.length, 1); // a のみ(bは視線40mに届かず、cは北側、dは横方向外)
  assert.strictEqual(pickSample([{ id: 1, x: 2, z: 0 }, { id: 2, x: 1, z: 0 }], 1).length, 1);
});
test('measure-road-building-projection: 別建物pick時に高さ整合(heightConsistencyM)を匿名の相対量で記録', () => {
  const t = src('measure-road-building-projection.mjs');
  assert.match(t, /heightConsistencyM/); assert.match(t, /pickedOther/);
  assert.doesNotMatch(t, /pickedOther\s*=\s*\{[^}]*id:/); // ID は出力しない
});
