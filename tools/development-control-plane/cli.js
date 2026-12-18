#!/usr/bin/env node
// dry-run CLI。ネットワーク不使用。GitHub への投稿・起動は Phase 1 で禁止。
//   node cli.js plan --config C.json --state S.json [--events E.json] [--now ISO] [--out FILE]
//   node cli.js validate --config C.json --state S.json
//   node cli.js kpi --state S.json
import fs from 'node:fs';
import { step, validateState, computeKpis } from './lib/controller.js';

const BANNED = ['--post', '--apply', '--execute', '--send', '--token'];
const argv = process.argv.slice(2);
const bad = argv.find((a) => BANNED.includes(a));
if (bad) { console.error(`Phase 1 は dry-run 専用。${bad} は禁止（実投稿・起動は Phase 2 以降＋オーナー承認）`); process.exit(2); }
const [cmd, ...rest] = argv;
const opt = (k) => { const i = rest.indexOf(`--${k}`); return i >= 0 ? rest[i + 1] : undefined; };
const load = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

try {
  const cfg = opt('config') ? load(opt('config')) : {};
  if (cmd === 'plan') {
    const state = load(opt('state'));
    const events = opt('events') ? load(opt('events')) : [];
    const now = opt('now') || new Date().toISOString();
    const r = step(state, events, cfg, now);
    const out = { schema: 'dcp.plan/v1', phase: 1, dryRun: true, posted: false, now, ...r,
      notice: '実投稿・起動は行っていません。自動継続の有効化にはオーナーの追加承認が必要です。' };
    const text = JSON.stringify(out, null, 2);
    if (opt('out')) fs.writeFileSync(opt('out'), text + '\n'); else console.log(text);
  } else if (cmd === 'validate') {
    const r = validateState(load(opt('state')), cfg);
    console.log(JSON.stringify(r, null, 2)); process.exit(r.ok ? 0 : 1);
  } else if (cmd === 'kpi') {
    console.log(JSON.stringify(computeKpis(load(opt('state'))), null, 2));
  } else { console.error('usage: plan|validate|kpi'); process.exit(2); }
} catch (e) { console.error(`error: ${e.message}`); process.exit(1); }
