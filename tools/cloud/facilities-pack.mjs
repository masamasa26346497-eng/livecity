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

// Mission 238A: 建物写真索引(3ファイルのみ)を allowlist でコピーする。derived/ の他ファイル(google-places-*-mapping 等)は載せない。fail-closed。
const PHOTO_REL = 'map-data/osaka-city/derived';
export const PHOTO_FILES = ['building-photo-index.json', 'photo-dates.json', 'photo-review.json'];
const PHOTO_MAX_BYTES = { 'building-photo-index.json': 12e6, 'photo-dates.json': 1e6, 'photo-review.json': 1e6 };
export function copyPhotoIndex(publicDir, outDir) {
  const src = path.join(publicDir, PHOTO_REL);
  const dst = path.join(outDir, PHOTO_REL);
  const parsed = {};
  for (const n of PHOTO_FILES) {
    if (path.basename(n) !== n) throw new Error('photo: 不正なファイル名 ' + n);
    const f = path.join(src, n);
    if (!fs.existsSync(f)) throw new Error('photo: ' + n + ' がありません');
    const size = fs.statSync(f).size;
    if (size === 0 || size > PHOTO_MAX_BYTES[n]) throw new Error(`photo: ${n} の容量が範囲外 (${size})`);
    try { parsed[n] = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { throw new Error('photo: ' + n + ' が JSON として不正'); }
  }
  const idx = parsed['building-photo-index.json'], dates = parsed['photo-dates.json'], rv = parsed['photo-review.json'];
  const isObj = (o) => o && typeof o === 'object' && !Array.isArray(o);
  if (!isObj(idx) || !Array.isArray(idx.records) || idx.records.length === 0 || !isObj(idx.byCanonicalId) || !isObj(idx.policy) || !Array.isArray(idx.sources)) throw new Error('photo: building-photo-index.json の構造が不正');
  if (!isObj(dates) || !isObj(dates.dates)) throw new Error('photo: photo-dates.json の構造が不正');
  if (!isObj(rv) || !Array.isArray(rv.holds) || !Array.isArray(rv.adds)) throw new Error('photo: photo-review.json の構造が不正');
  fs.mkdirSync(dst, { recursive: true });
  let bytes = 0;
  for (const n of PHOTO_FILES) { fs.copyFileSync(path.join(src, n), path.join(dst, n)); bytes += fs.statSync(path.join(dst, n)).size; }
  return { files: PHOTO_FILES.length, records: idx.records.length, byCanonicalId: Object.keys(idx.byCanonicalId).length, bytes };
}

// Mission 236B/238A: 成果物の混入検査。map-data は原則禁止だが、施設 allowlist 配下と写真索引の3ファイルだけは許可する。
const FORBIDDEN = /osaka_3d_buildings|[\\/]map-data[\\/]|mission3[78]h?-3dtiles|mission38e-3dtiles|\.local\.json$/;
export function findForbidden(files, outDir) {
  const allowRoot = path.join(outDir, REL) + path.sep;
  const photoRoot = path.join(outDir, PHOTO_REL) + path.sep;
  return files.filter((f) => {
    if (!FORBIDDEN.test(f)) return false;
    if (/\.local\.json$/.test(f)) return true;
    if (f.startsWith(photoRoot)) return PHOTO_FILES.indexOf(f.slice(photoRoot.length)) < 0;
    if (f.startsWith(allowRoot)) return /osaka_3d_buildings|mission3[78]h?-3dtiles|mission38e-3dtiles/.test(f.slice(allowRoot.length));
    return true;
  });
}

// Mission 250: 同一オリジン静的資産 osaka24.bin(遠景ビン)の検査。存在する場合のみ厳格検査し、不合格ならビルド失敗(fail-closed)。無ければ {present:false}(偽データは作らない)。
export async function checkSharedBin(outDir) {
  const f = path.join(outDir, 'osaka24.bin');
  if (!fs.existsSync(f)) return { present: false };
  const { verifyBin } = await import('../shared-city/osaka24-connect.mjs');
  const v = verifyBin(fs.readFileSync(f));
  if (v.problems.length) throw new Error('osaka24.bin が不合格: ' + v.problems.join(' / '));
  return { present: true, count: v.count, bytes: v.bytes };
}
