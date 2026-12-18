// AI Development Control Plane v1 — dry-run controller (Phase 1)
// 純関数のみ。ネットワーク・ファイル書込・GitHub API 呼び出しを一切行わない。
// step(state, events, config, now) -> { state, decisions, dispatches }
// 入力 state は変更しない（deep clone して返す）。不正な state/config/event は fail closed（throw）。
//
// dry-run の「shadow state」: running は「dispatch した場合の影の状態」であり、実際に起動した証明ではない。
// 実際の起動・終了は run_started / run_finished / run_reconciled イベント（Phase 2 の adapter が GitHub 実状態と
// 突き合わせて発行する）でのみ確定する。Phase 1 は GitHub に一切問い合わせない。

export const STATES = ['queued', 'ready', 'running', 'reconcile_pending', 'review', 'verified', 'retryable', 'blocked', 'needs_approval', 'cancelled'];
export const TERMINAL = new Set(['verified', 'cancelled']);
export const ACTIVE = new Set(['running', 'reconcile_pending']);       // 実 run が存在/不明（lock 保持）
export const LOCK_HOLDERS = new Set(['running', 'reconcile_pending', 'review']);
export const LEVELS = ['V1', 'V2', 'V3', 'V4', 'V5'];
export const RUN_BOUND = new Set(['run_started', 'heartbeat', 'run_finished', 'evidence_submitted', 'run_reconciled']);
export const EVENT_TYPES = new Set([...RUN_BOUND, 'stop_requested', 'approval_granted', 'scope_changed', 'cancel']);

// stop class -> 遷移先。いずれも自動継続せず、証拠付きの解除イベントが必要。
export const STOP_CLASSES = {
  approval: 'needs_approval', budget: 'needs_approval', spec: 'needs_approval', security: 'needs_approval',
  permission: 'blocked', real_data: 'blocked', real_device: 'blocked', retry_exhausted: 'blocked',
  protected_path: 'needs_approval',
};

// 設定で減らせない絶対保護（approval_granted でも突破不可。scope_changed で範囲を変えるしかない）
export const BASELINE_PROTECTED = ['.github/workflows/**', '.env', '.env.*', '**/.env', '**/.env.*'];
export const BASELINE_FORBIDDEN = [
  'main への直接 push / merge', '既存 PR・既存ブランチへの push',
  '.github/workflows・secret・権限の変更', '外部 API 連携・課金につながる操作',
  '本番公開・本番接続',
];
const PREFLIGHT_OK = { budget: new Set(['cleared', 'zero-cost-local']), permissions: new Set(['cleared', 'local-only']) };
const PREFLIGHT_ALL = { budget: new Set([...PREFLIGHT_OK.budget, 'unknown', 'uncleared']), permissions: new Set([...PREFLIGHT_OK.permissions, 'unknown', 'uncleared']) };
const CONFIG_KEYS = new Set(['phase', 'allowExternalWrites', 'implementer', 'maxRetries', 'leaseTtlSec', 'maxParallel', 'maxParallelPerAssignee', 'requiredLevels', 'protectedPaths', 'forbidden']);
const CONFIG_META = new Set(['project', 'note', 'owners']);
const AUDIT_CAP = 200;
const ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/;

export const DEFAULT_CONFIG = {
  phase: 1, allowExternalWrites: false, implementer: 'claude-code',
  maxRetries: 2, leaseTtlSec: 1800, maxParallel: 1, maxParallelPerAssignee: 1,
  requiredLevels: ['V1', 'V2'], protectedPaths: [], forbidden: [],
};

const clone = (x) => JSON.parse(JSON.stringify(x));
const isIso = (s) => typeof s === 'string' && ISO.test(s) && !Number.isNaN(Date.parse(s));
const ms = (iso) => Date.parse(iso);
const addSec = (iso, s) => new Date(ms(iso) + s * 1000).toISOString().replace('.000Z', 'Z');
const nonEmpty = (s) => typeof s === 'string' && s.trim().length > 0;
const isCount = (n) => Number.isInteger(n) && n >= 0;
const uniq = (a) => [...new Set(a)];

// ---- config ----------------------------------------------------------------
export function mergeConfig(cfg = {}) {
  if (cfg === null || typeof cfg !== 'object' || Array.isArray(cfg)) throw new Error('config はオブジェクト');
  for (const k of Object.keys(cfg)) if (!CONFIG_KEYS.has(k) && !CONFIG_META.has(k)) throw new Error(`未知の config キー: ${k}`);
  const c = { ...DEFAULT_CONFIG, ...cfg };
  if (c.allowExternalWrites !== false) throw new Error('Phase 1: allowExternalWrites は false 固定（dry-run 専用）');
  if (c.phase !== 1) throw new Error('Phase 1 controller は phase=1 のみ');
  if (c.implementer !== 'claude-code') throw new Error('implementer は claude-code 固定（変更不可）');
  if (!Number.isInteger(c.maxRetries) || c.maxRetries < 0 || c.maxRetries > 10) throw new Error('maxRetries は 0..10 の整数');
  if (!Number.isInteger(c.leaseTtlSec) || c.leaseTtlSec < 1) throw new Error('leaseTtlSec は正の整数');
  for (const k of ['maxParallel', 'maxParallelPerAssignee']) if (!Number.isInteger(c[k]) || c[k] < 1) throw new Error(`${k} は 1 以上の整数`);
  if (!Array.isArray(c.requiredLevels) || c.requiredLevels.some((l) => !LEVELS.includes(l))) throw new Error('requiredLevels 不正');
  if (!['V1', 'V2'].every((l) => c.requiredLevels.includes(l))) throw new Error('requiredLevels は V1,V2 を含む（基準を下げられない）');
  if (!Array.isArray(c.protectedPaths) || !Array.isArray(c.forbidden)) throw new Error('protectedPaths/forbidden は配列');
  for (const p of c.protectedPaths) { const e = validatePattern(p); if (e) throw new Error(`protectedPaths 不正 (${JSON.stringify(p)}): ${e}`); }
  if (c.forbidden.some((f) => !nonEmpty(f))) throw new Error('forbidden は非空文字列の配列');
  c.requiredLevels = uniq(c.requiredLevels);
  c.protectedPaths = uniq([...BASELINE_PROTECTED, ...c.protectedPaths]);   // 基準は減らせない
  c.forbidden = uniq([...BASELINE_FORBIDDEN, ...c.forbidden]);
  return c;
}

// ---- パス/lock パターン -------------------------------------------------------
// 対応構文: セグメント内の `*`（`/` を除く任意文字列）、`**`（0個以上のセグメント。単独セグメントのみ）、
// 末尾 `/`（= 配下すべて）、先頭 `./`（除去）。比較は大文字小文字を区別しない（保守側）。
// 非対応で拒否: 絶対パス, `..`, `.` セグメント, 空セグメント(`//`), バックスラッシュ, 制御文字, `? [ ] { } ! ( )` 等, `**` と他文字の混在。
const SEG_OK = /^[A-Za-z0-9._\-@+~=,# \u0080-\uFFFF*]+$/;
function parsePattern(p) {
  if (typeof p !== 'string' || !p.length) throw new Error('空/非文字列');
  if (p.length > 300) throw new Error('長すぎる');
  if (/[\\\u0000-\u001f]/.test(p)) throw new Error('バックスラッシュ/制御文字');
  let s = p.startsWith('./') ? p.slice(2) : p;
  if (!s.length) throw new Error('空');
  if (s.startsWith('/')) throw new Error('絶対パス');
  const dir = s.endsWith('/'); if (dir) s = s.slice(0, -1);
  const segs = s.split('/');
  for (const g of segs) {
    if (!g.length) throw new Error('空セグメント');
    if (g === '.' || g === '..') throw new Error('. / .. セグメント');
    if (!SEG_OK.test(g)) throw new Error(`非対応の文字: ${g}`);
    if (g.includes('**') && g !== '**') throw new Error('`**` は単独セグメントのみ');
  }
  if (dir) segs.push('**');
  return segs.map((g) => g.toLowerCase());
}
export function validatePattern(p) { try { parsePattern(p); return null; } catch (e) { return e.message; } }
const segRe = (g) => new RegExp(`^${g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')}$`);
function segOverlap(x, y) {
  if (x === y) return true;
  const xw = x.includes('*'), yw = y.includes('*');
  if (!xw && !yw) return false;
  if (xw && !yw) return segRe(x).test(y);
  if (yw && !xw) return segRe(y).test(x);
  return true; // 双方ワイルドカードは保守的に重なりとみなす
}
function patOverlap(a, b) {
  const memo = new Map();
  const go = (i, j) => {
    // 片方が尽きた: 残りが全て `**`（0セグメント一致）なら一致。残りが非ワイルドカードの固有名で始まるなら、
    // 尽きた側はディレクトリ接頭辞（例 `.github` と `.github/workflows/**`）とみなし保守的に重なり。それ以外は非重複。
    if (i >= a.length || j >= b.length) {
      const rest = i >= a.length ? b.slice(j) : a.slice(i);
      return !rest.length || rest.every((g) => g === '**') || !rest[0].includes('*');
    }
    const k = i * 1000 + j; if (memo.has(k)) return memo.get(k);
    let r;
    if (a[i] === '**') r = go(i + 1, j) || go(i, j + 1);
    else if (b[j] === '**') r = go(i, j + 1) || go(i + 1, j);
    else r = segOverlap(a[i], b[j]) && go(i + 1, j + 1);
    memo.set(k, r); return r;
  };
  return go(0, 0);
}
export function locksOverlap(a, b) {
  const pa = a.map(parsePattern), pb = b.map(parsePattern);
  for (const x of pa) for (const y of pb) if (patOverlap(x, y)) return true;
  return false;
}
// 保護パス判定。先頭が `**/` の名前固定パターン（例 `**/.env.*`）は、ディレクトリ全体を指す lock（末尾 `**`）には
// 適用しない（全ディレクトリ lock が常に該当してしまうため）。明示的なファイル/名前を指す lock には適用する。
// ディレクトリ lock 配下の .env 等は expand しない既知の制約（docs 参照）。
export function lockHitsProtected(locks, protectedPats) {
  const pl = locks.map(parsePattern), pp = protectedPats.map(parsePattern);
  for (const x of pl) for (const y of pp) {
    if (y[0] === '**' && x[x.length - 1] === '**') continue;
    if (patOverlap(x, y)) return true;
  }
  return false;
}

// ---- 共通ヘルパ ---------------------------------------------------------------
function move(item, to, at, why) {
  item.history = item.history || [];
  item.history.push({ at, from: item.state, to, why });
  item.state = to;
}
function syncCompat(item) { item.runId = item.current ? item.current.runId : null; item.dispatchKey = item.current ? item.current.dispatchKey : null; }
function endCurrent(item, at, outcome) {
  if (!item.current) return;
  item.runHistory = item.runHistory || [];
  item.runHistory.push({ ...item.current, endedAt: at, outcome });
  item.current = null; item.lease = null; item.pendingStop = null; item.cancelRequest = null; item.reconcile = null;
  syncCompat(item);
}
function stop(item, cls, reason, at, resume) {
  item.stop = { class: cls, reason, resume, at };
  item.nextAction = `停止中(${cls}): ${resume}`;
  item.lease = null;
  move(item, STOP_CLASSES[cls], at, `stop:${cls}`);
}
function bump(state, name, key) {
  state.counters = state.counters || {}; state.audit = state.audit || {};
  const list = (state.audit[name] = state.audit[name] || []);
  if (list.includes(key)) return false;
  state.counters[name] = (state.counters[name] || 0) + 1;
  list.push(key); if (list.length > AUDIT_CAP) list.shift();
  return true;
}
const retriesAllowed = (item, cfg) => cfg.maxRetries + (item.extraRetries || 0);
const resumeHint = (cls) => `approval_granted{class:${cls}, by, ref} が必要（証拠なしの再開は拒否）`;
const requiredFor = (item, cfg) => uniq([...cfg.requiredLevels, ...(item.requiredLevels || [])]);

function recordFailure(item, signature, at, cfg, decisions) {
  item.failures = item.failures || [];
  item.failures.push({ at, signature, runId: item.current?.runId ?? item.review?.runId ?? null, attempt: item.attempt || 0 });
  item.attempts = item.failures.length;
  endCurrent(item, at, `failure:${signature}`);
  item.review = null;
  if (item.failures.length > retriesAllowed(item, cfg)) {
    stop(item, 'retry_exhausted', `失敗 ${item.failures.length} 回 > 再試行上限 ${retriesAllowed(item, cfg)}（直近: ${signature}）`, at,
      '原因調査後、approval_granted{class:retry_exhausted, ref, extraRetries} が必要');
    decisions.push({ itemId: item.id, action: 'blocked_retry_exhausted', signature });
  } else {
    item.nextAction = `再試行 ${item.failures.length}/${retriesAllowed(item, cfg)}（前回失敗: ${signature}）`;
    move(item, 'retryable', at, `failure:${signature}`);
    decisions.push({ itemId: item.id, action: 'retryable', signature, retry: item.failures.length });
  }
}

// 現在の review（run + 結果 HEAD SHA）に束縛された証拠だけを数える。過去 run/SHA の証拠は監査用に残るのみ。
function currentEvidence(item) {
  const r = item.review; if (!r) return [];
  return (item.evidence || []).filter((e) => e.runId === r.runId && e.headSha === r.headSha && e.dispatchKey === r.dispatchKey);
}
function levelStatus(item, cfg) {
  const latest = new Map();
  for (const e of currentEvidence(item)) latest.set(e.level, e.status);
  const required = requiredFor(item, cfg);
  const missing = required.filter((l) => latest.get(l) !== 'pass');
  const notPerformed = LEVELS.filter((l) => latest.get(l) !== 'pass');
  return { missing, notPerformed, required };
}

function protectedStatus(item, cfg) {
  const abs = lockHitsProtected(item.locks, BASELINE_PROTECTED);
  const cfgHit = abs || lockHitsProtected(item.locks, cfg.protectedPaths);
  const pa = item.protectedApproval;
  const approved = !abs && cfgHit && !!pa && JSON.stringify([...pa.locks].sort()) === JSON.stringify([...item.locks].sort());
  return { abs, hit: cfgHit, blocked: cfgHit && !approved };
}

// ---- イベント適用 -------------------------------------------------------------
function applyEvent(state, ev, cfg, decisions, now) {
  const d = (action, extra = {}) => decisions.push({ eventId: ev.id, itemId: ev.itemId, action, ...extra });
  if (state.processedEventIds.includes(ev.id)) { bump(state, 'duplicateEventsIgnored', ev.id); return d('ignored_duplicate_event'); }
  if (ms(ev.at) > ms(now)) return d('deferred_future_event'); // processed にしない（now 到達後に再評価）
  state.processedEventIds.push(ev.id);
  const item = state.items.find((i) => i.id === ev.itemId);
  if (!item) return d('ignored_unknown_item');
  if (TERMINAL.has(item.state)) return d('ignored_terminal', { state: item.state });
  const at = ev.at;

  if (RUN_BOUND.has(ev.type)) {
    const needRun = ev.type !== 'run_reconciled';
    if (!nonEmpty(ev.baseSha) || !nonEmpty(ev.dispatchKey) || (needRun && !nonEmpty(ev.runId))) return d('rejected_unbound_event', { type: ev.type });
    const bound = ACTIVE.has(item.state) ? item.current : item.state === 'review' ? item.review : null;
    if (ev.type === 'run_started' && !ACTIVE.has(item.state)) return d('rejected_unsolicited_run_started', { state: item.state });
    if (!bound) return d('ignored_stale_run', { runId: ev.runId, state: item.state });
    if (ev.dispatchKey !== bound.dispatchKey) return d('ignored_stale_dispatch', { eventKey: ev.dispatchKey, currentKey: bound.dispatchKey });
    if (ev.baseSha !== bound.baseSha) return d('ignored_stale_sha', { eventSha: ev.baseSha, itemSha: bound.baseSha });
    if (ev.runId && (item.knownRunIds || []).includes(ev.runId) && ev.runId !== bound.runId) return d('rejected_reused_run_id', { runId: ev.runId });
  }

  switch (ev.type) {
    case 'run_started': {
      const c = item.current;
      if (ms(at) < ms(c.dispatchedAt)) return d('rejected_out_of_order');
      if (c.runId && c.runId !== ev.runId) {
        bump(state, 'duplicateRunObserved', ev.id);
        return d('rejected_duplicate_run', { existingRunId: c.runId, newRunId: ev.runId });
      }
      if (c.runId === ev.runId) return d('ignored_already_registered');
      c.runId = ev.runId; c.startedAt = at;
      item.knownRunIds = [...(item.knownRunIds || []), ev.runId];
      item.lease = { owner: cfg.implementer, heartbeatAt: at, expiresAt: addSec(at, cfg.leaseTtlSec) };
      if (item.state === 'reconcile_pending' && !item.pendingStop && !item.cancelRequest) { item.reconcile = null; move(item, 'running', at, 'run_started(late)'); }
      syncCompat(item);
      return d('run_registered', { runId: ev.runId });
    }
    case 'heartbeat': {
      const c = item.current;
      if (!c.runId || c.runId !== ev.runId) return d('ignored_stale_run', { runId: ev.runId });
      if (item.lease && ms(at) <= ms(item.lease.heartbeatAt)) return d('ignored_out_of_order_heartbeat');
      item.lease = { owner: cfg.implementer, heartbeatAt: at, expiresAt: addSec(at, cfg.leaseTtlSec) };
      if (item.state === 'reconcile_pending' && !item.pendingStop && !item.cancelRequest) { item.reconcile = null; move(item, 'running', at, 'heartbeat(alive)'); return d('revived_by_heartbeat'); }
      return d('lease_extended');
    }
    case 'run_finished': {
      const c = item.current;
      if (!c.runId) return d('rejected_finish_before_start', { runId: ev.runId });
      if (c.runId !== ev.runId) return d('ignored_stale_run', { runId: ev.runId });
      if (ms(at) < ms(c.startedAt)) return d('rejected_out_of_order');
      if (!['success', 'failure'].includes(ev.result) && !(ev.stopClass && STOP_CLASSES[ev.stopClass])) return d('rejected_invalid_result');
      if (ev.result === 'success' && !nonEmpty(ev.headSha)) return d('rejected_missing_head_sha');
      return finishConfirmed(item, { at, result: ev.result, stopClass: ev.stopClass, reason: ev.reason, signature: ev.signature, headSha: ev.headSha, branch: ev.branch, pr: ev.pr }, cfg, decisions, d);
    }
    case 'run_reconciled': {
      const c = item.current;
      if (!['ended', 'cancelled', 'never_started'].includes(ev.outcome)) return d('rejected_invalid_outcome');
      if (!nonEmpty(ev.by) || !nonEmpty(ev.ref)) return d('rejected_reconcile_without_evidence');
      if (ms(at) < ms(c.dispatchedAt)) return d('rejected_out_of_order');
      if (ev.outcome === 'never_started' && c.runId) return d('rejected_reconcile_mismatch', { reason: 'run は登録済み' });
      if (ev.outcome !== 'never_started' && (!c.runId || ev.runId !== c.runId)) return d('rejected_reconcile_mismatch', { reason: 'runId 不一致/未登録' });
      const was = item.reconcile?.reason || 'reconciled';
      item.reconcileLog = [...(item.reconcileLog || []), { at, by: ev.by, ref: ev.ref, outcome: ev.outcome, runId: c.runId, dispatchKey: c.dispatchKey, was }];
      return finishConfirmed(item, { at, result: 'failure', signature: `reconciled:${ev.outcome}`, reconciled: true }, cfg, decisions, d);
    }
    case 'evidence_submitted': {
      const r = item.review;
      if (item.state !== 'review') return d('ignored_invalid_state', { state: item.state });
      if (r.runId !== ev.runId) return d('ignored_stale_run', { runId: ev.runId });
      if (!nonEmpty(ev.headSha)) return d('rejected_unbound_event', { reason: 'headSha なし' });
      if (ev.headSha !== r.headSha) return d('rejected_evidence_wrong_sha', { eventHead: ev.headSha, reviewHead: r.headSha });
      if (ms(at) < ms(r.finishedAt)) return d('rejected_out_of_order');
      if (!Array.isArray(ev.evidence) || !ev.evidence.length) return d('rejected_invalid_evidence');
      for (const e of ev.evidence) {
        if (!e || !LEVELS.includes(e.level) || !nonEmpty(e.command) || !nonEmpty(e.output) || !['pass', 'fail'].includes(e.status)) return d('rejected_invalid_evidence');
      }
      item.evidence = [...(item.evidence || []), ...ev.evidence.map((e) => ({ level: e.level, status: e.status, command: e.command, output: e.output, at, runId: r.runId, dispatchKey: r.dispatchKey, attempt: r.attempt, headSha: r.headSha }))];
      const failed = ev.evidence.find((e) => e.status === 'fail');
      if (failed) return recordFailure(item, `evidence:${failed.level}`, at, cfg, decisions);
      const { missing } = levelStatus(item, cfg);
      if (missing.length) { item.nextAction = `不足証拠: ${missing.join(',')}`; return d('review_waiting_evidence', { missing }); }
      item.nextAction = 'なし（verified）';
      move(item, 'verified', at, 'evidence_complete');
      return d('verified', { notPerformed: levelStatus(item, cfg).notPerformed });
    }
    case 'stop_requested': {
      if (!STOP_CLASSES[ev.class]) return d('rejected_unknown_stop_class');
      if (ACTIVE.has(item.state)) { // 実 run の生死が未確認 → lock を保持して確認待ち
        item.pendingStop = { class: ev.class, reason: ev.reason || ev.class, at };
        if (item.state === 'running') { item.reconcile = { since: at, reason: 'stop_requested' }; move(item, 'reconcile_pending', at, 'stop_requested(pending)'); }
        item.nextAction = '停止要求あり: run の終了確認(run_finished/run_reconciled)待ち。lock 保持';
        return d('stop_pending_confirmation', { class: ev.class });
      }
      stop(item, ev.class, ev.reason || ev.class, at, resumeHint(ev.class));
      return d('stopped', { class: ev.class });
    }
    case 'approval_granted': {
      if (item.state !== 'needs_approval' && item.state !== 'blocked') return d('ignored_invalid_state', { state: item.state });
      if (!nonEmpty(ev.by) || !nonEmpty(ev.ref)) return d('rejected_resume_without_evidence');
      if (!item.stop || item.stop.class !== ev.class) return d('rejected_resume_class_mismatch', { have: item.stop?.class, got: ev.class });
      if (item.current) return d('rejected_resume_active_run');
      if (ev.class === 'protected_path') {
        if (lockHitsProtected(item.locks, BASELINE_PROTECTED)) return d('rejected_absolute_protected_path'); // 承認では突破不可
        if (!Array.isArray(ev.approvedLocks) || JSON.stringify([...ev.approvedLocks].sort()) !== JSON.stringify([...item.locks].sort())) return d('rejected_protected_scope_mismatch');
        item.protectedApproval = { locks: [...item.locks], by: ev.by, ref: ev.ref, at };
      }
      let extra = 0;
      if (ev.class === 'retry_exhausted') { extra = ev.extraRetries === undefined ? 1 : ev.extraRetries; if (!Number.isInteger(extra) || extra < 1 || extra > 5) return d('rejected_invalid_extra_retries'); item.extraRetries = (item.extraRetries || 0) + extra; }
      item.resumes = [...(item.resumes || []), { at, by: ev.by, ref: ev.ref, class: ev.class, stoppedAt: item.stop.at }];
      item.stop = null; item.nextAction = '再開（ready。dispatch は新しい attempt/key で再判定）';
      move(item, 'ready', at, `resume:${ev.class}`);
      return d('resumed', { class: ev.class });
    }
    case 'scope_changed': { // 保護パス停止中の範囲変更（承認とは別。絶対保護に触れる範囲は不可）
      if (!item.stop || item.stop.class !== 'protected_path' || item.current) return d('ignored_invalid_state', { state: item.state });
      if (!nonEmpty(ev.by) || !nonEmpty(ev.ref)) return d('rejected_resume_without_evidence');
      if (!Array.isArray(ev.locks) || !ev.locks.length || ev.locks.some((p) => validatePattern(p))) return d('rejected_invalid_locks');
      if (lockHitsProtected(ev.locks, BASELINE_PROTECTED)) return d('rejected_absolute_protected_path');
      item.locks = [...ev.locks]; item.protectedApproval = null;
      item.resumes = [...(item.resumes || []), { at, by: ev.by, ref: ev.ref, class: 'protected_path', stoppedAt: item.stop.at }];
      item.stop = null; item.nextAction = '範囲変更後 ready';
      move(item, 'ready', at, 'resume:protected_path(scope_changed)');
      return d('scope_changed');
    }
    case 'cancel': {
      if (ACTIVE.has(item.state)) {
        item.cancelRequest = { at, reason: ev.reason || 'cancel' };
        if (item.state === 'running') { item.reconcile = { since: at, reason: 'cancel_requested' }; move(item, 'reconcile_pending', at, 'cancel(pending)'); }
        item.nextAction = 'cancel 要求あり: run の終了確認待ち。lock 保持';
        return d('cancel_pending_confirmation');
      }
      item.lease = null; item.nextAction = 'なし（cancelled）';
      move(item, 'cancelled', at, ev.reason || 'cancel');
      return d('cancelled');
    }
    default: return d('ignored_unknown_event_type', { type: ev.type });
  }
}

// run の終了が「確認された」ときの共通処理（run_finished / run_reconciled）
function finishConfirmed(item, r, cfg, decisions, d) {
  const { at } = r;
  const c = item.current;
  if (item.cancelRequest) { endCurrent(item, at, 'cancelled'); item.review = null; item.nextAction = 'なし（cancelled）'; move(item, 'cancelled', at, item.cancelRequest?.reason || 'cancel(confirmed)'); return d('cancelled', { confirmed: true }); }
  if (item.pendingStop) {
    const ps = item.pendingStop; endCurrent(item, at, `stopped:${ps.class}`);
    stop(item, ps.class, ps.reason, at, resumeHint(ps.class)); return d('stopped', { class: ps.class, confirmed: true });
  }
  if (r.result === 'success') {
    item.branch = r.branch || item.branch; item.pr = r.pr || item.pr;
    item.review = { runId: c.runId, dispatchKey: c.dispatchKey, attempt: c.attempt, baseSha: c.baseSha, headSha: r.headSha, finishedAt: at };
    endCurrent(item, at, 'success');
    item.nextAction = `証拠待ち: ${requiredFor(item, cfg).join(',')}（run ${item.review.runId} / HEAD ${r.headSha} に束縛）`;
    move(item, 'review', at, 'run_success');
    return d('to_review');
  }
  if (r.stopClass && STOP_CLASSES[r.stopClass]) {
    endCurrent(item, at, `stopped:${r.stopClass}`);
    stop(item, r.stopClass, r.reason || r.stopClass, at, resumeHint(r.stopClass));
    return d('stopped', { class: r.stopClass });
  }
  return recordFailure(item, r.signature || 'unknown_failure', at, cfg, decisions);
}

// ---- 本体 ---------------------------------------------------------------------
function checkEventShape(ev, idx) {
  if (!ev || typeof ev !== 'object' || Array.isArray(ev)) throw new Error(`event[${idx}] はオブジェクト`);
  if (!nonEmpty(ev.id)) throw new Error(`event[${idx}]: id なし`);
  if (!nonEmpty(ev.type) || !EVENT_TYPES.has(ev.type)) throw new Error(`event ${ev.id}: 未知/欠落 type ${ev.type}`);
  if (!nonEmpty(ev.itemId)) throw new Error(`event ${ev.id}: itemId なし`);
  if (!isIso(ev.at)) throw new Error(`event ${ev.id}: at が ISO8601(Z) でない`);
}

export function step(inputState, events, rawConfig, now) {
  const cfg = mergeConfig(rawConfig);
  if (!isIso(now)) throw new Error('now は ISO8601(Z) 必須');
  if (events !== undefined && !Array.isArray(events)) throw new Error('events は配列');
  const pre = validateState(inputState, rawConfig);
  if (!pre.ok) throw new Error(`invalid state: ${pre.errors.join('; ')}`);
  (events || []).forEach(checkEventShape);

  const state = clone(inputState);
  state.processedEventIds = state.processedEventIds || [];
  state.dispatchedKeys = state.dispatchedKeys || [];
  state.counters = state.counters || {};
  for (const k of ['duplicateRunObserved', 'duplicateEventsIgnored', 'duplicateDispatchBlocked']) state.counters[k] = state.counters[k] || 0;
  state.audit = state.audit || {};
  for (const it of state.items) { it.attempt = it.attempt || 0; it.knownRunIds = it.knownRunIds || []; }
  const decisions = [];
  const dispatches = [];

  const ordered = [...(events || [])].sort((a, b) => (ms(a.at) - ms(b.at)) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const ev of ordered) applyEvent(state, ev, cfg, decisions, now);

  // lease 失効: 実 run の生死は不明 → reconcile_pending（lock 保持）。失敗扱い・再 dispatch はしない。
  for (const it of state.items) {
    if (it.state === 'running' && (!it.lease || ms(it.lease.expiresAt) <= ms(now))) {
      it.reconcile = { since: now, reason: 'lease_expired' };
      it.nextAction = `lease 失効。run ${it.current?.runId || '(未登録)'} の生死が不明: run_finished / run_reconciled{ended|cancelled|never_started, by, ref} 待ち。lock 保持`;
      move(it, 'reconcile_pending', now, 'lease_expired');
      decisions.push({ itemId: it.id, action: 'lease_expired_reconcile_pending', runId: it.current?.runId || null });
    }
  }

  // base SHA 追従（run を持たない item のみ）
  for (const it of state.items) {
    if (['queued', 'ready', 'retryable'].includes(it.state) && state.repo?.headSha && it.baseSha !== state.repo.headSha) {
      decisions.push({ itemId: it.id, action: 'rebased', from: it.baseSha, to: state.repo.headSha });
      it.baseSha = state.repo.headSha;
    }
  }

  // protected path
  for (const it of state.items) {
    if (['queued', 'ready', 'retryable'].includes(it.state)) {
      const p = protectedStatus(it, cfg);
      if (p.blocked) {
        stop(it, 'protected_path', `lock が保護パスに該当${p.abs ? '（絶対保護: 承認不可）' : ''}: ${it.locks.join(',')}`, now,
          p.abs ? 'scope_changed{locks, by, ref} で範囲を変更（承認では解除不可）' : 'approval_granted{class:protected_path, approvedLocks, by, ref} または scope_changed');
        decisions.push({ itemId: it.id, action: 'needs_approval_protected_path', absolute: p.abs });
      }
    }
  }

  // retryable -> ready, queued -> ready（依存完了）
  const byId = new Map(state.items.map((i) => [i.id, i]));
  for (const it of state.items) {
    if (it.state === 'retryable') { move(it, 'ready', now, 'retry'); decisions.push({ itemId: it.id, action: 'ready_for_retry' }); }
    else if (it.state === 'queued') {
      const deps = (it.deps || []).map((id) => byId.get(id));
      if (deps.every((x) => x.state === 'verified')) { move(it, 'ready', now, 'deps_verified'); it.nextAction = '起動待ち'; decisions.push({ itemId: it.id, action: 'ready' }); }
      else {
        const pend = deps.filter((x) => x.state !== 'verified').map((x) => `${x.id}:${x.state}`);
        it.nextAction = `依存待ち: ${pend.join(',')}`;
        decisions.push({ itemId: it.id, action: 'waiting_deps', pending: pend });
      }
    }
  }

  // dispatch 判定（最終ゲート。ready の由来（復元/承認/再試行）を問わず全条件を再評価）
  const activeRuns = () => state.items.filter((i) => ACTIVE.has(i.state));
  const ready = state.items.filter((i) => i.state === 'ready').sort((a, b) => (a.priority - b.priority) || (a.id < b.id ? -1 : 1));
  const pf = state.preflight;
  const extUnknown = (state.externalActiveWork || []).find((w) => !Array.isArray(w.locks) || !w.locks.length || w.locks.some((p) => /^(\*|\*\*|\.\/?\*\*?)$/.test(p)));
  for (const it of ready) {
    const why = (reason, extra = {}) => { it.nextAction = `起動不可: ${reason}`; decisions.push({ itemId: it.id, action: 'not_dispatched', reason, ...extra }); };
    if (it.assignee !== cfg.implementer) { why('assignee_not_implementer', { assignee: it.assignee }); continue; }
    if (it.stop) { why('unresolved_stop'); continue; }
    if (it.current) { why('active_run_exists'); continue; }
    if (!PREFLIGHT_OK.budget.has(pf?.budget) || !PREFLIGHT_OK.permissions.has(pf?.permissions)) { why('preflight_not_cleared', { budget: pf?.budget, permissions: pf?.permissions }); continue; }
    const unmet = (it.deps || []).filter((id) => byId.get(id)?.state !== 'verified');
    if (unmet.length) { why('deps_not_verified', { pending: unmet }); continue; }
    if (protectedStatus(it, cfg).blocked) { why('protected_path'); continue; }
    if (it.attempt > (it.failures || []).length + (it.resumes || []).length) { why('attempt_not_justified'); continue; } // 再 dispatch には失敗確認か承認が必須
    const key = `${it.id}:${it.baseSha}:${it.attempt + 1}`;
    if (state.dispatchedKeys.includes(key)) { bump(state, 'duplicateDispatchBlocked', key); why('duplicate_dispatch_key', { key }); continue; }
    const holders = state.items.filter((i) => i !== it && LOCK_HOLDERS.has(i.state)); // reconcile_pending / review も lock 保持
    const conflict = holders.find((r) => locksOverlap(r.locks, it.locks));
    if (conflict) { why('lock_conflict', { with: conflict.id }); continue; }
    if (extUnknown) { why('external_active_work_unknown_scope', { with: extUnknown.ref }); continue; }
    const ext = (state.externalActiveWork || []).find((w) => locksOverlap(w.locks, it.locks));
    if (ext) { why('external_active_work', { with: ext.ref }); continue; }
    if (activeRuns().length >= cfg.maxParallel) { why('max_parallel'); continue; }
    if (activeRuns().filter((r) => r.assignee === it.assignee).length >= cfg.maxParallelPerAssignee) { why('assignee_busy'); continue; }

    // Phase 1: 実際には起動せず、起動「した場合」の影の状態と指示案だけ出す（実起動の証明ではない）
    it.attempt += 1;
    state.dispatchedKeys.push(key);
    it.current = { attempt: it.attempt, dispatchKey: key, baseSha: it.baseSha, runId: null, dispatchedAt: now, startedAt: null };
    it.review = null;
    syncCompat(it);
    it.lease = { owner: cfg.implementer, heartbeatAt: now, expiresAt: addSec(now, cfg.leaseTtlSec) };
    it.nextAction = 'run_started{dispatchKey,runId,baseSha} イベント待ち（dry-run: 実投稿なし。影の状態）';
    move(it, 'running', now, 'dispatch(dry-run)');
    dispatches.push({ itemId: it.id, dispatchKey: key, attempt: it.attempt, dryRun: true, posted: false, target: it.target || null, commentDraft: buildComment(it, cfg) });
    decisions.push({ itemId: it.id, action: 'dispatch_planned', dispatchKey: key });
  }

  state.updatedAt = now;
  const post = validateState(state, rawConfig);
  if (!post.ok) throw new Error(`internal invariant violated: ${post.errors.join('; ')}`);
  return { state, decisions, dispatches };
}

export function buildComment(it, cfg) {
  const prev = (it.failures || []).slice(-1)[0];
  const req = requiredFor(it, cfg);
  const lines = [
    '@claude', '',
    `## 作業: ${it.id} ${it.title || ''}`.trim(),
    `- 基点SHA: ${it.baseSha}`,
    `- dispatchKey: ${it.current?.dispatchKey}（run_started 等のイベントに必ず含める）`,
    `- ブランチ: ${it.branch || `claude/${it.id}-a${it.attempt}`}（専用の独立ブランチ。既存ブランチへ push しない）`,
    `- 対象/ロック範囲: ${(it.locks || []).join(', ') || '(なし)'}`,
    '', '### 受入条件', ...(it.acceptance || []).map((a) => `- ${a}`),
    '', '### 必須の検証証拠', `- ${req.join(', ')} を実行コマンドと出力付き・結果 HEAD SHA 付きで記載。未実施の段階（${LEVELS.filter((l) => !req.includes(l)).join(',')}）は「未実施」と明記。`,
  ];
  if (prev) lines.push('', '### 再試行', `- 試行 ${it.attempt}。前回失敗: ${prev.signature}。同一失敗の繰り返しは不可、原因を変えて対処。`);
  lines.push('', '### 禁止事項', ...cfg.forbidden.map((f) => `- ${f}`));
  return lines.join('\n');
}

// ---- 検証 ---------------------------------------------------------------------
export function validateState(state, rawConfig = {}) {
  const errs = [];
  let cfg;
  try { cfg = mergeConfig(rawConfig); } catch (e) { return { ok: false, errors: [`config: ${e.message}`] }; }
  if (!state || typeof state !== 'object' || Array.isArray(state)) return { ok: false, errors: ['state はオブジェクト'] };
  if (!Array.isArray(state.items)) return { ok: false, errors: ['items は配列'] };
  const E = (m) => errs.push(m);
  if (!nonEmpty(state.repo?.headSha)) E('repo.headSha なし');
  for (const k of ['processedEventIds', 'dispatchedKeys']) {
    if (state[k] !== undefined && (!Array.isArray(state[k]) || state[k].some((x) => !nonEmpty(x)) || new Set(state[k]).size !== state[k].length)) E(`${k} 不正（非配列/空要素/重複）`);
  }
  if (state.counters !== undefined) {
    if (typeof state.counters !== 'object' || state.counters === null) E('counters 不正');
    else for (const [k, v] of Object.entries(state.counters)) if (!isCount(v)) E(`counters.${k} が非負整数でない`);
  }
  const pf = state.preflight;
  if (!pf || !PREFLIGHT_ALL.budget.has(pf.budget) || !PREFLIGHT_ALL.permissions.has(pf.permissions)) E('preflight.budget/permissions が明示されていない（cleared|zero-cost-local / cleared|local-only / unknown|uncleared）');
  if (state.externalActiveWork !== undefined) {
    if (!Array.isArray(state.externalActiveWork)) E('externalActiveWork は配列');
    else for (const w of state.externalActiveWork) {
      if (!w || !nonEmpty(w.ref)) E('externalActiveWork: ref なし');
      else if (!Array.isArray(w.locks)) E(`externalActiveWork ${w.ref}: locks が配列でない（範囲不明は locks:["**"] で全停止を明示）`);
      else for (const p of w.locks) { const e = validatePattern(p); if (e) E(`externalActiveWork ${w.ref}: lock 不正 ${JSON.stringify(p)}: ${e}`); }
    }
  }
  const ids = new Set();
  const dispatched = new Set(state.dispatchedKeys || []);
  for (const it of state.items) {
    const n = it?.id;
    if (!it || !nonEmpty(it.id)) { E('id なし'); continue; }
    if (ids.has(n)) E(`id 重複: ${n}`); ids.add(n);
    if (!STATES.includes(it.state)) E(`${n}: 不正な state ${it.state}`);
    if (typeof it.priority !== 'number' || !Number.isFinite(it.priority)) E(`${n}: priority 不正`);
    if (!nonEmpty(it.baseSha)) E(`${n}: baseSha なし`);
    if (!nonEmpty(it.assignee)) E(`${n}: assignee なし`);
    if (!Array.isArray(it.acceptance) || !it.acceptance.length || it.acceptance.some((a) => !nonEmpty(a))) E(`${n}: acceptance 不正/空`);
    if (!Array.isArray(it.locks) || !it.locks.length) E(`${n}: locks なし/空（lock 不完全）`);
    else for (const p of it.locks) { const e = validatePattern(p); if (e) E(`${n}: lock 不正 ${JSON.stringify(p)}: ${e}`); }
    if (it.deps !== undefined && (!Array.isArray(it.deps) || it.deps.some((x) => !nonEmpty(x)))) E(`${n}: deps 不正`);
    if ((it.deps || []).includes(n)) E(`${n}: 自己依存`);
    if (it.requiredLevels !== undefined && (!Array.isArray(it.requiredLevels) || it.requiredLevels.some((l) => !LEVELS.includes(l)))) E(`${n}: requiredLevels 不正`);
    for (const f of ['attempt', 'extraRetries', 'attempts']) if (it[f] !== undefined && !isCount(it[f])) E(`${n}: ${f} が非負整数でない`);
    if (it.failures !== undefined && (!Array.isArray(it.failures) || it.failures.some((f) => !f || !isIso(f.at) || !nonEmpty(f.signature)))) E(`${n}: failures 不正`);
    if (it.history !== undefined && (!Array.isArray(it.history) || it.history.some((h) => !h || !isIso(h.at) || !STATES.includes(h.to)))) E(`${n}: history 不正`);
    if (it.evidence !== undefined && (!Array.isArray(it.evidence) || it.evidence.some((e) => !e || !LEVELS.includes(e.level) || !['pass', 'fail'].includes(e.status) || !nonEmpty(e.command) || !nonEmpty(e.output) || !nonEmpty(e.runId) || !nonEmpty(e.headSha) || !nonEmpty(e.dispatchKey)))) E(`${n}: evidence 不正（run/HEAD に束縛されていない証拠は不可）`);
    if (it.knownRunIds !== undefined && (!Array.isArray(it.knownRunIds) || it.knownRunIds.some((x) => !nonEmpty(x)))) E(`${n}: knownRunIds 不正`);
    // 状態別の構造
    const active = ACTIVE.has(it.state);
    if (active) {
      const c = it.current;
      if (!c || !nonEmpty(c.dispatchKey) || !isCount(c.attempt) || !nonEmpty(c.baseSha) || !isIso(c.dispatchedAt) || (c.runId !== null && !nonEmpty(c.runId))) E(`${n}: ${it.state} なのに current(dispatch 識別) が不完全`);
      else {
        if (!dispatched.has(c.dispatchKey)) E(`${n}: current.dispatchKey が dispatchedKeys に無い`);
        if (c.runId && !(it.knownRunIds || []).includes(c.runId)) E(`${n}: current.runId が knownRunIds に無い`);
        if (c.runId && !isIso(c.startedAt)) E(`${n}: startedAt なし`);
      }
      if (!it.lease || !isIso(it.lease.expiresAt) || !isIso(it.lease.heartbeatAt)) E(`${n}: ${it.state} なのに lease 不正`);
    } else if (it.current) E(`${n}: ${it.state} なのに current が残っている`);
    if (it.state === 'review' || it.state === 'verified') {
      const r = it.review;
      if (!r || !nonEmpty(r.runId) || !nonEmpty(r.dispatchKey) || !nonEmpty(r.headSha) || !nonEmpty(r.baseSha) || !isIso(r.finishedAt)) E(`${n}: ${it.state} なのに review(run/HEAD) が不完全`);
    }
    if (it.state === 'verified') {
      const { missing } = levelStatus(it, cfg);
      if (missing.length) E(`${n}: verified なのに証拠不足 ${missing.join(',')}（現 run/HEAD に束縛された証拠のみ有効）`);
    }
    if ((it.state === 'blocked' || it.state === 'needs_approval') && (!it.stop || !STOP_CLASSES[it.stop.class])) E(`${n}: 停止理由なし`);
    if (['queued', 'ready', 'retryable', 'running', 'reconcile_pending', 'review'].includes(it.state) && it.stop) E(`${n}: 未解決の stop を持ったまま ${it.state}`);
  }
  const byId = new Map(state.items.filter((i) => i && i.id).map((i) => [i.id, i]));
  for (const it of byId.values()) {
    for (const dep of it.deps || []) if (!ids.has(dep)) E(`${it.id}: 未知の依存 ${dep}`);
    if (['running', 'reconcile_pending', 'review', 'verified'].includes(it.state)) {
      const un = (it.deps || []).filter((x) => byId.get(x) && byId.get(x).state !== 'verified');
      if (un.length) E(`${it.id}: 依存未 verified (${un.join(',')}) のまま ${it.state}`);
    }
  }
  // 循環依存
  const visiting = new Set(), done = new Set();
  const dfs = (id, path) => {
    if (done.has(id)) return; if (visiting.has(id)) { E(`循環依存: ${[...path, id].join('->')}`); return; }
    visiting.add(id); for (const dd of byId.get(id)?.deps || []) if (byId.has(dd)) dfs(dd, [...path, id]); visiting.delete(id); done.add(id);
  };
  for (const id of ids) dfs(id, []);
  // lock 保持者同士の競合
  const hold = [...byId.values()].filter((i) => LOCK_HOLDERS.has(i.state) && Array.isArray(i.locks) && i.locks.every((p) => !validatePattern(p)));
  for (let i = 0; i < hold.length; i++) for (let j = i + 1; j < hold.length; j++)
    if (locksOverlap(hold[i].locks, hold[j].locks)) E(`lock 保持者の競合: ${hold[i].id} / ${hold[j].id}`);
  return { ok: errs.length === 0, errors: errs };
}

// ---- KPI ----------------------------------------------------------------------
export function computeKpis(state) {
  const avg = (a) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length / 1000) : null);
  const wait = [], cycle = [], resume = [];
  let stops = 0, runs = 0, rework = 0, auto = 0, total = 0;
  for (const it of state.items) {
    const h = it.history || [];
    const first = h[0] && ms(h[0].at);
    const run1 = h.find((x) => x.to === 'running');
    const ver = h.find((x) => x.to === 'verified');
    if (first && run1) wait.push(ms(run1.at) - first);
    if (run1 && ver) cycle.push(ms(ver.at) - ms(run1.at));
    runs += h.filter((x) => x.to === 'running' && x.from !== 'reconcile_pending').length;
    rework += (it.failures || []).length;
    stops += h.filter((x) => x.to === 'blocked' || x.to === 'needs_approval').length;
    for (const r of it.resumes || []) resume.push(ms(r.at) - ms(r.stoppedAt));
    for (const x of h) { total++; if (!/^(resume:|reconcile)/.test(String(x.why))) auto++; }
  }
  const c = state.counters; // 未計測(counters なし)と実測 0 を区別する
  const m = (k) => (c ? (c[k] || 0) : null);
  return {
    unit: 'seconds(avg) / ratio',
    waitSec: avg(wait), cycleSec: avg(cycle), stopCount: stops, resumeSec: avg(resume),
    autoProgressRate: total ? +(auto / total).toFixed(3) : null,
    reworkRate: runs ? +(rework / runs).toFixed(3) : null,
    duplicateMeasured: !!c,
    duplicateDispatchCount: m('duplicateRunObserved'),      // 同一 dispatch に対し別 runId の起動が観測された回数（実重複起動）
    duplicateDispatchAttemptsBlocked: m('duplicateDispatchBlocked'), // controller が dispatchKey 重複で抑止した回数
    duplicateEventsIgnored: m('duplicateEventsIgnored'),    // 再配送イベント（event id 単位で一意に計数）
  };
}
