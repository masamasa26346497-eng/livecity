import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { aggregate } from '../tools/supplement/existing3d-aggregate.mjs';
test('aggregate は匿名(パス・ID無し)で 2024差を補完候補と区別する', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'e3d-'));
  fs.writeFileSync(path.join(d, 'source.json'), JSON.stringify({ wardCode: '27118', sourceMeshes: ['a'], counts: { read: 3, inWard: 2, outsideWard: 1, duplicate: 0 }, heightSources: { measuredHeight: 2 } }));
  fs.writeFileSync(path.join(d, 'build-report.json'), JSON.stringify({ selectedTiles: 1, totals: { buildings: 2, skipped: 0, fallbacks: 0, uniqueCanonicalIds: 2, glbBytes: 10 } }));
  const r = aggregate({ ward: 'joto', build: d, e2e: null, manifest: { datasets: [{ wardId: 'joto', buildings: 5 }] } });
  assert.equal(r.vs2024Manifest.delta, -3); assert.match(r.vs2024Manifest.note, /補完候補ではない/);
  assert.equal(r.mainE2E, 'not-measured'); assert.equal(r.roadAlignment, 'not-measured');
  assert.ok(!JSON.stringify(r).includes(d));
});

import { readFileSync } from 'node:fs';
test('mission79 ビルダは PLATEAU 高さ欠損マーカー(29997/29999/30000)を描画だけ3mに差し替え、attrs の原値は保つ(東淀川で region が 29997m に膨らみ本体カメラが飛んだ回帰)', () => {
  const s = readFileSync(new URL('../tools/mission79-build-ward-2025.cjs', import.meta.url), 'utf8');
  assert.match(s, /HEIGHT_SENTINELS = \[29997, 29999, 30000\]/);
  assert.match(s, /h: DISPLAY_FALLBACK_H, dz: DISPLAY_FALLBACK_H/);
  assert.match(s, /byId\[b\.id\] = \[b\.h,/); // attrs は t.buildings(原値)から書く
  assert.match(s, /heightSentinelDisplayFallback/);
});
