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

test('inventory-local.cmd: ASCII only・CRLF・引用符・errorlevel伝播 (Windows日本語環境の回帰)', () => {
  const b = fs.readFileSync(new URL('../tools/supplement/inventory-local.cmd', import.meta.url));
  assert.ok(b.every((x) => x < 0x80), '.cmd に非ASCIIバイトがある(文字化けでrem/ifが誤実行される)');
  const t = b.toString('ascii');
  assert.ok(!/[^\r]\n/.test(t), 'CRLF 以外の改行がある');
  assert.match(t, /node "%~dp0inventory-local\.mjs"/);
  assert.match(t, /--root "%~1"/);
  assert.match(t, /--out "%OUT%"/);
  assert.match(t, /mkdir "%%~dpI"/);
  assert.match(t, /if errorlevel 1/);
  assert.match(t, /exit \/b %errorlevel%/);
});

test('inventory-local.mjs: --out の親ディレクトリが無くても作成して書く / root無しは非0終了', async () => {
  const { spawnSync } = await import('node:child_process');
  const tool = new URL('../tools/supplement/inventory-local.mjs', import.meta.url).pathname;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inv-'));
  const out = path.join(os.tmpdir(), 'inv-out-' + Date.now(), 'a', 'summary.json');
  const r = spawnSync(process.execPath, [tool, '--root', root, '--out', out]);
  assert.equal(r.status, 0);
  assert.ok(fs.existsSync(out));
  const bad = spawnSync(process.execPath, [tool, '--root', path.join(root, 'nope'), '--out', out]);
  assert.notEqual(bad.status, 0);
});

test('inventory-local: 空の sumiyoshi-a1 を狭く探索(名前のみ・非破壊・絶対パス非出力・別ネスト検出)', async () => {
  const { inventory } = await import('../tools/supplement/inventory-local.mjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'invp-'));
  fs.mkdirSync(path.join(root, 'sumiyoshi-a1', 'sumiyoshi', 'tiles'), { recursive: true });
  fs.writeFileSync(path.join(root, 'sumiyoshi-a1', 'sumiyoshi', 'tileset.json'), '{}');
  fs.mkdirSync(path.join(root, 'pc23', 'sumiyoshi-old-a1'), { recursive: true });
  const snap = () => JSON.stringify(fs.readdirSync(root, { recursive: true }).sort());
  const before = snap();
  const r = inventory(root); const s = JSON.stringify(r);
  assert.deepEqual(r.emptyWardDirs.sort(), ['pc23/sumiyoshi-old-a1', 'sumiyoshi-a1']);
  assert.ok(r.emptyWardProbe['sumiyoshi-a1'].nestedWardLike.some((x) => x.rel === 'sumiyoshi' && x.has.includes('tileset.json')));
  assert.equal(r.emptyWardProbe['pc23/sumiyoshi-old-a1'].emptyStub, true);
  assert.ok(r.sumiyoshiLocationProbe.hits.length >= 2);
  assert.ok(!s.includes(root));
  assert.equal(snap(), before);
});
