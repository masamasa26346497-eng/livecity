#!/usr/bin/env node
// 読み取り専用 inventory: LiveCity-3DTiles-Out-24 配下の source.json / build-report.json / verify-report.json
// だけを読み、区ごとの基準年・件数を集計する。タイル・GLB・attrs・ids は開かない。ファイルを書き換え/移動/送信しない。
// 出力に絶対パスと建物形状は含めない（ルートは "<root>"、区は相対名のみ）。
// 使い方: node tools/supplement/inventory-local.mjs [--root <dir>] [--out <summary.json>]
//   --root 省略時は %LOCALAPPDATA%\LiveCity-3DTiles-Out-24（Windows）。--out 省略時は標準出力のみ。
import fs from 'node:fs';
import path from 'node:path';

const SMALL = 2 * 1024 * 1024; // これを超える JSON は読まない（形状データ混入の防止）
const SMALL_FILES = ['source.json', 'build-report.json', 'verify-report.json'];
const ONLY_SCALARS_KEYS = ['mission', 'wardId', 'wardCode', 'generatedAt', 'tiles', 'buildings', 'sourceBuildings',
  'uniqueCanonicalIds', 'skipped', 'heightFallbacks', 'glbBytes'];

export function readSmallJson(file) {
  try {
    const st = fs.statSync(file);
    if (!st.isFile() || st.size > SMALL) return { error: st.size > SMALL ? 'too-large' : 'not-file' };
    return { data: JSON.parse(fs.readFileSync(file, 'utf8')) };
  } catch (e) { return { error: e.code === 'ENOENT' ? 'missing' : 'unreadable' }; }
}

// 基準年の推定: source 内の文字列から PLATEAU の年を拾う。2025 が見つからなければ「2025未確認」。
export function detectBaseline(sourceJson) {
  const text = JSON.stringify(sourceJson ?? {});
  const years = new Set();
  for (const m of text.matchAll(/(?:PLATEAU|plateau)[^"]{0,40}?(20\d\d)|(20\d\d)[^"]{0,10}?LOD\d/g)) years.add(m[1] || m[2]);
  for (const m of text.matchAll(/-(20\d\d)\b/g)) years.add(m[1]);
  const list = [...years].sort();
  const status = list.includes('2025') ? 'plateau-2025-claimed'
    : list.includes('2024') ? 'plateau-2024-only(2025未確認)' : 'unknown';
  return { years: list, status };
}

function pick(obj, keys) {
  const out = {};
  for (const k of keys) if (obj && typeof obj[k] !== 'object' && obj[k] !== undefined) out[k] = obj[k];
  return out;
}

export function inventoryWard(dir) {
  const rec = { files: {}, hasDirs: {} };
  for (const d of ['attrs', 'ids', 'lod', 'tiles']) rec.hasDirs[d] = fs.existsSync(path.join(dir, d));
  rec.hasDirs.tileset = fs.existsSync(path.join(dir, 'tileset.json'));
  let src;
  for (const f of SMALL_FILES) {
    const r = readSmallJson(path.join(dir, f));
    rec.files[f] = r.error ? r.error : 'ok';
    if (r.data) {
      if (f === 'source.json') src = r.data;
      const totals = r.data.totals && typeof r.data.totals === 'object' ? r.data.totals : {};
      Object.assign(rec, { [f.replace('.json', '')]: { ...pick(r.data, ONLY_SCALARS_KEYS), ...pick(totals, ONLY_SCALARS_KEYS) } });
    }
  }
  rec.baseline = detectBaseline(src);
  rec.note = '2024由来タイルの変換成功は「現況欠損0棟」を意味しない。2025版との差は補完候補ではない。';
  return rec;
}

export function inventory(root) {
  const wards = {};
  const visit = (base, rel) => {
    for (const e of fs.readdirSync(base, { withFileTypes: true })) {
      if (!e.isDirectory() || !/-a\d+$/.test(e.name)) continue;
      wards[path.posix.join(rel, e.name)] = inventoryWard(path.join(base, e.name));
    }
  };
  visit(root, '');
  const pc23 = path.join(root, 'pc23');
  if (fs.existsSync(pc23)) visit(pc23, 'pc23');
  const names = Object.keys(wards);
  const sum = (k) => names.reduce((a, n) => a + (Number(wards[n].source?.buildings ?? wards[n]['build-report']?.buildings) || 0), 0);
  return {
    root: '<root>', readOnly: true, wardDirs: names.length,
    baselineCounts: names.reduce((a, n) => ((a[wards[n].baseline.status] = (a[wards[n].baseline.status] || 0) + 1), a), {}),
    totalBuildingsInBaselineTiles: sum(),
    supplementCandidates: 'not-measured', plateau2025Coverage: 'not-verified',
    wards,
  };
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('inventory-local.mjs')) {
  const a = process.argv.slice(2);
  const arg = (n) => { const i = a.indexOf(n); return i >= 0 ? a[i + 1] : undefined; };
  const root = arg('--root') || (process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'LiveCity-3DTiles-Out-24'));
  if (!root || !fs.existsSync(root)) { console.error('root が見つかりません。--root <dir> を指定してください。'); process.exit(2); }
  const out = JSON.stringify(inventory(root), null, 2);
  if (arg('--out')) { const o = path.resolve(arg('--out')); fs.mkdirSync(path.dirname(o), { recursive: true }); fs.writeFileSync(o, out + '\n'); }
  console.log(out);
}
