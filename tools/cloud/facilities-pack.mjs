// Mission 236A: クラウド成果物へ施設データを厳格 allowlist でコピーする(map-data 全体は載せない)。
// 載せるもの: ward-manifest.json / wards/{manifest記載の24区}.json / facilities-startup.json / metadata.json のみ。
// facilities.json(約44MB の全件統合版)は 37G が使わないので載せない。fail-closed。
import fs from 'node:fs';
import path from 'node:path';

const REL = 'map-data/osaka-city/facilities';
const SAFE_URL = /^wards\/[a-z0-9_-]+\.json$/;

export function copyFacilities(publicDir, outDir) {
  const src = path.join(publicDir, REL);
  const dst = path.join(outDir, REL);
  const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
  if (!fs.existsSync(path.join(src, 'ward-manifest.json'))) throw new Error('facilities: ward-manifest.json がありません');
  const m = read(path.join(src, 'ward-manifest.json'));
  if (!Array.isArray(m.wards) || m.wards.length !== 24 || m.wardCount !== 24) throw new Error('facilities: manifest が 24 区ではありません');
  const files = ['ward-manifest.json'];
  const seen = new Set();
  let total = 0;
  for (const w of m.wards) {
    if (!w || typeof w.url !== 'string' || !SAFE_URL.test(w.url) || seen.has(w.url)) throw new Error('facilities: 不正/重複 URL ' + (w && w.url));
    seen.add(w.url);
    const f = path.join(src, w.url);
    if (!fs.existsSync(f)) throw new Error('facilities: 区ファイル欠落 ' + w.url);
    const j = read(f);
    if (!Array.isArray(j.records) || j.records.length !== w.recordCount) throw new Error(`facilities: ${w.url} 件数不一致 manifest=${w.recordCount} 実=${j.records && j.records.length}`);
    total += j.records.length;
    files.push(w.url);
  }
  if (total !== m.sourceRecordCount) throw new Error(`facilities: 総件数不一致 ${total} != ${m.sourceRecordCount}`);
  for (const n of ['facilities-startup.json', 'metadata.json']) if (fs.existsSync(path.join(src, n))) files.push(n);
  let bytes = 0;
  for (const rel of files) {
    const to = path.join(dst, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(src, rel), to);
    bytes += fs.statSync(to).size;
  }
  return { files: files.length, wards: m.wards.length, records: total, bytes };
}

// Mission 236B: 成果物の混入検査。map-data は原則禁止だが、236A の施設 allowlist 配下(REL)だけは許可する。
// (236A は copyFacilities を足しただけで、この検査が map-data/ を一律禁止していたためビルドが失敗していた)
const FORBIDDEN = /osaka_3d_buildings|[\\/]map-data[\\/]|mission3[78]h?-3dtiles|mission38e-3dtiles|\.local\.json$/;
export function findForbidden(files, outDir) {
  const allowRoot = path.join(outDir, REL) + path.sep;
  return files.filter((f) => FORBIDDEN.test(f) && !(f.startsWith(allowRoot) && !/\.local\.json$/.test(f) && !/osaka_3d_buildings|mission3[78]h?-3dtiles|mission38e-3dtiles/.test(f.slice(allowRoot.length))));
}
