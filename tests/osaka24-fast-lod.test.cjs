'use strict';
// 第40段階: osaka24-fast.js の遠景LOD(屋根のみ)が、壁を省略するだけで建物数・座標・クリック経路を変えないことの静的確認。
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), path = require('node:path');
const pub = path.resolve(__dirname, '../public');
const src = fs.readFileSync(path.join(pub, 'osaka24-fast.js'), 'utf8'), single = fs.readFileSync(path.join(pub, 'livecity-osaka24-single.html'), 'utf8');
test('遠景LOD: 屋根4頂点/6index、壁のみ省略、同一の座標計算を共有', () => {
  assert.match(src, /roof \? 4 : 20/); assert.match(src, /roof \? 6 : 30/); assert.match(src, /if \(!roof\) for \(let k = 0; k < 4; k\+\+\)/);
  assert.equal((src.match(/function buildTile/g) || []).length, 1, '別実装を作らない(同じ buildTile を roof で切替)');
});
test('ヒステリシス: FAR_IN > FAR_OUT > 詳細切替(DET_OUT)で、詳細モードでは屋根LODは出ない', () => {
  const m = src.match(/o\.farIn \|\| (\d+), FAR_OUT = o\.farOut \|\| (\d+)/), d = src.match(/DET_OUT = o\.detailOut \|\| (\d+)/);
  assert.ok(m && d); assert.ok(+m[1] > +m[2] && +m[2] > +d[1]);
  assert.match(src, /w\.show = !detail && !far/); assert.match(src, /r\.show = !detail && \(far \|\| !w\)/);
});
test('?fastlod=0 で無効化でき、pickBuilding は bin から直接計算(LOD非依存)、単一HTMLに反映済み', () => {
  assert.match(src, /fastlod=0/); assert.match(src, /function pickBuilding/);
  assert.ok(single.includes('roof ? 4 : 20'), '単一HTMLは build-main-osaka24-single で再生成済み');
});

// ---- 第41段階: 構築負荷/メモリ削減の実験オプション(既定は第40段階と同一)と画像差分ツール ----
test('第41段階: ?fastopt= 未指定の既定は f32,lazy(実測で効果が証明)、single は不採用、?fastopt=(空)で第40段階相当、単一HTMLに反映済み', () => {
  assert.match(src, /fastopt=/); assert.match(src, /OPT\.has\('f32'\)/); assert.match(src, /OPT\.has\('lazy'\)/);
  assert.match(src, /QOPT \? QOPT\[1\] : 'f32,lazy'/, '未指定の既定'); assert.ok(!/'f32,single/.test(src));
  assert.ok(single.includes('fastopt='), '単一HTMLは再生成済み');
  assert.equal((src.match(/function buildTile/g) || []).length, 1, 'buildTile は1つのまま(別実装を作らない)');
});
test('lazy: 壁は遠景(far)・詳細(detail)中は作らず、操作中は1タイルに抑制、遠景が続けば解放。クリックは bin から直接(LOD非依存)', () => {
  assert.match(src, /if \(destroyed \|\| far \|\| detail\)/); assert.match(src, /moving \? 150 : 16/); assert.match(src, /made && \(moving \|\| performance\.now\(\) - t0 > 8\)/);
  assert.match(src, /releaseWalls\(\)/); assert.match(src, /r\.show = !detail && \(far \|\| !w\)/, '壁が未生成のタイルは屋根で代替(欠落させない)');
});
test('osaka24-img-diff: 同一PNGは差0、異なるPNGは差を検出(合成画素のみ)', async () => {
  const zlib = require('node:zlib');
  const crc = (b) => { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } let r = 0xffffffff; for (const x of b) r = t[(r ^ x) & 255] ^ (r >>> 8); return (r ^ 0xffffffff) >>> 0; };
  const chunk = (ty, d) => { const b = Buffer.concat([Buffer.from(ty), d]); const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const c = Buffer.alloc(4); c.writeUInt32BE(crc(b)); return Buffer.concat([l, b, c]); };
  const png = (w, h, fill) => { const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 6; const raw = Buffer.alloc(h * (1 + w * 4)); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * (1 + w * 4) + 1 + x * 4; const v = fill(x, y); raw[o] = v; raw[o + 1] = v; raw[o + 2] = v; raw[o + 3] = 255; } return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]); };
  const { diffPng } = await import('../tools/shared-city/osaka24-img-diff.mjs');
  const a = png(16, 16, (x, y) => (x * 16 + y) & 255), b = png(16, 16, (x, y) => (x * 16 + y) & 255), c = png(16, 16, (x, y) => (x < 8 ? 0 : 200));
  assert.equal(diffPng(a, b).meanAbsDiff, 0); assert.equal(diffPng(a, b).overThresholdPct, 0);
  assert.ok(diffPng(a, c).overThresholdPct > 30); assert.ok(diffPng(a, png(8, 8, () => 0)).error);
});
