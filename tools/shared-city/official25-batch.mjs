#!/usr/bin/env node
// Mission260: 公式2025 LOD1 3D Tiles(24区)を区ごとに b3dm-footprints で抽出(再開可能)し、2024 CityGML JSONL との ID 差分を区別集計する。
//   node tools/shared-city/official25-batch.mjs --out temp/o25 --draco /tmp/dr [--ids24 temp/all24.jsonl] [--wards 27127,27128] [--report docs/mission260/ward-diff.json]
import fs from 'node:fs'; import path from 'node:path'; import { spawnSync } from 'node:child_process'; import readline from 'node:readline';
const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const out = path.resolve(opt('out', 'temp/o25')); fs.mkdirSync(out, { recursive: true });
const src = fs.readFileSync(new URL('../../public/mission256-official-lod1.js', import.meta.url), 'utf8');
const wards = [...src.matchAll(/\['(\d{5})', '([^']+)', u\('([^']+)', '\d{5}', '([^']+)'\)\]/g)].map((m) => ({ code: m[1], name: m[2], url: `https://assets.cms.plateau.reearth.io/assets/${m[3]}/27100_osaka-shi_city_2025_citygml_1_op_bldg_3dtiles_${m[1]}_${m[4]}_lod1/tileset.json` }));
const only = opt('wards') ? opt('wards').split(',') : null; const cp = path.join(out, 'checkpoint.json'); const C = fs.existsSync(cp) ? JSON.parse(fs.readFileSync(cp, 'utf8')) : {};
for (const w of wards) { if ((only && !only.includes(w.code)) || C[w.code]?.ok) continue; const f = path.join(out, w.code + '.jsonl');
  const r = spawnSync('node', [path.resolve(path.dirname(new URL(import.meta.url).pathname), 'b3dm-footprints.mjs'), '--tileset', w.url, '--out', f, '--draco', opt('draco', 'node_modules')], { encoding: 'utf8', maxBuffer: 1 << 26 });
  try { const st = JSON.parse(r.stdout.trim().split('\n').pop()); C[w.code] = { ok: r.status === 0 && st.failed === 0, name: w.name, ...st }; } catch { C[w.code] = { ok: false, name: w.name, error: (r.stderr || '').slice(0, 200) }; }
  fs.writeFileSync(cp, JSON.stringify(C, null, 1)); console.error(w.code, w.name, JSON.stringify(C[w.code])); }
const ids24 = opt('ids24');
if (ids24) {
  const by24 = new Map(), ward24 = new Map(); // id -> ward は 2024 JSONL に ward 文字列が空のため区別は2025側の区で持つ
  const rl = readline.createInterface({ input: fs.createReadStream(ids24) }); for await (const l of rl) if (l) by24.set(JSON.parse(l).id, 1);
  const seen25 = new Set(), rep = { schema: 'livecity.official25-vs-2024/1', note: '2025 LOD1(b3dm)の建物IDを2024 CityGML JSONL のIDと照合。概形は approx(下端頂点の凸包)。権利は個別確認まで私的検証。', wards: {} };
  for (const w of wards) { const f = path.join(out, w.code + '.jsonl'); if (!fs.existsSync(f)) { rep.wards[w.code] = { name: w.name, status: 'unchecked' }; continue; }
    let n = 0, in24 = 0; const only25 = []; const rl2 = readline.createInterface({ input: fs.createReadStream(f) });
    for await (const l of rl2) { if (!l) continue; const b = JSON.parse(l); n++; seen25.add(b.id); if (by24.has(b.id)) in24++; else only25.push({ id: b.id, h: b.h, mh: b.mh, fp: b.fp.length }); }
    rep.wards[w.code] = { name: w.name, status: 'checked', official2025: n, idIn2024: in24, only2025: only25.length, only2025Sample: only25.slice(0, 5) }; }
  rep.only2024AcrossAllChecked = [...by24.keys()].filter((id) => !seen25.has(id)).length; rep.note2 = 'only2024 は未取得区を含むため、全区 checked のときのみ意味がある';
  rep.allChecked = Object.values(rep.wards).every((x) => x.status === 'checked');
  fs.mkdirSync(path.dirname(path.resolve(opt('report', path.join(out, 'diff.json')))), { recursive: true }); fs.writeFileSync(opt('report', path.join(out, 'diff.json')), JSON.stringify(rep, null, 1)); console.log(JSON.stringify({ allChecked: rep.allChecked, only2024: rep.only2024AcrossAllChecked }));
}
