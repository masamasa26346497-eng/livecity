// AI Development Control Plane v1 — dry-run controller (Phase 1)
// 純関数のみ。ネットワーク・ファイル書込・GitHub API 呼び出しを一切行わない。
// step(state, events, config, now) -> { state, decisions, dispatches }
// 入力 state は変更しない（deep clone して返す）。

export const STATES = ['queued', 'ready', 'running', 'review', 'verified', 'retryable', 'blocked', 'needs_approval', 'cancelled'];
export const TERMINAL = new Set(['verified', 'cancelled']);
export const LEVELS = ['V1', 'V2', 'V3', 'V4', 'V5'];

// stop class -> 遷移先。いずれも自動継続せず、証拠付きの解除イベントが必要。
export const STOP_CLASSES = {
  approval: 'needs_approval',   // 承認なし
  budget: 'needs_approval',     // 予算不明・課金につながる
  spec: 'needs_approval',       // 仕様判断が必要
  security: 'needs_approval',   // セキュリティ判断が必要
  permission: 'blocked',        // 権限不足
  real_data: 'blocked',         // 実データが必要（V3）
  real_device: 'blocked',       // 実機/実ブラウザが必要（V4/V5）
  retry_exhausted: 'blocked',   // 再試行上限
  protected_path: 'needs_approval',
};

export const DEFAULT_CONFIG = {
  phase: 1,
  allowExternalWrites: false, // Phase 1 では true を拒否する
  implementer: 'claude-code',
  maxRetries: 2,              // 初回失敗後の再試行は最大2回（= 最大3 run）。変更可。基準は docs 参照
  leaseTtlSec: 1800,
  maxParallel: 1,
  maxParallelPerAssignee: 1,
  requiredLevels: ['V1', 'V2'],
  protectedPaths: [],
  forbidden: [
    'main への直接 push / merge', '既存 PR・既存ブランチへの push',
    '.github/workflows・secret・権限の変更', '外部 API 連携・課金につながる操作',
    '本番公開・本番接続',
  ],
};

const clone = (x) => JSON.parse(JSON.stringify(x));
const ms = (iso) => Date.parse(iso);
const addSec = (iso, s) => new Date(ms(iso) + s * 1000).toISOString();

export function mergeConfig(cfg = {}) {
  const c = { ...DEFAULT_CONFIG, ...cfg };
  if (c.allowExternalWrites) throw new Error('Phase 1: allowExternalWrites=true は禁止（dry-run 専用）');
  if (c.phase !== 1) throw new Error('Phase 1 controller は phase=1 のみ');
  return c;
}

// ---- lock 範囲 -------------------------------------------------------------
const norm = (p) => p.replace(/^\.\//, '').replace(/\/\*\*$/, '/').replace(/\/\*$/, '/');
export function locksOverlap(a, b) {
  for (const x of a) for (const y of b) {
    const nx = norm(x), ny = norm(y);
    if (nx === ny || (nx.endsWith('/') && ny.startsWith(nx)) || (ny.endsWith('/') && nx.startsWith(ny))) return true;
  }
  return false;
}

function move(item, to, at, why) {
  item.history = item.history || [];
  item.history.push({ at, from: item.state, to, why });
  item.state = to;
}

function stop(item, cls, reason, at, resume) {
  item.stop = { class: cls, reason, resume, at };
  item.nextAction = `停止中(${cls}): ${resume}`;
  item.lease = null;
  move(item, STOP_CLASSES[cls], at, `stop:${cls}`);
}

const retriesAllowed = (item, cfg) => cfg.maxRetries + (item.extraRetries || 0);

function recordFailure(item, signature, at, cfg, decisions) {
  item.failures = item.failures || [];
  item.failures.push({ at, signature, runId: item.runId || null });
  item.attempts = item.failures.length;
  item.lease = null; item.runId = null; item.dispatchKey = null;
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

function levelStatus(item, cfg) {
  const ok = new Set((item.evidence || []).filter((e) => e.status === 'pass').map((e) => e.level));
  const missing = cfg.requiredLevels.filter((l) => !ok.has(l));
  const notPerformed = LEVELS.filter((l) => !ok.has(l));
  return { missing, notPerformed };
}

// ---- イベント適用 ----------------------------------------------------------
function applyEvent(state, ev, cfg, decisions) {
  const d = (action, extra = {}) => decisions.push({ eventId: ev.id, itemId: ev.itemId, action, ...extra });
  if (state.processedEventIds.includes(ev.id)) return d('ignored_duplicate_event');
  state.processedEventIds.push(ev.id);
  const item = state.items.find((i) => i.id === ev.itemId);
  if (!item) return d('ignored_unknown_item');
  if (TERMINAL.has(item.state)) return d('ignored_terminal', { state: item.state });
  if (ev.baseSha && ev.baseSha !== item.baseSha) return d('ignored_stale_sha', { eventSha: ev.baseSha, itemSha: item.baseSha });
  const at = ev.at;

  switch (ev.type) {
    case 'run_started': {
      if (item.state === 'running' && item.runId && item.runId !== ev.runId) {
        return d('rejected_duplicate_run', { existingRunId: item.runId, newRunId: ev.runId });
      }
      if (item.state !== 'ready' && item.state !== 'running') return d('ignored_invalid_state', { state: item.state });
      if (item.state === 'ready') move(item, 'running', at, 'run_started');
      item.runId = ev.runId;
      item.lease = { owner: cfg.implementer, heartbeatAt: at, expiresAt: addSec(at, cfg.leaseTtlSec) };
      return d('run_registered', { runId: ev.runId });
    }
    case 'heartbeat': {
      if (item.state !== 'running' || item.runId !== ev.runId) return d('ignored_stale_run');
      item.lease = { owner: cfg.implementer, heartbeatAt: at, expiresAt: addSec(at, cfg.leaseTtlSec) };
      return d('lease_extended');
    }
    case 'run_finished': {
      if (item.state !== 'running' || item.runId !== ev.runId) return d('ignored_stale_run', { runId: ev.runId });
      if (ev.result === 'success') {
        item.branch = ev.branch || item.branch; item.pr = ev.pr || item.pr;
        item.lease = null;
        item.nextAction = `証拠待ち: ${cfg.requiredLevels.join(',')}`;
        move(item, 'review', at, 'run_success');
        return d('to_review');
      }
      if (ev.stopClass && STOP_CLASSES[ev.stopClass]) {
        stop(item, ev.stopClass, ev.reason || ev.stopClass, at, resumeHint(ev.stopClass));
        return d('stopped', { class: ev.stopClass });
      }
      return recordFailure(item, ev.signature || 'unknown_failure', at, cfg, decisions);
    }
    case 'evidence_submitted': {
      if (item.state !== 'review') return d('ignored_invalid_state', { state: item.state });
      for (const e of ev.evidence || []) {
        if (!LEVELS.includes(e.level) || !e.command || !e.output || !['pass', 'fail'].includes(e.status)) return d('rejected_invalid_evidence');
      }
      item.evidence = [...(item.evidence || []), ...ev.evidence.map((e) => ({ ...e, at }))];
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
      stop(item, ev.class, ev.reason || ev.class, at, resumeHint(ev.class));
      return d('stopped', { class: ev.class });
    }
    case 'approval_granted': {
      if (item.state !== 'needs_approval' && item.state !== 'blocked') return d('ignored_invalid_state', { state: item.state });
      if (!ev.by || !ev.ref) return d('rejected_resume_without_evidence');
      if (!item.stop || item.stop.class !== ev.class) return d('rejected_resume_class_mismatch', { have: item.stop?.class, got: ev.class });
      if (ev.class === 'retry_exhausted') item.extraRetries = (item.extraRetries || 0) + (ev.extraRetries || 1);
      item.resumes = [...(item.resumes || []), { at, by: ev.by, ref: ev.ref, class: ev.class, stoppedAt: item.stop.at }];
      item.stop = null; item.nextAction = '再開（ready）';
      move(item, 'ready', at, `resume:${ev.class}`);
      return d('resumed', { class: ev.class });
    }
    case 'cancel': {
      item.lease = null; item.nextAction = 'なし（cancelled）';
      move(item, 'cancelled', at, ev.reason || 'cancel');
      return d('cancelled');
    }
    default: return d('ignored_unknown_event_type', { type: ev.type });
  }
}

function resumeHint(cls) {
  return `approval_granted{class:${cls}, by, ref} が必要（証拠なしの再開は拒否）`;
}

// ---- 本体 ------------------------------------------------------------------
export function step(inputState, events, rawConfig, now) {
  const cfg = mergeConfig(rawConfig);
  if (!now) throw new Error('now (ISO) required');
  const state = clone(inputState);
  state.processedEventIds = state.processedEventIds || [];
  state.dispatchedKeys = state.dispatchedKeys || [];
  const decisions = [];
  const dispatches = [];

  const ordered = [...(events || [])].sort((a, b) => (ms(a.at) - ms(b.at)) || (a.id < b.id ? -1 : 1));
  for (const ev of ordered) applyEvent(state, ev, cfg, decisions);

  // lease 失効（途中終了）
  for (const it of state.items) {
    if (it.state === 'running' && (!it.lease || ms(it.lease.expiresAt) <= ms(now))) {
      decisions.push({ itemId: it.id, action: 'lease_expired' });
      recordFailure(it, 'lease_expired', now, cfg, decisions);
    }
  }

  // base SHA 追従（running 以外）
  for (const it of state.items) {
    if (['queued', 'ready', 'retryable'].includes(it.state) && state.repo?.headSha && it.baseSha !== state.repo.headSha) {
      decisions.push({ itemId: it.id, action: 'rebased', from: it.baseSha, to: state.repo.headSha });
      it.baseSha = state.repo.headSha;
    }
  }

  // protected path
  for (const it of state.items) {
    if (['queued', 'ready', 'retryable'].includes(it.state) && cfg.protectedPaths.length && locksOverlap(it.locks || [], cfg.protectedPaths)) {
      stop(it, 'protected_path', `lock が保護パスに該当: ${it.locks.join(',')}`, now, '範囲を狭めるか approval_granted{class:protected_path}');
      decisions.push({ itemId: it.id, action: 'needs_approval_protected_path' });
    }
  }

  // retryable -> ready, queued -> ready（依存完了）
  const byId = new Map(state.items.map((i) => [i.id, i]));
  for (const it of state.items) {
    if (it.state === 'retryable') { move(it, 'ready', now, 'retry'); decisions.push({ itemId: it.id, action: 'ready_for_retry' }); }
    else if (it.state === 'queued') {
      const deps = (it.deps || []).map((id) => byId.get(id));
      if (deps.some((x) => !x)) { it.nextAction = '依存IDが存在しない'; decisions.push({ itemId: it.id, action: 'waiting_unknown_dep' }); continue; }
      if (deps.every((x) => x.state === 'verified')) { move(it, 'ready', now, 'deps_verified'); it.nextAction = '起動待ち'; decisions.push({ itemId: it.id, action: 'ready' }); }
      else {
        const pend = deps.filter((x) => x.state !== 'verified').map((x) => `${x.id}:${x.state}`);
        it.nextAction = `依存待ち: ${pend.join(',')}`;
        decisions.push({ itemId: it.id, action: 'waiting_deps', pending: pend });
      }
    }
  }

  // dispatch 判定
  const running = () => state.items.filter((i) => i.state === 'running');
  const ready = state.items.filter((i) => i.state === 'ready').sort((a, b) => (a.priority - b.priority) || (a.id < b.id ? -1 : 1));
  for (const it of ready) {
    const why = (reason, extra = {}) => { it.nextAction = `起動不可: ${reason}`; decisions.push({ itemId: it.id, action: 'not_dispatched', reason, ...extra }); };
    if (it.assignee !== cfg.implementer) { why('assignee_not_implementer', { assignee: it.assignee }); continue; }
    const key = `${it.id}:${it.baseSha}:${(it.failures || []).length}`;
    if (state.dispatchedKeys.includes(key)) { why('duplicate_dispatch_key', { key }); continue; }
    const holders = state.items.filter((i) => i.state === 'running' || i.state === 'review'); // review 中も lock 保持（verified まで）
    const conflict = holders.find((r) => locksOverlap(r.locks || [], it.locks || []));
    if (conflict) { why('lock_conflict', { with: conflict.id }); continue; }
    const ext = (state.externalActiveWork || []).find((w) => locksOverlap(w.locks || [], it.locks || []));
    if (ext) { why('external_active_work', { with: ext.ref }); continue; }
    if (running().length >= cfg.maxParallel) { why('max_parallel'); continue; }
    if (running().filter((r) => r.assignee === it.assignee).length >= cfg.maxParallelPerAssignee) { why('assignee_busy'); continue; }

    // Phase 1: 実際には起動せず、起動「した場合」の状態と指示案だけ出す
    state.dispatchedKeys.push(key);
    it.dispatchKey = key;
    it.lease = { owner: cfg.implementer, heartbeatAt: now, expiresAt: addSec(now, cfg.leaseTtlSec) };
    it.runId = null;
    it.nextAction = 'run_started イベント待ち（dry-run: 実投稿なし）';
    move(it, 'running', now, 'dispatch(dry-run)');
    dispatches.push({ itemId: it.id, dispatchKey: key, dryRun: true, posted: false, target: it.target || null, commentDraft: buildComment(it, cfg) });
    decisions.push({ itemId: it.id, action: 'dispatch_planned', dispatchKey: key });
  }

  state.updatedAt = now;
  return { state, decisions, dispatches };
}

export function buildComment(it, cfg) {
  const prev = (it.failures || []).slice(-1)[0];
  const lines = [
    '@claude', '',
    `## 作業: ${it.id} ${it.title || ''}`.trim(),
    `- 基点SHA: ${it.baseSha}`,
    `- ブランチ: ${it.branch || `claude/${it.id}-r${(it.failures || []).length}`}（専用の独立ブランチ。既存ブランチへ push しない）`,
    `- 対象/ロック範囲: ${(it.locks || []).join(', ') || '(なし)'}`,
    '', '### 受入条件', ...(it.acceptance || []).map((a) => `- ${a}`),
    '', '### 必須の検証証拠', `- ${cfg.requiredLevels.join(', ')} を実行コマンドと出力付きで記載。未実施の段階（${LEVELS.filter((l) => !cfg.requiredLevels.includes(l)).join(',')}）は「未実施」と明記。`,
  ];
  if (prev) lines.push('', '### 再試行', `- 試行 ${(it.failures || []).length + 1}。前回失敗: ${prev.signature}。同一失敗の繰り返しは不可、原因を変えて対処。`);
  lines.push('', '### 禁止事項', ...cfg.forbidden.map((f) => `- ${f}`));
  return lines.join('\n');
}

// ---- 検証 ------------------------------------------------------------------
export function validateState(state, rawConfig = {}) {
  const cfg = mergeConfig(rawConfig);
  const errs = [];
  const ids = new Set();
  for (const it of state.items || []) {
    if (!it.id) errs.push('id なし'); else if (ids.has(it.id)) errs.push(`id 重複: ${it.id}`); ids.add(it.id);
    if (!STATES.includes(it.state)) errs.push(`${it.id}: 不正な state ${it.state}`);
    for (const f of ['priority', 'baseSha', 'acceptance', 'locks', 'assignee']) if (it[f] === undefined) errs.push(`${it.id}: ${f} なし`);
  }
  for (const it of state.items || []) {
    for (const dep of it.deps || []) if (!ids.has(dep)) errs.push(`${it.id}: 未知の依存 ${dep}`);
    if (it.state === 'running' && !it.lease) errs.push(`${it.id}: running なのに lease なし`);
    if (it.state === 'verified') {
      const { missing } = levelStatus(it, cfg);
      if (missing.length) errs.push(`${it.id}: verified なのに証拠不足 ${missing.join(',')}`);
    }
    if ((it.state === 'blocked' || it.state === 'needs_approval') && !it.stop) errs.push(`${it.id}: 停止理由なし`);
  }
  // 循環依存
  const visiting = new Set(), done = new Set();
  const byId = new Map((state.items || []).map((i) => [i.id, i]));
  const dfs = (id, path) => {
    if (done.has(id)) return; if (visiting.has(id)) { errs.push(`循環依存: ${[...path, id].join('->')}`); return; }
    visiting.add(id); for (const d of byId.get(id)?.deps || []) if (byId.has(d)) dfs(d, [...path, id]); visiting.delete(id); done.add(id);
  };
  for (const id of ids) dfs(id, []);
  // running 同士の lock 競合
  const run = (state.items || []).filter((i) => i.state === 'running');
  for (let i = 0; i < run.length; i++) for (let j = i + 1; j < run.length; j++)
    if (locksOverlap(run[i].locks || [], run[j].locks || [])) errs.push(`running の lock 競合: ${run[i].id} / ${run[j].id}`);
  return { ok: errs.length === 0, errors: errs };
}

// ---- KPI -------------------------------------------------------------------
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
    runs += h.filter((x) => x.to === 'running').length;
    rework += (it.failures || []).length;
    stops += h.filter((x) => x.to === 'blocked' || x.to === 'needs_approval').length;
    for (const r of it.resumes || []) resume.push(ms(r.at) - ms(r.stoppedAt));
    for (const x of h) { total++; if (!String(x.why).startsWith('resume:')) auto++; }
  }
  const dup = (state.decisions || []).filter((d) => /duplicate/.test(d.action)).length;
  return {
    unit: 'seconds(avg) / ratio',
    waitSec: avg(wait), cycleSec: avg(cycle), stopCount: stops, resumeSec: avg(resume),
    autoProgressRate: total ? +(auto / total).toFixed(3) : null,
    reworkRate: runs ? +(rework / runs).toFixed(3) : null,
    duplicateDispatchCount: dup,
  };
}
