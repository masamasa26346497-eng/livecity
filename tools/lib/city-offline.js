// tools/lib/city-offline.js [Issue #77 / 全市オフライン一括補完: 入力の準備(ZIP展開・候補の空間索引)]
// 形状は temp/ 配下のみ。ネットワーク・有料API・秘密を使わない。再開可能(サイズ/マーカー一致ならスキップ)。
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { spawnSync } from 'node:child_process';

export const CELL = 0.01; // 度。索引セルの一辺(約1km)
const cellOf = (v) => Math.floor(v / CELL);
export const cellFile = (dir, ix, iy) => path.join(dir, `c_${ix}_${iy}.ndjson`);

/** GeoJSON geometry の WGS84 bbox。不正なら null。 */
export function geomBbox(g) {
  if (!g || !g.coordinates) return null;
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  const walk = (x) => { if (typeof x[0] === 'number') { if (!Number.isFinite(x[0]) || !Number.isFinite(x[1])) return; a = Math.min(a, x[0]); c = Math.max(c, x[0]); b = Math.min(b, x[1]); d = Math.max(d, x[1]); } else for (const y of x) walk(y); };
  try { walk(g.coordinates); } catch { return null; }
  return a <= c && b <= d ? [a, b, c, d] : null;
}
export const bboxHit = (p, q) => p[0] <= q[2] && p[2] >= q[0] && p[1] <= q[3] && p[3] >= q[1];

/** 改行区切りGeoJSON Feature(geojsonseq。RS文字 0x1e 付きも許容)を1パスでセル別ndjsonへ。メモリは bufLines 行まで。 */
export async function indexCandidates({ file, dir, bufLines = 50000, region = null }) {
  const marker = path.join(dir, '_index.done.json'), st = fs.statSync(file);
  const sig = { size: st.size, mtimeMs: Math.round(st.mtimeMs), cell: CELL };
  try { const m = JSON.parse(fs.readFileSync(marker, 'utf8')); if (m.sig.size === sig.size && m.sig.mtimeMs === sig.mtimeMs && m.sig.cell === sig.cell) return { ...m.stats, resumed: true }; } catch {}
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  const stats = { lines: 0, features: 0, invalid: 0, noGeometry: 0, outsideRegion: 0, cells: 0 };
  const buf = new Map(); let held = 0; const seen = new Set();
  const flush = () => { for (const [k, v] of buf) { const [ix, iy] = k.split('_'); fs.appendFileSync(cellFile(dir, ix, iy), v.join('\n') + '\n'); seen.add(k); } buf.clear(); held = 0; };
  const rl = readline.createInterface({ input: fs.createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity });
  for await (let line of rl) {
    line = line.replace(/^\u001e/, '').trim(); if (!line) continue; stats.lines++;
    let f; try { f = JSON.parse(line); } catch { stats.invalid++; continue; }
    if (!f || f.type !== 'Feature') { stats.invalid++; continue; }
    const bb = geomBbox(f.geometry); if (!bb) { stats.noGeometry++; continue; }
    if (region && !bboxHit(bb, region)) { stats.outsideRegion++; continue; }
    stats.features++;
    const s = JSON.stringify(f);
    for (let ix = cellOf(bb[0]); ix <= cellOf(bb[2]); ix++) for (let iy = cellOf(bb[1]); iy <= cellOf(bb[3]); iy++) { const k = `${ix}_${iy}`; (buf.get(k) || buf.set(k, []).get(k)).push(s); held++; }
    if (held >= bufLines) flush();
  }
  flush(); stats.cells = seen.size;
  fs.writeFileSync(marker, JSON.stringify({ sig, stats }));
  return stats;
}

/** bbox[w,s,e,n] に触れる Feature を(id重複排除して)返す。 */
export function queryIndex(dir, bbox) {
  const out = [], ids = new Set();
  for (let ix = cellOf(bbox[0]); ix <= cellOf(bbox[2]); ix++) for (let iy = cellOf(bbox[1]); iy <= cellOf(bbox[3]); iy++) {
    const f = cellFile(dir, ix, iy); if (!fs.existsSync(f)) continue;
    for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
      if (!line) continue; const ft = JSON.parse(line), bb = geomBbox(ft.geometry);
      if (!bb || !bboxHit(bb, bbox)) continue;
      const id = ft.id ?? ft.properties?.id; if (id != null) { if (ids.has(String(id))) continue; ids.add(String(id)); }
      out.push(ft);
    }
  }
  return out;
}

/** ZIPエントリ一覧(unzip -Z1)。 */
export function listZip(zip) {
  const r = spawnSync('unzip', ['-Z1', zip], { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.error || r.status !== 0) throw new Error('unzip -Z1 failed (unzip が必要): ' + (r.error?.code ?? r.status));
  return new Set(r.stdout.split('\n').filter(Boolean));
}

/** lock の bldg エントリのうち meshes に該当するものを、ZIPから1回ずつ cacheDir へ展開(サイズ一致なら再開スキップ)。 */
export function extractMeshes({ zip, lock, meshes, cacheDir, entries = listZip(zip), spawn = spawnSync }) {
  fs.mkdirSync(cacheDir, { recursive: true });
  const want = new Set(meshes), sel = lock.entries.filter((e) => e.kind === 'bldg' && want.has(e.mesh));
  const res = { requested: want.size, inLock: new Set(sel.map((e) => e.mesh)).size, extracted: 0, skippedResume: 0, missingInZip: [], sizeMismatch: [], bytes: 0 };
  for (const e of sel) {
    const dest = path.join(cacheDir, path.basename(e.name));
    if (fs.existsSync(dest) && fs.statSync(dest).size === e.uncompressedBytes) { res.skippedResume++; continue; }
    if (!entries.has(e.name)) { res.missingInZip.push(e.mesh); continue; }
    const tmp = dest + '.part', fd = fs.openSync(tmp, 'w');
    const r = spawn('unzip', ['-p', zip, e.name], { stdio: ['ignore', fd, 'inherit'] }); fs.closeSync(fd);
    if (r.error || r.status !== 0) { fs.rmSync(tmp, { force: true }); throw new Error('unzip -p failed: ' + e.mesh); }
    if (fs.statSync(tmp).size !== e.uncompressedBytes) { fs.rmSync(tmp, { force: true }); res.sizeMismatch.push(e.mesh); continue; }
    fs.renameSync(tmp, dest); res.extracted++; res.bytes += e.uncompressedBytes;
  }
  return res;
}
