import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { concatPreconverted, slimChunkDir } from '../tools/lib/preconverted-concat.js';

const mk = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pc-'));
const put = (d, g, ids, extra = {}) => {
  fs.writeFileSync(path.join(d, g + '.jsonl'), ids.map((id) => JSON.stringify({ id, fp: [[0, 0], [1, 0], [1, 1]] })).join('\n') + '\n');
  fs.writeFileSync(path.join(d, g + '.report.json'), JSON.stringify({ coordinateConvention: 'znorth-neg-v1', stats: { files: 1, buildingElements: ids.length, converted: ids.length, duplicateIds: 0, skipped: extra.skipped || {} } }));
};
test('連結: ID重複排除・skipped合算・報告照合', () => {
  const d = mk(), o = path.join(mk(), 'x.jsonl');
  put(d, 'a.gml', ['1', '2'], { skipped: { 'self-intersection': 1 } }); put(d, 'b.gml', ['2', '3']);
  const r = concatPreconverted({ preDir: d, gmlNames: ['a.gml', 'b.gml'], outJsonl: o });
  assert.equal(fs.readFileSync(o, 'utf8').trim().split('\n').length, 3);
  assert.equal(r.stats.duplicateIds, 1); assert.equal(r.stats.skipped['self-intersection'], 1); assert.equal(r.stats.converted, 3);
  assert.ok(fs.existsSync(o.replace('.jsonl', '.report.json')));
});
test('不足は黙って旧動作に戻さず停止 / 件数不一致は停止', () => {
  const d = mk(), o = path.join(mk(), 'x.jsonl'); put(d, 'a.gml', ['1']);
  assert.throws(() => concatPreconverted({ preDir: d, gmlNames: ['a.gml', 'zz.gml'], outJsonl: o }), /不足/);
  fs.writeFileSync(path.join(d, 'a.gml.report.json'), JSON.stringify({ stats: { converted: 5 } }));
  assert.throws(() => concatPreconverted({ preDir: d, gmlNames: ['a.gml'], outJsonl: o }), /不一致/);
});
test('slim: jsonl と gml のみ削除、overlay は残す', () => {
  const d = mk(); fs.mkdirSync(path.join(d, 'gml')); fs.mkdirSync(path.join(d, 'overlay'));
  fs.writeFileSync(path.join(d, 'existing-2025.jsonl'), 'x'.repeat(10)); fs.writeFileSync(path.join(d, 'gml', 'a.gml'), 'y'); fs.writeFileSync(path.join(d, 'overlay', 'manifest.json'), '{}');
  assert.ok(slimChunkDir(d) >= 11); assert.ok(!fs.existsSync(path.join(d, 'gml'))); assert.ok(fs.existsSync(path.join(d, 'overlay', 'manifest.json')));
});
