#!/usr/bin/env node
// osaka24-perf-ab.mjs の出力を phase×cold/warm ごとに中央値[範囲]で要約。node osaka24-perf-summary.mjs a.json b.json ...
import fs from 'node:fs';
const med = (a) => { a = a.filter((x) => x != null).sort((x, y) => x - y); return a.length ? a[a.length >> 1] : null; };
const rng = (a) => { a = a.filter((x) => x != null); return a.length ? [Math.min(...a), Math.max(...a)] : null; };
for (const f of process.argv.slice(2)) {
  const R = JSON.parse(fs.readFileSync(f, 'utf8')); console.log(`## ${f} mode=${R.mode} n=${R.n}`);
  for (const w of ['cold', 'warm']) for (const ph of ['overview_pre', 'generation', 'overview_post', 'near_stable']) {
    const xs = R.runs.map((r) => r[w] && r[w].steps && r[w].steps[ph]).filter(Boolean); if (!xs.length) continue;
    const m = (k) => { const v = xs.map((x) => x[k]); return `${med(v)}${rng(v) ? '[' + rng(v).join('–') + ']' : ''}`; };
    console.log(`${w} ${ph} n=${xs.length} fps ${m('fps')} p50 ${m('p50')} p95 ${m('p95')} longTasks ${m('longTasks')}/${m('longTaskMs')}ms cmd ${m('cmdMedian')} prims ${m('prims')} heap ${m('heapMB')}`);
  }
  const cl = R.runs.flatMap((r) => ['cold', 'warm'].map((w) => r[w] && r[w].steps && r[w].steps.click)).filter(Boolean);
  if (cl.length) console.log('click tested', cl.map((c) => c.tested).join(','), 'match', cl.map((c) => c.match).join(','), 'wrongId', cl.reduce((s, c) => s + c.wrongId, 0), 'otherFront', cl.reduce((s, c) => s + c.otherLayerFront, 0), 'none', cl.map((c) => c.none).join(','));
  console.log('net cold bytes', R.runs.map((r) => r.cold && r.cold.steps.net && r.cold.steps.net.bytes).join(','), 'warm', R.runs.map((r) => r.warm && r.warm.steps.net && r.warm.steps.net.bytes).join(','), 'js', R.runs.map((r) => r.jsErrors).join(','));
}
