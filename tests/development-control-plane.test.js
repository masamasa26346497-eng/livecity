import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { step, validateState, computeKpis, locksOverlap } from '../tools/development-control-plane/lib/controller.js';

const D = 'tools/development-control-plane';
const load = (p) => JSON.parse(fs.readFileSync(`${D}/${p}`, 'utf8'));
const cfg = load('config/livecity.example.json');
const base = () => load('fixtures/base.state.json');
const get = (s, id) => s.items.find((i) => i.id === id);
const ev = (id, type, itemId, at, x = {}) => ({ id, type, itemId, at, baseSha: 'aaa111', ...x });
const ok2 = [{ level: 'V1', status: 'pass', command: 'c', output: 'o' }, { level: 'V2', status: 'pass', command: 'c', output: 'o' }];
const t = (m) => `2026-12-18T00:${String(m).padStart(2, '0')}:00Z`;

function startT1(state = base()) {
  let r = step(state, [], cfg, t(0));
  r = step(r.state, [ev('s1', 'run_started', 'T1', t(1), { runId: 'r1' })], cfg, t(1));
  return r;
}

test('正常通過: queued→verified、依存T2が ready→dispatch、証拠必須', () => {
  let r = startT1();
  assert.equal(get(r.state, 'T1').runId, 'r1');
  r = step(r.state, [ev('e2', 'run_finished', 'T1', t(10), { runId: 'r1', result: 'success', pr: 1 })], cfg, t(10));
  assert.equal(get(r.state, 'T1').state, 'review');
  assert.equal(get(r.state, 'T2').state, 'queued'); // 依存待ち
  r = step(r.state, [ev('e3', 'evidence_submitted', 'T1', t(11), { evidence: [ok2[0]] })], cfg, t(11));
  assert.equal(get(r.state, 'T1').state, 'review'); // V2 不足 = CI未検証
  r = step(r.state, [ev('e4', 'evidence_submitted', 'T1', t(12), { evidence: [ok2[1]] })], cfg, t(12));
  assert.equal(get(r.state, 'T1').state, 'verified');
  assert.ok(r.decisions.find((d) => d.action === 'verified').notPerformed.includes('V3')); // V3-V5 未実施を区別
  assert.equal(get(r.state, 'T2').state, 'running'); // 完了イベントで次を判断
  assert.equal(r.dispatches[0].itemId, 'T2');
  assert.match(r.dispatches[0].commentDraft, /^@claude/);
  assert.equal(r.dispatches[0].posted, false);
});

test('並行可否: lock競合・外部作業#77・max_parallel は起動不可', () => {
  const r = step(base(), [], { ...cfg, maxParallel: 3 }, t(0));
  assert.equal(get(r.state, 'T1').state, 'running');
  assert.ok(r.decisions.some((d) => d.itemId === 'T3' && d.reason === 'lock_conflict'));
  assert.ok(r.decisions.some((d) => d.itemId === 'T4' && d.reason === 'external_active_work'));
  const s = base(); get(s, 'T3').locks = ['tools/c/**'];
  const r2 = step(s, [], cfg, t(0));
  assert.ok(r2.decisions.some((d) => d.itemId === 'T3' && d.reason === 'max_parallel'));
  // 非競合は並行可
  const s2 = base(); get(s2, 'T3').locks = ['tools/c/**'];
  const r3 = step(s2, [], { ...cfg, maxParallel: 2, maxParallelPerAssignee: 2 }, t(0));
  assert.equal(r3.dispatches.length, 2);
});

test('失敗から再開→再試行上限(2回)で blocked、証拠付き承認でのみ再開', () => {
  let r = startT1();
  let n = 10;
  for (let k = 1; k <= 3; k++) {
    const runId = k === 1 ? 'r1' : `r${k}`;
    if (k > 1) { assert.equal(get(r.state, 'T1').state, 'running'); r = step(r.state, [ev(`s${k}`, 'run_started', 'T1', t(n++), { runId })], cfg, t(n)); }
    r = step(r.state, [ev(`f${k}`, 'run_finished', 'T1', t(n++), { runId, result: 'failure', signature: 'test_fail' })], cfg, t(n));
    if (k < 3) assert.equal(get(r.state, 'T1').state, 'running'); // retryable→ready→再dispatch
  }
  const it = get(r.state, 'T1');
  assert.equal(it.state, 'blocked');
  assert.equal(it.stop.class, 'retry_exhausted');
  assert.equal(it.failures.length, 3);
  // 再dispatchされない
  assert.equal(step(r.state, [], cfg, t(40)).dispatches.length, 0);
  // 証拠なし承認は拒否
  r = step(r.state, [ev('a0', 'approval_granted', 'T1', t(41), { class: 'retry_exhausted' })], cfg, t(41));
  assert.equal(get(r.state, 'T1').state, 'blocked');
  // クラス不一致は拒否
  r = step(r.state, [ev('a1', 'approval_granted', 'T1', t(42), { class: 'budget', by: 'owner', ref: 'x' })], cfg, t(42));
  assert.equal(get(r.state, 'T1').state, 'blocked');
  r = step(r.state, [ev('a2', 'approval_granted', 'T1', t(43), { class: 'retry_exhausted', by: 'owner', ref: '#78 comment' })], cfg, t(43));
  assert.ok(r.decisions.some((d) => d.action === 'resumed'));
  assert.ok(['ready', 'running'].includes(get(r.state, 'T1').state));
  assert.equal(get(r.state, 'T1').extraRetries, 1);
});

test('承認待ち/権限なし/予算/実機は自動継続しない', () => {
  for (const [cls, to] of [['approval', 'needs_approval'], ['budget', 'needs_approval'], ['spec', 'needs_approval'], ['security', 'needs_approval'], ['permission', 'blocked'], ['real_data', 'blocked'], ['real_device', 'blocked']]) {
    let r = startT1();
    r = step(r.state, [ev('x', 'run_finished', 'T1', t(5), { runId: 'r1', stopClass: cls, reason: 'r' })], cfg, t(5));
    assert.equal(get(r.state, 'T1').state, to, cls);
    assert.equal(get(r.state, 'T1').failures, undefined); // 失敗回数に数えない
    assert.equal(r.dispatches.filter((d) => d.itemId === 'T1').length, 0);
    r = step(r.state, [ev('ap', 'approval_granted', 'T1', t(6), { class: cls, by: 'owner', ref: 'ref' })], cfg, t(6));
    assert.ok(['ready', 'running'].includes(get(r.state, 'T1').state)); // 空き枠が他itemに使われている場合は ready
    assert.equal(get(r.state, 'T1').resumes.length, 1);
  }
});

test('保護パスは needs_approval（#77/#75 領域・workflow）', () => {
  const s = base(); get(s, 'T1').locks = ['.github/workflows/claude.yml'];
  const r = step(s, [], cfg, t(0));
  assert.equal(get(r.state, 'T1').state, 'needs_approval');
  assert.equal(get(r.state, 'T1').stop.class, 'protected_path');
});

test('重複イベント・再実行: 冪等（二重起動しない・状態不変）', () => {
  const r1 = startT1();
  const events = [ev('s1', 'run_started', 'T1', t(1), { runId: 'r1' })];
  const r2 = step(r1.state, events, cfg, t(2));
  assert.ok(r2.decisions.some((d) => d.action === 'ignored_duplicate_event'));
  const strip = (s) => JSON.stringify({ ...s, updatedAt: 0 });
  assert.equal(strip(r2.state), strip(r1.state));
  // 同じ入力を2回 step しても dispatch は1回だけ
  const a = step(base(), [], cfg, t(0));
  const b = step(a.state, [], cfg, t(0));
  assert.equal(a.dispatches.length, 1); assert.equal(b.dispatches.length, 0);
  // 同一入力は決定的
  assert.deepEqual(step(base(), [], cfg, t(0)), step(base(), [], cfg, t(0)));
});

test('running既存: 別runIdの run_started は拒否、heartbeatでlease延長', () => {
  let r = startT1();
  r = step(r.state, [ev('d1', 'run_started', 'T1', t(2), { runId: 'r-other' })], cfg, t(2));
  assert.ok(r.decisions.some((d) => d.action === 'rejected_duplicate_run'));
  assert.equal(get(r.state, 'T1').runId, 'r1');
  r = step(r.state, [ev('h1', 'heartbeat', 'T1', t(20), { runId: 'r1' })], cfg, t(20));
  assert.equal(get(r.state, 'T1').lease.heartbeatAt, t(20));
});

test('stale SHA / 遅延イベント(古いrun)は無視', () => {
  let r = startT1();
  r = step(r.state, [{ ...ev('st', 'run_finished', 'T1', t(5), { runId: 'r1', result: 'success' }), baseSha: 'old000' }], cfg, t(5));
  assert.ok(r.decisions.some((d) => d.action === 'ignored_stale_sha'));
  assert.equal(get(r.state, 'T1').state, 'running');
  r = step(r.state, [ev('lt', 'run_finished', 'T1', t(6), { runId: 'r0', result: 'success' })], cfg, t(6));
  assert.ok(r.decisions.some((d) => d.action === 'ignored_stale_run'));
  // 未起動itemはrepo headに追従
  const s = base(); s.repo.headSha = 'bbb222'; get(s, 'T2').baseSha = 'aaa111';
  const r2 = step(s, [], cfg, t(0));
  assert.equal(get(r2.state, 'T2').baseSha, 'bbb222');
});

test('途中終了: lease 失効は失敗として扱い再試行/上限に従う', () => {
  const r1 = startT1();
  const r2 = step(r1.state, [], cfg, '2026-12-18T01:00:00Z');
  const it = get(r2.state, 'T1');
  assert.equal(it.failures[0].signature, 'lease_expired');
  assert.equal(it.state, 'running'); // 再dispatch(dry-run)
  assert.notEqual(it.dispatchKey, 'T1:aaa111:0');
});

test('証拠: fail 証拠は失敗扱い、不正な証拠は拒否、ChatGPT担当は起動しない', () => {
  let r = startT1();
  r = step(r.state, [ev('e2', 'run_finished', 'T1', t(3), { runId: 'r1', result: 'success' })], cfg, t(3));
  r = step(r.state, [ev('bad', 'evidence_submitted', 'T1', t(4), { evidence: [{ level: 'V2', status: 'pass' }] })], cfg, t(4));
  assert.ok(r.decisions.some((d) => d.action === 'rejected_invalid_evidence'));
  assert.equal(get(r.state, 'T1').state, 'review');
  const s = base(); get(s, 'T1').assignee = 'chatgpt';
  const r2 = step(s, [], cfg, t(0));
  assert.ok(r2.decisions.some((d) => d.reason === 'assignee_not_implementer'));
});

test('cancel は終端、以降のイベントは無視', () => {
  let r = step(base(), [ev('c', 'cancel', 'T2', t(1))], cfg, t(1));
  assert.equal(get(r.state, 'T2').state, 'cancelled');
  r = step(r.state, [ev('c2', 'run_started', 'T2', t(2), { runId: 'z' })], cfg, t(2));
  assert.ok(r.decisions.some((d) => d.action === 'ignored_terminal'));
});

test('状態復元: JSON往復後も同じ判定。validate が不整合を検出', () => {
  const r = startT1();
  const restored = JSON.parse(JSON.stringify(r.state));
  assert.deepEqual(step(restored, [], cfg, t(2)), step(r.state, [], cfg, t(2)));
  assert.equal(validateState(r.state, cfg).ok, true);
  const bad = base(); get(bad, 'T2').deps = ['T9']; get(bad, 'T1').deps = ['T2'];
  get(bad, 'T1').state = 'verified';
  const v = validateState(bad, cfg);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => /未知の依存/.test(e)) && v.errors.some((e) => /証拠不足/.test(e)));
});

test('KPI が算出できる', () => {
  let r = startT1();
  r = step(r.state, [ev('e2', 'run_finished', 'T1', t(10), { runId: 'r1', result: 'success' })], cfg, t(10));
  r = step(r.state, [ev('e3', 'evidence_submitted', 'T1', t(12), { evidence: ok2 })], cfg, t(12));
  const k = computeKpis(r.state);
  assert.equal(typeof k.waitSec, 'number'); assert.equal(typeof k.cycleSec, 'number');
  assert.equal(k.autoProgressRate, 1);
});

test('lock 重なり判定', () => {
  assert.ok(locksOverlap(['a/**'], ['a/b/c.js']));
  assert.ok(!locksOverlap(['a/**'], ['ab/c.js']));
  assert.ok(locksOverlap(['a/x.js'], ['a/x.js']));
});

test('Phase 1 安全: 外部書込設定・実投稿フラグは拒否、3構成例が有効', () => {
  assert.throws(() => step(base(), [], { allowExternalWrites: true }, t(0)));
  assert.throws(() => step(base(), [], { phase: 2 }, t(0)));
  const r = spawnSync('node', [`${D}/cli.js`, 'plan', '--post'], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  for (const f of ['livecity', 'bannerstudio', 'generic']) {
    const c = load(`config/${f}.example.json`);
    const out = step(base(), [], c, t(0));
    assert.equal(out.dispatches[0].posted, false);
  }
  const cli = spawnSync('node', [`${D}/cli.js`, 'plan', '--config', `${D}/config/generic.example.json`, '--state', `${D}/fixtures/base.state.json`, '--now', t(0)], { encoding: 'utf8' });
  assert.equal(cli.status, 0);
  assert.equal(JSON.parse(cli.stdout).posted, false);
});

test('コントローラはネットワーク/書込APIを import しない', () => {
  const src = fs.readFileSync(`${D}/lib/controller.js`, 'utf8');
  assert.ok(!/node:(http|https|net|child_process|fs)|fetch\(|XMLHttpRequest/.test(src));
});
