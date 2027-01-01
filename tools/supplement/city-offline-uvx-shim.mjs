#!/usr/bin/env node
// `uvx overturemaps download ...` の代替(オフライン)。run-ward-chunks が PATH 上の uvx を呼ぶので、これを差し込むと
// STAC/ネットワークを使わず、事前索引(LC_CAND_INDEX)から bbox の候補を GeoJSON FeatureCollection として書く。--release は受理するだけ(版は入力ファイルが保証)。
import fs from 'node:fs';
import { queryIndex } from '../lib/city-offline.js';
const args = process.argv.slice(2);
if (args[0] !== 'overturemaps' || args[1] !== 'download') { console.error('city-offline shim: unsupported: ' + args.slice(0, 2).join(' ')); process.exit(2); }
if (args.includes('--help')) { console.log('Usage: overturemaps download [--bbox W,S,E,N] [-f geojson] [--type building] [--release TEXT] [-o FILE]  (offline shim)'); process.exit(0); }
const dir = process.env.LC_CAND_INDEX; if (!dir || !fs.existsSync(dir)) { console.error('LC_CAND_INDEX 未設定/不在'); process.exit(2); }
let bbox = null, out = null;
for (let i = 2; i < args.length; i++) { const a = args[i]; if (a.startsWith('--bbox=')) bbox = a.slice(7).split(',').map(Number); else if (a === '--bbox') bbox = args[++i].split(',').map(Number); else if (a === '-o') out = args[++i]; }
if (!bbox || bbox.length !== 4 || bbox.some((v) => !Number.isFinite(v)) || !out) { console.error('bbox/-o 必須'); process.exit(2); }
fs.writeFileSync(out, JSON.stringify({ type: 'FeatureCollection', features: queryIndex(dir, bbox) }));
