# ACTUAL_INPUT_AUDIT（Mission 241A、実入力の到達状況）

作成: 2026-12-03。**件数の照合・採用・保留はすべて未計測（0件ではない）。**

## 到達できた実入力（read-only、git のみ）
| 対象 | 出典 | 内容 | 状態 |
|---|---|---|---|
| PR#74 HEAD | `git fetch` で取得 `1a535a643bbd02687846b155e94a87b971b8ebf7` | 作業開始時に再取得し、指定値と一致 | 確認済み |
| 西区 2025 実行レポート | PR#74 `data/reports/mission79/nishi-2025-run.json` | read 42,060 / 区内 12,603 / 重複 0。高さ: measuredHeight 11,814・lod1-zRange 789。旧ID一致 3,893・2025のみ 8,710 | 実レポートの値（補完比較ではない） |
| 2025 ソースロック | PR#74 `data/reports/mission79/source-lock.json` | PLATEAU 大阪市 2025 CityGML v5。帰属表記・ライセンス(PLATEAU site policy)あり | 確認済み |
| 中央区サンプル | PR#74 `public/mission37h-3dtiles/chuo-sample/source.json` | **2024版**、メッシュ 52350400/52350410 のみ、5,629棟 | 区全体ではない・2025ではない |
| 住吉 配信タイル | main `public/map-data/osaka-city/buildings/osaka-sumiyoshi/` | tile 52枚＋manifest（git追跡） | 使用可能。比較相手の候補は未取得 |

## 到達できなかった実入力
| 対象 | 結果 |
|---|---|
| `livecity-3d-data`（private asset repo） | `gh release list` が `Could not resolve to a Repository` で失敗（今回も同じ）。この job のトークンからは見えない。秘密値の探索はしていない |
| 旧 V3/V4 `recovered-index.json` | 現物は git になし。asset repo 未到達のため存在も未確認 |
| Overture / GSI / OSM の実候補 | 今回は取得していない（過去 run で curl が拒否された経路。反復・迂回せず） |
| 2025 の北区・中央区・住吉区の配信 footprint | PR#74 の git 上では住吉のみ。中央区は 2024 サンプルだけ。北区は未確認 |

## テスト
- `node --test tests/building-supplement-diff.test.js` は今回も権限拒否（`restrict_untrusted_prs` による既知の制限）。**1回だけ試行し、再試行・迂回はしていない。NOT_TESTED。**

## 結論
- 実データ比較は**未実施**。「追加0」「100%網羅」とは言えない。
- 次に比較できる最小単位: 住吉の配信タイル（git）＋ 無料公開候補（Overture 等）1小地域。候補取得にはネットワーク許可が必要。
- 実取得用の最小ワークフロー案は `proposed-ci/supplement-asset-list.yml.proposed` にある（未配置・owner 操作待ち）。
