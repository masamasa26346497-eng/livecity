# 住吉 12 候補の権利・高さ根拠レビュー（run #5 基準）

調査日 2026-12-06。形状・生データは含まない。**法的助言ではなく、一次資料の記載の転記と未確認点の整理。**

## 実測値の出所
run https://github.com/masamasa26346497-eng/livecity/actions/runs/47636244971 の summary.json（ログ）より。
- Overture release: `2026-11-18.0`（`--candidates-source-version` で記録。CLI の `--release` 検証通過。公式 release 一覧での実在照合は未確認）
- 候補 12 件 = `bySourceDataset`: OpenStreetMap 1 / Zenodo `doi:10.5281/zenodo.8174931` 9 / Microsoft ML Buildings 2
- 高さ: measured 0 / estimated 0 / unverified 0 / **unknown 12**。surveyDate unknown 12。
- 状態: 12 件すべて `candidate-hold-license`、`publishable:false`、`attribution:null`。

## 出典別ライセンス（一次資料: https://docs.overturemaps.org/attribution/ 、2026-12-06 取得）
| 元データセット | 件数 | ライセンス | 記載の帰属文 |
|---|---|---|---|
| Zenodo (Qian Shi et al.) | 9 | CC BY 4.0 | Qian Shi, et al., Zenodo, 22 July 2023, doi:10.5281/zenodo.8174931 |
| Microsoft Global ML Building Footprints | 2 | ODbL | "Licensed by Microsoft under the Open Database License." |
| OpenStreetMap | 1 | ODbL | "© OpenStreetMap contributors. Available under the Open Database License." |
- 同ページは Buildings テーマ全体を ODbL と記載。Overture 自体の帰属例: "© OpenStreetMap contributors, Overture Maps Foundation" / "Overture Maps Foundation, overturemaps.org"（アクセス日付き）。
- 上記はページの表記であり、各源泉の原ライセンス文は未確認。

## 判断材料
- **帰属表記**: 3 源泉分の文言は一次資料で確認できた。実際の表示位置・形式は未実装（manifest の `attribution` は null のまま）。
- **ODbL**: share-alike（派生データベース公開時の同条件提供）の適用範囲は、同ページに記載なし。ODbL 本文（https://opendatacommons.org/licenses/odbl/）での判断が必要で、**未確認**。Live City の配信物が「派生データベース」か「Produced Work」かは未判断。
- 12 件のうち CC BY 4.0 は 9 件（帰属のみで足りる見込み）、ODbL 系は 3 件（OSM 1 + Microsoft 2）。ただし Overture 全体が ODbL 表記のため、混在配信時の扱いは未確認。
- 候補ごとの `sources[]`（dataset/property/update_time）は取得 GeoJSON に含まれるはずだが、ログには件数集計のみで、**候補別の update_time は未確認**（surveyDate unknown と整合）。

## 高さ
- Overture schema (https://docs.overturemaps.org/schema/reference/buildings/building/): `height` は「最低点から最高点までの m」、`num_floors` は地上階数。**導出方法・精度の記載なし**。
- 12 件は height/num_floors の根拠が未確認（unknown）。高さの推測・既定値での実測扱いは行わない。表示するなら `unknown` 明示の仮高さのみ。

## 件数サマリ
| 項目 | 確認済 | 未確認 |
|---|---|---|
| 源泉ライセンス種別 | 12/12（3 源泉） | 原ライセンス文の直接確認 |
| 帰属文言（一次資料上） | 12/12 | 表示実装、OSM/Microsoft 原文との一致 |
| ODbL share-alike の適用 | 0 | 12/12（3 件は ODbL 直接、9 件は Overture ODbL 全体表記の影響） |
| 高さ根拠 | 0 | 12/12 |
| 調査日（update_time） | 0 | 12/12 |
| release 実在照合 | 0 | 1（`2026-11-18.0`） |

## 結論
12 件は**現時点で採用不可（保留継続）**。`licenseVerified` は true にしない。
採用に必要な次の 1 手: owner（または権利判断者）による ODbL 適用範囲の判断と、帰属文の確定。その後 `--license-verified true --attribution "<確定文>"` で再実行。高さは unknown のまま。
