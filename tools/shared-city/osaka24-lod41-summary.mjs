#!/usr/bin/env node
// 第41段階: osaka24-perf-ab.mjs --mode fast --phases overview,mid,back の結果(複数json)を、構成ごとに中央値[範囲]で要約する。
//   node tools/shared-city/osaka24-lod41-summary.mjs control=<json> all=<json> ...
import fs from 'node:fs';
const med = (a) => { a = a.filter((x) => x != null && !Number.isNaN(x)).sort((x, y) => x - y); return a.length ? a[a.length >> 1] : null; };
const rng = (a) => { a = a.filter((x) => x != null); return a.length ? `${med(a)} [${Math.min(...a)}–${Math.max(...a)}]` : '-'; };
const rows = [];
for (const arg of process.argv.slice(2)) {
  const [name, f] = arg.split('='); const R = JSON.parse(fs.readFileSync(f, 'utf8'));
  for (const cw of ['cold', 'warm']) {
    const L = R.runs.map((r) => r[cw]).filter((x) => x && x.steps);
    const g = (fn) => L.map((x) => { try { return fn(x.steps); } catch { return null; } });
    rows.push({ name, cw, n: L.length, js: R.runs.reduce((s, r) => s + (r.jsErrors || 0), 0),
      buildMs: rng(g((s) => s.fastBuild.buildMs)), readyMs: rng(g((s) => s.fastBuild.readyMs)),
      heapPeakMB: rng(g((s) => s.buildPeak.heapPeakMB)), gpuLiveMB_afterBuild: rng(g((s) => +s.buildPeak.gpuBufLiveMB)), gpuPeakMB: rng(g((s) => +s.buildPeak.gpuBufPeakMB)), rssPeakMB: rng(g((s) => s.buildPeak.rssPeakMB)),
      afterOverview: { gpuLiveMB: rng(g((s) => +s.afterOverview.gpuBufLiveMB)), heapMB: rng(g((s) => s.afterOverview.heapMB)) },
      overview: { fps: rng(g((s) => s.overview_pre.fps)), p50: rng(g((s) => s.overview_pre.p50)), p95: rng(g((s) => s.overview_pre.p95)) },
      mid: { fps: rng(g((s) => s.mid.fps)), p50: rng(g((s) => s.mid.p50)), p95: rng(g((s) => s.mid.p95)), settleMs: rng(g((s) => s.midSettleMs)), gpuLiveMB: rng(g((s) => +s.afterMid.gpuBufLiveMB)), heapMB: rng(g((s) => s.afterMid.heapMB)) },
      back: { gpuLiveMB: rng(g((s) => +s.afterBack.gpuBufLiveMB)), heapMB: rng(g((s) => s.afterBack.heapMB)), released: rng(g((s) => s.afterBack.state.wallsReleased)), overviewP50: rng(g((s) => s.overview_back.p50)) } });
  }
}
console.log(JSON.stringify(rows, null, 1));
