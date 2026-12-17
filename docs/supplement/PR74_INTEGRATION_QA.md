# PR#74 統合 QA（Mission 241B）

## 確認したソースと形状（read-only `git fetch` / `git show`）
- PR#74 HEAD: `1a535a643bbd02687846b155e94a87b971b8ebf7`。`public/mission37g-osaka-24ward-mvp.html`（4748 行, Cesium 1.121.1）。
- 投影: 498-502 行 `PROJ`/`toLon`/`toLat`/`toCart`。`public/supplement-layer/projection.js` と同一定数・式。
- 接続点: viewer(540)、クリック(4177)、`wgSelect`(4379)/`wgClear`(4414)。詳細は `proposed-integration/PR74-connection-patch.md`。
- PR#74 の `source.json`（例: 中央区サンプル）は `ward/wardCode/sourceMeshes/counts` のみで **形状を持たない**。3D Tiles も `tile_{tx}_{tz}.json` ではない。→ 既存 `supplement-pipeline` の入力としては**直接互換ではない**。
- `tools/cloud/build-cloud-preview.mjs`、`tools/mission79-run.mjs` のタイル形式の精読は**未実施**（今回は viewer と source.json のみ）。

## 今回の実装（PR#66 のみ）
| ファイル | 変更 |
|---|---|
| `public/supplement-layer/supplement-cesium-adapter.js` | 注視点(`viewFocus`)で範囲決定、`onGroupChange`、`describe`、パート単位の一意 ID、高さの上下の根拠コメント |
| `public/supplement-layer/supplement-layer.js` | `clear()`（ready のまま全破棄・abort） |
| `tools/lib/plateau2025-source-adapter.js` | source.json + footprint GeoJSON(WGS84, gml:id付き) → world 座標。形状無し/件数不一致/重複/不正は fail closed。`toExistingInput` |
| `tests/supplement-cesium-adapter.test.js` | ID 一意性、注視点/退避、グループ切替破棄の追加（MultiPolygon 同一 id の旧アサーションを更新） |
| `tests/plateau2025-source-adapter.test.js` | 新規（合成 fixture） |
| `docs/supplement/proposed-integration/PR74-connection-patch.md` | 新規（PR#74 用の挿入位置とコード、未適用） |
| `docs/supplement/proposed-ci/supplement-offline-test.yml.proposed` | `node --test` に新テスト追加 |

## Cesium 高さの確認
`PolygonGeometry` の `height`=底面、`extrudedHeight`=上面。値の大小が逆でも内部で min/max に入れ替わる（Cesium 実装の認識。実機では未確認）。よって既存の `height:z0, extrudedHeight:z0+h` は上下とも正しいと判断し、変更はコメントのみ。基準は楕円体 0m（PR#74 の `toCart(..,0)` と同じ）。PR#74 建物の実底面標高との一致は**未確認**。

## テスト
- 状態: **NOT_TESTED**。このジョブでは `node --test` を試していない（前回までの `restrict_untrusted_prs` による拒否が続いている前提。同一コマンドの反復を避けた）。追加アサーションは手計算で、失敗し得る。
- 今回、シェル経由のファイル書込（`python3`、heredoc）も拒否されたため Edit/Write で編集した。

## 実データ（unknown、0 ではない）
| 項目 | 状態 |
|---|---|
| 旧 V3/V4 `recovered-index.json` | 未取得・存在未確認 |
| `livecity-3d-data`（private） | この job から未到達（前回 `gh release list` 失敗）。再試行していない |
| 2025 footprint GeoJSON | 未取得。adapter の入力として必須 |
| Overture/GSI/OSM | 未取得（ネットワーク制限、ODbL/GSI 利用条件も未整理）。公開 Git/Preview には置かない |
| 照合数 / 新規候補 / 保留 / 重複 | **未計測** |
| プレビューの建物 | 実建物なし。`integration-preview.html` は manifest 不在で error 表示のみ。fixture は実在建物として配信しない |

## 次に owner 側で必要な 1 操作
登録済み `supplement-offline-test.yml` の `node --test` 行を proposed の 5 ファイル版に差し替え、このブランチの HEAD SHA を指定して `workflow_dispatch`。結果（PASS/FAIL ログ）を共有してもらえれば修正する。

## PR#74 への統合判断の時期
(1) 上記テストが PASS、(2) 実 2025 footprint＋実候補で 1 小地域の差分監査が数値化、(3) 出典の利用条件整理で `publishable:true` にできる、(4) PR#74 実機で底面標高・色・クリック・速度を確認、の全てが揃った後。現時点では判断不可。
