# HANDOFF — 建物補完班（Issue #65）
- Branch: `claude/issue-65-20261114-0017`（main 1ba0275 基点）。本体HTML/配信設定/workflow は未変更。
- 成果: `tools/lib/building-supplement-diff.js`, `tools/audit/building-supplement-audit.js`, `tests/building-supplement-diff.test.js`, `docs/supplement/BUILDING_SUPPLEMENT_DESIGN.md`

## 第2段階（2026-11-14）
- 実装済み（コード）: 内周/MultiPolygon保持、厳密交差面積（格子近似廃止）、重心包含廃止、閾値近傍・数値曖昧は保留、候補同士重複、height未検証の分離（`estimated:null`）、`num_floors` 入力。
- **未検証: テストは第2段階 job で実行できていない**（`node --test`/`npm test` が権限拒否）。初版の「8テスト pass」は旧ロジックの結果で、現行コードの合否は不明。最初に `node --test tests/building-supplement-diff.test.js` を実行すること。
- 実データ比較: 未実施。住吉は `main` の git 追跡タイル（配信データ）で比較可能。北/中央は private asset repo が必要（設計書 §1b）。
- Overture 件数: 率は 北 35.7% / 中央 28.0%(1705/6081) / 住吉 28.8% に修正。**bbox座標は未記録のため現状再現不可**。
- 未計測: A〜D件数、PLATEAUとの差分、GSI/OSM取得、24区ID対応、権利整理。
- 注意: 実データは出力・コミットしていない。fixtureは実測ではない。他班には干渉していない。

## 第3段階: 旧OSM補完資産（V2/V3/V4）の所在（2026-11-14、コード読取のみ・未実行）
**実行制約:** run 43595159701 では `node --test tests/building-supplement-diff.test.js` が権限拒否（回避せず）。新幾何ロジックは引き続き未検証。既存CI経路は未確認（`.github/workflows` は bot から読取/変更不可と認識。要確認）。

| 項目 | 状態 | 所在 |
|---|---|---|
| 補完コード V2 | 再利用可能（コード） | `tools/build-osm-fallback-v2.js`, `tools/lib/osm-fallback-v2-classify.js`, `tools/lib/osm-building-fallback.js` |
| 補完コード V3 (Mission34C) | 再利用可能（コード） | `tools/build-osm-fallback-v3.js`、入力は `tools/audit/building-coverage-citywide.js` が出す `data/processed/osaka-city/osm-fallback-v3/missing-candidates.json` |
| 補完コード V4 (Mission35D) | 再利用可能（コード）。V3の後継 | `tools/build-final-buildings-v4.js`、入力 `data/processed/osaka-city/missing-recovery-v4/candidates.json`（`tools/audit/citywide-missing-buildings.js`） |
| 生成済み canonical/derived/report | **git に無い（欠落）**。`data/processed/osaka-city/` は boundaries/facilities のみ、`public/map-data/osaka-city/` に `derived-v2-osmv3` / `derived-v4-final` 無し、`data/reports/osm-fallback-v3-build.json` 無し | 過去実行環境（ローカルPC/asset repo）にある可能性。未確認 |
| 取得済みOSM PBF | git に無い | `tools/import/osm-pbf-city.js` で再取得が必要（要ネットワーク） |
| 表示側接続 | **既に本体HTMLにある** | `public/osaka_3d_buildings.html` L14307 `derived-v2-osmv3/recovered-index.json`、L14395 `derived-v4-final/recovered-index.json`、L18298-18307 namespace切替（V2N/V3/V4）。データが無ければ読込失敗＝現行未接続の理由 |
| 過去報告値 | 履歴の手掛かりのみ | MISSION34C_REPORT.md: V3回収 13,829棟（600,764→614,593、60m頭打ち解除31棟）。「V2 NEW 26,652」は本リポで裏付け未確認。現行追加可能数ではない |

### 再利用方針
- 既存の V3/V4 を丸ごと再実装しない。**現行PLATEAU footprint**（住吉は `public/map-data/osaka-city/buildings/osaka-sumiyoshi/` のgit追跡タイル）で再照合する。旧採用セットを無条件追加しない。
- 旧コードの注意点: (1) `MAX_FALLBACK_HEIGHT_M=60` と `building:levels×LEVEL_HEIGHT_M` の換算高さが `actualHeight`/`heightUnknown:false` になる（実測と混同）→ 本PRの `estimated:null`/measured分離に合わせて別フィールド化する。(2) 面積重なり判定（`measureOverlap`/`classifyOverlap`）はグリッド近似ベース → 閾値近傍は本PRの厳密判定へ。(3) `dedupeRecovered` は score 先勝ち（名前>階数>面積）で曖昧重複を落とす→ 本PRの `candidate-duplicate` 保留に寄せる。
- 最小接続案: 候補JSON生成だけ本PRの厳密diffに差し替え、`recoveredFeature`/`derived` ビルドと HTML の `recovered-index.json` 読込（L14307/14395）は既存を使う。HTMLは未変更（道路河川・高速化・クリックの巻き戻し回避）。
- 統合対象ブランチ/SHA: Issue #64 最新履歴は未取得のため**未確定**（PR #61 head `b56e979`、PR #63 head `95057a5` が候補）。

### 未解決
テスト実行、V3/V4生成物の所在確認、住吉でのOSM照合（OSM取得にネットワーク要）、Issue #64の統合SHA確定、独立Draft PRでの接続試作（未着手）。件数: 既存一致/追加候補/保留はすべて **未計測**（0件ではない）。

## 第4段階: 小範囲補完パイプライン・CI/asset提案（run 43723091545）
- **権限拒否の実原因（訂正）**: `restrict_untrusted_prs`（PR作成者が write 未確認 → checkout コードを実行するコマンド拒否）。claude.yml の古さではない。無効化・別トリガー迂回はしていない。今回も `node --test ...` は拒否され **テストは未実行（合否不明）**。
- **完成したコード**: `tools/lib/supplement-pipeline.js`、`tools/supplement/build-supplement-layer.js`（既存タイル dir + 明示候補 → 新規/既存一致/保留 → 独立 manifest/タイル。既存非上書き、欠落/未収録は `no-existing-coverage` 保留、ID重複保留、座標・高さ根拠・既存ID保存、入力欠落は exit 2 の構造化エラー）、`tests/supplement-pipeline.test.js`（合成入力・**未実行**。実データの結果ではない）。
- **提案（未適用）**: `OFFLINE_CI_PROPOSAL.md` + `proposed-ci/supplement-offline-test.yml.proposed`、`ASSET_ACCESS_PROPOSAL.md`、`SUPPLEMENT_LAYER_INTEGRATION_SPEC.md`（合流先 PR #68 / 安定 #61、既定OFF・遅延・別manifest）。HTML・高速化側は未変更。
- **未取得データ**: 旧V3/V4生成物、asset repo、OSM PBF。件数（一致/追加/保留）は **未計測**。住吉の実比較は未実施。
- **必要な最小承認**: (a) owner が提案ymlを配置し SHA 指定で実行、または Bash(node) が許可される信頼状態（write権限者の起動）、(b) 取得ジョブにのみ asset 読取トークン(contents:read)。

## 第5段階: 2546694 レビュー指摘の修正（テスト未実行 / restrict_untrusted_prs により node 実行不可）
- byId 上書き: レコードと元候補を入力位置(`inputIndex`)で結付け。同一ID別形状でも判定した形状が出力される。
- 不正形状: `geometry:null, diagnostic:true` の診断レコードとして hold.json へ。クラッシュしない。
- 既存タイル: 不正fpは `degradedTiles`（件数・id最大20）/`existingStats.invalidFootprints` に記録、そのタイルは covered にせず周辺候補は `no-existing-coverage` で保留。
  manifest/tile 形式は main の住吉配信ファイルの記述で照合（manifest `tiles[{tx,tz,file,count}]`, tile `buildings[{id,fp,h,...}]`）。tile原点規則は実行時に `originMismatch` として全棟計測される（本環境では未計測）。
- 旧V3/V4: `recovered-index.json`（canonicalId/ring/levels/cls/missionId）アダプタ追加。index に元OSM height・heightSource は無く復元不能（levels*3m の推定扱い）。fixture は生成コードのキーを写した合成物。
- publishable: `licenseVerified=true` + license≠unknown + `attribution` 非空のときのみ true（CLI: `--license-verified true --attribution ...`）。
- 未取得: 旧V3/V4生成物・実OSM。実建物追加は未完了。件数は未計測（0件ではない）。
- 次の1操作: owner が `docs/supplement/proposed-ci/supplement-offline-test.yml.proposed` を `.github/workflows/supplement-offline-test.yml` に配置し、修正後SHAを入力して workflow_dispatch。

## 第6段階（独立レイヤー実装・接続案）
- 追加: `public/supplement-layer/supplement-layer.js`, `tests/supplement-layer.test.js`, `docs/supplement/proposed-integration/PR68-connection-snippet.md`（第7段階で削除・Cesium版に置換）、SPEC 追記。
- **テスト: 未実行**（node 実行は restrict_untrusted_prs で拒否される状況が継続。回避せず、この run では再試行もしていない）。CI 提案 workflow は登録済みだが実行履歴 0 件（owner 確認）＝成功扱いしない。合否不明。
- ビューア接続: **未接続**。PR#68 ブランチは本 run で未読。座標/色/高さ単位は接続時に確認（snippet 参照）。
- 実データ: **未取得**。旧 V3/V4 生成物・asset repo（過去 run で解決不可）・OSM は取得していない。この run では外部取得を試みていない（過去に拒否/不可だった経路の反復を避けた）。
- 件数: 照合数/採用数/保留数は **未計測**（0 件ではない）。実建物の追加は未完了。fixture は実在の街の建物として配信していない。
- 次の最小操作: (1) owner が supplement-offline-test workflow を現 HEAD の SHA で workflow_dispatch（`node --test` で supplement-layer / supplement-pipeline / building-supplement-diff を実行）。(2) 実データ取得は別途、読取専用の取得ジョブで（ASSET_ACCESS_PROPOSAL.md）。(3) PR#68 側で snippet を適用し座標一致を確認。

## 第7段階（Cesium アダプタ・隔離統合ページ・取得診断）
- 前提訂正: PR#68 の実ビューアは **Cesium 1.121.1**（Three ではない）。第6段階の THREE 前提 snippet は無効＝削除。前回「PR#68 未読」は fetch 未実施が原因（`git fetch origin claude/issue-67-20261114-1354` と `git show` は拒否されず成功）。PR#68 HEAD は fetch 時点 `efdced09a34cf7edbcac4e9dd78a6b4cca50f900`（並行更新中。書込みなし）。
- 追加（既存 loader は作り直さず buildMesh/group だけ差し替え）:
  - `public/supplement-layer/projection.js`: PR#68 L485-489/L1380 と同一の world(x,z)↔lon/lat。
  - `public/supplement-layer/supplement-cesium-adapter.js`: `createCesiumMeshBuilder`（PolygonHierarchy の穴・MultiPolygon=複数インスタンス・height/extrudedHeight・heightClass 別色）、`createCesiumGroup`（scene.primitives＋requestRender）、`connectSupplement`（既定OFF、moveEnd を 200ms debounce でカメラ範囲更新、disable で listener 解除/Primitive 破棄、`pickRecord`）。`allowUnpublishable` は引数に無く URL からも変えられない。
  - `public/supplement-layer/integration-preview.html`: 隔離統合ページ（データ無し。manifest 不在なら error 表示のみ。base は同一オリジン相対パスのみ）。
  - `tests/supplement-cesium-adapter.test.js`: 投影回帰（式・往復・z 北=負・PR68 HTML があれば定数照合）、穴/MultiPolygon/高さ、グループ、既定OFF通信ゼロ、範囲外は取得せず moveEnd で取得、404/unpublishable、破棄。Cesium は最小スタブ。
  - `docs/supplement/proposed-integration/PR68-connection-patch.md`: IIFE 内へ追加する最小パッチ（案・未適用）。
  - `docs/supplement/proposed-ci/supplement-offline-test.yml.proposed`: 対象を 4 テスト（diff / pipeline / layer / cesium-adapter）に更新（配置し直しではなく、登録済み workflow の `run:` 行の差し替え案）。
  - `docs/supplement/proposed-ci/supplement-asset-list.yml.proposed`: 取得診断用 read-only workflow 案（固定 repo `livecity-3d-data`・tag `plateau2025-converted`・asset 名一覧のみ、checkout なし＝PR コードを secret 付きで実行しない）。
- 取得障害の診断: main の claude.yml は action env の GH_TOKEN に `LIVECITY_3D_DATA_READ_TOKEN` を渡すが、ログは OIDC App token 使用。**これだけで secret 欠落とは断定しない**（action が GH_TOKEN を上書き／この job の環境では gh の token が App token になっている可能性）。上記 workflow の 1 回目の step が「secret が空か」、2 回目が「repo/release に到達できるか」を分けて示す。旧 V3/V4 資産の存在は **未確認**。
- **テスト: 未実行**（この run で node 実行は試していない。restrict_untrusted_prs の拒否が継続している前提で反復を避けた。新規テストの期待値は手計算＝合否不明）。
- ビューア接続: PR#68 実 HTML を読み、投影・viewer・IIFE 位置・RR 利用は確認した。**接続自体は未適用**（PR#68 書込み禁止）。ブラウザ表示は未確認。
- 実データ: 未取得。件数（照合/採用/保留）は**未計測**（0 件ではない）。建物追加は**完了していない**。
- 次の1操作（owner）: ① `.github/workflows/supplement-offline-test.yml` の `node --test` 行を proposed の行に差し替え、現 HEAD の SHA で workflow_dispatch。② `supplement-asset-list.yml.proposed` を `.github/workflows/supplement-asset-list.yml` として配置し workflow_dispatch（1回）。結果の RESULT 行を共有。

## 第9段階（Mission 241D: 2025 変換前形状の bbox 限定抽出）
- PR#74 HEAD `1a535a6` を read-only で読んだ事実: `tools/mission79-run.mjs` は CityGML を取得→`mission36k-convert-citygml-runtime.mjs` で JSONL 化→`mission79-build-ward-2025.cjs` で区分類・3D Tiles 化。`tools/cloud/build-cloud-preview.mjs` はそれを区ごとに呼ぶ orchestrator で、形状は読まない。
- 変換前に取得できる形状は JSONL（`{id=gml:id, fp:[[x,z]] world・閉じ点なし, sourceMesh, h, heightSource, coordinateConvention:'znorth-neg-v1'}`、座標は osaka-city projection = PR#74 PROJ と同一）。**変換器は面積最大の1リングだけを残すため、内周（中庭）と BuildingPart 分棟は JSONL に無い**。また no-footprint/self-intersection は位置情報なしで落とされる（report の skipped）。
- 追加: `tools/lib/plateau2025-jsonl-extract.js`（bbox 交差抽出。頂点/矩形角包含/辺交差の厳密判定、境界またぎは切り取らず保持、`rings` があれば内周保持）。CLI `build-supplement-layer.js` に `--existing-jsonl --converter-report --scan-bbox --scan-meshes` を追加（`--existing-dir` と排他）。テスト `tests/plateau2025-jsonl-extract.test.js`（合成 fixture・実データではない）。
- 走査範囲: covered tile = scan bbox 内 かつ 宣言メッシュ和集合内 のみ。bbox 外/宣言外/不良レコード含むメッシュ/ID 競合は covered にならず `no-existing-coverage` で保留。区全体の件数検証（`counts.inWard`、tools/lib/plateau2025-source-adapter.js）は別系統で、bbox 限定入力では行わない。変換器 skipped>0 は既定で fail closed。
- 穴が JSONL に無い場合、中庭内の候補は既存と重なる側（保留/一致）に倒れ、誤追加しない。取りこぼし（中庭の別建物）は元 GML 再パースが必要（未実装）。
- **テスト NOT_TESTED**（node 実行は 1 回試し権限拒否。反復せず）。実データ未取得・件数は未計測。proposed CI の `node --test` に新テストを追加。

## 第10段階（Mission 241E: 評価 bbox と走査 bbox の分離）
- 問題（コード読取）: 17145fc は `covered` を「scan bbox に完全内包されるタイル」に限り、`buildSupplement` は「候補タイル＋8近傍が全て covered」を要求する。
  住吉の 400m 評価域 × 既定 tileSize 200 では、scan bbox==評価 bbox だと完全内包タイルが高々1枚で 3×3 を満たせず、**全候補が no-existing-coverage で保留**になる（判定可能範囲が空）。
- 対応: `planScanFromEval(evalBbox, tileSize)` を追加。走査範囲 = 評価範囲が触れるタイル格子を外側へ2タイル広げた矩形、必要3次メッシュも返す。
  `extractPlateau2025Existing({evalBbox,...})` はこれを走査範囲に使い、`stats.evalTiles/judgeableTiles` を出す。`scanBbox` 併用時は不足なら `scan-bbox-too-small`。
  CLI: `--eval-bbox`（推奨）、`--plan-eval-bbox`（必要 bbox/メッシュの表示のみ、ファイル不要）。`judgeableTiles==0` は `no-judgeable-area` で中断。
- 分棟/内周は JSONL に無いため、manifest(`existingMeta.adoption`)に「provisional-until-source-geometry-check」を記録。candidate は元 GML 形状との照合まで採用確定にしない。
- テスト: tests/plateau2025-jsonl-extract.test.js に 6 件追加（合成 fixture。**NOT_TESTED**: node 実行は restrict_untrusted_prs で拒否される想定のため今回は試行していない）。
- 実データ: 住吉 JSONL 未取得。照合/追加/保留件数は未計測。
- 既存CI: main に `.github/workflows/supplement-offline-test.yml`（workflow_dispatch, sha 入力, node --test は旧2ファイルのみ）。この checkout の `.github/workflows` には無い（ブランチが古い）。実行履歴の有無は確認できていない。

## 第10段階（Mission 241F）: ローカル1コマンド入口
- `tools/supplement/run-local-compare.mjs`（Windows用ラッパ `run-sumiyoshi-compare.cmd`）。評価bbox→`planScanFromEval`→必要メッシュを source-lock で事前点検（年度・ファイル数・圧縮/展開MB。lock外メッシュ/`--max-mb`(既定100)超過は中断、全市DLへ自動移行しない）→PR74の `mission79-plateau2025-fetch.mjs` / `mission36k-convert-citygml-runtime.mjs` を必要メッシュだけspawn（PR74無変更、`--pr74-root`）→Overture候補(`--fetch-candidates`: 評価bboxのみ、1回のみ)→既存CLIで照合。
- ローカル準備済みなら `--offline --jsonl <f> [--converter-report <f>] --candidates <geojson>` で全工程オフライン。`--dry-run` は取得なしの事前点検のみ。
- 出力は git追跡ディレクトリ配下を拒否（既定 `temp/supplement-run/…`）。`summary.json` は入力別件数・status別・保留/一致の理由別（形状なし）。権利未確認は `candidate-hold-license`。
- 状態: **NOT_TESTED**（`tests/run-local-compare.test.js` 追加、未実行）。実データ未取得・件数は未計測。採用は元GML形状照合まで暫定。

## 第11段階（Mission 241G）: 上限と Overture 版指定の修正
- `run-local-compare.mjs` の `--max-mb` 既定を 100 → 256 に変更。PR74 実 source-lock の住吉4メッシュ展開合計 244864939B（233.52MiB）が収まる。対象メッシュ限定の上限で、lock外メッシュは従来どおり中断（全市DLへ移行しない）。
- Overture 取得は `buildOvertureArgs` が `--release <版>` を実引数に渡す。版未指定・不正文字・導入CLIの `download --help` に `--release` が無い場合は中断（最新版を指定版と誤記録しない）。`--release` の存在は実行時に help で確認する方式で、CLI実体での確認は未実施。
- 実lockでの `--dry-run` 実行は job で権限拒否（1回、再試行なし）。NOT_TESTED。owner 側で `--dry-run` を実行し、4メッシュ・files・inflatedMB≈233.52 を確認すること。

## 第11段階（Mission 241H）住吉専用 手動workflow案
- `docs/supplement/proposed-ci/supplement-sumiyoshi-compare.yml.proposed` を追加（未登録）。GitHub App は `.github/workflows` へ書けないため、owner が `.github/workflows/supplement-sumiyoshi-compare.yml` として配置する。
- workflow_dispatch のみ / contents:read / secrets無し / persist-credentials:false / timeout 30分 / upload・deploy無し。入力: supplement_sha, pr74_sha, overture_release（実在版をownerが確認、未指定不可）。
- 登録・実行・measured は別状態。現時点: 登録=未、実行=未、measured=未（件数は0ではなく未計測）。テストも NOT_TESTED。

## 第12段階（Mission 241I）: 元CityGML形状での暫定候補の再照合 + 保留原因の診断
入力となる実測（ownerからの報告・未再確認）: 住吉第4回 評価域948件＝既存449 / 保留487（数値境界478）/ 重複なし暫定12（全件高さ不明・権利保留）。
- 新規 `tools/lib/citygml-footprint-recheck.js`: 取得済み bldg GML を変換器(PR74 mission36k)と同じ規則(lod0FootPrint→GroundSurface→lod1最低面、同一投影/軸判定/0.01m丸め)で読み、**内周(interior)と複数ポリゴン(分棟・入れ子BuildingPart)を保持**。`scanGmlGeometries`(注目bbox±5mの建物だけ保持)、`recheckWithSourceGeometry`(JSONL外周のみの既存を完全形状で置換/GMLのみの建物を追加→既存の `auditCandidates` で再判定。閾値・重複防止条件は不変、高さ推測なし)。
- `diagnoseHolds`: 保留のうち numerically-ambiguous-boundary / threshold-borderline について、最重なり相手との重なり比バケット・候補頂点→相手境界の最大偏差バケット(<1e-6m〜>=1m)・`nearIdenticalRoundingLike`(重なり≥0.95かつ偏差<1cm)を**集計のみ**で出す。EPS_ON/EPS_SLIVER は diff 側から export（値は不変: 1e-6 / 1e-3 m）。**保留を既存一致へ昇格しない**。
- `run-local-compare.mjs`（登録済みworkflowが呼ぶCLI）: 照合後に自動で診断と再照合を実行し `summary.json` の `holdDiagnosis` / `recheck` と `recheck.json`(件数・理由・指標のみ、形状なし)へ出力。GMLは取得済みの `<work-dir>/bldg` を**再取得せず再利用**（`--gml-dir` で準備済みを指定可、`--no-recheck` で無効化）。GMLが無ければ `recheck.status:'not-run'`（0件ではなく未実施）、読込失敗は `status:'error'`。**workflow側の変更は不要**。
- `build-supplement-layer.js` の `run(argv, hooks)` に `onResult` フック追加（既存挙動不変）。
- テスト `tests/citygml-footprint-recheck.test.js`（合成GML。実データではない）: 内周/分棟の保持、中庭内の別建物、分棟への重なり、GMLのみの建物追加、ストリーム走査・重複id・入れ子Part、診断の集計。**NOT_TESTED**（実行権限なし、期待値は手計算）。
- 未実測: 12候補の再照合結果、478保留の原因内訳は**未計測**。次回の住吉実行の `summary.json` の `recheck` / `holdDiagnosis` で確定する。
- 注意: lod0FootPrint を持たない建物は GroundSurface / lod1最低面にフォールバックし、後者は内周を持たない。`recheck.gmlScan.bySource` で内訳を確認すること。

## 第13段階（隔離ページのクリック経路接続）
- `public/supplement-layer/preview-panel.js`（新規, DOM/Cesium非依存）: `makeSyntheticFetch(mode)`（`both|unknown|known` の**架空**建物。高さ不明=内周付き輪郭、既知高さ=12m推定）、`handlePick`（pick→`pickRecord`→`describe`→表示行）、`formatDescription`（未確認値は「未確認」、帰属は捏造しない）。
- `integration-preview.html`: 合成建物セレクタ（`?synthetic=` でも指定可）、`ScreenSpaceEventHandler` LEFT_CLICK→`scene.pick`→パネルに高さ・出典表示。補完以外のピックは何もしない。ページから `allowUnpublishable` は渡さない（公開フラグ緩和なし）。実候補は同梱しない。
- テスト `tests/supplement-preview-panel.test.js`（Cesiumスタブ。**NOT_TESTED**: このjobでは未実行）。proposed CI の `node --test` 行に追加。
- 未実施: 実Cesiumでのブラウザ描画・実クリック（線の見え方・押出しの上下・地形上の位置）。

## 第14段階（候補ごとの出典の引継ぎ）
- 生成: `parseSources`（building-supplement-audit.js）が Overture `sources[]` から `sourceDatasets`（重複除去・順序保持）と `sourceRefs`（dataset/recordId/updateTime、無い値は null）を作成 → diff の `toSupplementRecord` → `baseOut` → タイルJSONへ出力。出典なしは空配列＝不明（補わない）。
- 表示: `prepareTile` は新形式 `sourceDatasets[]` と旧形式 `sourceDataset`（文字列/無し）の両方を読む。`describe`/`formatDescription` が複数出典と record/更新日（不明は「未確認」）を表示。
- テスト `tests/supplement-source-provenance.test.js`（合成入力。**NOT_TESTED**: このjobでは `node --test` が権限拒否）。proposed CI 2本の対象に追加。
- 変更なし: 公開フラグ、実候補12件（保留のまま）、manifest の `publishable` 判定。

## 第15段階: 合成2棟のブラウザ検証経路（run 47825850425）
- 既存ブラウザCIの確認（コード読取のみ）:
  - main の mission36j-ui / ui-perf / stabilize-ui は HTML パッチを commit する workflow（contents:write）で、ブラウザ検証ではない。
  - mission129-fetch-21 / mission130（`claude/issue-23-20261007-1424` 上の `tools/mission130/accept21.mjs`）が実 Chrome(CDP)+Cesium(jsDelivr CDN)+実マウスクリック検証の先例。ただし owner 限定・default branch 限定・private asset repo の READ token 必須で、本件には使えない（流用しない）。
  - 再利用できる部品: `tools/lib/cdp-browser.js`（main にあり、追加依存なし、Node 22+）、ubuntu-latest の Chrome。
- 追加: `tools/supplement/verify-preview-browser.mjs`（loopback で public/ を配信し ?synthetic=both を検証。ON前後の画素差、輪郭/立体の描画、CDP実クリック→パネル文言）。`integration-preview.html` に `window.__viewer/__P` を公開（読取のみ）。
- 提案 workflow: `docs/supplement/proposed-ci/supplement-preview-browser.yml.proposed`（未配置・未実行）。
- 状態: ブラウザ検証 NOT_RUN。この job は Cesium CDN への外向き通信と node 実行が許可されていない。結果は未計測（合格でも不合格でもない）。

## 第16段階: 非公開ローカル重ね表示（住吉 run #6 の実候補を手元の PR74 住吉区ビューアに重ねる）
- 入口: `tools/supplement/run-sumiyoshi-local-map.mjs`（Windows: `run-sumiyoshi-local-map.cmd <PR74 checkout> [release]`）。run #6 と同一の評価bbox・4メッシュ・既定 release `2026-11-18.0` で、取得→照合→元GML再照合（run-local-compare 再利用）→再照合後に残った候補だけを `temp/local-map/<ts>/overlay/` へ書出し→127.0.0.1 限定サーバ。`--reuse-run <dir>` で再生成なし。
- 構成: `tools/lib/local-overlay.js`（recheck done でなければ作らない／hold・matched・summary は書かない／追跡dir配下拒否／publishable=false維持）、`tools/supplement/local-overlay-server.mjs`（PR74 の public/ を無変更で配信し HTML に実行時注入、Host検証、GET/HEADのみ、/__lc_data は manifest・tileのみ）、`local-overlay/{capture,client}.js`（Cesium.Viewer を包んで IIFE 内 viewer を取得、既定OFFのON/OFFと「候補へ移動」、クリック→高さ・出典）。
- 公開側の抜け道対策: adapter の `localPrivateAllowUnpublishable` は呼出し側の明示 かつ loopback ホストの時のみ有効。公開ページ/URL/manifest からは不可。注入クライアントは public/ ではなくサーバが返すレスポンスにのみ存在。
- 状態: テスト `tests/local-overlay.test.js` は **NOT_TESTED**（node 実行が権限拒否。1回のみ試行、迂回なし）。実データ未取得・実行未実施のため **描画棟数は未計測**。PR74 の既存クリック処理との競合、底面標高、線の見え方は実機未確認。

## 第17段階: 輪郭のみ建物の当たり判定・クリック経路の修正と、実データ計測の独立 workflow 案
- 原因(推定、実機未確認): (1) 高さ不明は 2px 線のみで実クリックがほぼ当たらない。(2) 検証が canvas 座標をそのままページ座標として CDP クリックしており、canvas が左上でないとずれる。(3) real job が `needs: synthetic` のため合成失敗で実データ計測が飛ぶ。
- 修正: supplement-cesium-adapter.js — 高さ不明に同一 id の地面ポリゴン(alpha 0.12, 内周=穴)を当たり判定として追加。client.js — クリックの段階カウンタ(clicks/clickPicked/clickHandled)と drillPick フォールバック。verify-local-overlay-browser.mjs — canvas オフセット補正、elementFromPoint 確認、狙い点複数化、`stages` 集計。ok は従来どおり厳格（クリック失敗は失敗のまま）。
- 追加: docs/supplement/proposed-ci/supplement-real-render-measure.yml.proposed（synthetic 非依存。owner 配置待ち）。
- 状態: テスト NOT_TESTED、実描画・実データ棟数は未計測。
