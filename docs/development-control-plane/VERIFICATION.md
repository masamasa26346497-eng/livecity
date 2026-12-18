# Phase 1 検証記録（レビュー是正 attempt 1/2 後）

実行環境: GitHub Actions runner、Node v24.24.0。ネットワーク・外部 API 未使用。

| 段階 | 結果 | 証拠 |
|---|---|---|
| V1 静的 | 合格 | `node --check` で `lib/controller.js`・`cli.js` を構文確認。config 3 + fixture 2 + `package.json` を `JSON.parse` 確認。3 config すべてで `cli.js validate` が `ok:true` |
| V2 単体 | 合格 | `node --test tests/development-control-plane.test.js` → tests 25 / pass 25 / fail 0 / skipped 0（旧 16 件を置換・拡張。是正対象 #1〜#8 の回帰テストを含む） |
| V3 実データ | 未実施 | 実リポジトリ state は未使用（fixture のみ） |
| V4 ブラウザ | 該当なし | UI なし |
| V5 実機/実運用 | 未実施 | GitHub 実投稿・実 workflow・実 run との reconcile は Phase 1 で禁止。adapter は Phase 2 設計のみ |

## 是正項目と回帰テスト
| # | 内容 | テスト |
|---|---|---|
| 1 | 承認後再開（旧 key 再利用で永久停止）→ 新 attempt/key で1回だけ dispatch、保護パスは承認で突破不可 | `#1 再現` / `承認待ち…` / `#1 承認が…` |
| 2 | 古い証拠による偽 verified → run+HEAD 束縛、per-task requiredLevels | `#2 …` ×2 |
| 3 | 遅延した旧 run イベント混入 → dispatchKey/runId/SHA/時刻/既知 runId で拒否、unsolicited start 拒否 | `#3 …` |
| 4 | lease 失効の即置換 → `reconcile_pending`、確認イベントのみ解放、stop/cancel も確認待ち | `#4 …` ×3 |
| 5 | 依存/state 検証の迂回 → 最終ゲート再評価、不正 state/config/event は throw（CLI exit 1）、preflight、外部作業の範囲不明は全停止 | `#5 …` |
| 6 | `.env*` が `.env.production` に不一致 → glob 実装＋不正パターン拒否、基準保護は減らせない | `#6 …` |
| 7 | 重複 KPI が 0 固定 → `counters`/`audit` を state に永続、未計測は null | `#7 …` |
| 8 | 可搬性（ルートに type=module なし）→ ディレクトリ内 `package.json`、未知フラグ拒否 | `#8 …` / `Phase 1 安全` |

## 基点との回帰比較（`npm test`、追加物を含む本ブランチ）
| | tests | pass | fail | skipped |
|---|---|---|---|---|
| 基点（旧記録） | 2360 | 1829 | 104 | 427 |
| 本是正後 | 2360 | 1829 | 104 | 427 |

`npm test` は DCP のテストを含まないため数値は一致（fail 104 件は基点から存在、本 PR は無関係・未調査）。
アプリ本体・既存 workflow・データ・ルート package.json は変更なし。自動継続の有効化は未実施で、追加承認が必要。

## 未解決・既知の制約
- adapter 未実装のため `run_reconciled` の `by/ref` は形式検査のみ（実 run との照合は Phase 2）。
- ディレクトリ lock（末尾 `**`）配下の `.env` 等は展開しない（`**/` 名前固定保護の適用外）。
- 依存先コミットが次の base に含まれる証明は未実装（PHASE2_DESIGN 参照）。
- `processedEventIds` は無制限に増える（audit の ID 一覧のみ 200 件上限）。
