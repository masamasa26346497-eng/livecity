import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { step, validateState, computeKpis, locksOverlap, validatePattern, mergeConfig } from '../tools/development-control-plane/lib/controller.js';

const D = 'tools/development-control-plane';
const load = (p) => JSON.parse(fs.readFileSync(`${D}/${p}`, 'utf8'));
const cfg = load('config/livecity.example.json');
const base = () => load('fixtures/base.state.json');
const solo = () => { const s = base(); s.items = s.items.filter((i) => i.id === 'T1'); return s; }; // T1 のみ（他 item が空き枠を使わない）
const get = (s, id) => s.items.find((i) => i.id === id);
const t = (m) => new Date(Date.UTC(2026, 11, 18, 0, m)).toISOString().replace('.000Z', 'Z');
const rt = (s) => JSON.parse(JSON.stringify(s)); // 再起動(JSON往復)
// 現在の dispatch に束縛された T1 イベント
const ev = (s, id, type, at, x = {}, itemId = 'T1') => ({ id, type, itemId, at, baseSha: 'aaa111', dispatchKey: get(s, itemId)?.current?.dispatchKey ?? get(s, itemId)?.review?.dispatchKey, ...x });
const ok = (l) => ({ level: l, status: 'pass', command: `cmd-${l}`, output: `out-${l}` });
const ng = (l) => ({ level: l, status: 'fail', command: `cmd-${l}`, output: `FAIL-${l}` });

function startT1(state = base(), runId = 'r1', at = 1) {
  let r = step(state, [], cfg, t(0));
  r = step(r.state, [ev(r.state, `s-${runId}`, 'run_started', t(at), { runId })], cfg, t(at));
  return r;
}
// 停止インスタンス(gen)・base・lock 範囲に束縛された承認 / 範囲変更イベント
const stopEnt = (it, cls) => [it.stop, ...(it.stop?.additional || [])].find((e) => e?.class === cls);
const ap = (s, id, at, cls, x = {}, itemId = 'T1') => { const it = get(s, itemId); return { id, type: 'approval_granted', itemId, at, class: cls, by: 'owner', ref: 'ref', stopGen: stopEnt(it, cls)?.gen, baseSha: it.baseSha, approvedLocks: it.locks, ...x }; };
const sc = (s, id, at, locks, x = {}) => { const it = get(s, 'T1'); return { id, type: 'scope_changed', itemId: 'T1', at, locks, by: 'owner', ref: 'r', stopGen: stopEnt(it, 'protected_path')?.gen, baseSha: it.baseSha, ...x }; };
const decided = (r, action) => r.decisions.some((d) => d.action === action);

test('正常通過: queued→verified、依存T2が dispatch、証拠は run/HEAD に束縛', () => {
  let r = startT1();
  assert.equal(get(r.state, 'T1').runId, 'r1');
  assert.equal(get(r.state, 'T1').dispatchKey, 'T1:aaa111:1');
  r = step(r.state, [ev(r.state, 'e2', 'run_finished', t(10), { runId: 'r1', result: 'success', headSha: 'bbb222', pr: 1 })], cfg, t(10));
  assert.equal(get(r.state, 'T1').state, 'review');
  assert.equal(get(r.state, 'T2').state, 'queued');
  const evd = (id, at, e) => ev(r.state, id, 'evidence_submitted', at, { runId: 'r1', headSha: 'bbb222', evidence: e });
  r = step(r.state, [evd('e3', t(11), [ok('V1')])], cfg, t(11));
  assert.equal(get(r.state, 'T1').state, 'review'); // V2 不足
  r = step(r.state, [evd('e4', t(12), [ok('V2')])], cfg, t(12));
  assert.equal(get(r.state, 'T1').state, 'verified');
  assert.ok(r.decisions.find((d) => d.action === 'verified').notPerformed.includes('V3'));
  assert.equal(get(r.state, 'T2').state, 'running');
  assert.equal(r.dispatches[0].itemId, 'T2');
  assert.match(r.dispatches[0].commentDraft, /^@claude/);
  assert.equal(r.dispatches[0].posted, false);
});

test('同梱 fixture イベント列が正常通過する', () => {
  const events = load('fixtures/events.normal.json');
  let r = step(base(), [], cfg, t(0));
  r = step(r.state, events, cfg, t(15));
  assert.equal(get(r.state, 'T1').state, 'verified');
});

test('並行可否: lock競合・外部作業#77・max_parallel は起動不可', () => {
  const r = step(base(), [], { ...cfg, maxParallel: 3 }, t(0));
  assert.equal(get(r.state, 'T1').state, 'running');
  assert.ok(r.decisions.some((d) => d.itemId === 'T3' && d.reason === 'lock_conflict'));
  assert.ok(r.decisions.some((d) => d.itemId === 'T4' && d.reason === 'external_active_work'));
  const s = base(); get(s, 'T3').locks = ['tools/c/x.js'];
  assert.ok(step(s, [], cfg, t(0)).decisions.some((d) => d.itemId === 'T3' && d.reason === 'max_parallel'));
  const r3 = step(s, [], { ...cfg, maxParallel: 2, maxParallelPerAssignee: 2 }, t(0));
  assert.equal(r3.dispatches.length, 2);
});

test('失敗→再試行上限(2回)で blocked、証拠付き承認でのみ再開し新 attempt で1回だけ dispatch', () => {
  let r = step(solo(), [], cfg, t(0));
  let n = 1;
  for (let k = 1; k <= 3; k++) {
    assert.equal(get(r.state, 'T1').state, 'running');
    assert.equal(get(r.state, 'T1').dispatchKey, `T1:aaa111:${k}`);
    r = step(r.state, [ev(r.state, `s${k}`, 'run_started', t(n++), { runId: `r${k}` })], cfg, t(n));
    r = step(r.state, [ev(r.state, `f${k}`, 'run_finished', t(n++), { runId: `r${k}`, result: 'failure', signature: 'test_fail' })], cfg, t(n));
  }
  const it = get(r.state, 'T1');
  assert.equal(it.state, 'blocked'); assert.equal(it.stop.class, 'retry_exhausted'); assert.equal(it.failures.length, 3);
  assert.equal(step(r.state, [], cfg, t(40)).dispatches.length, 0);
  r = step(r.state, [ap(r.state, 'a0', t(41), 'retry_exhausted', { by: undefined, ref: undefined, extraRetries: 1 })], cfg, t(41));
  assert.equal(get(r.state, 'T1').state, 'blocked');
  r = step(r.state, [ap(r.state, 'a1', t(42), 'budget')], cfg, t(42));
  assert.equal(get(r.state, 'T1').state, 'blocked');
  r = step(r.state, [ap(r.state, 'a2', t(43), 'retry_exhausted', { ref: '#78 comment', extraRetries: 1 })], cfg, t(43));
  assert.ok(decided(r, 'resumed'));
  assert.equal(get(r.state, 'T1').extraRetries, 1);
  assert.equal(get(r.state, 'T1').dispatchKey, 'T1:aaa111:4'); // 古い key を再利用しない
  assert.equal(r.dispatches.length, 1);
});

test('承認待ち/権限なし/予算/実機は自動継続しない（#1: 承認後は新 attempt で厳密に1回 dispatch）', () => {
  for (const [cls, to] of [['approval', 'needs_approval'], ['budget', 'needs_approval'], ['spec', 'needs_approval'], ['security', 'needs_approval'], ['permission', 'blocked'], ['real_data', 'blocked'], ['real_device', 'blocked']]) {
    let r = startT1(solo());
    r = step(r.state, [ev(r.state, 'x', 'run_finished', t(5), { runId: 'r1', stopClass: cls, reason: 'r' })], cfg, t(5));
    assert.equal(get(r.state, 'T1').state, to, cls);
    assert.equal(get(r.state, 'T1').failures, undefined);
    assert.equal(get(r.state, 'T1').current, null);
    assert.equal(r.dispatches.filter((d) => d.itemId === 'T1').length, 0);
    const apEv = ap(r.state, 'ap', t(6), cls);
    r = step(r.state, [apEv], cfg, t(6));
    assert.equal(get(r.state, 'T1').state, 'running', cls);
    assert.equal(get(r.state, 'T1').dispatchKey, 'T1:aaa111:2');
    assert.equal(r.dispatches.length, 1);
    // 同イベント再投入・再起動で再 dispatch しない
    const again = step(rt(r.state), [apEv], cfg, t(7));
    assert.equal(again.dispatches.length, 0);
    assert.equal(step(rt(r.state), [], cfg, t(7)).dispatches.length, 0);
    assert.equal(get(r.state, 'T1').resumes.length, 1);
  }
});

test('#1 再現: budget停止→承認が ready/runId r1 のまま永久停止しない', () => {
  let r = startT1(solo());
  r = step(r.state, [ev(r.state, 'fin', 'run_finished', t(2), { runId: 'r1', stopClass: 'budget' })], cfg, t(2));
  r = step(r.state, [ap(r.state, 'ap', t(3), 'budget')], cfg, t(3));
  const it = get(r.state, 'T1');
  assert.equal(it.state, 'running'); assert.equal(it.runId, null);
  assert.notEqual(it.dispatchKey, 'T1:aaa111:1');
  assert.equal(r.state.dispatchedKeys.length, 2);
});

test('#1 承認が空きスロット/lock/preflight を迂回しない・保護パスは承認だけでは突破不可', () => {
  const s = solo(); get(s, 'T1').locks = ['.github/workflows/claude.yml'];
  let r = step(s, [], cfg, t(0));
  assert.equal(get(r.state, 'T1').state, 'needs_approval');
  assert.equal(get(r.state, 'T1').stop.class, 'protected_path');
  r = step(r.state, [ap(r.state, 'ap', t(1), 'protected_path')], cfg, t(1));
  assert.ok(decided(r, 'rejected_absolute_protected_path'));
  assert.equal(get(r.state, 'T1').state, 'needs_approval');
  // 範囲変更(scope_changed)で初めて進める
  r = step(r.state, [sc(r.state, 'sc', t(2), ['tools/a/core.js'])], cfg, t(2));
  assert.equal(get(r.state, 'T1').state, 'running');
  // 設定上の（非絶対）保護パス: approvedLocks が一致する承認のみ有効
  const c2 = { ...cfg, protectedPaths: [...cfg.protectedPaths, 'tools/a/core.js'] };
  r = step(solo(), [], c2, t(0));
  assert.equal(get(r.state, 'T1').state, 'needs_approval');
  r = step(r.state, [ap(r.state, 'bad', t(1), 'protected_path', { approvedLocks: ['tools/zzz/x.js'] })], c2, t(1));
  assert.ok(decided(r, 'rejected_approval_scope_mismatch'));
  r = step(r.state, [ap(r.state, 'good', t(2), 'protected_path')], c2, t(2));
  assert.equal(get(r.state, 'T1').state, 'running');
  // preflight 未確認は dispatch しない
  const p = base(); p.preflight = { budget: 'unknown', permissions: 'local-only' };
  const rp = step(p, [], cfg, t(0));
  assert.equal(rp.dispatches.length, 0); assert.ok(rp.decisions.some((d) => d.reason === 'preflight_not_cleared'));
});

test('#2 古い証拠による偽 verified を防ぐ（run/HEAD 束縛）', () => {
  let r = startT1();
  r = step(r.state, [ev(r.state, 'f1', 'run_finished', t(2), { runId: 'r1', result: 'success', headSha: 'sha-r1' })], cfg, t(2));
  // V1 pass + V2 fail → 失敗→retry
  r = step(r.state, [ev(r.state, 'e1', 'evidence_submitted', t(3), { runId: 'r1', headSha: 'sha-r1', evidence: [ok('V1'), ng('V2')] })], cfg, t(3));
  assert.equal(get(r.state, 'T1').failures[0].signature, 'evidence:V2');
  assert.equal(get(r.state, 'T1').state, 'running'); // r2 dispatch
  r = step(r.state, [ev(r.state, 's2', 'run_started', t(4), { runId: 'r2' })], cfg, t(4));
  r = step(r.state, [ev(r.state, 'f2', 'run_finished', t(5), { runId: 'r2', result: 'success', headSha: 'sha-r2' })], cfg, t(5));
  // r2 の V2 だけ → V1 は不足（r1 の V1 は使えない）
  r = step(r.state, [ev(r.state, 'e2', 'evidence_submitted', t(6), { runId: 'r2', headSha: 'sha-r2', evidence: [ok('V2')] })], cfg, t(6));
  assert.equal(get(r.state, 'T1').state, 'review');
  assert.deepEqual(r.decisions.find((d) => d.action === 'review_waiting_evidence').missing, ['V1']);
  // 旧 run / 誤 SHA の証拠は拒否
  let r2 = step(r.state, [ev(r.state, 'e3', 'evidence_submitted', t(7), { runId: 'r1', headSha: 'sha-r1', evidence: [ok('V1')] })], cfg, t(7));
  assert.ok(r2.decisions.some((d) => /^(ignored_stale_run|rejected_reused_run_id)$/.test(d.action))); assert.equal(get(r2.state, 'T1').state, 'review');
  r2 = step(r.state, [ev(r.state, 'e4', 'evidence_submitted', t(7), { runId: 'r2', headSha: 'sha-r1', evidence: [ok('V1')] })], cfg, t(7));
  assert.ok(decided(r2, 'rejected_evidence_wrong_sha')); assert.equal(get(r2.state, 'T1').state, 'review');
  // 束縛されていない証拠(dispatchKey/headSha なし)、破損証拠
  r2 = step(r.state, [ev(r.state, 'e5', 'evidence_submitted', t(7), { runId: 'r2', evidence: [ok('V1')] })], cfg, t(7));
  assert.ok(decided(r2, 'rejected_unbound_event'));
  r2 = step(r.state, [ev(r.state, 'e6', 'evidence_submitted', t(7), { runId: 'r2', headSha: 'sha-r2', evidence: [{ level: 'V1', status: 'pass', command: 'c' }] })], cfg, t(7));
  assert.ok(decided(r2, 'rejected_invalid_evidence'));
  // 正しい fresh V1 で verified
  r = step(r.state, [ev(r.state, 'e7', 'evidence_submitted', t(8), { runId: 'r2', headSha: 'sha-r2', evidence: [ok('V1')] })], cfg, t(8));
  assert.equal(get(r.state, 'T1').state, 'verified');
  assert.equal(get(r.state, 'T1').evidence.length, 4); // 履歴は監査用に保持
  assert.ok(r.decisions.find((d) => d.action === 'verified').notPerformed.includes('V3'));
  assert.equal(validateState(r.state, cfg).ok, true);
  // 改ざん: 古い証拠だけで verified にした state は検証で拒否
  const forged = rt(r.state);
  get(forged, 'T1').evidence = get(forged, 'T1').evidence.filter((e) => e.runId === 'r1' && e.status === 'pass');
  assert.equal(validateState(forged, cfg).ok, false);
});

test('#2 タスク別 requiredLevels（V3 を要求した item は V3 証拠なしで verified にならない）', () => {
  const s = base(); get(s, 'T1').requiredLevels = ['V3'];
  let r = step(s, [], cfg, t(0));
  r = step(r.state, [ev(r.state, 's', 'run_started', t(1), { runId: 'r1' })], cfg, t(1));
  r = step(r.state, [ev(r.state, 'f', 'run_finished', t(2), { runId: 'r1', result: 'success', headSha: 'h1' })], cfg, t(2));
  r = step(r.state, [ev(r.state, 'e', 'evidence_submitted', t(3), { runId: 'r1', headSha: 'h1', evidence: [ok('V1'), ok('V2')] })], cfg, t(3));
  assert.equal(get(r.state, 'T1').state, 'review');
  assert.deepEqual(r.decisions.find((d) => d.action === 'review_waiting_evidence').missing, ['V3']);
  assert.throws(() => mergeConfig({ requiredLevels: ['V1'] }));
});

test('#3 遅延した旧 run のイベントは現 dispatch に混入しない', () => {
  let r = startT1();
  r = step(r.state, [ev(r.state, 'f1', 'run_finished', t(2), { runId: 'r1', result: 'failure', signature: 'x' })], cfg, t(2));
  const it = get(r.state, 'T1');
  assert.equal(it.state, 'running'); assert.equal(it.runId, null); assert.equal(it.dispatchKey, 'T1:aaa111:2');
  const old = { baseSha: 'aaa111', dispatchKey: 'T1:aaa111:1' };
  // 旧 run の late start / heartbeat / finish / evidence（別 event id）
  for (const [i, e] of [
    { type: 'run_started', runId: 'r1' }, { type: 'heartbeat', runId: 'r1' },
    { type: 'run_finished', runId: 'r1', result: 'success', headSha: 'h' },
    { type: 'evidence_submitted', runId: 'r1', headSha: 'h', evidence: [ok('V1')] },
  ].entries()) {
    const x = step(rt(r.state), [{ id: `late${i}`, itemId: 'T1', at: t(3), ...old, ...e }], cfg, t(3));
    assert.equal(get(x.state, 'T1').runId, null, e.type); assert.equal(get(x.state, 'T1').state, 'running', e.type);
    assert.ok(x.decisions.some((d) => /^(ignored|rejected)/.test(d.action) && d.eventId === `late${i}`), e.type);
  }
  // 現 dispatchKey に偽装しても旧 runId の再利用は拒否
  let x = step(r.state, [ev(r.state, 'fake', 'run_started', t(3), { runId: 'r1' })], cfg, t(3));
  assert.ok(decided(x, 'rejected_reused_run_id')); assert.equal(get(x.state, 'T1').runId, null);
  // runId/baseSha/dispatchKey 欠落は拒否
  x = step(r.state, [ev(r.state, 'nr', 'run_started', t(3), { runId: '' })], cfg, t(3));
  assert.ok(decided(x, 'rejected_unbound_event'));
  x = step(r.state, [{ ...ev(r.state, 'nb', 'run_started', t(3), { runId: 'r9' }), baseSha: '' }], cfg, t(3));
  assert.ok(decided(x, 'rejected_unbound_event'));
  // dispatch より前の時刻は順序違反
  x = step(r.state, [ev(r.state, 'early', 'run_started', t(1), { runId: 'r9' })], cfg, t(3));
  assert.ok(decided(x, 'rejected_out_of_order'));
  // 正しい r2 は pending/restart(JSON往復)を跨いでも登録される
  x = step(rt(r.state), [ev(r.state, 'ok2', 'run_started', t(3), { runId: 'r2' })], cfg, t(3));
  assert.equal(get(x.state, 'T1').runId, 'r2');
  // ready item への unsolicited run_started は拒否（dispatch ゲート迂回）
  const s = base(); const q = step(s, [], { ...cfg, maxParallel: 3 }, t(0));
  const g = get(q.state, 'T3'); assert.equal(g.state, 'ready');
  const u = step(q.state, [{ id: 'u', type: 'run_started', itemId: 'T3', at: t(1), runId: 'zz', baseSha: 'aaa111', dispatchKey: 'T3:aaa111:1' }], cfg, t(1));
  assert.ok(decided(u, 'rejected_unsolicited_run_started')); assert.notEqual(get(u.state, 'T3').state, 'running');
});

test('#4 lease 失効は生死不明: reconcile_pending で lock 保持、確認後のみ安全に置換', () => {
  const r1 = startT1();
  const r2 = step(r1.state, [], { ...cfg, maxParallel: 3, maxParallelPerAssignee: 3 }, t(40)); // 30分超
  const it = get(r2.state, 'T1');
  assert.equal(it.state, 'reconcile_pending');
  assert.ok(decided(r2, 'lease_expired_reconcile_pending'));
  assert.equal(it.failures, undefined); assert.equal(r2.dispatches.filter((d) => d.itemId === 'T1').length, 0);
  assert.ok(r2.decisions.some((d) => d.itemId === 'T3' && d.reason === 'lock_conflict' && d.with === 'T1')); // lock 保持
  // 繰り返し step しても置換されない
  const r3 = step(rt(r2.state), [], cfg, t(90));
  assert.equal(get(r3.state, 'T1').state, 'reconcile_pending'); assert.equal(r3.dispatches.length, 0);
  // 証拠なし/不一致の reconcile は拒否
  const rec = (id, x) => ev(r3.state, id, 'run_reconciled', t(91), { runId: 'r1', outcome: 'ended', by: 'adapter', ref: 'run#1 conclusion=cancelled', ...x });
  assert.ok(decided(step(r3.state, [rec('a', { by: '' })], cfg, t(91)), 'rejected_reconcile_without_evidence'));
  assert.ok(decided(step(r3.state, [rec('b', { runId: 'rX' })], cfg, t(91)), 'rejected_reconcile_mismatch'));
  assert.ok(decided(step(r3.state, [rec('c', { outcome: 'never_started' })], cfg, t(91)), 'rejected_reconcile_mismatch'));
  // 確認済み終了 → 失敗1回として数え、新 key で置換 dispatch（1回だけ）
  const r4 = step(r3.state, [rec('d')], cfg, t(91));
  assert.equal(get(r4.state, 'T1').failures[0].signature, 'reconciled:ended');
  assert.equal(get(r4.state, 'T1').dispatchKey, 'T1:aaa111:2'); assert.equal(r4.dispatches.length, 1);
  assert.equal(step(rt(r4.state), [rec('d')], cfg, t(92)).dispatches.length, 0);
  // 旧 run の late completion は置換後は無視される
  const late = step(r4.state, [ev(r3.state, 'late', 'run_finished', t(95), { runId: 'r1', result: 'success', headSha: 'h' })], cfg, t(95));
  assert.equal(get(late.state, 'T1').state, 'running');
  assert.ok(decided(late, 'ignored_stale_dispatch'));
});

test('#4 reconcile: never_started / late completion / late heartbeat / 順序違い heartbeat', () => {
  // 未登録 dispatch の失効 → never_started 確認で置換
  let r = step(base(), [], cfg, t(0));
  r = step(r.state, [], cfg, t(45));
  assert.equal(get(r.state, 'T1').state, 'reconcile_pending');
  const ns = step(r.state, [ev(r.state, 'ns', 'run_reconciled', t(46), { outcome: 'never_started', by: 'adapter', ref: 'no run found' })], cfg, t(46));
  assert.equal(get(ns.state, 'T1').failures[0].signature, 'reconciled:never_started');
  assert.equal(ns.dispatches.length, 1);
  // late 完了（success）は confirmed terminal として review へ
  r = startT1();
  r = step(r.state, [], cfg, t(45));
  assert.equal(get(r.state, 'T1').state, 'reconcile_pending');
  const lf = step(r.state, [ev(r.state, 'lf', 'run_finished', t(44), { runId: 'r1', result: 'success', headSha: 'h1' })], cfg, t(46));
  assert.equal(get(lf.state, 'T1').state, 'review'); assert.equal(lf.dispatches.filter((d) => d.itemId === 'T1').length, 0);
  // 生存を示す late heartbeat（より新しい時刻）→ running に戻るが、まだ期限内の場合のみ
  const hb = step(r.state, [ev(r.state, 'hb', 'heartbeat', t(44), { runId: 'r1' })], cfg, t(45));
  assert.equal(get(hb.state, 'T1').state, 'running');
  assert.equal(get(hb.state, 'T1').lease.expiresAt, t(74));
  // 古い順序の heartbeat は lease を縮めない/延ばさない
  const run = startT1().state;
  const a = step(run, [ev(run, 'h-new', 'heartbeat', t(20), { runId: 'r1' })], cfg, t(20));
  const b = step(a.state, [ev(a.state, 'h-old', 'heartbeat', t(10), { runId: 'r1' })], cfg, t(21));
  assert.ok(decided(b, 'ignored_out_of_order_heartbeat'));
  assert.equal(get(b.state, 'T1').lease.heartbeatAt, t(20)); assert.equal(get(b.state, 'T1').lease.expiresAt, t(50));
  // 失効済みの running へ古い heartbeat が来ても期限を延ばさない
  const exp = step(a.state, [ev(a.state, 'h-stale', 'heartbeat', t(5), { runId: 'r1' })], cfg, t(60));
  assert.equal(get(exp.state, 'T1').state, 'reconcile_pending');
});

test('#4 stop_requested / cancel は実 run の確認前に lock を解放しない。明示的失敗は通常 retry', () => {
  let r = startT1();
  r = step(r.state, [{ id: 'sr', type: 'stop_requested', itemId: 'T1', at: t(2), class: 'budget' }], cfg, t(2));
  assert.equal(get(r.state, 'T1').state, 'reconcile_pending'); assert.ok(decided(r, 'stop_pending_confirmation'));
  assert.ok(r.decisions.some((d) => d.itemId === 'T3' && d.reason === 'lock_conflict'));
  // 確認(run_finished)で初めて停止
  const fin = step(r.state, [ev(r.state, 'fin', 'run_finished', t(3), { runId: 'r1', result: 'failure', signature: 'killed' })], cfg, t(3));
  assert.equal(get(fin.state, 'T1').state, 'needs_approval'); assert.equal(get(fin.state, 'T1').failures, undefined);
  let c = startT1();
  c = step(c.state, [{ id: 'cx', type: 'cancel', itemId: 'T1', at: t(2) }], cfg, t(2));
  assert.equal(get(c.state, 'T1').state, 'reconcile_pending'); assert.ok(decided(c, 'cancel_pending_confirmation'));
  c = step(c.state, [ev(c.state, 'rc', 'run_reconciled', t(3), { runId: 'r1', outcome: 'cancelled', by: 'adapter', ref: 'run cancelled' })], cfg, t(3));
  assert.equal(get(c.state, 'T1').state, 'cancelled');
  // 未起動 item の cancel は即時
  assert.equal(get(step(base(), [{ id: 'c2', type: 'cancel', itemId: 'T2', at: t(1) }], cfg, t(1)).state, 'T2').state, 'cancelled');
  // 明示的な run_finished 失敗は即 retry
  const f = startT1();
  const rr = step(f.state, [ev(f.state, 'ff', 'run_finished', t(2), { runId: 'r1', result: 'failure', signature: 'boom' })], cfg, t(2));
  assert.equal(get(rr.state, 'T1').dispatchKey, 'T1:aaa111:2'); assert.equal(rr.dispatches.length, 1);
});

test('#5 依存/state/config/event の検証: ready+未解決deps は dispatch せず、不正入力は fail closed', () => {
  const s = base(); const t1 = get(s, 'T1'); t1.state = 'ready'; t1.deps = ['T2'];
  assert.throws(() => step(s, [], cfg, t(0)), /依存/.test.bind(/依存/) && /invalid state/); // T2 未 verified の ready 復元は構造的に不正
  const s2 = base(); get(s2, 'T1').state = 'ready'; get(s2, 'T1').deps = ['T2']; get(s2, 'T2').deps = [];
  const r = step(s2, [], cfg, t(0)); // T1 ready+T2 queued → T1 は依存未 verified で dispatch されない
  assert.ok(r.decisions.some((d) => d.itemId === 'T1' && d.reason === 'deps_not_verified'));
  assert.notEqual(get(r.state, 'T1').state, 'running');
  const bad = (fn, re) => { const x = base(); fn(x); assert.throws(() => step(x, [], cfg, t(0)), re); const v = validateState(x, cfg); assert.equal(v.ok, false); };
  bad((x) => get(x, 'T2').id = 'T1', /重複/);
  bad((x) => { get(x, 'T1').deps = ['T9']; }, /未知の依存/);
  bad((x) => { get(x, 'T1').deps = ['T2']; }, /循環/);
  bad((x) => { delete get(x, 'T1').baseSha; }, /baseSha/);
  bad((x) => { delete get(x, 'T1').assignee; }, /assignee/);
  bad((x) => { get(x, 'T1').locks = []; }, /lock/);
  bad((x) => { get(x, 'T1').locks = ['a/../b']; }, /lock 不正/);
  bad((x) => { get(x, 'T1').locks = ['a/{b,c}']; }, /lock 不正/);
  bad((x) => { get(x, 'T1').attempt = -1; }, /attempt/);
  bad((x) => { x.counters = { duplicateRunObserved: 'x' }; }, /counters/);
  bad((x) => { x.dispatchedKeys = ['k', 'k']; }, /dispatchedKeys/);
  bad((x) => { delete x.preflight; }, /preflight/);
  bad((x) => { delete x.repo; }, /headSha/);
  bad((x) => { get(x, 'T1').history = [{ at: 'yesterday', to: 'queued' }]; }, /history/);
  bad((x) => { x.externalActiveWork = [{ ref: '#77' }]; }, /externalActiveWork/);
  bad((x) => { get(x, 'T1').state = 'running'; }, /current|lease/);
  // 外部作業の範囲が全体("**") = 不明 → 全 dispatch 停止（暗黙に安全扱いしない）
  const ex = base(); ex.externalActiveWork = [{ ref: '#75', locks: ['**'] }];
  const re = step(ex, [], cfg, t(0));
  assert.equal(re.dispatches.length, 0); assert.ok(re.decisions.some((d) => d.reason === 'external_active_work_unknown_scope'));
  // 不正 event は throw、未来時刻は保留
  assert.throws(() => step(base(), [{ type: 'cancel', itemId: 'T1', at: t(1) }], cfg, t(1)), /id/);
  assert.throws(() => step(base(), [{ id: 'x', type: 'bogus', itemId: 'T1', at: t(1) }], cfg, t(1)), /type/);
  assert.throws(() => step(base(), [{ id: 'x', type: 'cancel', itemId: 'T1', at: 'yesterday' }], cfg, t(1)), /at/);
  assert.throws(() => step(base(), [], cfg, 'now'), /now/);
  const fut = step(base(), [{ id: 'fut', type: 'cancel', itemId: 'T2', at: t(30) }], cfg, t(1));
  assert.ok(decided(fut, 'deferred_future_event')); assert.equal(get(fut.state, 'T2').state, 'queued');
  assert.equal(fut.state.processedEventIds.includes('fut'), false);
  // config: implementer 変更・基準低減・未知キーは拒否、禁止事項/保護は union
  assert.throws(() => mergeConfig({ implementer: 'chatgpt' }), /implementer/);
  assert.throws(() => mergeConfig({ requiredLevels: ['V2'] }), /V1,V2/);
  assert.throws(() => mergeConfig({ protectedPaths: ['/abs'] }), /protectedPaths/);
  assert.throws(() => mergeConfig({ bogus: 1 }), /未知/);
  assert.throws(() => mergeConfig({ allowExternalWrites: 'false' }));
  const m = mergeConfig({ forbidden: ['x'], protectedPaths: [] });
  assert.ok(m.forbidden.includes('main への直接 push / merge') && m.protectedPaths.includes('.github/workflows/**') && m.protectedPaths.includes('.env.*'));
  // CLI: 不正 state は plan を出さず exit 1
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dcp-bad-'));
  const bs = base(); get(bs, 'T1').locks = [];
  fs.writeFileSync(path.join(tmp, 's.json'), JSON.stringify(bs));
  for (const sub of ['plan', 'step']) {
    const c = spawnSync('node', [`${D}/cli.js`, sub, '--state', path.join(tmp, 's.json'), '--now', t(0)], { encoding: 'utf8' });
    assert.equal(c.status, 1); assert.equal(c.stdout, '');
  }
});

test('#6 保護パス matcher: .env.production・ネスト・ディレクトリ・workflow・兄弟・不正パス', () => {
  const generic = load('config/generic.example.json');
  const protectedBy = (c, lock) => { const s = base(); get(s, 'T1').locks = [lock]; return get(step(s, [], c, t(0)).state, 'T1').state === 'needs_approval'; };
  for (const lock of ['.env', '.env.production', '.env.local', 'config/.env.production', 'apps/web/.env', '.github/workflows/ci.yml', '.github/workflows/', '.github', 'secrets/key.txt', 'x/credentials.json', 'certs/a.PEM', '.ENV.production'])
    assert.ok(protectedBy(generic, lock), `generic: ${lock}`);
  for (const f of ['livecity', 'bannerstudio', 'generic']) {
    const c = load(`config/${f}.example.json`);
    for (const lock of ['.github/workflows/claude.yml', '.env.production', 'nested/.env.staging', '.github/workflows/**'])
      assert.ok(protectedBy(c, lock), `${f}: ${lock}`);
  }
  const lc = load('config/livecity.example.json');
  for (const lock of ['data/raw/x.json', 'data/raw', 'public/data/buildings/a/b.json', 'public/osaka_3d_buildings.fullward-v3.html']) assert.ok(protectedBy(lc, lock), `livecity: ${lock}`);
  // 兄弟/非該当
  for (const lock of ['tools/a/x.js', 'data/rawx/a.json', 'envfile.js', 'src/env.js', '.github-notes/x.md', 'public/data/buildings2/x'])
    assert.ok(!protectedBy(lc, lock), `non-protected: ${lock}`);
  assert.ok(!locksOverlap(['a/**'], ['ab/c.js'])); assert.ok(locksOverlap(['a/**'], ['a/b/c.js'])); assert.ok(locksOverlap(['a/'], ['a/b'])); assert.ok(!locksOverlap(['a/x'], ['a/xy']));
  assert.ok(locksOverlap(['**/x.js'], ['a/b/x.js'])); assert.ok(locksOverlap(['a/*.js'], ['a/b.js'])); assert.ok(!locksOverlap(['a/*.js'], ['a/b.ts']));
  // 不正/曖昧は拒否（黙って通さない）
  for (const p of ['', '/etc/passwd', '../x', 'a/../b', 'a//b', 'a\\b', 'a/./b', './', 'a/b?', 'a/[ab]', 'a/{b,c}', '!a', 'a/**b', 'a\u0000b', 5, null])
    assert.ok(validatePattern(p), `should reject ${JSON.stringify(p)}`);
  assert.equal(validatePattern('./tools/a/**'), null); assert.equal(validatePattern('.env*'), null);
  assert.throws(() => locksOverlap(['../x'], ['a']));
  assert.throws(() => mergeConfig({ protectedPaths: ['a/{b,c}'] }), /protectedPaths/);
});

test('重複イベント・再実行: 冪等（二重起動しない・状態不変）', () => {
  const r1 = startT1();
  const events = [ev(r1.state, 's-r1', 'run_started', t(1), { runId: 'r1' })];
  const r2 = step(r1.state, events, cfg, t(2));
  assert.ok(decided(r2, 'ignored_duplicate_event'));
  const strip = (s) => JSON.stringify({ ...s, updatedAt: 0, counters: 0, audit: 0 });
  assert.equal(strip(r2.state), strip(r1.state));
  const a = step(base(), [], cfg, t(0)); const b = step(a.state, [], cfg, t(0));
  assert.equal(a.dispatches.length, 1); assert.equal(b.dispatches.length, 0);
  assert.deepEqual(step(base(), [], cfg, t(0)), step(base(), [], cfg, t(0)));
});

test('running 既存: 別runIdの run_started は拒否、heartbeat で lease 延長', () => {
  let r = startT1();
  r = step(r.state, [ev(r.state, 'd1', 'run_started', t(2), { runId: 'r-other' })], cfg, t(2));
  assert.ok(decided(r, 'duplicate_run_quarantined'));
  assert.equal(get(r.state, 'T1').state, 'reconcile_pending'); // 隔離: lock 保持、heartbeat では復帰しない
  assert.equal(get(r.state, 'T1').runId, 'r1');
  r = step(r.state, [ev(r.state, 'h1', 'heartbeat', t(20), { runId: 'r1' })], cfg, t(20));
  assert.equal(get(r.state, 'T1').lease.heartbeatAt, t(20));
});

test('#7 KPI: 重複起動の観測が JSON 往復後も残り、二重計数せず、未計測と 0 を区別', () => {
  let r = startT1();
  assert.equal(computeKpis(r.state).duplicateDispatchCount, 0);        // 計測済みの 0
  assert.equal(computeKpis(base()).duplicateDispatchCount, null);      // 未計測
  assert.equal(computeKpis(base()).duplicateMeasured, false);
  r = step(r.state, [ev(r.state, 'dup1', 'run_started', t(2), { runId: 'r-other' })], cfg, t(2));
  assert.ok(decided(r, 'duplicate_run_quarantined'));
  assert.equal(computeKpis(r.state).duplicateDispatchCount, 1);
  assert.match(computeKpis(r.state).basis, /dry-run simulation/);
  const back = rt(r.state);
  assert.equal(computeKpis(back).duplicateDispatchCount, 1);
  // 同一イベントの再配送は二重計上しない（イベント重複は別カウンタ）
  const again = step(back, [ev(back, 'dup1', 'run_started', t(2), { runId: 'r-other' })], cfg, t(3));
  let k = computeKpis(again.state);
  assert.equal(k.duplicateDispatchCount, 1); assert.equal(k.duplicateEventsIgnored, 1);
  const again2 = step(again.state, [ev(back, 'dup1', 'run_started', t(2), { runId: 'r-other' })], cfg, t(4));
  assert.equal(computeKpis(again2.state).duplicateEventsIgnored, 1);
  // 別イベントIDで再度観測 → 2
  const second = step(again2.state, [ev(back, 'dup2', 'run_started', t(5), { runId: 'r-third' })], cfg, t(5));
  assert.equal(computeKpis(second.state).duplicateDispatchCount, 2);
  // 別イベント ID でも同一 runId の再観測は一意 run として二重計上しない
  const sameRun = step(second.state, [ev(back, 'dup3', 'run_started', t(6), { runId: 'r-third' })], cfg, t(6));
  assert.equal(computeKpis(sameRun.state).duplicateDispatchCount, 2);
  assert.ok(second.state.audit.duplicateRunObserved.length <= 200);
  // 通常 KPI
  let n = startT1();
  n = step(n.state, [ev(n.state, 'e2', 'run_finished', t(10), { runId: 'r1', result: 'success', headSha: 'h' })], cfg, t(10));
  n = step(n.state, [ev(n.state, 'e3', 'evidence_submitted', t(12), { runId: 'r1', headSha: 'h', evidence: [ok('V1'), ok('V2')] })], cfg, t(12));
  k = computeKpis(n.state);
  assert.equal(typeof k.waitSec, 'number'); assert.equal(typeof k.cycleSec, 'number'); assert.equal(k.autoProgressRate, 1);
});

test('stale SHA / 遅延イベント(古いrun)は無視、未起動 item は repo head に追従', () => {
  let r = startT1();
  r = step(r.state, [{ ...ev(r.state, 'st', 'run_finished', t(5), { runId: 'r1', result: 'success', headSha: 'h' }), baseSha: 'old000' }], cfg, t(5));
  assert.ok(decided(r, 'ignored_stale_sha'));
  assert.equal(get(r.state, 'T1').state, 'running');
  r = step(r.state, [ev(r.state, 'lt', 'run_finished', t(6), { runId: 'r0', result: 'success', headSha: 'h' })], cfg, t(6));
  assert.ok(decided(r, 'ignored_stale_run'));
  const s = base(); s.repo.headSha = 'bbb222';
  const r2 = step(s, [], cfg, t(0));
  assert.equal(get(r2.state, 'T2').baseSha, 'bbb222');
  assert.equal(get(r2.state, 'T1').dispatchKey, 'T1:bbb222:1');
});

test('証拠: fail 証拠は失敗扱い、ChatGPT担当は起動しない、成功は headSha 必須', () => {
  let r = startT1();
  const nohead = step(r.state, [ev(r.state, 'nh', 'run_finished', t(3), { runId: 'r1', result: 'success' })], cfg, t(3));
  assert.ok(decided(nohead, 'rejected_missing_head_sha')); assert.equal(get(nohead.state, 'T1').state, 'running');
  const s = base(); get(s, 'T1').assignee = 'chatgpt';
  assert.ok(step(s, [], cfg, t(0)).decisions.some((d) => d.reason === 'assignee_not_implementer'));
});

test('cancel は終端、以降のイベントは無視', () => {
  let r = step(base(), [{ id: 'c', type: 'cancel', itemId: 'T2', at: t(1) }], cfg, t(1));
  assert.equal(get(r.state, 'T2').state, 'cancelled');
  r = step(r.state, [{ id: 'c2', type: 'run_started', itemId: 'T2', at: t(2), runId: 'z', baseSha: 'aaa111', dispatchKey: 'k' }], cfg, t(2));
  assert.ok(decided(r, 'ignored_terminal'));
});

test('状態復元: JSON往復後も同じ判定。validate が不整合を検出', () => {
  const r = startT1();
  assert.deepEqual(step(rt(r.state), [], cfg, t(2)), step(r.state, [], cfg, t(2)));
  assert.equal(validateState(r.state, cfg).ok, true);
  const bad = base(); get(bad, 'T2').deps = ['T9']; get(bad, 'T1').deps = ['T2']; get(bad, 'T1').state = 'verified';
  const v = validateState(bad, cfg);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => /未知の依存/.test(e)) && v.errors.some((e) => /review|証拠不足/.test(e)));
});

test('Phase 1 安全: 外部書込設定・実投稿フラグ・未知フラグは拒否、3構成例が有効', () => {
  assert.throws(() => step(base(), [], { allowExternalWrites: true }, t(0)));
  assert.throws(() => step(base(), [], { phase: 2 }, t(0)));
  for (const args of [['plan', '--post'], ['plan', '--bogus', 'x'], ['plan', '--dispatch', 'x'], ['bogus'], ['plan', 'extra'], ['kpi', '--config', 'x']]) {
    const r = spawnSync('node', [`${D}/cli.js`, ...args], { encoding: 'utf8' });
    assert.equal(r.status, 2, args.join(' '));
  }
  for (const f of ['livecity', 'bannerstudio', 'generic']) {
    const c = load(`config/${f}.example.json`);
    assert.equal(step(base(), [], c, t(0)).dispatches[0].posted, false);
    assert.ok(mergeConfig(c).protectedPaths.includes('.github/workflows/**'));
  }
  const cli = spawnSync('node', [`${D}/cli.js`, 'plan', '--config', `${D}/config/generic.example.json`, '--state', `${D}/fixtures/base.state.json`, '--now', t(0)], { encoding: 'utf8' });
  assert.equal(cli.status, 0); assert.equal(JSON.parse(cli.stdout).posted, false);
  const val = spawnSync('node', [`${D}/cli.js`, 'validate', '--state', `${D}/fixtures/base.state.json`], { encoding: 'utf8' });
  assert.equal(val.status, 0);
});

test('#8 可搬性: ルート package.json に type=module が無い repo へコピーしても動く（Node 18+ 標準機能のみ）', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dcp-port-'));
  fs.writeFileSync(path.join(tmp, 'package.json'), '{"name":"host","version":"1.0.0"}'); // type 無し(CJS)
  fs.cpSync(D, path.join(tmp, 'tools/development-control-plane'), { recursive: true });
  const cli = path.join(tmp, 'tools/development-control-plane/cli.js');
  const s = path.join(tmp, 'tools/development-control-plane/fixtures/base.state.json');
  const c = path.join(tmp, 'tools/development-control-plane/config/generic.example.json');
  for (const args of [['validate', '--config', c, '--state', s], ['plan', '--config', c, '--state', s, '--now', t(0)], ['kpi', '--state', s]]) {
    const r = spawnSync('node', [cli, ...args], { encoding: 'utf8', cwd: tmp });
    assert.equal(r.status, 0, `${args[0]}: ${r.stderr}`);
  }
  assert.equal(JSON.parse(fs.readFileSync(path.join(tmp, 'package.json'), 'utf8')).type, undefined); // ホストの package.json は無変更
  assert.equal(JSON.parse(fs.readFileSync(`${D}/package.json`, 'utf8')).type, 'module');
});

test('コントローラ/CLI はネットワーク・子プロセスを使わず、書込は --out のみ', () => {
  const src = fs.readFileSync(`${D}/lib/controller.js`, 'utf8');
  assert.ok(!/node:(http|https|http2|net|dgram|dns|tls|child_process|fs)|fetch\(|XMLHttpRequest|process\.env/.test(src));
  const cli = fs.readFileSync(`${D}/cli.js`, 'utf8');
  assert.ok(!/node:(http|https|http2|net|dgram|dns|tls|child_process)|fetch\(|XMLHttpRequest/.test(cli));
  assert.equal((cli.match(/writeFileSync/g) || []).length, 1);
});

// ======== 最終補正(2/2)の回帰: P0 #1〜#6 ========
const failRuns = (state, n) => { let r = step(state, [], cfg, t(0)); let m = 1; for (let k = 1; k <= n; k++) {
  r = step(r.state, [ev(r.state, `s${k}`, 'run_started', t(m++), { runId: `r${k}` })], cfg, t(m));
  r = step(r.state, [ev(r.state, `f${k}`, 'run_finished', t(m++), { runId: `r${k}`, result: 'failure', signature: 'test_fail' })], cfg, t(m)); } return r; };

test('P0-1 再試行上限の迂回: exhausted 後の別 class 停止/承認で dispatch できない（final gate は stop 状態に依存しない）', () => {
  let r = failRuns(solo(), 3);
  assert.equal(get(r.state, 'T1').stop.class, 'retry_exhausted');
  r = step(r.state, [{ id: 'sr', type: 'stop_requested', itemId: 'T1', at: t(41), class: 'budget' }], cfg, t(41));
  const it = get(r.state, 'T1');
  assert.equal(it.stop.class, 'retry_exhausted');                 // 上書きされない
  assert.deepEqual(it.stop.additional.map((e) => e.class), ['budget']);
  assert.equal(it.state, 'blocked');
  r = step(r.state, [ap(r.state, 'ab', t(42), 'budget')], cfg, t(42));  // budget のみ解除。exhausted は残る
  assert.ok(decided(r, 'approval_partial'));
  assert.equal(get(r.state, 'T1').state, 'blocked'); assert.equal(r.dispatches.length, 0);
  assert.equal(get(r.state, 'T1').attempt, 3);
  // extraRetries 明示なし/範囲外は拒否（既定の延長なし）
  for (const x of [{}, { extraRetries: 0 }, { extraRetries: 6 }, { extraRetries: 'a' }]) {
    const rr = step(r.state, [ap(r.state, `x${JSON.stringify(x)}`, t(43), 'retry_exhausted', x)], cfg, t(43));
    assert.ok(decided(rr, 'rejected_invalid_extra_retries')); assert.equal(rr.dispatches.length, 0);
  }
  // 状態を ready に改竄しても final gate が止める
  const forged = rt(r.state); const f = get(forged, 'T1'); f.state = 'ready'; f.stop = null; f.current = null;
  const rf = step(forged, [], cfg, t(44));
  assert.equal(rf.dispatches.length, 0); assert.ok(rf.decisions.some((d) => d.reason === 'retry_budget_exhausted'));
  // 明示的な owner 延長のみ有効（stop gen に束縛）
  const ok1 = step(r.state, [ap(r.state, 'ax', t(45), 'retry_exhausted', { extraRetries: 1 })], cfg, t(45));
  assert.equal(ok1.dispatches.length, 1); assert.equal(get(ok1.state, 'T1').extraRetries, 1);
  // 同一承認の再投入/再起動で延長が重複しない
  const again = step(rt(ok1.state), [ap(r.state, 'ax', t(45), 'retry_exhausted', { extraRetries: 1 })], cfg, t(46));
  assert.equal(again.dispatches.length, 0); assert.equal(get(again.state, 'T1').extraRetries, 1);
});

test('P0-1b 同時の別理由停止(実行中): 双方が保持され、片方の承認では再開しない', () => {
  let r = startT1(solo());
  r = step(r.state, [{ id: 'q1', type: 'stop_requested', itemId: 'T1', at: t(2), class: 'budget' }, { id: 'q2', type: 'stop_requested', itemId: 'T1', at: t(2), class: 'security' }], cfg, t(2));
  assert.equal(get(r.state, 'T1').state, 'reconcile_pending');
  r = step(r.state, [ev(r.state, 'rc', 'run_reconciled', t(3), { runId: 'r1', outcome: 'ended', by: 'adapter', ref: 'x' })], cfg, t(3));
  const it = get(r.state, 'T1');
  assert.deepEqual([it.stop.class, ...it.stop.additional.map((e) => e.class)].sort(), ['budget', 'security']);
  r = step(r.state, [ap(r.state, 'a1', t(4), 'budget')], cfg, t(4));
  assert.equal(get(r.state, 'T1').state, 'needs_approval'); assert.equal(r.dispatches.length, 0);
  r = step(r.state, [ap(r.state, 'a2', t(5), 'security')], cfg, t(5));
  assert.equal(r.dispatches.length, 1);
});

test('P0-2 古い/別対象の承認は無効: 順序・世代・base・範囲に束縛、有効承認は JSON 往復後も1回のみ', () => {
  let r = startT1(solo());
  r = step(r.state, [ev(r.state, 'fin', 'run_finished', t(2), { runId: 'r1', stopClass: 'budget' })], cfg, t(2));
  const stale = ap(r.state, 'old', t(1), 'budget');              // 停止(00:02)より古い
  let x = step(r.state, [stale], cfg, t(3));
  assert.ok(decided(x, 'rejected_stale_approval')); assert.equal(x.dispatches.length, 0);
  assert.ok(decided(step(r.state, [ap(r.state, 'g', t(3), 'budget', { stopGen: 99 })], cfg, t(3)), 'rejected_stale_approval_generation'));
  assert.ok(decided(step(r.state, [ap(r.state, 'g2', t(3), 'budget', { stopGen: undefined })], cfg, t(3)), 'rejected_stale_approval_generation'));
  assert.ok(decided(step(r.state, [ap(r.state, 'b', t(3), 'budget', { baseSha: 'zzz' })], cfg, t(3)), 'rejected_approval_wrong_base'));
  assert.ok(decided(step(r.state, [ap(r.state, 'l', t(3), 'budget', { approvedLocks: ['other/x.js'] })], cfg, t(3)), 'rejected_approval_scope_mismatch'));
  assert.ok(decided(step(r.state, [ap(r.state, 'w', t(3), 'budget', { itemId: 'T2' })], cfg, t(3)), 'ignored_unknown_item'));
  const good = ap(r.state, 'good', t(3), 'budget');
  r = step(r.state, [good], cfg, t(3));
  assert.equal(r.dispatches.length, 1); assert.equal(get(r.state, 'T1').dispatchKey, 'T1:aaa111:2');
  const rp = step(rt(r.state), [good], cfg, t(4)); assert.equal(rp.dispatches.length, 0);
  // 後続の同 class 停止: 旧承認の再利用(新 ID)は世代不一致で拒否
  r = step(r.state, [ev(r.state, 's2', 'run_started', t(4), { runId: 'r2' })], cfg, t(4));
  r = step(r.state, [ev(r.state, 'f2', 'run_finished', t(5), { runId: 'r2', stopClass: 'budget' })], cfg, t(5));
  const reuse = step(r.state, [{ ...good, id: 'good2', at: t(6) }], cfg, t(6));
  assert.ok(decided(reuse, 'rejected_stale_approval_generation')); assert.equal(reuse.dispatches.length, 0);
  assert.equal(step(r.state, [ap(r.state, 'good3', t(6), 'budget')], cfg, t(6)).dispatches.length, 1);
});

test('P0-3 重複の実 run は隔離: 全観測 run の終端確認まで置換せず、再起動・遅延イベントでも維持', () => {
  let r = startT1(solo());
  r = step(r.state, [ev(r.state, 'd', 'run_started', t(2), { runId: 'r2' })], cfg, t(2));
  assert.ok(decided(r, 'duplicate_run_quarantined')); assert.equal(get(r.state, 'T1').state, 'reconcile_pending');
  r = step(r.state, [ev(r.state, 'f1', 'run_finished', t(3), { runId: 'r1', result: 'failure', signature: 'x' })], cfg, t(3));
  assert.ok(decided(r, 'awaiting_duplicate_run_resolution'));
  assert.equal(r.dispatches.length, 0); assert.equal(get(r.state, 'T1').state, 'reconcile_pending');
  assert.equal(step(rt(r.state), [], cfg, t(60)).dispatches.length, 0);       // 再起動・時間経過でも置換しない
  assert.ok(decided(step(rt(r.state), [ev(r.state, 'h2', 'heartbeat', t(4), { runId: 'r2' })], cfg, t(4)), 'ignored_extra_run_heartbeat'));
  assert.ok(validateState(r.state, cfg).ok);
  // 重複 run の終端確認 → 失敗確認済みの原本と合わせて有界 retry
  const rr = step(r.state, [ev(r.state, 'f2', 'run_finished', t(5), { runId: 'r2', result: 'failure' })], cfg, t(5));
  assert.equal(rr.dispatches.length, 1); assert.equal(get(rr.state, 'T1').dispatchKey, 'T1:aaa111:2');
  assert.equal(get(rr.state, 'T1').failures.length, 1);
  // 逆順（重複が先に終端、原本が後）
  let q = startT1(solo());
  q = step(q.state, [ev(q.state, 'd', 'run_started', t(2), { runId: 'r2' })], cfg, t(2));
  q = step(q.state, [ev(q.state, 'rc', 'run_reconciled', t(3), { runId: 'r2', outcome: 'cancelled', by: 'adapter', ref: 'x' })], cfg, t(3));
  assert.equal(get(q.state, 'T1').state, 'reconcile_pending');
  q = step(q.state, [ev(q.state, 'f1', 'run_finished', t(4), { runId: 'r1', result: 'failure', signature: 'x' })], cfg, t(4));
  assert.equal(q.dispatches.length, 1);
  // 重複下の成功は採用せず（review/verified に進めない）
  let w = startT1(solo());
  w = step(w.state, [ev(w.state, 'd', 'run_started', t(2), { runId: 'r2' })], cfg, t(2));
  w = step(w.state, [ev(w.state, 'f1', 'run_finished', t(3), { runId: 'r1', result: 'success', headSha: 'bbb222' })], cfg, t(3));
  w = step(w.state, [ev(w.state, 'f2', 'run_finished', t(4), { runId: 'r2', result: 'failure' })], cfg, t(4));
  assert.notEqual(get(w.state, 'T1').state, 'review'); assert.equal(get(w.state, 'T1').failures[0].signature, 'duplicate_run_observed(success_discarded)');
  // 一意 run 単位の計数（別 event id の再観測で増えない）
  const k = step(rt(r.state), [ev(r.state, 'dx', 'run_started', t(6), { runId: 'r2' })], cfg, t(6));
  assert.equal(computeKpis(k.state).duplicateDispatchCount, 1);
});

test('P0-4 review 後の遅延/重複イベントは throw せず無視、次 item を飢餓させない。新しい生存証拠より古い終端は lock を解放しない', () => {
  let r = step(base(), [], cfg, t(0));
  r = step(r.state, [ev(r.state, 's', 'run_started', t(1), { runId: 'r1' })], cfg, t(1));
  r = step(r.state, [ev(r.state, 'f', 'run_finished', t(2), { runId: 'r1', result: 'success', headSha: 'bbb222' })], cfg, t(2));
  assert.equal(get(r.state, 'T1').state, 'review');
  const late = [
    ev(r.state, 'l1', 'run_finished', t(3), { runId: 'r1', result: 'success', headSha: 'bbb222' }),
    ev(r.state, 'l2', 'heartbeat', t(3), { runId: 'r1' }),
    ev(r.state, 'l3', 'run_reconciled', t(3), { runId: 'r1', outcome: 'ended', by: 'a', ref: 'x' }),
    ev(r.state, 'l4', 'run_started', t(3), { runId: 'r9', dispatchKey: 'T1:zzz999:7' }), // 別（過去/無関係）dispatch
  ];
  let x;
  assert.doesNotThrow(() => { x = step(r.state, late, cfg, t(4)); });
  assert.equal(get(x.state, 'T1').state, 'review');
  assert.equal(x.decisions.filter((d) => d.action === 'ignored_late_event_after_review').length, 3);
  assert.ok(decided(x, 'ignored_stale_dispatch')); // 無関係 dispatch は現 run と混同しない
  assert.doesNotThrow(() => step(rt(x.state), late, cfg, t(5)));     // 再生
  x = step(x.state, [ev(x.state, 'ev', 'evidence_submitted', t(5), { runId: 'r1', headSha: 'bbb222', evidence: [ok('V1'), ok('V2')] })], cfg, t(5));
  assert.equal(get(x.state, 'T1').state, 'verified'); assert.equal(get(x.state, 'T2').state, 'running'); // T2 が飢餓しない
  // 新しい heartbeat より古い終端は拒否（ロック保持）
  let h = startT1(solo());
  h = step(h.state, [ev(h.state, 'hb', 'heartbeat', t(10), { runId: 'r1' })], cfg, t(10));
  const o1 = step(h.state, [ev(h.state, 'old', 'run_finished', t(5), { runId: 'r1', result: 'failure', signature: 's' })], cfg, t(11));
  assert.ok(decided(o1, 'rejected_terminal_older_than_heartbeat')); assert.equal(get(o1.state, 'T1').state, 'running'); assert.equal(o1.dispatches.length, 0);
  const o2 = step(h.state, [ev(h.state, 'old2', 'run_reconciled', t(5), { runId: 'r1', outcome: 'ended', by: 'a', ref: 'x' })], cfg, t(11));
  assert.ok(decided(o2, 'rejected_terminal_older_than_heartbeat')); assert.equal(o2.dispatches.length, 0);
});

test('P0-5 矛盾した run_finished(success+stopClass) は成功にも停止確定にもせず、reconcile 待ち。不明な result/stopClass は retry しない', () => {
  let r = startT1(solo());
  r = step(r.state, [ev(r.state, 'f', 'run_finished', t(2), { runId: 'r1', result: 'success', headSha: 'bbb222', stopClass: 'budget' })], cfg, t(2));
  assert.ok(decided(r, 'rejected_contradictory_finish'));
  assert.equal(get(r.state, 'T1').state, 'reconcile_pending'); assert.ok(get(r.state, 'T1').current); assert.equal(get(r.state, 'T1').review, null);
  assert.equal(r.dispatches.length, 0);
  const e = step(r.state, [ev(r.state, 'ev', 'evidence_submitted', t(3), { runId: 'r1', headSha: 'bbb222', evidence: [ok('V1'), ok('V2')] })], cfg, t(3));
  assert.notEqual(get(e.state, 'T1').state, 'verified'); assert.equal(get(e.state, 'T1').state, 'reconcile_pending');
  assert.equal(step(rt(r.state), [], cfg, t(90)).dispatches.length, 0);
  r = step(r.state, [ev(r.state, 'rc', 'run_reconciled', t(3), { runId: 'r1', outcome: 'ended', by: 'a', ref: 'x' })], cfg, t(3));
  assert.equal(get(r.state, 'T1').state, 'needs_approval'); assert.equal(get(r.state, 'T1').stop.class, 'budget');
  for (const bad of [{ result: 'weird' }, { result: 'failure', stopClass: 'nope' }, { stopClass: 'nope' }, {}]) {
    const q = step(startT1(solo()).state, [ev(startT1(solo()).state, 'u', 'run_finished', t(2), { runId: 'r1', ...bad })], cfg, t(2));
    assert.ok(decided(q, 'rejected_invalid_result')); assert.equal(get(q.state, 'T1').state, 'running'); assert.equal(get(q.state, 'T1').failures, undefined);
  }
});

test('P0-6 lock は編集可能な具体範囲: dir/** やワイルドカードで保護配下を許可しない。絶対保護は承認不可', () => {
  const lockState = (locks) => { const s = solo(); get(s, 'T1').locks = locks; return s; };
  const lc = load('config/livecity.example.json');
  for (const locks of [['tools/a/**'], ['tools/a/'], ['tools/a/*.js'], ['tools/a/.env.production'], ['tools/a/nested/.env'], ['tools/a/key.pem'], ['tools/a/credentials.json'], ['tools/**'], ['**'], ['secrets/x.txt'], ['.github/workflows/ci.yml'], ['.env.production'], ['tools/a/lib/x.js', 'tools/b/.env.local']]) {
    const r = step(lockState(locks), [], cfg, t(0));
    assert.equal(get(r.state, 'T1').state, 'needs_approval', JSON.stringify(locks)); assert.equal(r.dispatches.length, 0, JSON.stringify(locks));
    const a = step(r.state, [ap(r.state, 'ap', t(1), 'protected_path')], cfg, t(1));
    assert.ok(decided(a, 'rejected_absolute_protected_path'), JSON.stringify(locks)); assert.equal(a.dispatches.length, 0);
  }
  for (const locks of [['tools/a/lib/x.js'], ['tools/a/lib/x.js', 'docs/a.md']]) {
    assert.equal(step(lockState(locks), [], cfg, t(0)).dispatches.length, 1, JSON.stringify(locks));
  }
  // 範囲を具体ファイルに絞る scope_changed のみで進める
  let r = step(lockState(['tools/a/**']), [], cfg, t(0));
  assert.equal(step(r.state, [sc(r.state, 'bad', t(1), ['tools/a/.env.production'])], cfg, t(1)).dispatches.length, 0);
  assert.equal(step(r.state, [sc(r.state, 'stale', t(1), ['tools/a/x.js'], { stopGen: 7 })], cfg, t(1)).dispatches.length, 0);
  r = step(r.state, [sc(r.state, 'ok', t(1), ['tools/a/x.js'])], cfg, t(1));
  assert.equal(r.dispatches.length, 1);
  // 設定上の Live City 保護（非絶対）: 具体的 locks への完全一致承認のみ
  for (const lock of ['public/osaka_3d_buildings.fullward-v3.html', 'data/raw/x.json', 'public/data/buildings/a.json']) {
    const s = step(lockState([lock]), [], lc, t(0));
    assert.equal(get(s.state, 'T1').state, 'needs_approval', lock);
  }
  // traversal / 不正は fail closed
  assert.throws(() => step(lockState(['../x']), [], cfg, t(0)), /invalid state/);
  // 復元された active item が絶対保護に重なる場合は validate が拒否
  const run = step(solo(), [], cfg, t(0)).state; get(run, 'T1').locks = ['tools/a/**'];
  assert.ok(!validateState(run, cfg).ok);
  // 基準の保護は config で減らせない
  assert.ok(mergeConfig({ protectedPaths: [] }).protectedPaths.includes('**/.env.*'));
  for (const f of ['livecity', 'bannerstudio', 'generic']) {
    const c = mergeConfig(load(`config/${f}.example.json`));
    for (const p of ['.github/workflows/**', '**/.env.*', '**/credentials*', '**/*.pem']) assert.ok(c.protectedPaths.includes(p), `${f}:${p}`);
  }
});

// ---- 最終追加修正: review 中に観測した同一 dispatch の別 runId ----------------------
function toReview() {
  let r = step(base(), [], cfg, t(0));
  r = step(r.state, [ev(r.state, 's', 'run_started', t(1), { runId: 'r1' })], cfg, t(1));
  return step(r.state, [ev(r.state, 'f', 'run_finished', t(2), { runId: 'r1', result: 'success', headSha: 'bbb222' })], cfg, t(2));
}
const evid = (s, id, at, e = [ok('V1'), ok('V2')]) => ev(s, id, 'evidence_submitted', at, { runId: 'r1', headSha: 'bbb222', evidence: e });
const dupStart = (s, id, at, runId) => ev(s, id, 'run_started', at, { runId });

test('review 中の別 runId(r2) は隔離され、未確認の間 verified にも T2 起動にもならない（再配送/JSON往復含む）', () => {
  let r = toReview();
  r = step(r.state, [dupStart(r.state, 'd2', t(3), 'r2')], cfg, t(3));
  assert.ok(decided(r, 'duplicate_run_quarantined_in_review'));
  assert.equal(get(r.state, 'T1').state, 'review');
  let x = step(rt(r.state), [evid(r.state, 'ev', t(4))], cfg, t(4));
  assert.ok(decided(x, 'held_duplicate_run_unresolved'));
  assert.equal(get(x.state, 'T1').state, 'review'); assert.equal(get(x.state, 'T2').state, 'queued'); assert.equal(x.dispatches.length, 0);
  assert.equal(get(x.state, 'T1').evidence?.length || 0, 0); // 保留中の証拠は受理しない
  x = step(rt(x.state), [dupStart(x.state, 'd2b', t(5), 'r2'), dupStart(x.state, 'd2', t(5), 'r2')], cfg, t(30));
  assert.equal(x.dispatches.length, 0); assert.equal(computeKpis(x.state).duplicateDispatchCount, 1); // run 単位で1回
  assert.equal(validateState(rt(x.state), cfg).ok, true);
});

test('複数の遅延重複 run: 全件の終端確認まで保留。部分/不一致/古い終端は解除不可。全確認後は成功を破棄して有界再試行', () => {
  let r = toReview();
  r = step(r.state, [dupStart(r.state, 'a', t(3), 'r2'), dupStart(r.state, 'b', t(3), 'r3')], cfg, t(3));
  assert.equal(computeKpis(r.state).duplicateDispatchCount, 2);
  // 部分: r2 のみ終端
  let x = step(r.state, [ev(r.state, 'f2', 'run_finished', t(4), { runId: 'r2', result: 'failure', signature: 's' })], cfg, t(4));
  assert.ok(decided(x, 'duplicate_run_terminal_recorded')); assert.equal(get(x.state, 'T1').state, 'review');
  // 不一致/未観測 runId、古い時刻、証拠なし reconcile、別 dispatch は解除不可
  const bad = [
    ev(x.state, 'm1', 'run_finished', t(5), { runId: 'r9', result: 'failure', signature: 's' }),
    ev(x.state, 'm2', 'run_finished', t(2), { runId: 'r3', result: 'failure', signature: 's' }),
    ev(x.state, 'm3', 'run_reconciled', t(5), { runId: 'r3', outcome: 'ended' }),
    ev(x.state, 'm4', 'run_reconciled', t(5), { runId: 'r3', outcome: 'never_started', by: 'a', ref: 'x' }),
    ev(x.state, 'm5', 'run_finished', t(5), { runId: 'r3', result: 'failure', signature: 's', dispatchKey: 'T1:aaa111:9' }),
    ev(x.state, 'm6', 'run_finished', t(5), { runId: 'r3', result: 'weird' }),
  ];
  x = step(rt(x.state), bad, cfg, t(6));
  assert.equal(get(x.state, 'T1').state, 'review'); assert.equal(x.dispatches.length, 0);
  assert.equal(get(x.state, 'T2').state, 'queued');
  // 全確認（r3 は run_reconciled）→ 成功破棄 → retryable → 同一job内で新 attempt を1回だけ dispatch
  x = step(rt(x.state), [ev(x.state, 'ok3', 'run_reconciled', t(7), { runId: 'r3', outcome: 'ended', by: 'obs', ref: 'ref' })], cfg, t(7));
  assert.ok(x.decisions.some((d) => d.action === 'retryable' && d.signature === 'duplicate_run_observed(success_discarded)'));
  assert.equal(get(x.state, 'T1').review, null); assert.notEqual(get(x.state, 'T1').state, 'verified');
  assert.equal(x.dispatches.filter((d) => d.itemId === 'T1').length, 1); assert.equal(x.dispatches[0].dispatchKey, 'T1:aaa111:2');
  assert.equal(step(rt(x.state), [], cfg, t(8)).dispatches.length, 0); // 再実行で二重起動しない
});

test('review 中の同一 run(r1) 遅延通知は誤隔離しない。通常の証拠で verified→T2 起動', () => {
  let r = toReview();
  r = step(r.state, [ev(r.state, 'l1', 'run_started', t(3), { runId: 'r1' }), ev(r.state, 'l2', 'heartbeat', t(3), { runId: 'r1' }), ev(r.state, 'l3', 'run_finished', t(3), { runId: 'r1', result: 'success', headSha: 'bbb222' })], cfg, t(3));
  assert.ok(decided(r, 'ignored_already_registered')); assert.equal(get(r.state, 'T1').review.extra, undefined);
  r = step(r.state, [evid(r.state, 'ev', t(4))], cfg, t(4));
  assert.equal(get(r.state, 'T1').state, 'verified'); assert.equal(get(r.state, 'T2').state, 'running');
  assert.equal(computeKpis(r.state).duplicateDispatchCount, 0);
});

test('verified 済みの後に観測した別 run は追跡しない（既知の制限）', () => {
  let r = toReview();
  r = step(r.state, [evid(r.state, 'ev', t(3))], cfg, t(3));
  assert.equal(get(r.state, 'T1').state, 'verified');
  const x = step(r.state, [dupStart(r.state, 'late', t(4), 'r2')], cfg, t(4));
  assert.equal(get(x.state, 'T1').state, 'verified'); // 文書化された残存制限: Phase 2 の実 run 一覧で検出
});
