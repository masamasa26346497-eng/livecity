// Issue #75 第6段階: ローカルPC(Windows/Linux)に既にある 24区の変換済み成果物を「移動・アップロード・再生成せず」棚卸しする読み取り専用ツール。
//   node tools/shared-city/inventory-local.mjs [--tiles-root <dir>] [--layers-root <dir>] [--lod0-root <dir>] [--json <out.json>]
// 既定: %LOCALAPPDATA%\LiveCity-3DTiles-Out-24 / LiveCity-MapLayers-Out-24 / LiveCity-3DTiles-LOD0-24 (Windows)。
// 約束: ネットワークなし / 書込みは --json の出力ファイルだけ / GLB等の中身は読まない(stat のみ) / 絶対パス・ユーザー名・ホスト名を出力しない
//       (出力は "<TILES_ROOT>/osaka-xxx/..." の相対ラベルのみ) / 秘密情報を読まない / 権利ゲートは変更しない。
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { fileURLToPath } from 'node:url';

export const REPORTED = { rootManifest: { buildings: 574213, tiles: 1097, where: 'public/map-data/osaka-city/buildings/manifest.json(旧タイル root manifest の記録値)' },
  classified: { buildings: 574112, tiles: 1096, where: 'data/reports/building-ward-classification.json(N03 区ポリゴン点内判定後の分類値。raw 584,490 = 574,112 + 未分類 10,378)' },
  note: '差 101 棟 / 1 タイルの理由は、読み取った repo 内の文書には明記が無い(推測しない)。PC 上の実数で再確認する。' };

const readJsonSafe = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const isDir = (d) => { try { return fs.statSync(d).isDirectory(); } catch { return false; } };
function sizeOf(d) { let bytes = 0, files = 0; const st = [d]; while (st.length) { const c = st.pop(); let es; try { es = fs.readdirSync(c, { withFileTypes: true }); } catch { continue; } for (const e of es) { const p = path.join(c, e.name); if (e.isSymbolicLink()) continue; if (e.isDirectory()) st.push(p); else { try { bytes += fs.statSync(p).size; files++; } catch {} } } } return { bytes, files }; }
const redact = (msg) => String(msg).replace(/[A-Za-z]:\\[^\s"']*/g, '<path>').replace(/\/(home|Users|root)\/[^\s"']*/g, '<path>');

export function defaultRoots(env = process.env) {
  const la = env.LOCALAPPDATA || (env.HOME ? path.join(env.HOME, '.local', 'share') : os.homedir());
  return { tiles: path.join(la, 'LiveCity-3DTiles-Out-24'), layers: path.join(la, 'LiveCity-MapLayers-Out-24'), lod0: path.join(la, 'LiveCity-3DTiles-LOD0-24') };
}

/** ward ディレクトリを探す: <root>/<ward>-a<attempt>(45D) / <root>/<ward>(45I) / <root>/<ward>/layers。tileset.json の extras から件数を読む。 */
export function inventoryRoots({ tiles, layers, lod0 }) {
  const out = { schema: 'livecity-local-inventory/1', readOnly: true, noNetwork: true, reported: REPORTED, roots: {}, wards: {}, totals: {}, gaps: [] };
  const marker = (root, name) => { const j = readJsonSafe(path.join(root, name)); return j ? { present: true, schema: j.schema || null } : { present: false }; };
  out.roots.tiles = tiles && isDir(tiles) ? { label: '<TILES_ROOT>', exists: true, marker45d: marker(tiles, '.livecity-45d-root.json'), size: sizeOf(tiles) } : { label: '<TILES_ROOT>', exists: false };
  out.roots.layers = layers && isDir(layers) ? { label: '<LAYERS_ROOT>', exists: true, marker45i: marker(layers, '.livecity-45i-layers.json'), size: sizeOf(layers) } : { label: '<LAYERS_ROOT>', exists: false };
  out.roots.lod0 = lod0 && isDir(lod0) ? { label: '<LOD0_ROOT>', exists: true, size: sizeOf(lod0) } : { label: '<LOD0_ROOT>', exists: false };
  const W = (id) => (out.wards[id] = out.wards[id] || { id });
  if (out.roots.tiles.exists) for (const e of fs.readdirSync(tiles, { withFileTypes: true })) {
    if (!e.isDirectory() || e.name.startsWith('.')) continue;
    const m = /^(.+?)(?:-a(\d+))?$/.exec(e.name); const ts = readJsonSafe(path.join(tiles, e.name, 'tileset.json')); if (!ts) continue;
    const w = W(m[1]), ex = ts.extras || {}; const sz = sizeOf(path.join(tiles, e.name));
    const tilesDir = path.join(tiles, e.name, 'tiles'); const glb = isDir(tilesDir) ? fs.readdirSync(tilesDir).filter((f) => f.endsWith('.glb')).length : null;
    const prev = w.tiles; const cand = { label: `<TILES_ROOT>/${e.name}`, attempt: m[2] ? +m[2] : null, buildings: ex.buildings ?? null, tilesInManifest: ex.tiles ?? null, glbFiles: glb, bytes: sz.bytes, files: sz.files, dataset: ex.dataset || null, hasIds: isDir(path.join(tiles, e.name, 'ids')), hasLod: isDir(path.join(tiles, e.name, 'lod')), hasSource: fs.existsSync(path.join(tiles, e.name, 'source.json')), hasBuildReport: fs.existsSync(path.join(tiles, e.name, 'build-report.json')) };
    if (!prev || (cand.attempt || 0) >= (prev.attempt || 0)) w.tiles = cand; // 同一区の複数 attempt は最新を採用(他は件数のみ)
    w.attempts = (w.attempts || 0) + 1;
  }
  if (out.roots.layers.exists) for (const e of fs.readdirSync(layers, { withFileTypes: true })) {
    if (!e.isDirectory() || e.name.startsWith('.')) continue; const ld = path.join(layers, e.name, 'layers'); const rep = readJsonSafe(path.join(ld, 'layers-report.json')); if (!rep) continue;
    const have = fs.readdirSync(ld).filter((f) => /^(roads|waterways|parks|railways|labels|layers-report)\.json$/.test(f));
    W(e.name).layers = { label: `<LAYERS_ROOT>/${e.name}/layers`, files: have, counts: rep.counts || rep.layers || null, convention: rep.coordinateConvention || null, bytes: sizeOf(ld).bytes };
  }
  if (out.roots.lod0.exists) for (const e of fs.readdirSync(lod0, { withFileTypes: true })) { if (e.isDirectory() && fs.existsSync(path.join(lod0, e.name, 'tileset.json'))) W(e.name).lod0 = { label: `<LOD0_ROOT>/${e.name}`, bytes: sizeOf(path.join(lod0, e.name)).bytes }; }
  const ws = Object.values(out.wards); const sum = (f) => ws.reduce((s, w) => s + (f(w) || 0), 0);
  out.totals = { wardsWithTiles: ws.filter((w) => w.tiles).length, wardsWithLayers: ws.filter((w) => w.layers).length, wardsWithLod0: ws.filter((w) => w.lod0).length, buildingsInTilesets: sum((w) => w.tiles && w.tiles.buildings), tileBytes: sum((w) => w.tiles && w.tiles.bytes) };
  out.comparison = { vsRootManifest574213: out.totals.buildingsInTilesets - REPORTED.rootManifest.buildings, vsClassified574112: out.totals.buildingsInTilesets - REPORTED.classified.buildings, note: '0 なら一致。ズレは区別件数(wards[].tiles.buildings)で原因区を特定する' };
  if (!out.roots.tiles.exists) out.gaps.push('TILES_ROOT が存在しない(既定: %LOCALAPPDATA%\\LiveCity-3DTiles-Out-24)。--tiles-root で指定');
  if (!out.roots.layers.exists) out.gaps.push('LAYERS_ROOT が存在しない(既定: %LOCALAPPDATA%\\LiveCity-MapLayers-Out-24)');
  if (out.roots.tiles.exists && out.totals.wardsWithTiles < 24) out.gaps.push(`3D Tiles が見つかった区は ${out.totals.wardsWithTiles}/24`);
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; }; const d = defaultRoots();
  try {
    const r = inventoryRoots({ tiles: opt('tiles-root', d.tiles), layers: opt('layers-root', d.layers), lod0: opt('lod0-root', d.lod0) });
    const s = JSON.stringify(r, null, 1) + '\n'; if (opt('json')) fs.writeFileSync(opt('json'), s); else process.stdout.write(s);
  } catch (e) { console.error('ERROR: ' + redact(e.message)); process.exit(1); }
}
