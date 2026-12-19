// 2025 変換前 JSONL の bbox 限定抽出の回帰。fixture は mission36k 変換器のレコード形式を写した合成物（実データではない）。NOT_TESTED（実行未承認）。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { extractPlateau2025Existing, meshRectWorld, ringIntersectsRect, rectInUnion, PLATEAU_PROJECTION } from '../tools/lib/plateau2025-jsonl-extract.js';
import { buildSupplement } from '../tools/lib/supplement-pipeline.js';

const P = PLATEAU_PROJECTION, COS = Math.cos(P.centerLat * Math.PI / 180);
const lonOf = (x) => P.centerLon + x / (COS * P.metersPerDegree), latOf = (z) => P.centerLat - z / P.metersPerDegree;
function meshCode(lat, lon) {
  const p = Math.floor(lat * 1.5), a = lat * 1.5 - p, q = Math.floor(a * 8), b = a * 8 - q, r = Math.floor(b * 10);
  const u = Math.floor(lon) - 100, f = lon - Math.floor(lon), v = Math.floor(f * 8), g = f * 8 - v, w = Math.floor(g * 10);
  return `${p}${u}${q}${v}${r}${w}`;
}
const MESH = meshCode(P.centerLat, P.centerLon), R = meshRectWorld(MESH);
const X0 = Math.ceil((R.minX + 100) / 100) * 100, Z0 = Math.ceil((R.minZ + 100) / 100) * 100;   // bbox は 100m タイル境界 600x600
const BB = { minX: X0, maxX: X0 + 600, minZ: Z0, maxZ: Z0 + 600 };
const scanBbox = [lonOf(BB.minX - 0.5), latOf(BB.maxZ + 0.5), lonOf(BB.maxX + 0.5), latOf(BB.minZ - 0.5)];
const sq = (x, z, s) => [[x, z], [x + s, z], [x + s, z + s], [x, z + s]];
const rec = (id, fp, extra = {}) => ({ id, fp, z0: 0, dz: 9, h: 9, heightSource: 'measuredHeight', footprintSource: 'lod0FootPrint', sourceMesh: MESH, sourceFile: 'x.gml', coordinateConvention: 'znorth-neg-v1', ...extra });

function setup(recs, report = {}) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'p25j-'));
  fs.writeFileSync(path.join(d, 'w.jsonl'), recs.map((r) => JSON.stringify(r)).join('\n') + '\n');
  fs.writeFileSync(path.join(d, 'w.report.json'), JSON.stringify({ stats: { files: 1, converted: recs.length, duplicateIds: 0, skipped: {}, ...report } }));
  return { jsonlPath: path.join(d, 'w.jsonl'), reportPath: path.join(d, 'w.report.json'), scanBbox, scanMeshes: [MESH], tileSize: 100 };
}
const cx = X0 + 300, cz = Z0 + 300;

test('メッシュ宣言範囲: fixture の bbox は 1 メッシュ内に収まる', () => {
  assert.ok(BB.minX >= R.minX && BB.maxX <= R.maxX && BB.minZ >= R.minZ && BB.maxZ <= R.maxZ, `${JSON.stringify(R)} ${JSON.stringify(BB)}`);
});

test('bbox と交差する棟は境界をまたいでも切り取らず全形状で保持し、bbox 外は除外する', async () => {
  const cross = rec('bldg_cross', sq(BB.maxX - 10, cz, 40));                 // bbox 東辺をまたぐ
  const inside = rec('bldg_in', sq(cx, cz, 20));
  const outside = rec('bldg_out', sq(BB.maxX + 60, cz, 20));
  const notch = rec('bldg_bboxcorner_edge', [[BB.minX - 30, BB.minZ - 30], [BB.minX + 5, BB.minZ - 30], [BB.minX + 5, BB.minZ + 5], [BB.minX - 30, BB.minZ + 5]]); // 角だけ交差
  const L = await extractPlateau2025Existing(setup([cross, inside, outside, notch]));
  const ids = L.items.map((i) => i.id).sort();
  assert.deepEqual(ids, ['bldg_bboxcorner_edge', 'bldg_cross', 'bldg_in']);
  const c = L.items.find((i) => i.id === 'bldg_cross');
  assert.equal(c.polys[0][0].length, 4);
  assert.ok(Math.max(...c.polys[0][0].map((p) => p[0])) > BB.maxX, '切り取られていない');
  assert.equal(L.stats.intersectingBbox, 3);
});

test('bbox の辺・頂点をまたぐ細長い棟（頂点が bbox 外・辺だけ交差）も検出する（重心判定ではない）', () => {
  const r = { minX: 0, maxX: 10, minZ: 0, maxZ: 10 };
  assert.equal(ringIntersectsRect([[-5, 4], [15, 4], [15, 6], [-5, 6]], r), true);   // 貫通
  assert.equal(ringIntersectsRect([[-50, -50], [60, -50], [60, 60], [-50, 60]], r), true); // bbox を内包
  assert.equal(ringIntersectsRect([[11, 0], [20, 0], [20, 5]], r), false);
  assert.equal(ringIntersectsRect([[-5, 5], [-5, 15], [5, 15], [5, 5]].map(([x, z]) => [x, z - 0]), r), true);
});

test('rectInUnion: 2 メッシュにまたがる tile は両方宣言時のみ covered', () => {
  const a = { minX: 0, maxX: 100, minZ: 0, maxZ: 100 }, b = { minX: 100, maxX: 200, minZ: 0, maxZ: 100 };
  const t = { minX: 50, maxX: 150, minZ: 0, maxZ: 100 };
  assert.equal(rectInUnion(t, [a, b]), true);
  assert.equal(rectInUnion(t, [a]), false);
});

test('rings（内周）が付けば保持し、中庭内の候補は既存と衝突しない／無ければ塗りつぶし扱いで新規にならない', async () => {
  const outer = sq(cx, cz, 60), hole = sq(cx + 20, cz + 20, 20);
  const withHoles = await extractPlateau2025Existing(setup([rec('bldg_ring', outer, { rings: [outer, hole] })]));
  assert.equal(withHoles.items[0].polys[0].length, 2);
  assert.equal(withHoles.stats.holesAvailable, true);
  const noHoles = await extractPlateau2025Existing(setup([rec('bldg_ring', outer)]));
  assert.equal(noHoles.stats.holesAvailable, false);
  const court = { id: 'court', polys: [[sq(cx + 25, cz + 25, 10)]] };
  const r1 = buildSupplement({ existing: noHoles, ctx: {}, candidates: [court] });
  assert.doesNotMatch(r1.records[0].status, /^candidate/,'穴が JSONL に無い場合、中庭の候補を新規扱いにしない（保守側）');
});

test('未走査範囲は covered にならず、そこの候補は新規でなく no-existing-coverage で保留される', async () => {
  const L = await extractPlateau2025Existing(setup([rec('bldg_in', sq(cx, cz, 20))]));
  // bbox 内部の tile は covered、bbox 辺縁 tile を中心にする候補は 3x3 が bbox 外へ出るので保留
  assert.ok(L.coveredTiles.has(`${(X0 + 300) / 100},${(Z0 + 300) / 100}`));
  const edge = { id: 'edge', polys: [[sq(BB.minX + 10, BB.minZ + 10, 10)]] };
  const far = { id: 'far', polys: [[sq(cx - 150, cz - 150, 10)]] };
  const out = { id: 'outside-scan', polys: [[sq(BB.maxX + 400, cz, 10)]] };
  const r = buildSupplement({ existing: L, ctx: {}, candidates: [edge, far, out] });
  const by = Object.fromEntries(r.records.map((x) => [x._cand.id, x]));
  assert.equal(by.edge.decisionReason, 'no-existing-coverage');
  assert.doesNotMatch(by['outside-scan'].status, /^candidate/);
  assert.match(String(by.far.status), /^candidate/, `far: ${by.far.status}`);
});

test('宣言外メッシュの棟は取り込まれても covered に寄与しない／不良レコードを含むメッシュは covered から外す', async () => {
  const bad = rec('bldg_bad', [[0, 0], [1, 1]]);
  const L = await extractPlateau2025Existing(setup([rec('bldg_in', sq(cx, cz, 20)), bad]));
  assert.equal(L.coveredTiles.size, 0);
  assert.equal(L.degradedTiles[0].mesh, MESH);
  assert.equal(L.stats.invalidGeometry, 1);
});

test('同一ID・異形状は両方除外しメッシュを degraded。同一ID・同形状は 1 件', async () => {
  const dup = await extractPlateau2025Existing(setup([rec('bldg_a', sq(cx, cz, 20)), rec('bldg_a', sq(cx, cz, 20))]));
  assert.equal(dup.items.length, 1); assert.equal(dup.stats.duplicateIdSame, 1); assert.ok(dup.coveredTiles.size > 0);
  const conf = await extractPlateau2025Existing(setup([rec('bldg_a', sq(cx, cz, 20)), rec('bldg_a', sq(cx + 5, cz, 20))]));
  assert.equal(conf.items.length, 0); assert.equal(conf.stats.duplicateIdConflict, 1); assert.equal(conf.coveredTiles.size, 0);
});

test('fail closed: 変換器 skipped>0 / report 無し / scanMeshes 無し / 座標規約違い / 壊れた行 / bbox 不正', async () => {
  const code = async (p) => { try { await p; return null; } catch (e) { return e.code; } };
  assert.equal(await code(extractPlateau2025Existing(setup([rec('a', sq(cx, cz, 9))], { skipped: { 'self-intersection': 2 } }))), 'converter-skipped');
  assert.equal((await extractPlateau2025Existing({ ...setup([rec('a', sq(cx, cz, 9))], { skipped: { 'self-intersection': 2 } }), acceptConverterSkips: true })).stats.converterSkipped, 2);
  assert.equal(await code(extractPlateau2025Existing({ ...setup([rec('a', sq(cx, cz, 9))]), reportPath: '/nonexistent/r.json' })), 'report-read');
  assert.equal(await code(extractPlateau2025Existing({ ...setup([rec('a', sq(cx, cz, 9))]), scanMeshes: [] })), 'scan-meshes-required');
  assert.equal(await code(extractPlateau2025Existing(setup([rec('a', sq(cx, cz, 9), { coordinateConvention: 'znorth-pos' })]))), 'bad-convention');
  const s = setup([rec('a', sq(cx, cz, 9))]); fs.appendFileSync(s.jsonlPath, '{broken\n');
  assert.equal(await code(extractPlateau2025Existing(s)), 'jsonl-bad-line');
  assert.equal(await code(extractPlateau2025Existing({ ...setup([rec('a', sq(cx, cz, 9))]), scanBbox: [1, 1, 0, 0] })), 'bad-bbox');
  assert.equal(await code(extractPlateau2025Existing({ ...setup([rec('a', sq(cx, cz, 9))]), jsonlPath: '/nonexistent/x.jsonl' })), 'jsonl-read');
});

test('高さ: measuredHeight のみ height として渡し、lod1-zRange/storeys/default は measured 扱いにしない', async () => {
  const L = await extractPlateau2025Existing(setup([rec('m', sq(cx, cz, 9)), rec('s', sq(cx + 20, cz, 9), { heightSource: 'storeys', h: 6 }), rec('d', sq(cx + 40, cz, 9), { heightSource: 'default', h: 6 })]));
  const by = Object.fromEntries(L.items.map((i) => [i.id, i]));
  assert.equal(by.m.height, 9); assert.equal(by.s.height, null); assert.equal(by.d.height, null);
  assert.equal(by.s.heightSource, 'storeys');
});

// ---- Mission 241E: 評価 bbox と走査 bbox の分離（既定 tileSize 200 / 400m 評価域）----
import { planScanFromEval, meshCodeOf } from '../tools/lib/plateau2025-jsonl-extract.js';
{
  const TS = 200, ECX = Math.round((R.minX + R.maxX) / 2 / TS) * TS, ECZ = Math.round((R.minZ + R.maxZ) / 2 / TS) * TS; // タイル格子上の中心
  const evalBbox = [lonOf(ECX - 200 + 0.5), latOf(ECZ + 200 - 0.5), lonOf(ECX + 200 - 0.5), latOf(ECZ - 200 + 0.5)];     // 約400m四方（格子とは僅かにずらす）
  const meshOf = (x, z) => { const [lo, la] = [lonOf(x), latOf(z)]; return meshCodeOf(la, lo); };
  const recAt = (id, x, z, s = 20) => rec(id, sq(x, z, s), { sourceMesh: meshOf(x + s / 2, z + s / 2) });
  const setupEval = (recs, over = {}) => {
    const plan = planScanFromEval(evalBbox, TS);
    const s = setup(recs); // jsonl/report の書出しだけ利用
    return { ...s, scanBbox: undefined, evalBbox, scanMeshes: plan.requiredMeshes, tileSize: TS, ...over };
  };

  test('回帰: 走査 bbox==評価 bbox(400m)・tileSize 200 では判定可能範囲が空（中央の候補も no-existing-coverage）', async () => {
    const recs = [recAt('ex1', ECX - 50, ECZ - 50)];
    const plan = planScanFromEval(evalBbox, TS);
    const L = await extractPlateau2025Existing({ ...setupEval(recs), evalBbox: undefined, scanBbox: evalBbox, scanMeshes: plan.requiredMeshes });
    const r = buildSupplement({ existing: L, ctx: {}, candidates: [{ id: 'mid', polys: [[sq(ECX + 60, ECZ + 60, 15)]] }] });
    assert.equal(r.records[0].decisionReason, 'no-existing-coverage');
  });

  test('planScanFromEval: 走査範囲は評価範囲＋2タイルを含み、必要メッシュを返す', () => {
    const p = planScanFromEval(evalBbox, TS);
    assert.ok(p.scanRect.minX <= p.evalRect.minX - TS && p.scanRect.maxX >= p.evalRect.maxX + TS);
    assert.ok(p.scanRect.minZ <= p.evalRect.minZ - TS && p.scanRect.maxZ >= p.evalRect.maxZ + TS);
    assert.ok(p.requiredMeshes.length >= 1 && p.requiredMeshes.every((m) => /^\d{8}$/.test(m)));
    assert.equal(p.scanRect.minX % TS, 0);
  });

  test('evalBbox 指定: 中央で 既存一致 / 新規候補 / 周辺保留 を区別できる（判定可能タイル>0）', async () => {
    const ex = recAt('ex_same', ECX - 100, ECZ - 100, 30);
    const L = await extractPlateau2025Existing(setupEval([ex, recAt('ex_other', ECX + 100, ECZ + 100, 30)]));
    assert.ok(L.stats.judgeableTiles > 0, `judgeable=${L.stats.judgeableTiles}`);
    assert.equal(L.stats.degradedMeshes, 0);
    const ring = TS * 3;                                     // 走査範囲の外縁タイル内（3×3 近傍が走査外へ出る）
    const cands = [
      { id: 'dup', polys: [[sq(ECX - 100, ECZ - 100, 30)]] },                // 既存と同一形状
      { id: 'new', polys: [[sq(ECX + 20, ECZ - 150, 15)]] },                  // 空き地
      { id: 'edge', polys: [[sq(ECX - ring + 10, ECZ, 15)]] },                // 走査外縁
      { id: 'far', polys: [[sq(ECX + 5000, ECZ, 15)]] },                     // 走査外
    ];
    const by = Object.fromEntries(buildSupplement({ existing: L, ctx: {}, candidates: cands }).records.map((x) => [x._cand.id, x]));
    assert.equal(by.dup.status, 'matched-existing'); assert.ok(by.dup.matchedExistingIds.includes('ex_same'));
    // ctx={}（出典条件未確認）のため、幾何上の新規候補は権利保留 'candidate-hold-license' になるのが正しい（'candidate' は licenseConfirmed 時のみ）。
    // fixture で権利確認済みを装わない。実データの採用ではない。
    assert.equal(by.new.status, 'candidate-hold-license');
    assert.equal(by.new.decisionReason === 'no-existing-coverage', false, '新規候補は保留(coverage不足)ではなく判定可能範囲で出る');
    assert.notEqual(by.new.status, 'hold');
    assert.equal(by.edge.decisionReason, 'no-existing-coverage');
    assert.equal(by.far.decisionReason, 'no-existing-coverage');
  });

  test('必要メッシュが一部しか宣言されない場合は judgeable が減り、全く無ければ 0（CLI は no-judgeable-area で中断）', async () => {
    const plan = planScanFromEval(evalBbox, TS);
    const L = await extractPlateau2025Existing(setupEval([recAt('a', ECX, ECZ)], { scanMeshes: [MESH] }));
    if (plan.requiredMeshes.length > 1) assert.ok(L.stats.judgeableTiles < L.stats.evalTiles);
    const none = await extractPlateau2025Existing(setupEval([recAt('a', ECX, ECZ)], { scanMeshes: ['00000000'] }));
    assert.equal(none.stats.judgeableTiles, 0);
  });

  test('scanBbox が評価範囲＋周辺2タイルより小さい指定は scan-bbox-too-small', async () => {
    await assert.rejects(() => extractPlateau2025Existing(setupEval([recAt('a', ECX, ECZ)], { scanBbox: evalBbox })), (e) => e.code === 'scan-bbox-too-small');
  });

  test('分棟が JSONL から抜ける場合: 既存の大棟に内包される分棟候補は新規にならない（採用確定は元形状照合後と meta に明記）', async () => {
    const L = await extractPlateau2025Existing(setupEval([recAt('big', ECX - 60, ECZ - 60, 80)]));
    const r = buildSupplement({ existing: L, ctx: {}, candidates: [{ id: 'part', polys: [[sq(ECX - 40, ECZ - 40, 20)]] }] });
    assert.notEqual(r.records[0].status, 'candidate');
    assert.match(L.meta.adoption, /provisional/); assert.equal(L.meta.partsAvailable, false);
  });
}

// --- 自己交差の隔離(quarantine): fixture(合成)。実データではない ---
function setupQ(recs, skipped, qItems, writeSidecar = true) {
  const o = setup(recs, { skipped });
  if (writeSidecar) fs.writeFileSync(o.jsonlPath.replace(/\.jsonl$/, '') + '.quarantine.json', JSON.stringify({ kind: 'self-intersection-quarantine', coordinateConvention: 'znorth-neg-v1', count: qItems.length, items: qItems }));
  return o;
}
test('quarantine: 既定では自己交差skipは従来どおり受理しない', async () => {
  const o = setupQ([rec('a', sq(cx, cz, 20))], { 'self-intersection': 1 }, [{ mesh: MESH, bbox: [cx + 200, cz + 200, cx + 220, cz + 220] }]);
  await assert.rejects(() => extractPlateau2025Existing(o), (e) => e.code === 'converter-skipped');
});
test('quarantine: 自己交差のみ+sidecar件数一致なら受理し、触れるタイルだけ未被覆にする', async () => {
  const q = { mesh: MESH, bbox: [cx, cz, cx + 20, cz + 20] };
  const base = await extractPlateau2025Existing({ ...setup([rec('a', sq(cx + 150, cz, 20))]), acceptConverterSkips: true });
  const o = setupQ([rec('a', sq(cx + 150, cz, 20))], { 'self-intersection': 1 }, [q]);
  const r = await extractPlateau2025Existing({ ...o, quarantineSelfIntersections: true });
  assert.equal(r.stats.quarantinedBuildings, 1);
  assert.ok(r.stats.quarantinedTiles >= 1);
  assert.ok(r.coveredTiles.size < base.coveredTiles.size);
  assert.ok(!r.coveredTiles.has(`${Math.floor(cx / 100)},${Math.floor(cz / 100)}`));
});
test('quarantine: 他理由の混在・件数不一致・sidecar不在は受理しない', async () => {
  const q = [{ mesh: MESH, bbox: [cx, cz, cx + 20, cz + 20] }];
  for (const [sk, items, side] of [[{ 'self-intersection': 1, 'no-footprint': 1 }, q, true], [{ 'self-intersection': 2 }, q, true], [{ 'self-intersection': 1 }, q, false]]) {
    const o = setupQ([rec('a', sq(cx, cz, 20))], sk, items, side);
    await assert.rejects(() => extractPlateau2025Existing({ ...o, quarantineSelfIntersections: true }), (e) => e.code === 'converter-skipped');
  }
});
test('quarantine: 隔離タイルの近傍候補は no-existing-coverage で保留になり新規にならない', async () => {
  const q = { mesh: MESH, bbox: [cx, cz, cx + 20, cz + 20] };
  const o = setupQ([rec('a', sq(cx + 250, cz + 250, 20))], { 'self-intersection': 1 }, [q]);
  const ex = await extractPlateau2025Existing({ ...o, quarantineSelfIntersections: true });
  const cand = { id: 'c1', polys: [[sq(cx + 60, cz + 60, 15)]] };
  const res = buildSupplement({ existing: ex, ctx: {}, candidates: [cand] });
  const rec1 = JSON.stringify(res);
  assert.match(rec1, /no-existing-coverage/);
  assert.doesNotMatch(rec1, /"decision":"new"/);
});

test('quarantine: 非有限・min>max・範囲外・巨大・規約不一致の矩形は受理しない', async () => {
  const bad = [
    [cx + 20, cz, cx, cz + 20],          // min>max
    [cx, cz, 1e9, cz + 20],              // 範囲外
    [cx, cz, cx + 5000, cz + 20],        // 2km超
    [cx, cz, cx + 20, null],             // 非有限
  ];
  for (const bb of bad) {
    const o = setupQ([rec('a', sq(cx, cz, 20))], { 'self-intersection': 1 }, [{ mesh: MESH, bbox: bb }]);
    await assert.rejects(() => extractPlateau2025Existing({ ...o, quarantineSelfIntersections: true }), (e) => e.code === 'converter-skipped');
  }
  const o = setupQ([rec('a', sq(cx, cz, 20))], { 'self-intersection': 1 }, [{ mesh: MESH, bbox: [cx, cz, cx + 20, cz + 20] }]);
  const f = o.jsonlPath.replace(/\.jsonl$/, '') + '.quarantine.json';
  const j = JSON.parse(fs.readFileSync(f, 'utf8')); j.coordinateConvention = 'other'; fs.writeFileSync(f, JSON.stringify(j));
  await assert.rejects(() => extractPlateau2025Existing({ ...o, quarantineSelfIntersections: true }), (e) => e.code === 'converter-skipped');
});

test('rectInUnion: 共有辺が浮動小数誤差(1e-9m)でずれた隣接メッシュ越しのtileも covered / 実際の隙間(1m)は未被覆のまま', () => {
  const t = { minX: -5800, maxX: -5600, minZ: -8800, maxZ: -8600 };
  const a = { minX: -6873, maxX: -5728.514, minZ: -9000, maxZ: -7000 };
  const bSeam = { minX: -5728.514 + 1e-9, maxX: -4583, minZ: -9000, maxZ: -7000 };
  const bGap = { minX: -5728.514 + 1, maxX: -4583, minZ: -9000, maxZ: -7000 };
  assert.equal(rectInUnion(t, [a, bSeam]), true);
  assert.equal(rectInUnion(t, [a, bGap]), false);
});
