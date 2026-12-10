import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { survivingIds, exportOverlay, checkOverlayDir } from '../tools/lib/local-overlay.js';
import { injectOverlay, hostAllowed, createOverlayServer } from '../tools/supplement/local-overlay-server.mjs';
import { isLoopbackHost, connectSupplement } from '../public/supplement-layer/supplement-cesium-adapter.js';

// 以下はすべて合成入力（架空の建物）。実データではない。
function fixtureRun() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ovl-'));
  const ring = (x) => [[[x, 0], [x + 10, 0], [x + 10, 10], [x, 10], [x, 0]]];
  const mk = (sid, x, status) => ({ id: 'c_' + sid, sourceId: sid, status, geometry: { type: 'Polygon', rings: ring(x) } });
  fs.writeFileSync(path.join(d, 'tile_0_0.json'), JSON.stringify({ tx: 0, tz: 0, buildings: [mk('keep', 0, 'candidate-hold-license'), mk('gone', 20, 'candidate-hold-license'), { id: 'x', sourceId: 'bad', status: 'candidate', geometry: null, diagnostic: true }] }));
  fs.writeFileSync(path.join(d, 'tile_1_0.json'), JSON.stringify({ tx: 1, tz: 0, buildings: [mk('gone2', 200, 'candidate-hold-license')] }));
  fs.writeFileSync(path.join(d, 'hold.json'), '{"secret":1}');
  fs.writeFileSync(path.join(d, 'manifest.json'), JSON.stringify({ publishable: false, counts: {}, tiles: [{ tx: 0, tz: 0, file: 'tile_0_0.json', count: 3 }, { tx: 1, tz: 0, file: 'tile_1_0.json', count: 1 }, { tx: 9, tz: 9, file: '../evil.json', count: 1 }] }));
  fs.writeFileSync(path.join(d, 'recheck.json'), JSON.stringify({ status: 'done', items: [{ sourceId: 'keep', status: 'candidate-hold-license' }, { sourceId: 'gone', status: 'matched-existing' }, { sourceId: 'gone2', status: 'hold' }] }));
  return d;
}

test('survivingIds: recheck が done 以外なら中断（初回判定の候補は出さない）', () => {
  for (const s of ['not-run', 'error', 'skipped', undefined]) assert.throws(() => survivingIds({ status: s, items: [] }), (e) => e.code === 'recheck-not-done');
  assert.throws(() => survivingIds(null), (e) => e.code === 'recheck-not-done');
  assert.deepEqual([...survivingIds({ status: 'done', items: [{ sourceId: 'a', status: 'candidate' }, { sourceId: 'b', status: 'hold' }] })], ['a']);
});

test('exportOverlay: 再照合後に残った候補のみ・不正file名/診断レコード除外・publishable=false 維持', () => {
  const d = fixtureRun(), out = path.join(os.tmpdir(), 'ovl-out-' + Date.now());
  const r = exportOverlay({ runDir: d, outDir: out, cwd: os.tmpdir() });
  assert.equal(r.buildings, 1); assert.equal(r.tiles, 1); assert.equal(r.droppedByRecheck, 3);
  const m = JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8'));
  assert.equal(m.publishable, false); assert.equal(m.localPrivateOverlay, true); assert.equal(m.basis, 'after-citygml-recheck');
  assert.deepEqual(fs.readdirSync(out).sort(), ['manifest.json', 'tile_0_0.json']); // hold.json 等は書かない
  assert.throws(() => exportOverlay({ runDir: d, outDir: out, cwd: os.tmpdir() }), (e) => e.code === 'overlay-out-not-empty');
});

test('exportOverlay: recheck.json が無い/未完了なら作らない・追跡dir配下は拒否', () => {
  const d = fixtureRun(); fs.rmSync(path.join(d, 'recheck.json'));
  assert.throws(() => exportOverlay({ runDir: d, outDir: path.join(os.tmpdir(), 'ovl-o2-' + Date.now()), cwd: os.tmpdir() }), (e) => e.code === 'overlay-input-missing');
  assert.throws(() => checkOverlayDir('public/x', '/r'), (e) => e.code === 'overlay-dir-tracked');
  assert.doesNotThrow(() => checkOverlayDir('temp/x', '/r'));
});

test('injectOverlay: localCesium 指定時だけ固定版1.121.1のCDN URLを同一オリジンへ。他版/他ホストは触らない', () => {
  const h = '<html><head><link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/cesium@1.121.1/Build/Cesium/Widgets/widgets.css"></head><body><script src="https://cdn.jsdelivr.net/npm/cesium@1.121.1/Build/Cesium/Cesium.js"></script><script src="https://cdn.jsdelivr.net/npm/cesium@1.99.0/Build/Cesium/other.js"></script><script>const v=new Cesium.Viewer(\'c\',{});</script></body></html>';
  const off = injectOverlay(h); assert.ok(off.includes('cdn.jsdelivr.net/npm/cesium@1.121.1/'));
  const on = injectOverlay(h, { localCesium: true });
  assert.ok(on.includes('/__lc_cesium/Cesium.js') && on.includes('/__lc_cesium/Widgets/widgets.css'));
  assert.ok(on.includes('cesium@1.99.0'), '別版は書き換えない');
  assert.ok(on.indexOf('capture.js') > on.indexOf('/__lc_cesium/Cesium.js'));
});

test('injectOverlay: Cesium.js直後にcapture、</body>前にclient。注入点が無ければ null', () => {
  const h = '<html><body><script src="https://cdn.jsdelivr.net/npm/cesium@1.121.1/Build/Cesium/Cesium.js"></script><script>(function(){const viewer = new Cesium.Viewer(\'c\',{a:1});})()</script></body></html>';
  const o = injectOverlay(h);
  assert.ok(o.indexOf('capture.js') > o.indexOf('Cesium.js') && o.indexOf('capture.js') < o.indexOf('(function'));
  assert.ok(o.indexOf('client.js') > o.indexOf('(function') && o.indexOf('client.js') < o.indexOf('</body>'));
  assert.equal(injectOverlay('<html><body></body></html>'), null);
  assert.equal(injectOverlay('<script src="x/Cesium.js"></script></body>'), null, 'new Cesium.Viewer が無ければ fail closed');
  assert.ok(o.includes("window.__lcNewViewer(Cesium.Viewer,'c',{a:1})") && !/new\s+Cesium\.Viewer/.test(o), 'PR74 の生成呼出しを記録関数経由にする');
  // capture は凍結ライブラリを書き換えず、PR74 が生成したインスタンスを記録して返す
  const cap = fs.readFileSync(new URL('../tools/supplement/local-overlay/capture.js', import.meta.url), 'utf8');
  assert.ok(!/Cesium\.Viewer\s*=[^=]/.test(cap) && !cap.includes('setPrototypeOf'));
  const win = { addEventListener() {}, Cesium: { Viewer: function () {}, VERSION: 't' } };
  new Function('window', cap)(win);
  class FakeViewer { constructor(a, b) { this.a = a; this.b = b; } }
  const made = win.__lcNewViewer(FakeViewer, 'c', { x: 1 });
  assert.ok(made instanceof FakeViewer && win.__lcViewer === made && win.__lcDiag.viewerCreated === 1 && win.__lcDiag.hookInstalled === true);
  assert.throws(() => win.__lcNewViewer(function () { throw new Error('webgl'); }), /webgl/);
  assert.equal(win.__lcDiag.viewerCtorThrew, 'webgl');
  assert.equal(hostAllowed('127.0.0.1:8765', 8765), true); assert.equal(hostAllowed('evil.example:8765', 8765), false);
});

test('server: loopback only、data は manifest/tile のみ、HTMLに注入、不正Host拒否、traversal拒否', async () => {
  const d = fixtureRun(), pub = fs.mkdtempSync(path.join(os.tmpdir(), 'pub-'));
  fs.writeFileSync(path.join(pub, 'mission37g-osaka-24ward-mvp.html'), '<script src="x/Cesium.js"></script><script>new Cesium.Viewer("c")</script></body>');
  fs.writeFileSync(path.join(pub, 'a.js'), 'ok');
  const s = createOverlayServer({ pr74Public: pub, overlayDir: d, evalBbox: [1, 2, 3, 4] });
  const port = await s.listen(0);
  try {
    assert.equal(s.server.address().address, '127.0.0.1');
    const g = (p, h) => fetch(`http://127.0.0.1:${port}${p}`, h ? { headers: h } : undefined);
    assert.equal((await g('/__lc_data/manifest.json')).status, 200);
    assert.equal((await g('/__lc_data/tile_0_0.json')).status, 200);
    for (const p of ['/__lc_data/hold.json', '/__lc_data/recheck.json', '/__lc_data/..%2Fhold.json', '/__lc_layer/../../package.json', '/__lc_overlay/nope.js']) assert.equal((await g(p)).status, 404, p);
    const html = await (await g('/')).text(); assert.ok(html.includes('/__lc_overlay/client.js') && html.includes('/__lc_overlay/capture.js'));
    assert.equal((await g('/a.js')).status, 200);
    assert.notEqual((await g('/%2e%2e/%2e%2e/etc/passwd')).status, 200);
    assert.equal((await g('/__lc_overlay/client.js')).status, 200);
    assert.equal((await fetch(`http://127.0.0.1:${port}/`, { method: 'POST' })).status, 405);
    const bad = await new Promise((ok) => { import('node:http').then(({ default: http }) => http.get({ host: '127.0.0.1', port, path: '/', headers: { host: 'evil.example' } }, (r) => { r.resume(); ok(r.statusCode); })); });
    assert.equal(bad, 403);
  } finally { await s.close(); }
});

test('adapter: 非公開許可は loopback かつ呼出し側の明示のみ。公開ホスト/既定では不可', async () => {
  assert.equal(isLoopbackHost('127.0.0.1'), true); assert.equal(isLoopbackHost('livecity.vercel.app'), false);
  const mk = (extra) => {
    const viewer = { scene: { primitives: { add() {}, remove() {} }, requestRender() {}, canvas: {} }, camera: { positionCartographic: { longitude: 0, latitude: 0, height: 1 }, moveEnd: { addEventListener() {}, removeEventListener() {} } } };
    const fetchImpl = async () => ({ ok: true, json: async () => ({ schema: 'livecity-supplement-layer-v1', publishable: false, tiles: [], tileSize: 200, source: {}, counts: {} }) });
    return connectSupplement({ Cesium: { Math: { toDegrees: (r) => r * 180 / Math.PI } }, viewer, PROJ: { clat: 34.6, clon: 135.5, mpd: 111320 }, baseUrl: 'a/', fetchImpl, ...extra });
  };
  assert.equal(await mk({ hostname: '127.0.0.1' }).enable(), 'blocked-unpublishable');                                  // 明示なし
  assert.equal(await mk({ hostname: 'livecity.example', localPrivateAllowUnpublishable: true }).enable(), 'blocked-unpublishable'); // 公開ホスト
  assert.notEqual(await mk({ hostname: 'localhost', localPrivateAllowUnpublishable: true }).enable(), 'blocked-unpublishable');   // loopback+明示
});
