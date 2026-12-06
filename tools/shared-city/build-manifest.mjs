// 使い方: node tools/shared-city/build-manifest.mjs [--check]
// 出力: public/shared-city-pilot/manifest.json と overview.svg (小さい成果物のみ。GLB は複製しない)
import fs from 'node:fs'; import path from 'node:path';
import { buildManifest } from './lib.mjs'; import { buildOverviewSvg } from './overview.mjs';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const tilesDir = path.join(ROOT, 'public/mission37b-3dtiles/osaka-sumiyoshi-9tile');
const layersDir = path.join(ROOT, 'public/mission37c-layers/osaka-sumiyoshi-9tile');
const out = path.join(ROOT, 'public/shared-city-pilot');
const manifest = buildManifest({ tilesDir, layersDir, version: 'pilot-1', source: { buildings: 'PLATEAU(既存 Mission37B 生成物)', roads_water_rail: 'OSM/ODbL(既存 37C レイヤー)', note: '元データ再取得なし' } });
const svg = buildOverviewSvg({ layersDir, manifest });
const crypto = await import('node:crypto');
const svgHash = crypto.createHash('sha256').update(svg).digest('hex');
manifest.overview = { url: `a/overview/${svgHash.slice(0, 16)}.svg`, sha256: svgHash, bytes: Buffer.byteLength(svg), src: 'overview.svg' };
const json = JSON.stringify(manifest, null, 1) + '\n';
if (process.argv.includes('--check')) { const cur = fs.readFileSync(path.join(out, 'manifest.json'), 'utf8'); if (cur !== json) { console.error('manifest 古い'); process.exit(1); } console.log('manifest 最新'); process.exit(0); }
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'manifest.json'), json); fs.writeFileSync(path.join(out, 'overview.svg'), svg);
console.log('assets', manifest.assets.length, 'totals', manifest.totals, 'overview bytes', manifest.overview.bytes);
