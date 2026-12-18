# AI Development Control Plane v1（Phase 1: dry-run）

全リポジトリ共通の「自動継続・停止回復」基盤。**Phase 1 は dry-run のみ**。GitHub への投稿・workflow 起動・外部 API・課金は一切行わない。
**自動継続の有効化にはオーナーの追加承認が必要**（本 PR では有効化していない）。

- 実装: `tools/development-control-plane/`（Node 18+ 標準機能のみ、依存なし、ネットワークなし）
- テスト: `node --test tests/development-control-plane.test.js`（`npm test` には未収録。package.json は変更していない）
- 参照元: #70 の `docs/development-foundation/DEFINITION_OF_DONE.md`（V1〜V5。branch `claude/issue-70-20261119-1216` 上、PR未作成）。V1〜V5 の定義はそのまま再利用し、新規ルールは追加していない。`AUTODEV_RULES.md`（main 直 push 禁止・保護対象・1回1タスク）と矛盾する運用は導入しない。
- 注: #64 の引継ぎ台帳は本 runner から参照できなかったため未確認。矛盾の有無は人間の確認が必要。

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
queued ─(deps すべて verified)→ ready ─(dispatch 判定 OK)→ running ─success→ review ─(必須証拠 pass)→ verified
                                  ▲                          │failure/lease失効
                                  └──── retryable ◀──────────┘ （失敗回数 ≤ 再試行上限）
 失敗回数 > 上限 → blocked(retry_exhausted)      stop_requested/run_finished{stopClass} → blocked | needs_approval
 approval_granted{by, ref, class一致} → ready     cancel → cancelled（終端）。verified も終端
```

| 停止クラス | 遷移先 | 再開条件（証拠必須） |
|---|---|---|
| approval / budget / spec / security / protected_path | needs_approval | `approval_granted{class, by, ref}` |
| permission / real_data / real_device | blocked | 同上（権限付与・実データ/実機の提供を `ref` で示す） |
| retry_exhausted | blocked | 同上＋`extraRetries`（既定+1） |

`by` か `ref` が無い、または `class` が停止時と不一致の再開は拒否される。停止は失敗回数に数えない。

### 起動不可条件（すべて満たすときだけ dispatch）
依存が全て verified／担当が implementer／同一 `dispatchKey`(`id:baseSha:失敗数`) が未発行／lock が running・review 中 item と重ならない（review は verified まで lock 保持）／`externalActiveWork`（例: #77, #75 の進行中）と重ならない／`maxParallel`・`maxParallelPerAssignee` 未満／保護パスでない。

### 冪等性・排他・lease
- イベントは `id` で一意。`processedEventIds` にあれば `ignored_duplicate_event`。同一 state+events は同一出力（決定的、時刻は `now` 引数のみ）。
- 古い SHA（`event.baseSha != item.baseSha`）、古い run（`runId` 不一致）、終端 item へのイベントは無視。別 runId の `run_started` は `rejected_duplicate_run`。
- lease: dispatch／run_started／heartbeat で `now+leaseTtlSec`（既定1800秒）。失効すると `lease_expired` 失敗として再試行ルールに従う（途中終了の回収）。
- 未起動 item は `repo.headSha` に追従（`rebased`）。running は追従せず、完了イベントの SHA 不一致で無視される。
- 完了イベント駆動が主、定期監視は取りこぼし用のフォールバック。同じ `step()` を再実行しても二重 dispatch しない（`dispatchedKeys`）。

### 再試行基準
`maxRetries=2`（仮）= 初回失敗後の再試行は最大2回、最大3 run。**失敗の種類を問わず合計**で数える（同一失敗の無限再試行を防ぐ最も保守的な基準）。変更は config の `maxRetries`、個別延長は承認イベントの `extraRetries`。失敗証拠（`evidence status=fail`）と `lease_expired` も1失敗に数える。

## 3. インターフェース（API なし）
すべてローカル JSON。`step(state, events, config, now) -> {state, decisions, dispatches}`。
- state: `items[]`（id, title, priority, deps, acceptance, assignee, locks, baseSha, branch, pr, runId, state, failures, lease, evidence, stop, nextAction, history）, `repo.headSha`, `externalActiveWork`, `processedEventIds`, `dispatchedKeys`
- events: `run_started | heartbeat | run_finished | evidence_submitted | stop_requested | approval_granted | cancel`
- evidence: `{level: V1..V5, status: pass|fail, command, output}`（command/output 無しは拒否）
- config: `config/{livecity,bannerstudio,generic}.example.json`

## 4. 導入手順（API なし・Phase 1）
```bash
D=tools/development-control-plane
node $D/cli.js validate --config $D/config/generic.example.json --state $D/fixtures/base.state.json
node $D/cli.js plan     --config $D/config/livecity.example.json --state $D/fixtures/base.state.json --now 2026-12-18T00:00:00Z
node $D/cli.js plan ... --events events.json --out next.plan.json   # plan 出力の .state を次回入力に
node $D/cli.js kpi --state <state.json>
node --test tests/development-control-plane.test.js
```
他リポジトリへは `tools/development-control-plane/` と config 例を**コピーするだけ**（Phase 3 までは別 repo へ書き込まない）。CLI は `--post/--apply/--execute/--send/--token` を exit 2 で拒否する。

## 5. KPI（`cli.js kpi`）
| KPI | 算出 |
|---|---|
| 待機時間 | 最初の遷移 → 最初の running（平均秒） |
| 工程サイクル時間 | 最初の running → verified |
| 停止回数 | blocked/needs_approval への遷移数 |
| 再開時間 | 停止 → approval_granted |
| 自動進行率 | 人手（resume）以外の遷移 / 全遷移 |
| 重複起動 | duplicate 系 decision 数（state.decisions があれば） |
| 手戻り率 | 失敗数 / running 遷移数 |

ベースライン値は未取得。実運用データが無いため目標値は設定しない（Phase 3 で計測）。

## 6. 既存監視との所有者
| 時期 | 起動の所有者 |
|---|---|
| 現在・Phase 1 | 既存の毎時自動監視と `@claude` 手動起動。controller は何も起動しない |
| Phase 2（dry-run 並走） | 既存監視が唯一の起動者。controller は「起動すべきだった」計画をログ出力のみ |
| Phase 3（承認後の切替） | 切替は排他。controller 起動を有効化する提案と同時に既存監視の無効化を提案し、同時稼働させない |
