# BUILDING_COMPLETION_ROADMAP（欠損建物補完の工程と区分）

作成: 2026-12-03。統合先は PR#74（HEAD `1a535a6`）。PR#68/#61 は旧系。本 PR は #74 に書込まない。

## 欠損の定義（A〜E）
**LOD1↔LOD2 重複排除による差（615,234 − 604,542 = 10,692）は欠損ではない。補完しない。**

| 区分 | 意味 | 判定に必要な入力 | 補完対象 |
|---|---|---|---|
| A 変換漏れ | 元 GML に存在するが変換後に無い | 元 GML の gml:id 一覧 ↔ canonical | 対象（既存 ID で復元。新規 ID は作らない） |
| B 表示・配信漏れ | canonical にあるが配信タイル/表示で落ちる | canonical ↔ 配信 tile ↔ viewer | 補完ではなく配信側の修正 |
| C 公式未収録 | PLATEAU 2025 が建物を収録していない | 外部候補（Overture/GSI 等） | 対象（本 PR の厳密 diff、既定 OFF） |
| D 時間差 | 新築等で 2025 以降 | 候補の取得時点 | 対象（保留から開始） |
| E 未判定 | 入力不足 | — | 対象外。`unknown` |

関係: 元 GML ユニーク gml:id → 変換 ID（`gml:id verbatim`、mission79 の idPolicy）→ 配信 ID → カメラ表示。西区実レポートでは区外・重複の内訳が `counts` に記録されている。他区は未計測。

## 工程
1. 住吉・中央・北の小規模実証（入力待ち: 配信 footprint＋候補）
2. 全区の重複監査（PR#74 の source.json/manifest を区ごとに読む。取得不能区は unknown）
3. 区分割の段階接続・公開判定（ライセンス確認が前提）
4. 地図全体の検査

## 既存部品（作り直さない）
`tools/lib/building-supplement-diff.js`（厳密 diff）、`tools/lib/supplement-pipeline.js`、`tools/supplement/build-supplement-layer.js`、`public/supplement-layer/*`（既定 OFF・遅延・abort）。旧 V2/V3/V4 は candidate 生成の参考のみで、採用集合の再公開や 60m 頭打ち・階数換算高さの実測扱いは持ち込まない。

## 接続（PR#74 向け）の未解決項目
- PR#74 の 6地域グループ/LOD ロード方式への接続コードは今回は書いていない（実コードの精読が未了。PR#74 の viewer は `public/mission37g-osaka-24ward-mvp.html` 系で Cesium）。
- 未検証: height/extrudedHeight の上下、穴処理、ID ピック、LOD2 優先、底面標高。テスト未実行のため合否不明。
- `allowUnpublishable` は URL から指定不可のまま維持。

## ブロッカー（承認が必要なもの）
1. テスト実行: owner が登録済み `supplement-offline-test.yml` の `node --test` 対象を 4 ファイルに更新して dispatch（案: `proposed-ci/supplement-offline-test.yml.proposed`）。
2. asset repo 読取: `proposed-ci/supplement-asset-list.yml.proposed` の owner 配置・実行 1 回。
3. Overture 等の取得: 外向きネットワーク許可と、ODbL 等の利用条件確認。未整理のデータは公開 Git/Preview に入れない。

## 次の一手
owner が上記 1 と 2 を実行 → 結果を受けて住吉で配信タイルと候補を照合し、件数（既存一致/追加候補/保留/重複）を `ACTUAL_INPUT_AUDIT.md` に実測値として追記する。
