import test from 'node:test'; import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
test('待機方式の集計は匿名で初回pickの内訳を数える', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'wm-')), f = path.join(d, 'a.json');
  fs.writeFileSync(f, JSON.stringify({ views: { nadir: { perSample: [
    { firstId: 'self', firstTl: { n: 1, loaded: 1, pend: 0, proc: 0 }, firstFrames: 5, firstCam: { dx: 0, dy: 0 }, finalIdMatch: true },
    { firstId: 'other', firstTl: { n: 1, loaded: 1, pend: 0, proc: 0 }, firstFrames: 1, firstCam: { dx: 0, dy: 0 }, finalIdMatch: false },
    { firstId: 'none', firstTl: { n: 1, loaded: 0, pend: 0, proc: 3 }, firstFrames: 1, firstCam: { dx: 40, dy: 0 }, finalIdMatch: false }] } } }));
  const o = path.join(d, 'o.json'); execFileSync('node', ['tools/supplement/aggregate-wait-modes.mjs', '--out', o, `none::1=${f}`]);
  const r = JSON.parse(fs.readFileSync(o, 'utf8')).runs[0];
  assert.equal(r.firstPickSelf, 1); assert.equal(r.firstPickOther, 1); assert.equal(r.firstPickNone, 1);
  assert.equal(r.firstTilesLoadedFalse, 1); assert.equal(r.firstPendingGt0, 1); assert.equal(r.firstFramesLt3, 2); assert.equal(r.firstCamOffCenter, 1);
});
