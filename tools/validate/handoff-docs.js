#!/usr/bin/env node
// Mission 218: 引き継ぎドキュメントの軽量検証（ネットワーク・Secrets不要）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const VOCAB = ['verified', 'implemented_unverified', 'blocked', 'missing', 'unknown'];
export const REQUIRED_DOCS = ['docs/standards/OKO-GIS-001.md', 'docs/HANDOFF.md', 'docs/ASSET_REGISTRY.md', 'docs/DEVELOPMENT_STATUS.md'];
const SECRET_PATTERNS = [/gh[pousr]_[A-Za-z0-9]{20,}/, /github_pat_[A-Za-z0-9_]{20,}/, /Bearer\s+[A-Za-z0-9._-]{20,}/];

export function validate(root) {
  const errors = [];
  const read = (p) => { try { return fs.readFileSync(path.join(root, p), 'utf8'); } catch { return null; } };
  const docs = {};
  for (const p of REQUIRED_DOCS) {
    docs[p] = read(p);
    if (docs[p] === null) errors.push(`missing doc: ${p}`);
  }
  const claude = read('CLAUDE.md');
  if (claude === null || !claude.includes('docs/HANDOFF.md')) errors.push('CLAUDE.md must link docs/HANDOFF.md');

  const registry = JSON.parse(read('config/wards/registry.json') || '{"wards":[]}');
  const ids = registry.wards.map((w) => w.id);
  if (ids.length !== 24) errors.push(`registry has ${ids.length} wards, expected 24`);
  const reg = docs['docs/ASSET_REGISTRY.md'];
  if (reg) for (const id of ids) if (!new RegExp(`\\b${id}\\b`).test(reg)) errors.push(`ASSET_REGISTRY missing ward id: ${id}`);

  const st = docs['docs/DEVELOPMENT_STATUS.md'];
  if (st) {
    for (const line of st.split('\n')) {
      if (!line.startsWith('|') || /^\|[\s-|]+$/.test(line)) continue;
      const cells = line.split('|').slice(1, -1).map((c) => c.trim());
      const hit = cells.filter((c) => VOCAB.includes(c));
      const claimsState = cells.some((c) => /^(verified|implemented_unverified|blocked|missing|unknown|done|ok|complete|完了)$/i.test(c));
      if (claimsState && hit.length === 0) errors.push(`invalid state word in row: ${line}`);
      if (cells.includes('verified') && !/https?:\/\/|[\w./-]+\.(md|js|json|yml)/.test(cells[cells.length - 1])) {
        errors.push(`verified row without evidence link: ${line}`);
      }
    }
    if (!VOCAB.every((v) => st.includes(v))) errors.push('DEVELOPMENT_STATUS must define the full vocabulary');
  }
  for (const [p, t] of Object.entries(docs)) {
    if (!t) continue;
    for (const re of SECRET_PATTERNS) if (re.test(t)) errors.push(`possible secret in ${p}`);
    for (const m of t.matchAll(/\]\((?!https?:|#|\.|\/)[^)\s]*\)/g)) errors.push(`malformed link in ${p}: ${m[0]}`);
  }
  const std = docs['docs/standards/OKO-GIS-001.md'];
  if (std) for (const k of ['znorth-neg-v1', '615,231', '16,073', '再生成禁止', '24区実機検収', 'tilesLoaded', 'okoshi-research/issues/5', 'v1.1', 'not_tested', 'blocked', 'pass', 'fail', 'ゲート A〜E', 'Mission255', '96666657b80cb0f01fb3065de2e674e11ad70dd3']) if (!std.includes(k)) errors.push(`OKO-GIS-001 missing keyword: ${k}`);
  if (claude && !claude.includes('docs/standards/OKO-GIS-001.md')) errors.push('CLAUDE.md must link docs/standards/OKO-GIS-001.md');
  if (reg) {
    const i = reg.indexOf('## 6.');
    const sec = i < 0 ? '' : reg.slice(i);
    if (!sec) errors.push('ASSET_REGISTRY missing section 6 (Site/Library ledger)');
    for (const col of ['所在', '版', 'SHA-256', '検査結果', '公開可否', '採用区分', '再取得理由']) if (!sec.includes(col)) errors.push(`ASSET_REGISTRY §6 missing column: ${col}`);
    for (const k of ['615,231', '16,073', '0c7c8b54750c43925846c3b74d647915367ecfde20a0eee7a85bb7bed54a513d', '233b1faee9326d986c6446b3c411d564c2d392a791b1d431f38385cb6d13a8b7', 'plateau2025-converted', 'Mission248', '更新方法']) if (!sec.includes(k)) errors.push(`ASSET_REGISTRY §6 missing asset: ${k}`);
  }
  // 参照先パスの実在（`path` 形式で書かれた docs/ tools/ config/ tests/ 配下のみ）
  for (const [p, t] of Object.entries(docs)) {
    if (!t) continue;
    for (const m of t.matchAll(/`((?:docs|tools|config|tests)\/[\w./-]+\.(?:md|js|mjs|json|cjs))`/g)) {
      if (!fs.existsSync(path.join(root, m[1]))) errors.push(`dangling reference in ${p}: ${m[1]}`);
    }
  }
  const ho = docs['docs/HANDOFF.md'];
  if (ho) for (const k of ['READ-FIRST', 'WRITE-BACK', '24区', '観光優先']) if (!ho.includes(k)) errors.push(`HANDOFF missing keyword: ${k}`);
  return errors;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const errors = validate(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'));
  if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
  console.log('handoff-docs: OK');
}
