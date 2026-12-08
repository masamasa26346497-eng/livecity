# 既存 Live City 本体との合流計画(Issue #75 第6段階)

基点: 共通基盤 `314917d`(claude/issue-75-20261208-1027)。本体 HTML・既存ブランチ・PR #76 は**変更しない**。実GPU・正式24区実証・実CDNは**未検証**。
方針: 過去に変換・実機表示済みの24区を作り直さない。描画エンジン(`mission37g-osaka-24ward-mvp.html`)・補完ロジック(PR #66 `public/supplement-layer/`)は再実装せず、共通 manifest は**既存成果物を読んで hash 化するだけ**。

## 0. 根拠 ref(`git ls-remote` / `git fetch` で実在確認、2026-12-08)
| 対象 | ref | HEAD | 確認事項 |
|---|---|---|---|
| PR #74(本体 24区 viewer) | `claude/issue-73-20261125-1414` | `1a535a6`(2026-12-03) | `public/mission37g-osaka-24ward-mvp.html`(4748行)、45D–45Z/116 ツール、`MAP24_PROGRESS.md`。**共通基盤の基点 `314917d` はこの子孫**(74 の 25 コミット先) |
| PR #68 | `claude/issue-67-20261114-1354` | `869b3d0` | PR74 の祖先(`merge-base = 869b3d0`)。第6/7段階(Mission213/218F の LOD/click E2E ゲート) |
| PR #66(欠損建物補完) | `claude/issue-65-20261114-0017` | `f65039e`(2026-12-07) | **別系統**(`merge-base 03d10ab`、47 コミット先)。本体 HTML を持たない。補完 41 ファイル(`public/supplement-layer/` 等) |
| PR #24 | `claude/issue-23-20261007-1424` | `2f68db6`(2026-11-12) | `merge-base 26c8dcd`。基点に無い 5 コミット = Mission154/155/158/159/160(監査・読み取り専用)。**変換・描画コードではない** |
| PR #76 | `claude/issue-75-20261206-0239` | `041dab2` | 古いまま。push 制約は回避しない(§6) |
| Mission213 QA | `ci/mission213-qa-once` | `5ec1e2f` | private 24区 click/size QA |
| Mission45/79/81 | 本体 repo 内 `MISSION45*_README.md`、`tools/mission45*`、`data/reports/mission80-ward2025` | — | 45D=24区変換、45E=配信、45G=LOD0、45I=道路等レイヤー |

**「現 checkout に無い = 未取得」とは断定しない。** 前段階(WARD24.md)の「17区は未取得」は *repo 内に成果物が無い* という意味で、**PC 上の生成済み成果物の有無とは別**。repo 内の文書は、24区の変換が PC で行われたことを繰り返し記録している:
- `MISSION68_README.md`: `Expect: 24/24 wards, sourceBuildings == convertedBuildings (574,213), 0 failures`
- `MISSION70_CLOUD_DELIVERY_DESIGN.md`: 「PC側: Mission45E `-Plan` で kind=real, 24/24区, 574,213棟 = 変換574,213棟。クラウドには実データなし」
- `MISSION40B_LEGACY_REUSE_REPORT.md`: 「24 区ぶんの実体が過去に生成された証拠は repo 内に無い。…存在するなら**オーナーのローカル PC のみ**」
- 既知パス: `%LOCALAPPDATA%\LiveCity-3DTiles-Out-24`(45D 出力)、`LiveCity-MapLayers-Out-24`(45I)、`LiveCity-3DTiles-LOD0-24`(45G)(`MISSION45D/45G/45I/68_README.md`)。

→ **この CI 環境からは PC 上のファイルに到達できない**(GitHub Actions runner。アクセス不可を確認、artifact は未提供)。件数・所在・版は、下記の読み取り専用ツールを PC で実行して確定する。

### 574,213 と 574,112 の違い(文書の記述から区別。推測はしない)
| 値 | 出所 | 意味 |
|---|---|---|
| 584,490 | `MAP24_PROGRESS.md`(classification audit) | PLATEAU LOD1 の raw 建物数 |
| **574,213 / 1,097 tile** | `public/map-data/osaka-city/buildings/manifest.json` の記録値(`MISSION37G/37H/45A/68`)、`data/reports/mission107/public-2024-render-qa.json: sourceBuildingsTotal` | 旧 root manifest(区分類前のタイル)。**Mission45E の変換検証の期待値**(sourceBuildings==convertedBuildings) |
| **574,112 / 1,096 tile** | `data/reports/building-ward-classification.json`、`MAP24_PROGRESS.md`、`.github/workflows/mission36k-building-source.yml: buildingCount !== 574112` | N03 区ポリゴン点内判定後の分類値(24区 dataset)。raw 584,490 = 574,112 + 未分類 10,378 |
| 差 101 棟 / 1 tile | — | **repo 内文書に理由の明記なし**。PC 実数(`inventory-local.mjs` の `wards[].tiles.buildings` 合計)と区別件数で原因区を特定する |

## 1. 本体の契約(`mission37g-osaka-24ward-mvp.html` を読み取りで確認。行番号は PR74 HEAD)
| 契約 | 内容 |
|---|---|
| 区グループ選択 | `?wardgroups=1`(`WG_ON`)、`mission219b-ward-groups.js`(`LC219B`)。起動時は詳細3D 0区、グループ選択時に所属区だけ遅延ロード。`wgSelect`/`wgClear`(`++bldgGen`)。TSLOT: `fromUrl` 同時 2、粗 LOD は最大 8 区・詳細 2 区(1599行付近) |
| 配信 index | `GET ext-3dtiles/index.json`(localhost+`?ext45=1` のみ): `{schema:'livecity.mission45e.preview/1', kind:'local-only', verified, lod0Wards[], layersWards[{ward}], wards[{ward,wardCode,buildings}]}` |
| 区ごとの建物 | `ext-3dtiles/<ward>/tileset.json`、`source.json`、`build-report.json`、`tiles/*.glb`、`ids/*`、`attrs/*`、`lod/*`(1203–1220, 1803–1886行) |
| 道路・河川・公園・鉄道・名称 | `ext-3dtiles/<ward>/layers/{roads,waterways,parks,railways,labels,layers-report}.json`(`WARD_VEC_FILES` 1252行、45I、`LC45I.plan` で常駐最大4区)。`layersWards` に無い区は問い合わせない |
| 遠景 LOD0 | `ext-3dtiles/_lod0/<code>/tileset.json`(45G、`lod0Wards`) |
| 座標 | `PROJ={clat:34.604208, clon:135.525020, mpd:111320}`、`znorth-neg-v1`。**変更禁止**(全成果物共通原点) |
| LOD6/7段階 | 第6段階=区グループ高速化(222A/224A/228A/233A: 取得ゲート・先読み・並行上限)、第7段階=24区55地点QA(`docs/mission215/QA_MATRIX.md`, `docs/mission217/QA_24WARDS.md`)。共通基盤はこの挙動を**変えず**、配信元だけを差し替え可能にする |
| 建物クリック/写真 | `LEFT_CLICK` ハンドラ(4177行)→ `scene.pick`→ `bldg_<uuid>`→ パネル・写真(37F/36l)。canonicalId は不変 |
| 補完建物 | PR #66: `?supplement=1` で `supplement-cesium-adapter.js` を動的 import。`layer:'supplement'` + `key`(既存 `bldg_*` と衝突しない)。接続案は #66 の `docs/supplement/proposed-integration/PR74-connection-patch.md`(挿入3箇所: viewer 直後、クリック内、`wgSelect/wgClear` の `++bldgGen` 直後) |

## 2. アダプタ設計と最小実装(`tools/shared-city/ext45-adapter.mjs`)
- `adaptExt45Ward({ward, tilesDir, layersDir?, lod0Dir?})`: 既存 45E/45I/37C 成果物 → 共通 ward manifest。`tileset`/`meta(source,build-report)`/`layer`/`lod0` を hash 化(`r2-layout.ALLOW_KINDS` に**この4 kind を明示追加**。他 kind は従来どおり遮断)。
- **`aliases`**: 本体の論理パス(`ext-3dtiles/<ward>/tiles/t_-4_-2.glb` 等)→ asset id。`tileset.json` 内の相対 URI は書き換えない=**GLB/ids のバイトは不変**、解決だけを alias で行う(`resolveAlias` は `..` `\` NUL を拒否、未登録は null)。
- `ext45IndexFrom`: 本体が読む `index.json` 互換を共通 manifest から再構成。`verified` は**常に false**(24/24 証明は 45D proof の責務で、共通版は主張しない)。
- `alignmentGate`(**建物と道路の位置ずれ再発防止ゲート**。判定のみで座標は変換しない): ①レイヤーの `coordinateConvention`==`znorth-neg-v1` ②座標が局所mとして妥当(|v|≤200km、NaN 無し) ③全レイヤーの頂点の 80% 以上が建物 bbox(+500m)内 ④道路 bbox が建物 bbox の 90% 以上を覆う。北=+z 反転・lon/lat 混入・800m 原点ずれ・別規約はテストで fail を確認。レイヤー未供給の区は `pass:null`(**未検証**であり合格ではない)。
- 補完(#66)は**再実装しない**。共通 manifest の `viewerContract.supplement` に「別レイヤー、bldg_ID 不変」と記録するのみ。

### dry-run(住吉+西、実データ、`results/integration/adapter-dryrun.json`)
| 区 | 建物 | asset | alias | stage→verify | alignmentGate | 公開ゲート |
|---|---|---|---|---|---|---|
| 住吉(37B+37C) | 10,546 | 38 | 38 | 38/38 一致 | **pass**(roads coverage 1.0、全層 insideFrac 1.0) | blocked(localOnly) |
| 西(37H sample, layers 無し) | 3,893 | 56 | 56 | 56/56 一致 | **null=未検証**(道路無し) | blocked |
住吉の 38 = 前段階 pilot の 36(+overview 1 は pilot 側)から overview を除き、`tileset.json` と `build-report.json` を加えたもの。区間 canonicalId 衝突 0・bbox 重複 0・格子ずれ 0(ward24 回帰を維持)。

## 3. PC 上の既存成果物の棚卸し(読み取り専用。移動・アップロード・再生成なし)
```powershell
# リポジトリ直下で。既定は %LOCALAPPDATA% の既知3フォルダ。書込みは --json の出力のみ。GLB の中身は読まない(stat のみ)
node tools\shared-city\inventory-local.mjs --json "$env:TEMP\livecity-inventory.json"
# 別の場所にある場合のみ指定
node tools\shared-city\inventory-local.mjs --tiles-root "<3DTiles-Out-24>" --layers-root "<MapLayers-Out-24>" --lod0-root "<LOD0-24>" --json "$env:TEMP\livecity-inventory.json"
```
出力は `<TILES_ROOT>/…` 形式のラベルと件数のみ(絶対パス・ユーザー名・ホスト名なし、`readOnly:true`、`noNetwork:true`)。`totals.buildingsInTilesets` を 574,213 / 574,112 と比較した差、`gaps[]`(不足)を返す。**貼付してよいのは JSON の `totals`/`comparison`/`gaps` と区別件数のみ**(秘密情報は含まない設計だが、貼付前に目視を推奨)。

## 4. 合流計画(本体 ref 固定: PR74 HEAD `1a535a6`、共通基盤 `314917d`)
**位置関係**: `1a535a6`(PR74) → … → `314917d`(共通基盤)。基点は既に本体 HTML・45E〜45I ツールを含むので、**本体との合流のためのマージは不要**。必要なのは (a) PR #66 補完の取り込み、(b) 本体 HTML への切替フラグの接続。
| 順 | 作業 | 依存 | 競合評価(実測) | rollback |
|---|---|---|---|---|
| 1 | PR #66(`f65039e`)の補完 41 ファイルを追加(新規パスのみ) | — | 基点との**パス重複 0**。scratch worktree で 基点+補完41ファイルを合成し、補完テスト 59/59 pass・共通基盤 50/50 pass(2026-12-08) | ファイル削除のみ |
| 2 | `PR74-connection-patch.md` の3挿入を本体 HTML に適用(**今回未実施**。別承認) | 1 | `?supplement=1` 既定 OFF。`html-regression.test.js` を必ず実行(今回の checkout では skip=未検証) | パッチ revert |
| 3 | 共通版配信への切替フラグ `?shared=1`(既定 OFF、localhost 限定): `ext-3dtiles/…` の fetch を manifest alias 経由に差し替える薄い層 | 本アダプタ、ローカル serve | 既存 `?ext45=1` 経路は不変。URL を hash URL に置換するだけ | フラグ除去 |
| 4 | PC で `inventory-local` → 24区の `adaptExt45Ward` → `r2-layout plan`(dry-run) | PC 成果物 | — | — |
| 5 | 実GPU計測(`WINDOWS_GPU.md`)→ 住吉合格判定 | 1–3 | — | — |
| 6 | R2/CDN 設計承認(別承認)→ 24区(別 Issue) | 4,5 | — | — |
- テスト順: (1) `node --test tests/shared-city-foundation.test.cjs tests/shared-city-ext45-adapter.test.cjs`、(2) 補完テスト6本、(3) `node --test tests/html-regression.test.js`(本体 HTML が標準パスにあるときのみ実行される)、(4) 全体 `npm test`(既知 104 fail の失敗 ID 差分を比較)、(5) `mission213-qa` の click/size QA。
- **PR #76 の HEAD(`041dab2`)が古いままの問題**: 権限制約により、このジョブからは PR #76 のブランチへ push できない(回避しない)。権限のある側の正規手順の案: (A) 最新ブランチ `claude/issue-75-20261208-1136`(基点 `314917d` の子孫)に対し、base を PR #74 ブランチにした **新しい stacked Draft PR** を作る(main 向けにしない)。(B) 権限者が `git push origin <最新SHA>:claude/issue-75-20261206-0239`(fast-forward、force 不要)。いずれも main マージは含まない。

## 5. 未検証・限界
- PC 上の `LiveCity-3DTiles-Out-24` 等には**到達できず**、24区の件数・版・LOD・形式は PC で `inventory-local` を実行するまで**未確認**(この CI で「無い」とは言えない)。
- 住吉以外の道路位置ずれゲートは**未実測**(西は道路レイヤー無し)。
- 本体 HTML への接続(§4 の 2・3)は未実装。補完の実機表示・速度は未検証。
- 実GPU・正式24区実証・実CDN は未検証。
