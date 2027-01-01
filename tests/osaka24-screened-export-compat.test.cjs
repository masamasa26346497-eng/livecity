'use strict';
// #77 screened export 契約(livecity-supplement-export-v1)と #75 osaka24-local-overlay.js の互換、40,000棟超の分割。合成データのみ。
const test = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path'); const vm = require('node:vm');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'o24c-'));
let M; test.before(async () => {
  M = { synth: await import('../tools/shared-city/osaka24-synth-city-overlay.mjs'), split: await import('../tools/shared-city/osaka24-overlay-split.mjs'), exp: await import('../tools/supplement/export-city-overlay-json.mjs') };
});
const loadValidate = () => { const src = fs.readFileSync(path.join(__dirname, '../public/osaka24-local-overlay.js'), 'utf8'); const ctx = { window: {}, document: {} }; ctx.self = ctx.window; vm.createContext(ctx); vm.runInContext(src, ctx); return ctx.window.__osaka24LocalOverlayCore || ctx.window.Osaka24LocalOverlay || null; };

test('#77 export(fp のみ・高さ不明) を validate が受理し、全件 unknown 区分になる', () => {
  const core = loadValidate(); assert.ok(core && core.validate, 'validate が公開されていること');
  const d = tmp(), out = path.join(tmp(), 'e.json');
  const r = M.synth.buildSynthOverlay({ outDir: d, n: 3000, heights: 'none', exportPath: out, cwd: '/' });
  assert.equal(r.verify.ok, true); assert.equal(r.dupRemoved, 1);
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  const v = core.validate(doc); assert.equal(v.ok, true, v.error);
  assert.equal(v.records.length, doc.manifest.counts.buildings); assert.equal(v.counts.unknown, v.records.length);
  assert.equal(doc.publishable, false);
});
test('契約違反(publishable/axis/件数)は拒否', () => {
  const core = loadValidate(); const out = path.join(tmp(), 'e.json');
  M.synth.buildSynthOverlay({ outDir: tmp(), n: 500, exportPath: out, cwd: '/' });
  const base = () => JSON.parse(fs.readFileSync(out, 'utf8'));
  let d = base(); d.publishable = true; assert.equal(core.validate(d).ok, false);
  d = base(); d.manifest.coordinateConvention = 'znorth-pos'; assert.equal(core.validate(d).ok, false);
  d = base(); d.manifest.counts.buildings += 1; assert.equal(core.validate(d).ok, false);
});
test('40,000棟超は1ファイルを拒否し、分割すれば各partが受理・合計一致・座標無変更', () => {
  const core = loadValidate(); const d = tmp(), out = path.join(tmp(), 'big.json');
  const r = M.synth.buildSynthOverlay({ outDir: d, n: 45000, exportPath: out, cwd: '/' });
  const big = JSON.parse(fs.readFileSync(out, 'utf8'));
  const vb = core.validate(big); assert.equal(vb.ok, false); assert.match(vb.error, /上限/);
  const o = path.join(tmp(), 'parts'); const s = M.split.splitOverlay({ dir: d, outDir: o, max: 20000, cwd: '/' });
  assert.ok(s.parts.length >= 3); assert.equal(s.total, r.verify.buildings);
  const ids = new Set(); let fpSum = 0;
  for (const p of s.parts) { const doc = JSON.parse(fs.readFileSync(path.join(o, p.name), 'utf8')); const v = core.validate(doc); assert.equal(v.ok, true, v.error); assert.ok(v.records.length <= 40000); for (const x of v.records) { assert.ok(!ids.has(x.id)); ids.add(x.id); } fpSum += v.records.length; }
  assert.equal(ids.size, s.total); assert.equal(fpSum, s.total);
  // 座標は元と同一(補正なし)
  const orig = new Map(); for (const t of Object.values(big.tiles)) for (const b of t.buildings) orig.set(b.id, JSON.stringify(b.fp));
  const p1 = JSON.parse(fs.readFileSync(path.join(o, s.parts[0].name), 'utf8')); for (const t of Object.values(p1.tiles)) for (const b of t.buildings.slice(0, 50)) assert.equal(JSON.stringify(b.fp), orig.get(b.id));
});
test('分割: 単一タイルが上限超なら分割不能、上限は40000以下、既存出力先は上書き禁止', () => {
  assert.throws(() => M.split.planSplit([{ tx: 0, tz: 0, file: 'a', count: 10 }], 5), /分割不能/);
  const d = tmp(); M.synth.buildSynthOverlay({ outDir: d, n: 300, cwd: '/' });
  assert.throws(() => M.split.splitOverlay({ dir: d, outDir: tmp(), max: 50000, cwd: '/' }), /--max/);
  const o = tmp(); fs.writeFileSync(path.join(o, 'x'), '1'); assert.throws(() => M.split.splitOverlay({ dir: d, outDir: o, max: 100, cwd: '/' }), /上書き禁止/);
});
