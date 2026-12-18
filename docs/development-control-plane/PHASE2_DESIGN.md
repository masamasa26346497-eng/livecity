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
3. **@claude 起動**: 既存 `claude.yml`（issue/comment の `@claude`、既存 OAuth、同一Issue concurrency `queue: max`）は**置換しない**。controller は `commentDraft` を投稿するだけで、起動は既存 workflow が担う。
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
