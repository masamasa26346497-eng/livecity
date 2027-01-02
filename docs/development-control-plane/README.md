# AI Development Control Plane v1（Phase 1: dry-run）

全リポジトリ共通の「自動継続・停止回復」基盤。**Phase 1 は dry-run のみ**。GitHub への投稿・workflow 起動・外部 API・課金は一切行わない。
**自動継続の有効化にはオーナーの追加承認が必要**（本 PR では有効化していない）。

- 実装: `tools/development-control-plane/`（Node 18+ 標準機能のみ、依存なし、ネットワークなし）
- テスト: `node --test tests/development-control-plane.test.js`（`npm test` には未収録。package.json は変更していない）
- 参照元: #70 の `docs/development-foundation/DEFINITION_OF_DONE.md`（V1〜V5。branch `claude/issue-70-20261119-1216` 上、PR未作成）。V1〜V5 の定義はそのまま再利用し、新規ルールは追加していない。`AUTODEV_RULES.md`（main 直 push 禁止・保護対象・1回1タスク）と矛盾する運用は導入しない。
- #64 引継ぎ台帳（branch `claude/issue-64-20261113-1400` @ `4d2a7960054c233c005187b7d756f9ea85d2ad47`、読み取りのみ・変更なし）との整合は §7。

## 1. 共通開発規約
1. 正本は GitHub Issue/PR/Actions・SHA・永続 state JSON。チャット履歴は正本にしない。
2. 実装担当は常に Claude Code。ChatGPT（仕様/Issue/レビュー）の役割を別エージェントに置換しない。controller は `assignee != implementer` の item を起動しない。
3. 実装要求の標準出力は `@claude` 付きコメント案（仕様・受入条件・ブランチ・禁止事項・必須証拠）。Phase 1 では投稿しない。
4. 成功には検査証拠が必須。V1/V2 を実施、V3/V4/V5 は「未実施」と明記（verified でも `notPerformed` に残る）。
5. 既存 main/既存 PR/既存 workflow/secret/権限は変更しない。変更が必要なら提案のみ。
6. 金融・本番取引の自動実行は対象外（stock-ai-trader 等）。
7. 同一失敗を永遠に再試行しない。承認・権限・仕様・セキュリティ・実データ・実機が必要なら停止して報告。

## 2. 状態遷移

```
queued ─(deps すべて verified)→ ready ─(dispatch 最終ゲート OK)→ running ─success(headSha必須)→ review ─(現run+現HEADに束縛された必須証拠 pass)→ verified
                                  ▲                          │ run_finished failure / 証拠fail / run_reconciled
                                  └──── retryable ◀──────────┘ （失敗回数 ≤ 再試行上限）
 running ─lease失効 / stop_requested / cancel→ reconcile_pending（lock 保持。run_finished か run_reconciled{by,ref} の確認でのみ解放）
 失敗回数 > 上限 → blocked(retry_exhausted)      確認済み停止 / run_finished{stopClass} → blocked | needs_approval
 approval_granted{by, ref, class一致} → ready → 新 attempt/新 dispatchKey で再判定（旧 key は再利用しない）
 cancel → cancelled（終端。実 run がある場合は終了確認後）。verified も終端
```

| 停止クラス | 遷移先 | 再開条件（証拠必須） |
|---|---|---|
| approval / budget / spec / security / protected_path | needs_approval | `approval_granted{class, by, ref}` |
| permission / real_data / real_device | blocked | 同上（権限付与・実データ/実機の提供を `ref` で示す） |
| retry_exhausted | blocked | 同上＋`extraRetries`（**1〜5 の明示数値が必須。既定の延長なし**） |

`by` か `ref` が無い、または `class` が停止時と不一致の再開は拒否される。停止は失敗回数に数えない。
**承認・範囲変更は停止インスタンスに束縛**: 各停止は世代 `gen`（`stopGen`、単調増加）・`at`・`baseSha` を持ち、`approval_granted`/`scope_changed` は `stopGen`・`baseSha`・`approvedLocks`（approval は item.locks と一致、scope_changed は新 `locks`）を持ち、かつ `at >= 停止の at` でなければ拒否（`rejected_stale_approval_generation` / `rejected_approval_wrong_base` / `rejected_stale_approval` / `rejected_approval_scope_mismatch`）。class だけでは後続の同 class 停止を承認できない。`by/ref` は Phase 1 ではシミュレーション証拠（認証は Phase 2）。
**複数の停止は上書きしない**: 未解決の停止がある item への別理由の `stop_requested` や run 終了報告は `stop.additional` に積まれ、各 class の承認はその class だけを解除する（全て解除されるまで再開しない）。再試行予算は最終 dispatch ゲートで **stop 状態と無関係に**再評価（`失敗数 > maxRetries + 承認済み extraRetries` は `retry_budget_exhausted`）。
**絶対保護**（`.github/workflows/**`, `.env`, `.env.*`, `**/.env`, `**/.env.*`。config で減らせない）は `approval_granted` でも突破不可。`scope_changed{locks, by, ref}` で範囲を変えるしかない。config 上の保護パスは `approvedLocks`（item の locks と完全一致）付き承認のみ有効。基準の保護に `**/credentials*`, `**/*.pem`, `**/*.key`, `secrets/**` も含む（不変）。

### 起動不可条件（すべて満たすときだけ dispatch）
**最終ゲートで毎回再評価**（queued→ready 経由でない復元/承認再開/再試行の ready も同じ）: 担当が implementer／未解決 stop なし／active run なし／`preflight`（budget=`cleared|zero-cost-local`, permissions=`cleared|local-only`。`unknown|uncleared` は不可）／依存が全て verified／保護パスでない／再 dispatch は失敗確認または承認に紐づく（`attempt <= failures + resumes`）／`dispatchKey`(`id:baseSha:attempt`、attempt は単調増加) が未発行／lock が running・reconcile_pending・review 中 item と重ならない／`externalActiveWork` と重ならない（locks が空・`**` = 範囲不明は **全 dispatch 停止**）／`maxParallel`・`maxParallelPerAssignee`（running + reconcile_pending を数える）未満。

### 冪等性・排他・lease・dry-run の影の状態
- **影の状態**: dispatch すると item は `running` になるが、これは「起動した場合の影」で実起動の証明ではない。`current={attempt,dispatchKey,baseSha,runId:null,dispatchedAt}`。実起動は `run_started` で確定。Phase 2 の adapter が GitHub の実 run と突き合わせ、`run_started`/`run_finished`/`run_reconciled` として正規化して投入する（Phase 1 は GitHub に一切問い合わせず、キャンセルもしない）。
- イベントは `id` で一意（`processedEventIds`）。同一 state+events は同一出力（決定的、時刻は `now` のみ）。`at > now` のイベントは保留（未処理扱い）。構造不正（id/type/itemId/at 欠落）は throw。
- run 系イベント（`run_started|heartbeat|run_finished|evidence_submitted|run_reconciled`）は **`dispatchKey`・`baseSha`・`runId`（reconciled は任意）が必須**で、現在の dispatch 識別と一致しなければ無視/拒否: 欠落=`rejected_unbound_event`、旧 key=`ignored_stale_dispatch`、旧 SHA=`ignored_stale_sha`、過去に見た runId の再利用=`rejected_reused_run_id`、`ready` 等からの `run_started`=`rejected_unsolicited_run_started`、dispatch 前/start 前の時刻=`rejected_out_of_order`、別 runId の二重 start=`rejected_duplicate_run`。
- lease: dispatch／run_started／heartbeat で `at+leaseTtlSec`。heartbeat は `at` が現 `heartbeatAt` より新しい場合のみ有効（順序違いは lease を変えない）。
- **lease 失効 = 生死不明**。`reconcile_pending` へ移し lock を保持、失敗にも数えず再 dispatch もしない。解放は (a) `run_finished`（late completion を含む。success→review）、(b) `run_reconciled{outcome: ended|cancelled|never_started, by, ref}`（失敗1回として数え bounded retry）、(c) 新しい heartbeat（生存→running）のみ。`stop_requested`/`cancel` も実 run がある間は `reconcile_pending`（pending 要求）に移るだけで、終了確認後に停止/cancelled になる。
- 未起動 item は `repo.headSha` に追従（`rebased`）。`step()` の再実行・JSON 往復で二重 dispatch しない。

### 証拠の束縛（V1〜V5）
`run_finished(success)` は結果 `headSha` 必須。`review={runId,dispatchKey,attempt,baseSha,headSha}` に束縛し、`evidence_submitted` は同じ `dispatchKey/runId/headSha` を持つものだけ受理。必須段階の判定は **現 run + 現 HEAD の最新証拠のみ**。過去 run/SHA の証拠は監査用に残るが数えない。必須段階は `config.requiredLevels`（V1,V2 以上。下げられない）∪ item の `requiredLevels`。V3〜V5 は実証拠が無ければ `notPerformed`。

### 再試行基準
`maxRetries=2`（仮。0..10 の整数）= 初回失敗後の再試行は最大2回、最大3 run。**失敗の種類を問わず合計**で数える（同一失敗の無限再試行を防ぐ最も保守的な基準）。変更は config の `maxRetries`、個別延長は承認イベントの `extraRetries`。失敗証拠（`evidence status=fail`）と確認済みの `run_reconciled` も1失敗に数える。承認再開で attempt は増えても失敗回数は増えないため、上限回避にならないよう `attempt <= failures + resumes` を dispatch 条件にしている。

## 3. インターフェース（API なし）
すべてローカル JSON。`step(state, events, config, now) -> {state, decisions, dispatches}`。
- state（必須: `repo.headSha`, `preflight`, items の id/priority/baseSha/acceptance/locks(非空)/assignee。欠落・重複・未知/循環依存・不正 lock・不正カウント・不正 timestamp は **throw（CLI は exit 1、plan を出さない）**）: `items[]`（…, attempt, current, review, knownRunIds, runHistory, failures, lease, evidence, stop, history）, `repo.headSha`, `preflight{budget,permissions}`, `externalActiveWork[{ref,locks}]`, `processedEventIds`, `dispatchedKeys`, `counters`, `audit`
- events: `run_started | heartbeat | run_finished | evidence_submitted | run_reconciled | stop_requested | approval_granted | scope_changed | cancel`
- evidence: `{level: V1..V5, status: pass|fail, command, output}`（欠落は拒否。保存時に runId/dispatchKey/headSha が付く）
- config: `config/{livecity,bannerstudio,generic}.example.json`。未知キー・`implementer`≠`claude-code`・`allowExternalWrites`≠false・基準(V1,V2/forbidden/絶対保護)の低減は拒否。`forbidden`/`protectedPaths` は基準との和集合。

### lock / 保護パスのパターン
対応: セグメント内 `*`、単独セグメント `**`（0個以上のセグメント）、末尾 `/`（配下全て）、先頭 `./`。大文字小文字は区別しない。**拒否**: 空、絶対パス、`..`/`.` セグメント、`//`、`\`、制御文字、`? [ ] { } ! ( )`、`**` と他文字の混在。bare path はディレクトリ接頭辞の可能性として固有名で始まる残りと重なり扱い（`.github` ⇔ `.github/workflows/**`）。**lock は「編集してよい具体範囲（edit manifest）」として扱う（fail closed）**: lock が保護パターンに**重なり得る**なら該当（例 `tools/a/**` は `tools/a/.env.production` を含み得るため絶対保護に該当し、承認不可・`scope_changed` で具体ファイルへ絞る必要）。ワイルドカード lock（`dir/**`, `dir/`, `dir/*.js` 等）は事実上使えず、**具体ファイル lock**（例 `tools/a/lib/x.js`）を使う。ワイルドカードなしの bare path はファイルとして扱う（ディレクトリは末尾 `/` が必要で、その場合は上記により拒否）。外部作業(`externalActiveWork`)の locks は競合検査のみで保護判定は対象外。復元された active/review の item の lock が絶対保護に重なれば validate が拒否。実際の変更ファイルの検証（diff 検証）は Phase 2 の設計（PHASE2_DESIGN）で、Phase 1 は申告範囲の検査のみ。

## 4. 導入手順（API なし・Phase 1）
```bash
D=tools/development-control-plane
node $D/cli.js validate --config $D/config/generic.example.json --state $D/fixtures/base.state.json
node $D/cli.js plan     --config $D/config/livecity.example.json --state $D/fixtures/base.state.json --now 2026-12-18T00:00:00Z
node $D/cli.js plan ... --events events.json --out next.plan.json   # plan 出力の .state を次回入力に
node $D/cli.js kpi --state <state.json>
node --test tests/development-control-plane.test.js
```
他リポジトリへは `tools/development-control-plane/` と config 例を**コピーするだけ**（Phase 3 までは別 repo へ書き込まない）。ディレクトリ内の `package.json`（`{"type":"module"}`、依存なし）が ESM スコープを与えるため、**ホストのルート `package.json` に `type=module` が無くても Node 18+ で動く**（ホストの package.json は編集不要。テストで検証）。CLI は未知フラグ/余剰引数/`--post|--apply|--execute|--send|--token|--dispatch|...` を exit 2 で拒否し、ネットワークを使わず、書込は `--out` のみ。`plan` と `step` は同義。

### 重複 run・矛盾報告・遅延イベント（最終補正）
- **重複の実 run**: 現 dispatch と同一 `dispatchKey` で別 `runId` の `run_started` は admission を拒否するだけでなく `current.extra` に未確認の run として記録し、item を `reconcile_pending`（lock・枠保持）にする。原本の終了が確認されても、**観測した全 run が `run_finished` / `run_reconciled{ended|cancelled}` で終端確認されるまで**置換 dispatch・review・verified に進まない（`awaiting_duplicate_run_resolution`）。重複下の成功は採用せず失敗扱い（`duplicate_run_observed(success_discarded)`）。復元 state・遅延イベントでも維持。Phase 1 は実キャンセルをしない。**review 中**に届いた同一 `dispatchKey`/`baseSha` の別 `runId` の `run_started` も同様に `review.extra` へ隔離し（`duplicate_run_quarantined_in_review`、lock 保持）、全観測 run の終端確認まで証拠を受理せず（`held_duplicate_run_unresolved`）verified・後続 dependent dispatch に進まない。全確認後は重複下の成功を破棄して有界再試行（`duplicate_run_observed(success_discarded)`）。別 dispatch/過去 attempt のイベントは現 run と混同せず無視、同一 run(r1) の遅延通知は隔離しない。**残存制限**: (a) 既に verified になり依存が起動した後に観測した別 run、(b) 主 run が終端・移行した後に届いた未観測の重複 run は追跡できない（Phase 2 adapter の実 run 列挙で補う）。Phase 1 は実 GitHub 照会・キャンセルをしない。
- **矛盾した `run_finished`**（`result:success` + `stopClass`）は成功にも停止確定にもせず `reconcile_pending`＋`pendingStop`（lock 保持、`run_reconciled` で停止が確定、証拠では verified にならない）。不明な `result`/`stopClass` は `rejected_invalid_result`（再試行しない・run は running のまま）。
- **review 後の遅延/重複**（`run_finished`/`heartbeat`/`run_reconciled`/`run_started`）は throw せず、同一 run の通知は無視（同一 dispatch の**別 runId の run_started のみ**は上記のとおり隔離）。**より新しい heartbeat より古い終端イベント**は lock を解放しない（`rejected_terminal_older_than_heartbeat`）。
- 旧テスト 16 件・前回 25 件のうち、新契約（承認の世代束縛・ワイルドカード lock の保護扱い・重複 run の隔離）と矛盾する期待値は更新済み（置換）。

## 5. KPI（`cli.js kpi`）
| KPI | 算出 |
|---|---|
| 待機時間 | 最初の遷移 → 最初の running（平均秒） |
| 工程サイクル時間 | 最初の running → verified |
| 停止回数 | blocked/needs_approval への遷移数 |
| 再開時間 | 停止 → approval_granted |
| 自動進行率 | 人手（resume）以外の遷移 / 全遷移 |
| 重複起動 | `counters`（state に永続・JSON 往復で保持）。`duplicateDispatchCount`=同一 dispatch に対し観測された別 runId の**一意な run 数**（`dispatchKey|runId` 単位。イベント再配送や同一 run の再観測では増えない）。出力の `basis` は「dry-run simulation」で、イベントが未認証のため実運用の実測ではない、`duplicateDispatchAttemptsBlocked`=key 重複で抑止した数、`duplicateEventsIgnored`=再配送イベント数。`counters` が無い state は `null`（未計測）で、実測 0 と区別（`duplicateMeasured`）。audit の ID 一覧は各 200 件上限 |
| 手戻り率 | 失敗数 / running 遷移数 |

ベースライン値は未取得。実運用データが無いため目標値は設定しない（Phase 3 で計測）。

## 6. 既存監視との所有者
| 時期 | 起動の所有者 |
|---|---|
| 現在・Phase 1 | 既存の毎時自動監視と `@claude` 手動起動。controller は何も起動しない |
| Phase 2（dry-run 並走） | 既存監視が唯一の起動者。controller は「起動すべきだった」計画をログ出力のみ |
| Phase 3（承認後の切替） | 切替は排他。controller 起動を有効化する提案と同時に既存監視の無効化を提案し、同時稼働させない |

## 7. #64 引継ぎ台帳との対応（読み取りのみ・#64 のファイルは変更しない）
HANDOFF §0 READ-FIRST 順（HANDOFF→ASSET_REGISTRY→DEVELOPMENT_STATUS→PR/Issue→実コミット→CI）と §6 WRITE-BACK（commit/PR・テスト証拠・未検証・障害・次の一手を追記）を、`@claude` 指示案の前提として維持する。状態語彙は**機能状態**であり controller の task 状態とは別物:

| 機能状態 (#64) | controller 状態での扱い |
|---|---|
| `verified` | task が `verified`（現 run+現 HEAD 束縛の V1/V2 実証拠）になっても、それだけで機能 `verified` とは宣言しない（V3〜V5 は別途） |
| `implemented_unverified` | `review`（run 成功・証拠待ち）または必須証拠不足 |
| `blocked` | `blocked` / `needs_approval` / `reconcile_pending` |
| `missing` | item 未作成、または `queued`（未着手） |
| `unknown` | **不在扱いにしない**。生死不明は `reconcile_pending`、preflight `unknown` は dispatch 不可（fail closed）|

「見当たらない≠存在しない」→ 不明は unknown のまま停止、既存資産（ASSET_REGISTRY）の再利用確認を再生成より先に行う、24区版を2区へ置換しない、main/本番/外部公開/有料API/ライセンス取り込みはオーナー事前承認のみ、という制約はコメント案の禁止事項へ反映する対象（Phase 2 で `forbidden` に追加提案）。#70 の V1〜V5 は引き続き必須。
