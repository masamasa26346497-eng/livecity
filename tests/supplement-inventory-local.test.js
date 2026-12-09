import test from 'node:test'; import assert from 'node:assert';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
test('inventory-local: 読み取り専用・基準年判定・絶対パス非出力', async () => {
  const { inventory } = await import('../tools/supplement/inventory-local.mjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inv-'));
  const w = path.join(root, 'pc23', 'higashisumiyoshi-a1'); fs.mkdirSync(path.join(w, 'tiles'), { recursive: true });
  fs.writeFileSync(path.join(w, 'source.json'), JSON.stringify({ wardId: 'higashisumiyoshi', wardCode: '27121', buildings: 38489, source: 'PLATEAU 大阪市2024 LOD1' }));
  fs.writeFileSync(path.join(w, 'build-report.json'), JSON.stringify({ totals: { buildings: 38489, skipped: 0 } }));
  fs.writeFileSync(path.join(w, 'tiles', 'x.glb'), 'x');
  const before = fs.readdirSync(w).sort().join();
  const r = inventory(root); const s = JSON.stringify(r);
  const ward = r.wards['pc23/higashisumiyoshi-a1'];
  assert.equal(ward.baseline.status, 'plateau-2024-only(2025未確認)');
  assert.equal(ward['build-report'].buildings, 38489);
  assert.equal(ward.files['verify-report.json'], 'missing');
  assert.equal(r.supplementCandidates, 'not-measured');
  assert.ok(!s.includes(root));
  assert.equal(fs.readdirSync(w).sort().join(), before);
});
