import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { convexHull, fitScreen, judgeScreen, outsideDist, fitCloud, judgeFit, footprintFromGml, parsePosListLatLon } from '../tools/supplement/verify-render-vs-lonlat.mjs';

const sq = [[0, 0], [10, 0], [10, 10], [0, 10]];
const grid = (x0, y0, w, n = 15) => { const o = []; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) o.push([x0 + (i + 0.5) * w / n, y0 + (j + 0.5) * w / n, 5]); return o; };

test('outsideDist: 内側0、外側は最短距離', () => {
  assert.equal(outsideDist(5, 5, sq), 0);
  assert.ok(Math.abs(outsideDist(13, 5, sq) - 3) < 1e-9);
  assert.ok(Math.abs(outsideDist(13, 14, sq) - 5) < 1e-9);
});

test('fitCloud: 整合した点群は(0,0)で aligned', () => {
  const f = fitCloud(grid(0, 0, 10), sq);
  assert.equal(f.shiftM, 0);
  assert.equal(judgeFit(f), 'aligned');
});

test('fitCloud: 4m 東へずれた描画は dE≈-4 として検出される(描画点を正解へ戻す向き)', () => {
  const f = fitCloud(grid(4, 0, 10), sq);
  assert.ok(Math.abs(f.bestShift.dE - 4) < 0.6, JSON.stringify(f.bestShift));
  assert.equal(judgeFit(f), 'shift-detected');
});

test('judgeFit: 点が少ない/無いときは aligned にしない', () => {
  assert.equal(judgeFit({ n: 0 }), 'no-points');
  assert.equal(judgeFit(fitCloud(grid(0, 0, 10, 4), sq)), 'few-points');
});

test('footprintFromGml: lod0FootPrint の最大外周を lat lon 順で返し、他建物を混ぜない', () => {
  const xml = '<bldg:Building gml:id="A"><bldg:lod0FootPrint><gml:posList>34.0 135.0 0 34.0 135.001 0 34.001 135.001 0 34.001 135.0 0 34.0 135.0 0</gml:posList></bldg:lod0FootPrint></bldg:Building>'
    + '<bldg:Building gml:id="B"><bldg:lod0FootPrint><gml:posList>35.0 136.0 0 35.0 136.001 0 35.001 136.001 0 35.0 136.0 0</gml:posList></bldg:lod0FootPrint></bldg:Building>';
  const r = footprintFromGml(xml, 'A');
  assert.equal(r.length, 5); assert.equal(r[0].lat, 34.0); assert.equal(r[1].lon, 135.001);
  assert.equal(footprintFromGml(xml, 'Z'), null);
  assert.deepEqual(parsePosListLatLon('1 2 3 4 5 6'), [{ lat: 1, lon: 2, h: 3 }, { lat: 4, lon: 5, h: 6 }]);
});

test('ハーネス配線: PROJ を使わず fromDegrees で正解を作り、区 tileset 外の標本を除外し、補正を適用しない', () => {
  const s = fs.readFileSync(new URL('../tools/supplement/verify-render-vs-lonlat.mjs', import.meta.url), 'utf8');
  assert.ok(/Cartesian3\.fromDegrees\(\$\{lon\}|Cartesian3\.fromDegrees\(p\[0\],p\[1\],0\)/.test(s));
  assert.ok(s.includes('inTs'));
  assert.ok(s.includes('noCorrectionApplied: true'));
  assert.ok(s.includes('publishable: false'));
  assert.ok(s.includes("住吉は対象外"));
});

import { splitBands } from '../tools/supplement/verify-render-vs-lonlat.mjs';
test('splitBands: 足元帯・屋根帯・壁中間を分離する', async () => {
  const pts = [[0, 0, 0.2], [1, 0, 0.8], [0, 1, 5], [1, 1, 9.5], [2, 2, 10]];
  const a = splitBands(pts, 0, 10);
  assert.equal(a.foot.length, 2); assert.equal(a.roof.length, 2);
  const b = splitBands(pts, 0, null); // 高さ不明: 最大uから帯
  assert.equal(b.roof.length, 2); assert.equal(b.foot.length, 2);
});

const px = (x0, y0, w, n = 12) => { const o = []; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) o.push([x0 + (i + 0.5) * w / n, y0 + (j + 0.5) * w / n]); return o; };
test('画面空間: 整合した対象ID画素はハル内で aligned', () => {
  const hull = convexHull([[0, 0], [100, 0], [100, 100], [0, 100]]);
  const f = fitScreen(px(0, 0, 100), hull, 10);
  assert.equal(f.shiftM, 0);
  assert.equal(judgeScreen({ matched: 144, fit: f }), 'aligned');
});
test('画面空間: 40px(=4m@10px/m)ずれた画素は shift-detected', () => {
  const hull = convexHull([[0, 0], [100, 0], [100, 100], [0, 100]]);
  const f = fitScreen(px(40, 0, 100), hull, 10);
  assert.ok(Math.abs(f.bestShiftM.x - 4) < 0.6, JSON.stringify(f));
  assert.equal(judgeScreen({ matched: 144, fit: f }), 'shift-detected');
});
test('画面空間: 一致画素が少ないとき 遮蔽/欠測/不足 を区別し aligned にしない', () => {
  assert.equal(judgeScreen({ matched: 2, hullPixels: 100, occludedBy: 80, absent: 10 }), 'occluded');
  assert.equal(judgeScreen({ matched: 0, hullPixels: 100, occludedBy: 5, absent: 90 }), 'absent-or-missing');
  assert.equal(judgeScreen({ matched: 3, hullPixels: 100, occludedBy: 20, absent: 20 }), 'few-matched');
  assert.equal(judgeScreen({ cause: 'offscreen' }), 'offscreen');
});
