# OKO-GIS-001 v1.1（要約実装。v1.0 からの追加は §7） — 3D都市GIS 恒久標準（Live City 適用版・要約）

> 正本（起側・private）: https://github.com/masamasa26346497-eng/okoshi-research/issues/5 （関連: 同 Issue #1 / #2 / #4）。
> **本書は正本の要約実装**。この実行環境（GitHub App）は上記 private Issue を読めない場合があり、読めなかった場合は Issue #64 のコメント本文（2027-01-02 上様承認）の要約に基づく。正本と矛盾したら正本が優先。差分の有無は **unknown**（未照合）。
> 承認: 2027-01-02。目的: 建物描画・補完を繰り返す開発を終了し、**標準化・資産再利用・引継ぎを必須ゲート**にする。

## 1. 統一パイプライン（単一の参照）
- Cesium 本体は**ひとつ**（`public/mission37g-osaka-24ward-mvp.html`）。独立 Viewer を増やさない。
- 座標規約 `znorth-neg-v1` ＋ 既存原点正本（`data/buildings/coordinate-origin-status.md`、`public/osaka24-fast.js` / `public/mission245-shared-city.js` の PROJ 照合）。一律オフセット補正をしない。
- データ層: 公式 3D Tiles ＋ 軽量 BIN（遠景）＋ 検査済み補完 overlay。
- **未判定・保留は昇格しない**（採用 = 明示の検査合格のみ）。

## 2. 遠景の扱い（回帰必須）
- 詳細（公式3D）が**実際に coverage を置換できるまで遠景を残す**。
- `detail` 状態だけ、または区の `some(tilesLoaded)` だけで遠景を一括非表示にしない。
- 回帰試験を必須とする観点: 全域 / 区境 / 近景↔遠景 / 失敗時（読み込み失敗で遠景が消えない）。
- 現状: Mission246 が区単位代替を実装（`docs/mission245/INTEGRATION.md`）。Mission248（`0b40bb7`）は既定で一括抑止をやめたため**二重描画リスクが残り**、ID/coverage 単位の置換は未実装（完了扱い禁止）。上記4観点の網羅は **implemented_unverified**（実データ・実GPU未検証）。

## 3. 資産再利用ゲート（再取得・再生成の前に）
順序: **所在確認 → SHA 照合 → 再利用 → 差分のみ再計算**。再取得/再生成する場合は、その理由を `docs/ASSET_REGISTRY.md` §6 の台帳行に記録する。
- **615,231 棟の既存軽量 BIN** と **16,073 件の未採用補完候補**は回収済み（所有者報告）。**再生成禁止**。所在・SHA-256 は台帳 §6 に記載済み（2027-01-02、ChatGPT側現物確認。Claude CI側の実データ検査は未実施）。
- 実データ・原本（BIN / GML / GLB / export）は **Git に保存しない**（`.gitignore` 済みの `public/osaka24.bin` 等）。台帳に置くのは所在・版・ハッシュ・検査結果・公開可否のみ。

## 4. 検証レーンの分離（混ぜて完了宣言しない）
| レーン | 意味 | 現状 |
|---|---|---|
| 合成 | fixture・合成データの E2E | 実施済み（Mission245〜247、実建物の証拠ではない） |
| 実GPU | 実 GPU での描画・fps | 未実施 |
| 実データ | 615,231棟 BIN 等での検査 | 未実施（この CI に実データなし） |
| ライセンスゲート | 公開可否の承認 | 未承認（PLATEAU 権利状態 unknown） |
| 閲覧可能URL | 利用者が開ける Preview | なし |

**開発完了は 24区実機検収で判定**。合成テストの合格は完了ではない。

## 5. 運用
- 毎ターン終了時に HANDOFF へチェックポイント（commit / PR / 検査 / 未検証 / 次の一手）を Git に保存（`docs/HANDOFF.md` §6）。
- 自動化（CI での台帳検査など）は **導入済みのものだけ**を完成扱いにする。未導入は未導入と書く。
- 禁止（承認なし）: main merge / 本番公開 / 新規課金・有料API / Secrets の記載 / R2 利用 / 未承認実データの公開 / GitHub Actions workflow 本体の変更。
- 競合回避: Mission248（PR74 系）が完了するまで、旧本体と同じ競合ファイル（`public/mission37g-osaka-24ward-mvp.html`、`public/mission245-shared-city.js`、`public/osaka24-fast.js`）に手を入れない。文書整備は独立ブランチで進める。

## 7. 自動検収（v1.1 追加・§6 自動検収）
> 正本 Issue #5 の v1.1 改訂（上様承認、2027-01-02）。この実行環境は private Issue を読めないため、**v1.1 本文との差分は未確認（unknown）**。以下は Issue #64 コメントの要件に基づく。正本が優先。
> **実装は PR74 Mission255 の担当**（https://github.com/masamasa26346497-eng/livecity/pull/74#issuecomment-8302664069 ）。本 PR80 は**要件の文書化のみ**で、検収コードを重複実装しない。

### 7.1 検収レーンの分離
CI合成 / 実データ / 実GPU を別レーンで報告し、合成の合格を実データ・実GPUの合格として扱わない（§4 参照）。

### 7.2 検収結果の語彙
各項目は `pass` / `fail` / `not_tested` / `blocked` のいずれか。`blocked` は環境要因（例: WebGL/WebGL2=false）で実行不能、`not_tested` は未実施。**`blocked` / `not_tested` を `pass` に読み替えない**。

### 7.3 機械可読な検収 report の必須項目
- 実施日時、対象 commit SHA、実行レーン（合成/実データ/実GPU）
- 対象資産の所在・SHA-256（台帳 §6 と照合）と、Site/source の版
- 構造検査: 総棟数 / タイル数 / 区数 / 区別件数（例: 北・中央）/ ヘッダ（O24B v1）/ 座標規約 `znorth-neg-v1`
- 描画検査: WebGL/WebGL2 可否、実描画、FPS、位置精度、二重描画の有無
- 詳細3D・補完の検査状態、権利/公開可否
- 各項目の結果（7.2 の語彙）と根拠リンク、未実施項目の一覧

### 7.4 ゲート A〜E
正本 v1.1 のゲート定義本文は**未確認**。下表は Issue #64 からの要件であり、確認できた範囲のみ記載する。

| ゲート | 内容（要件ベース） | 現状 |
|---|---|---|
| A | 資産の所在・SHA 照合（台帳 §6） | ChatGPT側で照合済み。Claude CI側は未実施 |
| B | 構造検査（件数・タイル・区数・ヘッダ・座標規約） | ブラウザ自動取得で構造合格（下記実証） |
| C | 実描画・FPS（実GPU） | blocked（WebGL/WebGL2=false） |
| D | 詳細3D・補完の検証、二重描画の解消 | not_tested（Mission248 リスク残） |
| E | ライセンス承認・公開可否 | 未承認（候補 16,073 は未採用・公開不可） |

ゲートごとの正確な基準は正本確認後に更新する（推測で定義しない）。

### 7.5 目標
24区実機検収（実データ・実GPU）での合格。現時点の到達点は B まで。

### 7.6 テスト結果の引継ぎ条件
- 結果は report（7.3）形式で HANDOFF §6 のチェックポイントに run/comment URL と共に保存する。
- 証拠のない `pass` は禁止。`blocked` / `not_tested` は理由と解除条件を併記する。
- 実データ・Secrets の値は report に含めない（SHA・件数のみ）。

### 7.7 実証（Mission252-254、PR74）
- 実配信 Site v6 source `96666657b80cb0f01fb3065de2e674e11ad70dd3`、配信 BIN SHA-256 `0c7c8b54750c43925846c3b74d647915367ecfde20a0eee7a85bb7bed54a513d`。
- ブラウザ自動取得＆構造合格: 615,231棟 / 285タイル / 24区 / 北 19,602 / 中央 18,655。
- **blocked**: 実描画/FPS（WebGL/WebGL2=false）。**not_tested**: 詳細3D・補完。候補 16,073 は未採用・公開不可。
- 証拠: https://github.com/masamasa26346497-eng/livecity/pull/74#issuecomment-8302557723 （Claude CI側での再検証はしていない）。
- **旧正本 v4 と v5/v6 は保存し、再生成禁止**。

## 6. 機械検査（導入済み）
`npm run docs:validate-handoff`（= `node tools/validate/handoff-docs.js`）:
標準ファイルの存在・必須節、CLAUDE.md からの参照、台帳の必須項目、24区 id、状態語彙、`verified` 行の根拠、secret らしき文字列、リンク形式。
※ `npm test` 本体へは未組み込み（個別実行）。
