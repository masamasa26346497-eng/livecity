# Phase 1 検証記録

| 段階 | 結果 | 証拠 |
|---|---|---|
| V1 静的 | 合格 | ESM import で構文確認、config/fixture は JSON.parse 済み（テストが読込） |
| V2 単体 | 合格 | `node --test tests/development-control-plane.test.js` → tests 16 / pass 16 / fail 0 / skipped 0 |
| V3 実データ | 未実施 | 実リポジトリの state は未使用（fixture のみ） |
| V4 ブラウザ | 該当なし | UI なし |
| V5 実機/実運用 | 未実施 | GitHub 実投稿・実 workflow 連携は Phase 1 で禁止 |

## 基点との回帰比較（`npm test`）
| | tests | pass | fail | skipped |
|---|---|---|---|---|
| 基点（本ブランチの追加物を除いた状態） | 2360 | 1829 | 104 | 427 |
| 追加物あり | 2360 | 1829 | 104 | 427 |

`npm test` は新規テストを含まず、数値は一致。fail 104 件は基点から存在する既存の失敗で、本 PR で調査・修正していない。
アプリ本体・既存 workflow・データ・package.json は変更なし（追加のみ）。
自動継続の有効化は未実施・追加承認が必要。
