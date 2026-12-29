// 西 初回pick待機方式比較の匿名集計。入力: diagnose-lowconf-pick の出力(--wait別・複数回)。生ID・座標は出さない。
// usage: node tools/supplement/aggregate-wait-modes.mjs --out <新規json> <mode:param:run=file> ...
import fs from 'node:fs';
const a = process.argv.slice(2), oi = a.indexOf('--out'), out = oi >= 0 ? a[oi + 1] : null, ins = a.filter((x, i) => x.includes('=') && i !== oi + 1);
if (!out || fs.existsSync(out) || !ins.length) { console.error('usage: --out <new.json> mode:param:run=file ...'); process.exit(2); }
export function summarize(perSample) {
  const c = { n: perSample.length, self: 0, other: 0, none: 0, tilesLoadedFalse: 0, pendingGt0: 0, framesLt3: 0, camOffCenter: 0, finalMatch: 0 };
  for (const s of perSample) {
    const f = s.firstId === 'self' ? 'self' : s.firstId === 'other' ? 'other' : 'none'; c[f]++;
    const tl = s.firstTl; if (tl && (tl.loaded < tl.n)) c.tilesLoadedFalse++; if (tl && (tl.pend > 0 || tl.proc > 0)) c.pendingGt0++;
    if (typeof s.firstFrames === 'number' && s.firstFrames < 3) c.framesLt3++;
    if (s.firstCam && (Math.abs(s.firstCam.dx) > 2 || Math.abs(s.firstCam.dy) > 2)) c.camOffCenter++;
    if (s.finalIdMatch) c.finalMatch++;
  } return c;
}
const runs = [];
for (const spec of ins) { const [k, f] = spec.split('='), [mode, param, run] = k.split(':'); let j; try { j = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { runs.push({ mode, param, run: +run, error: 'unreadable' }); continue; }
  const v = j.views && j.views.nadir; if (!v || !v.perSample) { runs.push({ mode, param, run: +run, error: 'no-perSample' }); continue; }
  const sm = summarize(v.perSample); runs.push({ mode, param, run: +run, error: null, tried: sm.n, firstPickSelf: sm.self, firstPickOther: sm.other, firstPickNone: sm.none, firstTilesLoadedFalse: sm.tilesLoadedFalse, firstPendingGt0: sm.pendingGt0, firstFramesLt3: sm.framesLt3, firstCamOffCenter: sm.camOffCenter, finalIdMatch: sm.finalMatch, settleTimeouts: v.perSample.filter((s) => s.settleTimeout).length }); }
const by = {}; for (const r of runs) { if (r.error) continue; const k = r.mode + (r.param ? `(${r.param})` : ''); const g = (by[k] = by[k] || { runs: 0, tried: 0, self: 0, other: 0, none: 0 }); g.runs++; g.tried += r.tried; g.self += r.firstPickSelf; g.other += r.firstPickOther; g.none += r.firstPickNone; }
fs.writeFileSync(out, JSON.stringify({ schema: 'livecity.wait-modes/1', ward: 'nishi', env: 'headless Chromium+SwiftShader(実GPUではない)・loopback・本体HTML・真上・同一10標本', runs, byMode: by }, null, 1));
console.log(JSON.stringify(by));
