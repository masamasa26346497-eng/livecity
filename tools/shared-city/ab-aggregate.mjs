// ブラウザ不要の集計: node tools/shared-city/ab-aggregate.mjs --dir <trialsDir> [--sha <targetSha>] [--out agg.json]
import fs from 'node:fs'; import { loadTrials, aggregate, fairnessReport } from './bench-lib.mjs';
const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const dir = opt('dir', null); if (!dir) { console.error('--dir 必須'); process.exit(1); }
const rows = loadTrials(dir, { sha: opt('sha', undefined) }); const modes = [...new Set(rows.map((r) => r.mode))];
const out = { fairness: fairnessReport(rows, modes), trials: rows.length, modes, agg: aggregate(rows, modes), gpuClass: [...new Set(rows.map((r) => r.gpuClass))], targetSha: [...new Set(rows.map((r) => r.targetSha))] };
if (opt('out', null)) fs.writeFileSync(opt('out'), JSON.stringify(out, null, 1)); console.log(JSON.stringify(out, null, 1));
