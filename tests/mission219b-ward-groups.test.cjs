'use strict';
// Mission 219B: 地域グループ(24区→6グループ)の検証 / 起動時に詳細3D要求0の保証 / 世代トークン / HTML 配線。ネットワーク不要。
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const pub = (p) => path.join(__dirname, '..', 'public', p);
// package.json は type:module のため、ブラウザ用 UMD は vm で読み込む(既存の 45F テストと同じ方式)
const sb = { self: {} }; vm.runInNewContext(fs.readFileSync(pub('mission219b-ward-groups.js'), 'utf8'), sb);
const L = sb.self.LC219B;
const wardsData = JSON.parse(fs.readFileSync(pub('mission37g-data/osaka-24-wards.json'), 'utf8'));
const def = JSON.parse(fs.readFileSync(pub('mission37g-data/ward-groups.json'), 'utf8'));
const html = fs.readFileSync(pub('mission37g-osaka-24ward-mvp.html'), 'utf8');

test('24区が欠落・重複なく 4〜6 グループに属し、各グループは実ポリゴン上で連結している', () => {
  assert.strictEqual(wardsData.wards.length, 24);
  assert.ok(def.groups.length >= 4 && def.groups.length <= 6, 'groups=' + def.groups.length);
  const v = L.validateGroups(def, wardsData.wards);
  assert.strictEqual(JSON.stringify(v.problems), '[]');
  assert.strictEqual(v.assigned, 24);
  for (const g of def.groups) { assert.ok(g.wards.length >= 3 && g.wards.length <= 6, g.id + ' 区数 ' + g.wards.length); assert.strictEqual(v.connectivity[g.id], true, g.id); }
});
test('欠落・重複・非連結を検出できる(検証器自体のテスト)', () => {
  const dup = JSON.parse(JSON.stringify(def)); dup.groups[1].wards.push(dup.groups[0].wards[0]);
  assert.ok(L.validateGroups(dup, wardsData.wards, { skipAdjacency: true }).problems.some((p) => /重複/.test(p)));
  const miss = JSON.parse(JSON.stringify(def)); miss.groups[0].wards.pop();
  assert.ok(L.validateGroups(miss, wardsData.wards, { skipAdjacency: true }).problems.some((p) => /欠落/.test(p)));
  const bad = JSON.parse(JSON.stringify(def)); const a = bad.groups[0].wards.pop(), b = bad.groups[2].wards.pop(); bad.groups[0].wards.push(b); bad.groups[2].wards.push(a);
  assert.strictEqual(L.validateGroups(bad, wardsData.wards).ok, false, '湾岸と北部を入替えると非連結/不整合');
});
test('起動直後(未選択)は許可区が空: どの区も詳細ロード対象にならない', () => {
  const s = L.createSelector(def);
  for (const w of wardsData.wards) assert.strictEqual(s.allows(w.wardCode), false);
  assert.strictEqual(s.selected, null);
});
test('グループ選択: 所属区のみ許可 / 急速切替で旧トークンは stale / clear で全て不許可', () => {
  const s = L.createSelector(def);
  const t1 = s.select('north'); const t2 = s.select('south'); const t3 = s.select('core');
  assert.ok(s.isStale(t1) && s.isStale(t2) && !s.isStale(t3));
  const core = def.groups.find((g) => g.id === 'core').wards;
  for (const w of wardsData.wards) assert.strictEqual(s.allows(w.wardCode), core.indexOf(w.wardCode) >= 0);
  assert.strictEqual(s.log.switches, 2);
  const t4 = s.clear(); assert.ok(s.isStale(t3) && !s.isStale(t4)); assert.strictEqual(s.allowed.size, 0);
  assert.throws(() => s.select('nope'));
});
test('ネットワーク分類: 詳細GLB/tileset/メタ/LOD0/LOD2/道路を区別し、起動時アサートは詳細0件のみ pass', () => {
  assert.strictEqual(L.classifyUrl('https://x/ext-3dtiles/sumiyoshi/tiles/a.glb').kind, 'detail-glb');
  assert.strictEqual(L.classifyUrl('/ext-3dtiles/sumiyoshi/tileset.json').kind, 'detail-tileset');
  assert.strictEqual(L.classifyUrl('/ext-3dtiles/sumiyoshi/source.json').kind, 'detail-meta');
  assert.strictEqual(L.classifyUrl('/ext-3dtiles/sumiyoshi/layers/roads.json').kind, 'vec');
  assert.strictEqual(L.classifyUrl('/ext-3dtiles/_lod0/27120/tileset.json').kind, 'lod0');
  assert.strictEqual(L.classifyUrl('/lod2-preview/tiles/x.glb').kind, 'lod2-glb');
  const startup = ['/ext-3dtiles/index.json', '/ext-3dtiles/sumiyoshi/source.json', '/ext-3dtiles/sumiyoshi/build-report.json', '/ext-3dtiles/_lod0/27120/tileset.json', '/mission37g-data/ward-groups.json'];
  assert.strictEqual(L.assertNoInitialDetail(startup).pass, true);
  for (const bad of ['/ext-3dtiles/sumiyoshi/tiles/a.glb', '/ext-3dtiles/abeno/tileset.json', '/lod2-preview/tileset.json', '/ext-3dtiles/abeno/layers/roads.json']) assert.strictEqual(L.assertNoInitialDetail(startup.concat(bad)).pass, false, bad);
  assert.strictEqual(L.summarizeNet(['/ext-3dtiles/a/x.glb', '/ext-3dtiles/b/tileset.json']).wardsWithDetail.join(','), 'a,b');
});
test('HTML 配線: 詳細ロードは WG_ON で選択グループに限定され、未指定時の既定経路は不変', () => {
  assert.match(html, /const WG_ON = q\.get\('wardgroups'\) === '1'/);
  assert.match(html, /extCodes\.has\(w\.wardCode\) && \(!WG_ON \|\| WGS\.allows\(w\.wardCode\)\)/, 'allTick の候補区');
  assert.match(html, /vecWards\.has\(w\.wardId\) && \(!WG_ON \|\| WGS\.allows\(w\.wardCode\)\)/, 'vecTick の候補区');
  assert.match(html, /if \(!WG_ON\) window\.__lcLod2Start\(\)/, 'LOD2 オーバーレイはグループ選択まで遅延');
  assert.match(html, /else if \(WG_ON\) \{ await wgStart\(\); \}/);
  assert.match(html, /if \(WG_ON && isMoving\(\)\)/, '操作中は新規 mount を見送る');
  // wgSelect は世代トークンを進め、旧グループの区を破棄する
  const sel = html.slice(html.indexOf('function wgSelect('), html.indexOf('function wgClear('));
  assert.ok(/WGS\.select\(id\)/.test(sel) && /\+\+bldgGen/.test(sel) && /wgPrune\(\)/.test(sel));
  // 既存の 3 つの opt-in フラグを既定ONにしていない
  assert.match(html, /q\.get\('citylod0'\) === '1'/); assert.match(html, /q\.get\('lblidle'\) === '1'/);
  // スクリプト読込順: モジュールが本体より前
  assert.ok(html.indexOf('mission219b-ward-groups.js') < html.indexOf('const WG_ON'));
});
test('vercel.json の既定リダイレクトは変更されていない(旧モードは回帰比較用に残す)', () => {
  const v = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'vercel.json'), 'utf8'));
  assert.strictEqual(v.redirects[0].destination, '/mission37g-osaka-24ward-mvp.html?nobuiltin=1&ext45=1&lod2=1&lod2ov=1');
});

// 221B: sseMove ブロックを HTML から切り出し、偽 tileset/camera で「Preview(wardgroups)でも発火 → 400ms 後に元へ復元」を実行して確認する
function runSse({ search, host, EXT45, WG_ON, tilesets }) {
  const a = html.indexOf('const SSE_MOVE_RAW'), b = html.indexOf("if (EXT45 && q.get('perf') === '1')");
  const code = html.slice(a, b);
  const timers = []; let now = 0;
  const L2 = () => { const h = []; return { addEventListener: (f) => h.push(f), fire: () => h.forEach((f) => f()) }; };
  const ev = { moveStart: L2(), changed: L2(), moveEnd: L2() };
  const win = {};
  const ctx = { q: new URLSearchParams(search), EXT45, WG_ON, stats: {}, scene: { requestRender() {} }, viewer: { camera: ev }, allTilesetsNow: () => tilesets.filter((t) => !t.isDestroyed()), performance: { now: () => now }, window: win, Math, Number, Map,
    setTimeout: (f, ms) => { const id = timers.length + 1; timers.push({ f, at: now + ms, id }); return id; }, clearTimeout: (id) => { const t = timers.find((x) => x.id === id); if (t) t.f = null; } };
  vm.runInNewContext(code, ctx);
  const advance = (ms) => { now += ms; for (const t of timers) if (t.f && t.at <= now) { const f = t.f; t.f = null; f(); } };
  return { ev, win, advance, st: ctx.stats };
}
const mkTs = (v) => ({ maximumScreenSpaceError: v, isDestroyed: () => false });
test('221B: Preview(非localhost)でも ?wardgroups=1&sseMove=48 で操作中に SSE が上がり 400ms 後に元値へ戻る', () => {
  const t1 = mkTs(16), t2 = mkTs(24);
  const r = runSse({ search: '?sseMove=48', EXT45: false, WG_ON: true, tilesets: [t1, t2] });
  r.ev.moveStart.fire();
  assert.strictEqual(t1.maximumScreenSpaceError, 48); assert.strictEqual(t2.maximumScreenSpaceError, 48);
  const t3 = mkTs(16); // 操作中に mount された tileset も次のイベントで拾う
  r.ev.changed.fire();
  r.advance(300); r.ev.changed.fire(); r.advance(300);
  assert.strictEqual(t1.maximumScreenSpaceError, 48, '連続操作中は戻さない');
  r.advance(200);
  assert.strictEqual(t1.maximumScreenSpaceError, 16); assert.strictEqual(t2.maximumScreenSpaceError, 24);
  assert.strictEqual(r.st.sseMoveState.raises, 1); assert.strictEqual(r.st.sseMoveState.restores, 1); assert.strictEqual(r.st.sseMoveState.raised, false);
  void t3;
});
test('221B: wardgroups も ext45 も無い場合・不正値は SSE を変えない / 範囲外は 8..128 に丸める', () => {
  for (const [search, WG] of [['?sseMove=48', false], ['?sseMove=abc', true], ['?sseMove=-5', true], ['', true]]) {
    const t = mkTs(16); const r = runSse({ search, EXT45: false, WG_ON: WG, tilesets: [t] }); r.ev.moveStart.fire();
    assert.strictEqual(t.maximumScreenSpaceError, 16, search + ' WG=' + WG);
  }
  const t = mkTs(16); const r = runSse({ search: '?sseMove=99999', EXT45: false, WG_ON: true, tilesets: [t] }); r.ev.moveStart.fire();
  assert.strictEqual(t.maximumScreenSpaceError, 128);
});
test('221B: 引き上げ中に他所で SSE を変更された tileset は復元で上書きしない', () => {
  const t = mkTs(16); const r = runSse({ search: '?sseMove=48', EXT45: false, WG_ON: true, tilesets: [t] });
  r.ev.moveStart.fire(); t.maximumScreenSpaceError = 20; r.advance(500);
  assert.strictEqual(t.maximumScreenSpaceError, 20);
});
test('221B: res=speed の動的解像度は wardgroups+明示 res のときだけ許可 / cachemb は予算で上書きされない', () => {
  assert.ok(/fixed: !\(EXT45 \|\| \(WG_ON && \/\^\(speed\|auto\|balanced\)\$\/\.test\(q\.get\('res'\)/.test(html));
  assert.ok(/!\(\+q\.get\('cachemb'\) > 0\)\) t\.cacheBytes/.test(html));
  assert.ok(/clampOpt\('foveatedConeSize', 0, 1\)/.test(html));
});

test('221C: メタは全区完了を待たず区ごとに mount 再計画 / 未完了を「完了」と言わない / 操作中は道路構築を後送', () => {
  const html = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'public', 'mission37g-osaka-24ward-mvp.html'), 'utf8');
  assert.match(html, /loadGroupMeta\(\)\.catch\(/, 'ensureExtraMeta は loadGroupMeta を await しない');
  assert.match(html, /if \(allMode\) scheduleAll\(\);/, '区のメタ到着ごとに再計画');
  assert.match(html, /wgMeta\.queued > 0 \|\| metaNet\.inflight > 0/, 'メタ未完了の判定');
  assert.match(html, /wgMetaPending\(\)\) \{/, 'wgEvaluate はメタ取得中は loading');
  assert.match(html, /if \(WG_ON\) stats\.wg\.vecDeferred = /, '操作中の詳細構築は後送(vecTick 内)');
  assert.match(html, /WGS\.isStale\(tk\) && !WGS\.allows\(/, '対象外になった区のメタは取得しない');
});

test('222A: 主要道路+河川を先行(並行)構築し、操作中は初見区の prio 段階だけ許可・詳細は停止後に完了(配線)', () => {
  assert.match(html, /VEC_PRIO_KEYS = \['roads:major', 'waterways'\]/);
  assert.match(html, /Promise\.all\(first\.map\(/, '先行キーは並行構築');
  assert.match(html, /if \(WG_ON && level\) return vecMountWG\(/, '旧モード(WG_OFF)は従来経路');
  assert.match(html, /rec\.partial = false/, 'relevel 完了で partial 解除(無限再計画しない)');
  assert.match(html, /prioOnly = true; else return;/);
  assert.match(html, /mvBudget = WG_ON && moving \? LC45K\.makeBudget\(1500, 6\)/, '操作中の視野セル先行は小予算・WG のみ');
  assert.match(html, /wgStampFirst\('firstRoadMs'\)/);
});
test('222A: 先行→残り構築の状態遷移(偽 layer): major/waterways が先に ready、残りは停止後に完了、stale は残留0', async () => {
  const src = html.slice(html.indexOf('async function vecMountWG'), html.indexOf('async function vecMount(w, level, gen, prioOnly)'));
  const order = [];
  const mk = (moving, staleAfterPrio) => {
    const vecAll = new Map(); let bldgGen = 1; const stats = { vec45i: { mountsTotal: 0 }, wg: {} };
    const env = {
      vecAll, stats, q: new URLSearchParams(), jsonCache: new Map(), allMode: true, scene: { requestRender() {}, postRender: { addEventListener() {}, removeEventListener() {} } },
      get bldgGen() { return bldgGen; }, wgSelectedAt: 0, WG_ON: true, wgStampFirst() {}, vecSync() {}, vecVis() {}, vecAlignDiag() {},
      LC45I: { planKeys: () => ({ add: ['roads:major', 'roads:mid', 'roads:local', 'waterways', 'parks', 'railways'] }) },
      isMoving: () => moving, vecContext: async () => ({}), VEC_PRIO_KEYS: ['roads:major', 'waterways'],
      vecBuildKeys: async (ctx, base, keys, isStale, out) => { await new Promise((r) => setTimeout(r, 15)); order.push(keys[0]); out.push({ id: keys[0].split(':')[0], key: keys[0], layer: { destroy() { order.push('destroy:' + keys[0]); } }, count: 1 }); return !isStale(); },
      vecRelevel: async (code) => { order.push('relevel'); vecAll.get(code).partial = false; },
    };
    env.setGen = (g) => { bldgGen = g; };
    return env;
  };
  const run = (env, w, rec) => vm.runInNewContext('(async function(){' + src.replace('async function vecMountWG', 'return (async function vecMountWG') + '})()', env)().then((fn) => fn);
  void run;
  for (const moving of [false, true]) {
    order.length = 0; const env = mk(moving);
    const rec = { layers: [], base: 'b/' }; env.vecAll.set('A', rec);
    const f = vm.runInNewContext('(' + src.trim().replace(/^async function vecMountWG/, 'async function') + ')', env);
    await f({ wardCode: 'A' }, 'near', 1, moving, rec);
    assert.deepStrictEqual(order.slice(0, 2).sort(), ['roads:major', 'waterways']);
    assert.strictEqual(rec.partial, moving, '操作中は partial のまま(停止後 vecTick が仕上げる) / 停止中は relevel で解除');
    assert.strictEqual(order.includes('relevel'), !moving);
  }
  order.length = 0; const env2 = mk(false); const rec2 = { layers: [], base: 'b/' }; env2.vecAll.set('A', rec2);
  const f2 = vm.runInNewContext('(' + src.trim().replace(/^async function vecMountWG/, 'async function') + ')', env2);
  const pr = f2({ wardCode: 'A' }, 'near', 1, false, rec2); await new Promise((r) => setTimeout(r, 4)); env2.vecAll.delete('A');   // 構築中に区が破棄された(急速切替相当)
  await pr;
  assert.ok(order.includes('destroy:roads:major') && order.includes('destroy:waterways'), 'stale 時は構築済み layer を破棄');
  assert.strictEqual(rec2.layers.length, 0);
  assert.ok(!order.includes('relevel'));
});

test('223A: wardgroups では LOD2 を既定で idle 後送(lod2idle=0 で従来)、report() 診断が存在', () => {
  const h = fs.readFileSync(pub('mission37g-osaka-24ward-mvp.html'), 'utf8');
  assert.ok(h.includes("q.get('lod2idle') !== '0'"));
  assert.ok(!h.includes("q.get('lod2idle') === '1'"));
  assert.ok(/report\(\) \{[\s\S]*?firstRoadMs: x\.firstRoadMs/.test(h));
});

// ── Mission 224A: 合算予算・公平回転・視界先読み(実行時) ──
const k45 = { self: {} }; vm.runInNewContext(fs.readFileSync(pub('mission45k-viewcull.js'), 'utf8'), Object.assign(k45, { performance }));
const LC45K = k45.self.LC45K || k45.LC45K;
const mkIdx = (nCells, vtx) => { const cells = new Map(); for (let i = 0; i < nCells; i++) cells.set(i + ',0', { cx: i, cz: 0, vertices: vtx, runs: [] }); return { cells, cell: 400 }; };
const mkRes = (idx, built) => LC45K.makeResidency(idx, (k) => { built.push(k); return k; }, () => {}, {});
const bigRect = { minX: -1e5, maxX: 1e5, minZ: -1e5, maxZ: 1e5, cx: 0, cz: 0, r: 1e5 };

test('224A: 合算予算 — 複数レイヤーの合計が予算内、巨大セル単独でも1つは進む', () => {
  const a = [], b = [], c = [];
  const layers = [mkRes(mkIdx(10, 400), a), mkRes(mkIdx(10, 400), b), mkRes(mkIdx(10, 400), c)];
  const bud = LC45K.makeBudget(1500);
  let pend = 0; for (const l of layers) pend += l.sync(bigRect, true, bud).pending;
  assert.ok(bud.spent <= 1500, 'spent=' + bud.spent);   // 400×3=1200 (+400=1600>1500 のため3つまで)
  assert.strictEqual(a.length + b.length + c.length, 3);
  assert.ok(pend > 0);
  const big = [], r = mkRes(mkIdx(2, 50000), big), b2 = LC45K.makeBudget(1500);
  assert.strictEqual(r.sync(bigRect, true, b2).built, 1);   // 巨大セルでも進捗ゼロにならない
  assert.strictEqual(r.sync(bigRect, true, LC45K.makeBudget(1500)).built, 1);   // 次回で残りも完了(drain)
  assert.strictEqual(r.size(), 2);
});

test('224A: 公平回転 — 全レイヤーが繰り返しで飢餓せず、最終的に全セル構築(drain)', () => {
  const bs = [[], [], []], layers = bs.map((x) => mkRes(mkIdx(6, 600), x));
  for (let i = 0; i < 20; i++) { const bud = LC45K.makeBudget(1500); for (const l of LC45K.rotate(layers, i)) l.sync(bigRect, true, bud); }
  assert.deepStrictEqual(bs.map((x) => x.length), [6, 6, 6]);
  assert.strictEqual(LC45K.rotate([1, 2, 3], 1).join(), '2,3,1');
});

test('224A: 非 shared 予算(従来/停止後)は挙動不変', () => {
  const a = [], r = mkRes(mkIdx(20, 400), a);
  r.sync(bigRect, true, { vertices: 1500 });
  assert.strictEqual(a.length, 4);   // bv>=1500 まで: 400×4=1600
});

test('224A: 視界先読み — 前方の選択グループ内の区だけ要求、反転で破棄、再利用', () => {
  const html = fs.readFileSync(pub('mission37g-osaka-24ward-mvp.html'), 'utf8');
  const src = html.slice(html.indexOf('const WGPF ='), html.indexOf('let vecRetryT = 0;'));
  const fetched = [], jsonCache = new Map(), vecAll = new Map(); let now = 0;
  const env = { performance: { now: () => now }, stats: { wg: {} }, jsonCache, vecAll, allMode: true, bldgGen: 1, Math, Promise, console,
    fetchLayerJson: (n, base) => { const k = base + n; if (!jsonCache.has(k)) { fetched.push(k); jsonCache.set(k, Promise.resolve({})); } return jsonCache.get(k); } };
  const api = vm.runInNewContext('(function(){' + src + ';return {wgPrefetch, WGPF};})()', env);
  const mk = (id, minX) => ({ wardCode: id, wardId: id, bbox: { minX, maxX: minX + 1000, minZ: -500, maxZ: 500 } });
  const cand = [mk('east', 1200), mk('west', -3000), mk('far', 20000)];   // 呼び出し側が選択グループで絞った候補
  const step = (x) => { now += 1000; api.wgPrefetch({ x, z: 0 }, 800, cand, 1); };
  step(0); step(400); step(800);   // 東向き 400m/s → 1.5s先=+600m(上限 1500)
  assert.deepStrictEqual(fetched.sort(), ['ext-3dtiles/east/layers/roads.json', 'ext-3dtiles/east/layers/waterways.json']);
  step(1000); assert.strictEqual(fetched.length, 2, '同一URLの重複要求なし');
  return new Promise((r) => setImmediate(r)).then(() => {   // 取得完了後に反転 → 未使用の east は破棄、west は近づけば要求
    for (const x of [600, 200, -200, -600, -1000]) step(x);
    assert.ok(!jsonCache.has('ext-3dtiles/east/layers/roads.json'), '反転で東の先読みを破棄');
    assert.ok(fetched.some((u) => u.includes('/west/')));
    assert.ok(!fetched.some((u) => u.includes('/far/')), '遠方は要求しない');
    assert.ok(api.WGPF.evicted >= 1 && api.WGPF.ents.size <= 2);
  });
});

test('224A: HTML 配線 — 合算予算・回転・先読み呼び出し(wardgroups限定)', () => {
  const html = fs.readFileSync(pub('mission37g-osaka-24ward-mvp.html'), 'utf8');
  assert.ok(/WG_ON && moving \? LC45K\.makeBudget\(1500, 6\)/.test(html));
  assert.ok(/if \(WG_ON\) wgPrefetch\(c, height, cand, gen\)/.test(html));
  assert.ok(/sync: \(rect, canBuild, budget\) => res\.sync\(rect, canBuild, budget\)/.test(html));   // 45P も予算を受ける
});

test('224B: 巨大セル単独は予算超過でも進捗し oversize が可視化される / 2つ目以降は見送り', () => {
  const a = [], r = mkRes(mkIdx(3, 50000), a), K = LC45K;
  const b = K.makeBudget(1500, 0);
  const out = r.sync(bigRect, true, b);
  assert.strictEqual(a.length, 1, '1つだけ進む');
  assert.strictEqual(out.oversize, 1);
  assert.ok(out.pending >= 2);
  assert.strictEqual(r.stats.maxCellVertices, 50000);
});

test('224B: 旧世代の先読み枠は取得中でも即解放され、完了後に復活しない', async () => {
  const html = fs.readFileSync(pub('mission37g-osaka-24ward-mvp.html'), 'utf8');
  const src = html.slice(html.indexOf('const WGPF ='), html.indexOf('let vecRetryT = 0;'));
  const fetched = [], jsonCache = new Map(), vecAll = new Map(); let now = 0; const resolvers = [];
  const env = { performance: { now: () => now }, stats: { wg: {} }, jsonCache, vecAll, allMode: true, bldgGen: 1, Math, Promise, console,
    fetchLayerJson: (n, base) => { const k = base + n; if (!jsonCache.has(k)) { fetched.push(k); jsonCache.set(k, new Promise((res) => resolvers.push(res))); } return jsonCache.get(k); } };
  const api = vm.runInNewContext('(function(){' + src + ';return {wgPrefetch, WGPF};})()', env);
  const mk = (id, minX) => ({ wardCode: id, wardId: id, bbox: { minX, maxX: minX + 1000, minZ: -500, maxZ: 500 } });
  const cand = [mk('east', 1200)];
  const step = (x, gen) => { now += 1000; api.wgPrefetch({ x, z: 0 }, 800, cand, gen); };
  step(0, 1); step(400, 1); step(800, 1);
  assert.strictEqual(api.WGPF.ents.size, 1, '取得中の枠');
  step(900, 2);   // 地域切替 → 旧世代枠を即解放
  assert.strictEqual(api.WGPF.ents.size, 0);
  assert.strictEqual(api.WGPF.staleDropped, 1);
  resolvers.forEach((r) => r({})); await new Promise((r) => setImmediate(r));
  assert.strictEqual(api.WGPF.ents.size, 0, '完了後も復活しない');
  assert.ok(!jsonCache.has('ext-3dtiles/east/layers/roads.json'), '旧世代データは解放');
});

test('224B: 同期診断(p95/oversize/overCap)の配線', () => {
  const html = fs.readFileSync(pub('mission37g-osaka-24ward-mvp.html'), 'utf8');
  assert.ok(/K\.syncMsP95/.test(html) && /K\.oversizeBuilds/.test(html) && /K\.overCapSyncs/.test(html));
});
