#!/usr/bin/env node
// Mission259: 公式CityGML(既存probeのZIP)をHTTP Rangeでメッシュ単位に取得→既存converterでJSONL化。再開可能。
// 使い方: node tools/shared-city/citygml-mesh-batch.mjs --out <dir> [--meshes a,b] [--max N] [--max-mb 500]
// 出力: <out>/<mesh>.jsonl と <out>/checkpoint.json。GMLは変換後に削除。合成データは使わない。
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
const ROOT = process.cwd();
const a = process.argv.slice(2);
const opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const out = path.resolve(opt('out', 'temp/citygml-jsonl'));
const only = opt('meshes') ? opt('meshes').split(',') : null;
const max = Number(opt('max', Infinity));
const maxBytes = Number(opt('max-mb', 600)) * 1048576;
const probe = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/reports/mission36k-citygml-zip-probe.json'), 'utf8'));
const url = probe.source.url;
const vintage = (url.match(/city_(\d{4})_/) || [])[1];
fs.mkdirSync(out, { recursive: true });
const cpPath = path.join(out, 'checkpoint.json');
const cp = fs.existsSync(cpPath) ? JSON.parse(fs.readFileSync(cpPath, 'utf8')) : { source: url, vintage, meshes: {} };
async function rng(s, e) {
  const r = await fetch(url, { headers: { range: `bytes=${s}-${e}`, 'accept-encoding': 'identity' }, signal: AbortSignal.timeout(120000) });
  if (r.status !== 206) throw new Error('Range HTTP ' + r.status);
  return Buffer.from(await r.arrayBuffer());
}
let done = 0, bytes = 0;
for (const e of probe.zip.buildingEntries) {
  const mesh = (path.basename(e.name).match(/(\d{8})/) || [])[1];
  if (!mesh || (only && !only.includes(mesh)) || cp.meshes[mesh]?.ok) continue;
  if (done >= max || bytes + e.compressedBytes > maxBytes) break;
  try {
    const h = await rng(e.localOffset, e.localOffset + 29);
    if (h.readUInt32LE(0) !== 0x04034b50) throw new Error('bad local header');
    const ds = e.localOffset + 30 + h.readUInt16LE(26) + h.readUInt16LE(28);
    const comp = await rng(ds, ds + e.compressedBytes - 1);
    const data = e.method === 8 ? zlib.inflateRawSync(comp) : comp;
    if (e.uncompressedBytes && data.length !== e.uncompressedBytes) throw new Error('size mismatch');
    const tmp = fs.mkdtempSync(path.join(out, 'gml-'));
    const gml = path.join(tmp, path.basename(e.name));
    fs.writeFileSync(gml, data);
    const jl = path.join(out, mesh + '.jsonl');
    const r = spawnSync('node', ['tools/mission36k-convert-citygml-runtime.mjs', '--input', gml, '--output', jl], { cwd: ROOT, encoding: 'utf8' });
    if (r.status !== 0) throw new Error('convert: ' + (r.stderr || '').slice(0, 200));
    const st = JSON.parse(r.stdout.slice(r.stdout.indexOf('{')) ).stats || {};
    cp.meshes[mesh] = { ok: true, gmlBytes: data.length, gmlSha256: crypto.createHash('sha256').update(data).digest('hex'), converted: st.converted, buildingElements: st.buildingElements, duplicateIds: st.duplicateIds, skipped: st.skipped, jsonlSha256: crypto.createHash('sha256').update(fs.readFileSync(jl)).digest('hex') };
    fs.rmSync(tmp, { recursive: true, force: true });
    done++; bytes += e.compressedBytes;
  } catch (err) { cp.meshes[mesh] = { ok: false, error: String(err.message || err) }; }
  fs.writeFileSync(cpPath, JSON.stringify(cp, null, 1));
}
const ok = Object.values(cp.meshes).filter((m) => m.ok);
cp.summary = { vintage, meshesOk: ok.length, meshesTotal: probe.zip.buildingEntries.length, buildings: ok.reduce((n, m) => n + (m.converted || 0), 0) };
fs.writeFileSync(cpPath, JSON.stringify(cp, null, 1));
console.log(JSON.stringify(cp.summary));
