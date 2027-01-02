# OKO-GIS-001 v1.0 — 3D都市GIS 恒久標準（Live City 適用版・要約）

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

## 6. 機械検査（導入済み）
`npm run docs:validate-handoff`（= `node tools/validate/handoff-docs.js`）:
標準ファイルの存在・必須節、CLAUDE.md からの参照、台帳の必須項目、24区 id、状態語彙、`verified` 行の根拠、secret らしき文字列、リンク形式。
※ `npm test` 本体へは未組み込み（個別実行）。
