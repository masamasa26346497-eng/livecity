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


// ---- 狭い追加探索（読み取り専用・深さ<=2・件数上限・名前とstatのみ。ファイル内容は SMALL_FILES 以外開かない）----
const MAX_ENTRIES = 200;
const SUMI_RE = /sumiyoshi|住吉|27120|27121|27122/i; // 住吉区27120・東住吉27121・平野27122（名前一致のみ。内容は見ない）
function listNames(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).slice(0, MAX_ENTRIES)
      .map((e) => ({ name: e.name, type: e.isDirectory() ? 'dir' : e.isFile() ? 'file' : 'other' }));
  } catch { return null; }
}
// ward ディレクトリが空/欠落に見えるとき、内側2階層までで source.json/tileset.json/tiles を探す。
export function probeEmptyWard(dir) {
  const found = { entries: null, nestedWardLike: [], emptyStub: false };
  const top = listNames(dir);
  found.entries = top ? top.length : 'unreadable';
  found.emptyStub = Array.isArray(top) && top.length === 0;
  const walk = (base, rel, depth) => {
    if (depth > 2) return;
    for (const e of listNames(base) || []) {
      if (e.type !== 'dir') continue;
      const sub = path.join(base, e.name); const r = rel ? `${rel}/${e.name}` : e.name;
      const has = ['source.json', 'build-report.json', 'tileset.json'].filter((f) => fs.existsSync(path.join(sub, f)));
      if (has.length || ['tiles', 'attrs', 'ids', 'lod'].includes(e.name)) found.nestedWardLike.push({ rel: r, has });
      walk(sub, r, depth + 1);
    }
  };
  walk(dir, '', 1);
  return found;
}
// root 直下と pc23 直下、および root の兄弟(LiveCity*)から、住吉系の名前を持つ候補ディレクトリを名前だけで列挙。
export function probeSumiyoshiLocations(root) {
  const hits = [];
  const scan = (base, rel) => {
    for (const e of listNames(base) || []) {
      if (e.type === 'dir' && SUMI_RE.test(e.name)) {
        const sub = path.join(base, e.name);
        const has = ['source.json', 'build-report.json', 'verify-report.json', 'tileset.json'].filter((f) => fs.existsSync(path.join(sub, f)));
        hits.push({ rel: rel ? `${rel}/${e.name}` : e.name, has, entries: (listNames(sub) || []).length });
      }
    }
  };
  scan(root, '<root>'); scan(path.join(root, 'pc23'), '<root>/pc23');
  const parent = path.dirname(root); const siblings = [];
  for (const e of listNames(parent) || []) {
    if (e.type === 'dir' && /livecity|3dtiles/i.test(e.name) && path.join(parent, e.name) !== root) {
      const sub = path.join(parent, e.name); siblings.push({ name: e.name, sumiyoshiLike: (listNames(sub) || []).filter((x) => SUMI_RE.test(x.name)).map((x) => x.name) });
    }
  }
  return { hits, siblingLiveCityDirs: siblings.slice(0, 20) };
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
  const emptyWards = names.filter((n) => !wards[n].hasDirs.tileset && !wards[n].hasDirs.tiles && Object.values(wards[n].files).every((v) => v === 'missing'));
  const probes = {};
  for (const n of emptyWards) probes[n] = probeEmptyWard(path.join(root, ...n.split('/')));
  const sum = (k) => names.reduce((a, n) => a + (Number(wards[n].source?.buildings ?? wards[n]['build-report']?.buildings) || 0), 0);
  return {
    root: '<root>', readOnly: true, wardDirs: names.length,
    baselineCounts: names.reduce((a, n) => ((a[wards[n].baseline.status] = (a[wards[n].baseline.status] || 0) + 1), a), {}),
    totalBuildingsInBaselineTiles: sum(),
    emptyWardDirs: emptyWards,
    emptyWardProbe: probes,
    sumiyoshiLocationProbe: emptyWards.length ? probeSumiyoshiLocations(root) : 'not-needed',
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
