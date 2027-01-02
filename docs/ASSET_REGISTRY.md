# ASSET_REGISTRY — 資産台帳

> secret の値・トークンは記載禁止（secret **名**のみ可）。再取得・再生成の前に必ずここで既存資産を確認する。

## 1. 外部資産（private data repo）

| 項目 | 値 | 根拠 |
|---|---|---|
| asset repo | `masamasa26346497-eng/livecity-3d-data`（private） | `.github/workflows/mission129-fetch-21.yml` の `DATA_REPO` |
| release tag | `plateau2025-converted` | 同 `TAG` |
| 読み取り用 secret 名 | `LIVECITY_3D_DATA_READ_TOKEN`（値は記載しない） | 同 workflow |
| manifest | 個別の場所は unknown（release 内 asset か要確認） | — |
| data 年度 | PLATEAU 2025 系（tag 名より）。詳細は unknown | tag 名 |
| 統合24区サイズ | 942.2MiB / missingContent=0 | Actions run 43425976639（Issue #64） |
| 権利状態 | unknown（PLATEAU 等の利用条件の確認はオーナー事前承認事項） | — |

## 2. 対象24区（`config/wards/registry.json` が唯一のソース）

kita, miyakojima, fukushima, konohana, chuo, nishi, minato, taisho, tennoji, naniwa, nishiyodogawa, yodogawa, higashiyodogawa, higashinari, ikuno, asahi, joto, tsurumi, abeno, suminoe, sumiyoshi, higashisumiyoshi, hirano, nishinari

| 区 | id | 備考 |
|---|---|---|
| 24区 | 上記24 id | `config/areas/osaka-city.json`（24区エリア）。`osaka-sumiyoshi.json` は住吉区系3区の旧エリアで、24区版で置き換えない |

台帳の24区列挙は `config/wards/registry.json` と一致しなければならない（`tools/validate/handoff-docs.js` が検査）。

## 3. リポジトリ内の主要資産の所在

| 資産 | 場所 | 状態 |
|---|---|---|
| Live City 本体HTML | `public/osaka_3d_buildings.html`（production）、`public/osaka_3d_buildings.ward-ux-v1.html`（dev UI） | 実在を確認 |
| 配信データ | `public/map-data/` | 実在を確認（中身の網羅性は unknown） |
| 施設データ | 40,585 records / 24 ward shards | `MISSION36K_IMPLEMENTATION_STATUS.md` |
| 境界（N03） | `data/processed/osaka-city/boundaries/administrative-boundaries.json` | `config/areas/osaka-city.json` statusNote |
| 経緯ログ | `MAP24_PROGRESS.md`, `MISSION*_REPORT.md` | 実在 |
| 取得 workflow | `.github/workflows/mission129-fetch-21.yml` ほか | 実在（読み取り専用・アップロードなし） |

## 4. ソースの根拠・ライセンス（`config/areas/osaka-city.json`）

- N03: 国土数値情報の利用約款（出典明記）
- OSM: ODbL 1.0
- e-Stat: 政府標準利用規約2.0
- PLATEAU: 利用条件は unknown（要確認）

## 5. 再利用ルール

- 取得済みの24区データがある場合は再取得しない。まず上記 release を確認する。
- 24区版を2区スタンドアロンに置き換えない。
- 台帳の更新は追記。過去の記述は消さず、変更時は証拠リンクを付ける。

## 6. Site/Library 基準資産・既存CI資産の台帳（OKO-GIS-001）

> 実データ・原本は Git に置かない。ここには所在・版・ハッシュ・検査結果・公開可否・採用区分のみ。
> 不明な欄は `unknown` と書く（埋めない・推測しない）。再取得/再生成の理由は「再取得理由」欄に必ず記録する。
> 採用区分: `adopted`（正式採用） / `not-adopted`（未採用・昇格禁止） / `unknown`。
> 検査結果は **ChatGPT側現物確認**（所有者側がSite/Libraryから回収し検査。2027-01-02）と **Claude CI側**（実データ描画・位置・性能・権利）を区別して書く。後者は現状すべて未実施。

| 資産 | 所在 | 版 | SHA-256 | 検査結果 | 公開可否 | 採用区分 | 再取得理由 |
|---|---|---|---|---|---|---|---|
| 既存軽量BIN（615,231棟） | 既存ChatGPT Site `Live City｜大阪市24区 3Dマップ` 保存版v4 の source（source SHA `c37053548833b73314ac9c878ef609227770f8c2`）内 `dist/osaka24.bin`。Git管理外（`public/osaka24.bin` は配置先のみ） | O24B v1、座標 `znorth-neg-v1`（原点 lat34.604208 lon135.52502 mpd111320）。7,389,159 bytes、24区、285タイル、synthetic=false。PLATEAU2025大阪市建築物加工の回転矩形近似（公式詳細3Dではない） | `0c7c8b54750c43925846c3b74d647915367ecfde20a0eee7a85bb7bed54a513d` | ChatGPT側現物確認済（2027-01-02、既存Site sourceから回収、ヘッダ/件数/容量/SHA検査）。**Claude CI側: 実データ描画・位置/性能・権利確認は未実施** | 新規公開不可（既存配信のアクセス権は維持。許諾審査は別途） | unknown（遠景用の既存資産。正式採用の判定は24区実機検収後） | 再生成禁止（回収済み） |
| 未採用補完候補（16,073件） | Library `/LiveCity/Osaka24-Candidates.json`。Git/Artifact/Preview/外部送信不可 | schema `livecity-supplement-export-v1`、14,332,214 bytes、4,323タイル、screened=true、license=unknown | `233b1faee9326d986c6446b3c411d564c2d392a791b1d431f38385cb6d13a8b7` | ChatGPT側現物確認済（2027-01-02、Libraryから回収。JSON解析・件数/ID重複0・タイル件数一致・manifest verify.ok=true）。非公開端末内検収のみ。**Claude CI側: 未実施**。18,127 は先行候補集計であり本資産とは別 | 不可（publishable=false、許諾未確認） | not-adopted（正式採用0） | 再生成禁止（回収済み）。昇格しない |
| 公式3D Tiles / LOD2（24区統合 942.2MiB） | 所在候補: private repo `masamasa26346497-eng/livecity-3d-data` tag `plateau2025-converted`（§1）。**実体は未確認**（新規取得/再生成しない） | plateau2025 系 | unknown | missingContent=0（run 43425976639、Issue #64 由来。今回未再確認） | unknown | unknown | — |
| 座標原点正本 | `data/buildings/coordinate-origin-status.md`、原点 34.604208 / 135.52502 / 111320、規約 `znorth-neg-v1` | — | — | `docs/mission245/INTEGRATION.md` の照合仕様 | 公開可（リポジトリ内） | adopted | — |
| 遠景BIN生成ツール | `tools/shared-city/osaka24-fast-pack.mjs`、接続CLI `osaka24-connect.mjs` | Mission245/246 | — | 合成E2Eのみ | 公開可（コードのみ） | adopted | — |
| 既存CI資産（QA workflow 群） | `.github/workflows/`（mission*.yml）。QA修正は `mission152-lod2-parallel` cbd5353 / cf66614（HANDOFF §1b） | — | — | 修正後の実ブラウザ run は未確認 | — | unknown | — |

### 6.1 未解決リスク（完了扱いにしない）
- **Mission248（PR74 `0b40bb7`）**: コード修正済みだが、既定で遠景の一括抑止をやめたため**二重描画リスクが残る**。ID/coverage 単位の置換は**未実装**。区単位抑止は opt-in（`o24hide=ward`）。状態: implemented_unverified。
- 実データ描画・位置精度・fps・権利確認（Claude CI側）: すべて未実施。

### 6.1b 追記 2027-01-02（OKO-GIS-001 v1.1）
- 既存軽量BINの実配信版: Site v6 source `96666657b80cb0f01fb3065de2e674e11ad70dd3`（旧 v4 source SHA は上表のまま保存。v4/v5/v6 は保存し**再生成禁止**）。配信 BIN SHA-256 は上表と同一 `0c7c8b54750c43925846c3b74d647915367ecfde20a0eee7a85bb7bed54a513d`。
- 確認主体: PR74 Mission252-254 のブラウザ自動取得（報告元 https://github.com/masamasa26346497-eng/livecity/pull/74#issuecomment-8302557723 ）。615,231 / 285 / 24 / 北 19,602 / 中央 18,655 で構造合格。実描画/FPS は blocked（WebGL/WebGL2=false）、詳細3D・補完は未検証。Claude CI側は未再検証。
- 検収 report の必須項目・ゲートは `docs/standards/OKO-GIS-001.md` §7。実装は PR74 Mission255 担当（本 PR は重複実装しない）。

### 6.2 台帳の更新方法
1. 更新前に §6 の該当行を読み、再取得/再生成が本当に必要か確認する（必要なら「再取得理由」に日付・理由を追記）。
2. 資産を回収・検査したら、所在・版・SHA-256・検査結果を**その行に追記**する。過去の値は消さず、変更時は日付と証拠（run/commit/報告元）を添える。
3. 確認主体（ChatGPT側現物確認 / Claude CI側 / 所有者報告）を必ず書き分ける。未検査は `unknown` または「未実施」と書く。
4. 公開可否は許諾が確認できるまで「不可」または `unknown`。`adopted` は明示の検査合格と実機検収後のみ。
5. 実データ・Secrets の値は記載しない。変更後は `npm run docs:validate-handoff` と `node --test tests/handoff-docs.test.js` を実行する。
