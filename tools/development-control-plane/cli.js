#!/usr/bin/env node
// dry-run CLI。ネットワーク不使用。GitHub への投稿・起動は Phase 1 で禁止。未知のフラグは exit 2。
//   node cli.js plan|step --config C.json --state S.json [--events E.json] [--now ISO] [--out FILE]
//   node cli.js validate --config C.json --state S.json
//   node cli.js kpi --state S.json
// 不正な state/config/event は plan を出さずに exit 1（fail closed）。
import fs from 'node:fs';
import { step, validateState, computeKpis } from './lib/controller.js';

const ALLOWED = { plan: ['config', 'state', 'events', 'now', 'out'], step: ['config', 'state', 'events', 'now', 'out'], validate: ['config', 'state'], kpi: ['state'] };
const argv = process.argv.slice(2);
const die = (m, c = 2) => { console.error(m); process.exit(c); };
const banned = argv.find((a) => /^--(post|apply|execute|send|token|dispatch|run|network|write)/.test(a));
if (banned) die(`Phase 1 は dry-run 専用。${banned} は禁止（実投稿・起動は Phase 2 以降＋オーナー承認）`);
const [cmd, ...rest] = argv;
if (!ALLOWED[cmd]) die('usage: plan|step|validate|kpi');
const opts = {};
for (let i = 0; i < rest.length; i++) {
  const a = rest[i];
  if (!a.startsWith('--')) die(`不明な引数: ${a}`);
  const k = a.slice(2);
  if (!ALLOWED[cmd].includes(k)) die(`不明なフラグ: ${a}`);
  const v = rest[i + 1];
  if (v === undefined || v.startsWith('--')) die(`${a} には値が必要`);
  if (k in opts) die(`${a} が重複`);
  opts[k] = v; i++;
}
const load = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const need = (k) => { if (!opts[k]) die(`--${k} が必要`); return opts[k]; };

try {
  if (cmd === 'plan' || cmd === 'step') {
    const cfg = opts.config ? load(opts.config) : {};
    const state = load(need('state'));
    const events = opts.events ? load(opts.events) : [];
    const now = opts.now || new Date().toISOString();
    const r = step(state, events, cfg, now); // 不正なら throw → exit 1
    const out = { schema: 'dcp.plan/v1', phase: 1, dryRun: true, posted: false, now, ...r,
      notice: '実投稿・起動は行っていません（dispatch は影の状態＝実起動の証明ではない）。自動継続の有効化にはオーナーの追加承認が必要です。' };
    const text = JSON.stringify(out, null, 2);
    if (opts.out) fs.writeFileSync(opts.out, text + '\n'); else console.log(text);
  } else if (cmd === 'validate') {
    const r = validateState(load(need('state')), opts.config ? load(opts.config) : {});
    console.log(JSON.stringify(r, null, 2)); process.exit(r.ok ? 0 : 1);
  } else if (cmd === 'kpi') {
    console.log(JSON.stringify(computeKpis(load(need('state'))), null, 2));
  }
} catch (e) { die(`error: ${e.message}`, 1); }
