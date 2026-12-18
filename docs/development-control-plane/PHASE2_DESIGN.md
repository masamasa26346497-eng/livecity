# Phase 2 設計（未実装・提案のみ。実施にはオーナー承認が必要）

Phase 1 では workflow・secret・権限を一切変更していない。以下は承認後に実施する案。

## 原則: dry-run observer は投稿しない／切替は Phase 3 のみ
Phase 2 の controller は **観測と計画ログのみ**（コメント投稿・workflow 起動・キャンセルを一切しない）。dispatch の有効化と既存の毎時監視の無効化は **Phase 3 でオーナーが明示承認したときに同時・排他で**行う。Phase 1/2 では何も有効化しない。

## adapter と reconcile（Phase 1 の影の状態を実状態へ接続）
Phase 1 の dispatch は影の状態。Phase 2 の読み取り専用 adapter が GitHub の実 run/PR/check を取得し、`run_started`（dispatchKey 付き）/`run_finished`（結果 HEAD SHA 付き）/`run_reconciled{ended|cancelled|never_started, by, ref}` に正規化して controller へ渡す。`lease` 失効した run の生死は adapter が実 API で確認するまで `reconcile_pending`（lock 保持）。`by/ref` の真正性検証（実 run の conclusion との照合）は adapter 側の責務で、Phase 1 は形式（非空）のみ検査する。

## 依存先コミットの可用性（Phase 2 で要設計）
依存 item が `verified` でも、その変更が次の item の base に **含まれている証明にはならない**（未 merge・別ブランチ・PR のまま）。Phase 2 では `dep.review.headSha`（または merge 後 SHA）が dependent の `baseSha` の祖先であること（`git merge-base --is-ancestor`、または GitHub compare API の読み取り）を dispatch 条件に追加し、満たさないものは `deps_not_in_base` で待機。専用ブランチ連鎖（dependent の base を dep の HEAD にする）案は、既存ブランチへ push しない制約と衝突しないか別途承認で判断。

## 起動構成
1. **イベント駆動アダプタ（workflow 新設案）**: `issues.closed / pull_request.closed / check_suite.completed / workflow_run.completed` を受け、`cli.js plan` を実行して計画を出力。state は専用ブランチ（例 `dcp-state`）上の JSON、またはリポジトリ変数を正本にする。
2. **フォールバック**: 既存の毎時監視（または `schedule`）で同じ `plan` を実行。取りこぼし回収のみ。
3. **@claude 起動（Phase 3 のみ）**: 既存 `claude.yml`（issue/comment の `@claude`、既存 OAuth、同一Issue concurrency `queue: max`）は**置換しない**。Phase 1/2 の observer は `commentDraft` を**投稿しない**（ログ出力のみ）。投稿は **Phase 3 でオーナーが明示承認したときだけ**可能になる将来案で、起動自体は既存 workflow が担う。
4. **重要な制約**: `GITHUB_TOKEN` で投稿したコメントは、一般に追加の workflow を起動しない（GitHub の再帰防止）。したがって controller → `@claude` の連鎖には (a) 専用 PAT/GitHub App トークン、または (b) `workflow_dispatch`/`repository_dispatch` 経由が必要で、これは権限・秘密の追加になる＝要承認。`workflow_run` の連鎖は上限があるため、**1回のイベントで最大1 dispatch** とし、再帰は `dispatchedKeys` と lease で打ち切る。
5. BannerStudio の `claude.yml` は同一Issue concurrency が未確認。移植前に追加を提案（変更は別承認）。

## 権限・費用確認表（すべて「現状未付与／未実施」）
| 項目 | 必要性 | 現状 | 承認 |
|---|---|---|---|
| contents: write（state ブランチ） | state 永続化 | claude.yml には既にある。新 workflow は別途付与 | 要 |
| issues/pull-requests: write | コメント案の投稿 | 同上 | 要 |
| actions: read | CI 結果の取得 | claude.yml に既にある | 要確認 |
| PAT / GitHub App | controller → @claude 連鎖 | 未作成 | **要（秘密の追加）** |
| 課金 | Actions 分・Claude 使用量（既存 OAuth の枠を消費） | 新規課金ゼロ。使用量試験は未実施 | 要（上限額確認後） |
| 無料枠 | Actions 無料分（private repo は月間上限あり） | 未計測 | dry-run 並走で分数を実測してから判断 |

## ループ制限・kill switch・ロールバック
- ループ制限: 1イベント=最大1 dispatch／`maxParallel`／再試行上限2／同一 `dispatchKey` 再発行禁止／1時間あたり dispatch 上限（Phase 2 で config 追加案）。
- kill switch: (1) リポジトリ変数 `DCP_ENABLED=false`（workflow 側の if で即停止）、(2) 新 workflow ファイルの無効化、(3) state の全 item を `cancelled`。いずれも既存 `claude.yml` に影響しない。
- ロールバック: 新 workflow と state ブランチを削除するだけで Phase 1 状態へ戻る。既存監視は Phase 3 切替まで稼働し続ける。
- 停止条件: 予算不明、権限不足、保護パス、`retry_exhausted`、dispatch 失敗 → needs_approval/blocked にして通知（異常時のみ）。

## Phase 3
Live City で隔離実証（#77/#75 の `externalActiveWork` と lock を必ず設定）→ 合格基準: 重複起動0、停止の取りこぼし0、KPI 計測 → BannerStudio に移植 → テンプレート化。設定有効化・継続課金・main merge/Production は別途承認。

## state 永続化の並行制御（設計のみ・未実装）
- 正本 state は 1 つ。更新は **atomic claim**（compare-and-swap）: 読んだ時点の state の版（commit SHA / `etag` 相当）を保持し、書き戻しは「版が変わっていなければ成功」。失敗時は再読込して `step` をやり直す（`processedEventIds` / `dispatchedKeys` により冪等）。
- controller 実行は state ブランチ単位の concurrency group（`cancel-in-progress: false`）で直列化。二重実行しても CAS で片方が失敗するだけで二重 dispatch は起きない。
- `processedEventIds` / `dispatchedKeys` / `knownRunIds` は **削除・剪定しない**（剪定すると再配送で再処理される＝リプレイ再有効化）。増大はアーカイブ（別ファイルへ移し、照合は両方）で対処する。`audit` の上限（200）は表示用の補助で、冪等性は上記の無制限集合が担う。

## adapter 証拠の信頼とリース/照合の要件（設計のみ）
- Phase 1 の `by/ref`・`run_started` 等は**未認証のシミュレーション入力**。Phase 2 では adapter が GitHub の実 run（run id・conclusion・head SHA・created/updated）を直接取得して正規化し、人手/外部入力の `approval_granted` は **GitHub の actor・コメント ID・権限（owner のみ）**で認証してから controller へ渡す。controller は adapter 由来でないイベントを受理しない。
- 承認は停止インスタンス（`stopGen`）・item・base・lock 範囲に束縛し、停止より古いもの/他の世代のものは無効（Phase 1 で実装済み）。
- lease 失効後の run は adapter が実状態（queued/in_progress/completed/not found）を確認するまで `reconcile_pending`。`never_started` は「該当 dispatch に対応する run が一定時間後も存在しない」確認が根拠。重複 run（同一 dispatchKey に複数 runId）は全て終端確認されるまで置換しない（Phase 1 で隔離実装済み）。Phase 2 でも cancel API は呼ばない（確認のみ）。
- **diff 検証（Phase 2）**: lock/保護パスは Phase 1 では「申告された編集範囲」の検査。実 PR の変更ファイル一覧（`pulls/:n/files`）を `locks` に照らし、(a) lock 外のファイル、(b) 絶対保護パス（`BASELINE_PROTECTED`）に触れる変更、(c) 改名/削除/シンボリックリンク経由 を検出したら `evidence` を無効化して `protected_path` 停止にする。adapter は実装しない（Phase 1 は設計のみ）。
- トークン/PAT は作成・公開しない。必要になった時点で別途オーナー承認。
