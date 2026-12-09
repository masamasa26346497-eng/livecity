// Issue #77 ②: ext45-adapter の ward manifest から、本体 ?shared=1 が読む alias 表(ext-3dtiles/shared-aliases.json)と、配信側の hash→実ファイル表を作る。読み取り専用(入力は stat/read のみ)。
// 使い方(既定=リポジトリ内の住吉(37B+37C)+西(37H sample)): node tools/shared-city/build-ext45-aliases.mjs --out <dir>   → <dir>/shared-aliases.json
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url';
import { adaptExt45Ward } from './ext45-adapter.mjs';
export const ALIAS_SCHEMA = 'livecity.shared-aliases/1';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..'), PUB = path.join(ROOT, 'public');
export const DEFAULT_WARDS = [
  { ward: { id: 'sumiyoshi', name: '住吉区', code: '27120' }, tilesDir: path.join(PUB, 'mission37b-3dtiles/osaka-sumiyoshi-9tile'), layersDir: path.join(PUB, 'mission37c-layers/osaka-sumiyoshi-9tile') },
  { ward: { id: 'nishi', name: '西区', code: '27106' }, tilesDir: path.join(PUB, 'mission37h-3dtiles/nishi-sample') },
];
function fileOf(a, w) {
  if (a.kind === 'layer') return path.join(w.layersDir, a.src);
  if (a.kind === 'attrs' && a.fromLayersDir) return path.join(w.layersDir, a.src);
  if (a.kind === 'lod0') return path.join(w.lod0Dir, a.src.slice(5));
  return path.join(w.tilesDir, a.src);
}
export function buildAliasTable(wards = DEFAULT_WARDS, { urlBase = 'shared-city/' } = {}) {
  const aliases = {}, files = new Map(), perWard = [], collisions = [];
  for (const w of wards) {
    const { manifest, buildings } = adaptExt45Ward(w); const byId = new Map(manifest.assets.map((a) => [a.id, a]));
    let n = 0;
    for (const [logical, id] of Object.entries(manifest.aliases)) {
      const a = byId.get(id); if (aliases[logical]) { collisions.push(logical); continue; }
      aliases[logical] = { url: a.url, sha256: a.sha256, bytes: a.bytes }; files.set('/' + a.url, { file: fileOf(a, w), sha256: a.sha256 }); n++;
    }
    perWard.push({ ward: w.ward.id, code: w.ward.code, buildings, aliases: n, alignmentGate: manifest.alignmentGate.pass, hasLayers: manifest.viewerContract.hasLayers });
  }
  return { table: { schema: ALIAS_SCHEMA, coordinateConvention: 'znorth-neg-v1', urlBase, aliases, perWard, note: '既存変換済みタイルの読み取り専用 alias。補完/座標/canonicalId は変更しない。公開ゲートは未承認(localhost 限定)。' }, files, collisions };
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const a = process.argv.slice(2), i = a.indexOf('--out'); if (i < 0) { console.error('--out <dir> が必要'); process.exit(2); }
  const { table, collisions } = buildAliasTable(); fs.mkdirSync(a[i + 1], { recursive: true });
  fs.writeFileSync(path.join(a[i + 1], 'shared-aliases.json'), JSON.stringify(table)); console.log(JSON.stringify({ aliases: Object.keys(table.aliases).length, perWard: table.perWard, collisions }));
}
