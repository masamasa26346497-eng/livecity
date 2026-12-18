import test from 'node:test'; import assert from 'node:assert';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { diagnosePcWards, EXCLUDED_WARDS } from '../tools/supplement/diagnose-pc-wards.mjs';

const registry = { wards: [{ id: 'fukushima', code: '27103' }, { id: 'nishi', code: '27106' }, { id: 'sumiyoshi', code: '27120' }] };
test('diagnose-pc-wards: 住吉除外・未発見/45I無しを合格にしない・読取専用・絶対パス非出力', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pcw-'));
  const tiles = path.join(root, 'tiles'), layers = path.join(root, 'layers');
  const f = path.join(tiles, 'pc23', 'fukushima-a1'); fs.mkdirSync(f, { recursive: true });
  fs.writeFileSync(path.join(f, 'source.json'), '{}');
  fs.mkdirSync(path.join(tiles, 'sumiyoshi-a1'), { recursive: true });
  const before = fs.readdirSync(f).sort().join();
  let calls = [];
  const diag = ({ ward }) => { calls.push(ward); return { status: 'ok', verdict: { frameConsistent: true, roadOffsetNone: true, regionInflated: false, riverMeasured: false } }; };
  // layers 無し: fukushima は layers-missing(測定扱いにしない)、nishi は tiles-not-found、sumiyoshi は要求しても除外
  const r = diagnosePcWards({ registry, roots: { tiles, layers }, wards: ['fukushima', 'nishi', 'sumiyoshi'], diag });
  assert.deepEqual(EXCLUDED_WARDS, ['sumiyoshi']);
  assert.equal(r.totals.requested, 2);
  assert.equal(r.wards.find((w) => w.ward === 'fukushima').status, 'layers-missing');
  assert.equal(r.wards.find((w) => w.ward === 'nishi').status, 'tiles-not-found');
  assert.ok(!r.wards.some((w) => w.ward === 'sumiyoshi'));
  assert.equal(r.totals.measured, 0); assert.equal(calls.length, 0);
  // layers あり: 診断が呼ばれ measured になる
  const ld = path.join(layers, 'osaka-fukushima', 'layers'); fs.mkdirSync(ld, { recursive: true }); fs.writeFileSync(path.join(ld, 'layers-report.json'), '{}');
  const r2 = diagnosePcWards({ registry, roots: { tiles, layers }, wards: ['fukushima'], diag });
  assert.equal(r2.wards[0].status, 'measured'); assert.deepEqual(calls, ['fukushima']); assert.equal(r2.noCorrectionApplied, true);
  assert.ok(!JSON.stringify([r, r2]).includes(root));
  assert.equal(fs.readdirSync(f).sort().join(), before);
});
test('diagnose-pc-wards.cmd: ASCII・CRLF・引用符・errorlevel', () => {
  const b = fs.readFileSync(new URL('../tools/supplement/diagnose-pc-wards.cmd', import.meta.url));
  assert.ok(b.every((x) => x < 0x80)); const t = b.toString('ascii');
  assert.ok(!/[^\r]\n/.test(t)); assert.match(t, /node "%~dp0diagnose-pc-wards\.mjs" --out "%OUT%"/); assert.match(t, /if errorlevel 1/);
});
