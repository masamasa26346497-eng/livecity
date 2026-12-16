#!/usr/bin/env node
// Issue #77: 24区それぞれについて、N03区ポリゴンと交差する3次メッシュ(=区を覆うのに必要なメッシュ)が PLATEAU 2025 大阪市 source-lock に
// 入っているかを数える。lock外メッシュを含む区は「既存3Dを区全域で再生成できる」とは主張できない(部分/判定不能)。座標・形状は出さない。
//   node tools/supplement/ward-lock-coverage.mjs [--out <新規.json>]
import fs from 'node:fs'; import path from 'node:path';
import { wardRings, planWardChunks } from '../lib/ward-chunks.js';
export function coverage({ boundary, lock, wards }) {
  const lockMeshes = new Set(lock.entries.filter((e) => e.kind === 'bldg').map((e) => e.mesh));
  return wards.map((w) => {
    const { rings } = wardRings(boundary, w.code); const plan = planWardChunks({ rings, regressionBbox: null, lockMeshes });
    const own = plan.chunks.map((c) => c.id), inLock = own.filter((m) => lockMeshes.has(m)), out = own.filter((m) => !lockMeshes.has(m));
    return { ward: w.id, wardCode: w.code, wardMeshes: own.length, inLock: inLock.length, outsideLock: out.length, fullyCoveredByLock: out.length === 0 };
  });
}
if (process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
  const a = process.argv.slice(2), oi = a.indexOf('--out');
  const reg = JSON.parse(fs.readFileSync('config/wards/registry.json', 'utf8'));
  const r = coverage({ boundary: JSON.parse(fs.readFileSync('data/processed/osaka-city/boundaries/administrative-boundaries.json', 'utf8')), lock: JSON.parse(fs.readFileSync('data/reports/mission79/source-lock.json', 'utf8')), wards: reg.wards });
  const out = { schema: 'livecity.ward-lock-coverage/1', source: 'PLATEAU Osaka 2025 source-lock × N03 2026', wards: r };
  if (oi >= 0) fs.writeFileSync(a[oi + 1], JSON.stringify(out, null, 1)); console.log(r.map((x) => `${x.wardCode} ${x.ward} mesh=${x.wardMeshes} lock=${x.inLock} out=${x.outsideLock}`).join('\n'));
}
