# 引継ぎ台帳 / 再現コマンド / 独立 preview 手順

## ブランチ/PR
- ブランチ: `claude/issue-75-20261206-0239`(基点 `1a535a643bbd02687846b155e94a87b971b8ebf7` = PR #74 head)。Draft PR 想定。main へのマージ禁止。
- 触っていない: main / production / PR #61・#66・#68・#74 / 既存ブランチ / Secrets / `.github/workflows` / vercel.json。
- 追加ファイル: `tools/shared-city/*`, `public/shared-city-pilot/{index.html,manifest.json,overview.svg}`, `tests/shared-city-foundation.test.cjs`, `docs/shared-city-foundation/*`。

## 再現コマンド
```bash
node tools/shared-city/build-manifest.mjs            # manifest + overview.svg 再生成(決定的)
node tools/shared-city/build-manifest.mjs --check    # 鮮度検査
node --test tests/shared-city-foundation.test.cjs    # 11件(ネットワーク不要)
# A/B(要 Chromium。Cesium 1.121.1 は一時ディレクトリに展開して localhost から配信):
mkdir -p /tmp/cesium-dl /tmp/cesium-x && (cd /tmp/cesium-dl && npm pack cesium@1.121.1) && tar xzf /tmp/cesium-dl/cesium-1.121.1.tgz -C /tmp/cesium-x
node tools/shared-city/ab-bench.mjs --cesium /tmp/cesium-x/package/Build/Cesium --runs 5 --out docs/shared-city-foundation/results/ab-headless.json
node tools/shared-city/ab-bench.mjs --cesium ... --glb-gzip --out docs/shared-city-foundation/results/ab-headless-gzip.json   # GLB 圧縮配信の影響
```
## 独立 preview(ユーザーの Windows Chrome で実GPU確認)
1. `git fetch && git checkout claude/issue-75-20261206-0239 && npm i` は不要(依存なし)。Cesium を上記手順で展開(Windows では tgz を展開し `package/Build/Cesium` を指す)。
2. `node tools/shared-city/serve.mjs --cesium <path>\Build\Cesium --port 8787`
3. Chrome で開く: 新方式 `http://127.0.0.1:8787/shared-city-pilot/index.html?mode=shared` / 遠景を粗LODにする比較 `?mode=shared-coarse` / 従来方式 `?mode=legacy`。`?auto=0` で遠景SVGから区画クリック。
4. 実GPU 計測: `node tools/shared-city/ab-bench.mjs --gpu --chrome "C:\Program Files\Google\Chrome\Application\chrome.exe" --cesium <path> --runs 5 --out results\ab-gpu.json`(headed。結果の `env.gpuClass` が実GPUになる)。
※ Vercel preview には載らない(vercel.json の出力は `temp/cloud-preview/static` のため)。これは未承認公開を避けるための意図的な状態。
## 台帳(未決・次段階)
| # | 項目 | 状態 |
|---|---|---|
| 1 | 実GPU A/B | **未実施**(ユーザーPC) |
| 2 | 町名/駅名ラベル・写真・検索の preview 側統合 | 未実装(37D 側の既存機能のまま。pilot は建物+遠景のみ) |
| 3 | 欠損補完(#66)レイヤー接続 | 契約テスト(件数不変)のみ。`kind: supplement` は #66 確定後 |
| 4 | GLB 事前圧縮(meshopt/gzip)の Vercel 実挙動 | 未検証 |
| 5 | 24区化 / R2 | 別Issue・別承認 |
| 6 | `supplement-sumiyoshi-compare` workflow が main で連続 failure | 本Issue範囲外・未調査 |

## 追記(smoke)
- smoke 完了(n=1、headless のみ)。`RESULTS.md` 参照。ab-bench に `--frames` / `--timeout-ms` を追加。次回: 本計測5回、serve.mjs 安全化、実GPU計測。
- (job 1222) ab-bench に試行単位の逐次JSON保存/timeout/resume/集計(bench-lib.mjs, ab-aggregate.mjs)を追加、テスト14件pass。5回計測・serve.mjs安全化・クリック同等性・Windows実GPUは未着手。ロードマップ: 各5回比較→クリック同等性・配信安全化→Windows実GPU→住吉区合格判定→R2/CDN設計・承認→24区→更新基盤。
- (job 1328) legacy cold / shared cold 各5回の本計測を完了(SwiftShaderのみ、実GPU未検証)。結果は RESULTS.md 末尾と `results/trials-n5-cold/`。ブランチ `claude/issue-75-20261206-1328`、親SHA `d8426f257b202a4f2141e844b54abd6608c6bffb`(計測対象コードSHA。成果コミットSHAは報告コメント参照)。PR #76(`claude/issue-75-20261206-0239`, head 041dab2)へは push 権限制約のため未反映。次: warm・shared-coarse、pick hits 差(11 vs 8)調査、serve.mjs安全化、Windows実GPU。
- (job 1445) クリック同等性の原因を特定・修正: shared の `Model.fromGltfAsync` が `forwardAxis` 未指定(Z)で、tileset(X)に対し水平90°ずれていた。`forwardAxis: Cesium.Axis.X` で pick 25/25 canonicalId 一致。テスト17件pass(既存14+新規3)。親SHA `03a60fc3f31a928c40de0fe318cc36e9fee21a4b`、ブランチ `claude/issue-75-20261206-1445`(PR #76 へは push していない)。前回 n=5 の frame/FPS/pick は shared 画角が誤りだったため無効 → 次回 cold n=5 取り直し、warm各5回、操作性能改善、serve.mjs安全化、Windows実GPU。

## job 1510(公平な cold A/B n=5)
- 基点(親)SHA: `8eca099`(claude/issue-75-20261206-1445)。成果ブランチ: `claude/issue-75-20261206-1510`。PR #76 ブランチには push していない(権限制約は回避しない)。
- 変更: 基準リーフを累積履歴→安定後の実描画に修正、`selected`/`pickGrid`/`tileRequests` 記録、`fairnessReport`、`--sel-mode forced|auto`、テスト +5(22件)。
- 結果: 公平性ゲート fair、cold n=5(RESULTS.md 参照)。実GPU未検証。
- 次: realistic-auto の smoke/n=5、warm 各5回、pick 応答差(20 vs 7ms)の調査、serve.mjs 安全化、Windows 実GPU。

## 2026-12-06 realistic-auto 計測(ブランチ claude/issue-75-20261206-2303)
- 親 SHA: 3bba1b9(計測対象コードも 3bba1b9)。結果は RESULTS.md 末尾。判定 NOT-FAIR: shared auto は 1 リーフ、legacy は 6 リーフ。
- 次: auto 選択半径の整合修正→再計測、移動後のタイル更新/取消し/破棄の検証、warm、pick最適化、serve安全化、Windows実GPU。PR #76 へは push していない。

## 2026-12-07 動的選択(ブランチ claude/issue-75-20261207-0035)
- 親 SHA: `ed6743b`(claude/issue-75-20261206-2303)。コード変更コミット `613ccc5`。成果(docs 追記)コミット SHA は報告コメント参照。PR #76 / 他ブランチへは push していない。
- 変更: `select.js`(視錐台+親LOD SSE の純関数)、index.html の動的選択・視点追従・タイル単位取消し/破棄/LRU/先読み、`select-smoke.mjs`(複数視点・画面端 pick・churn)。テスト 27 件 pass(既存 22+新規 5)。HTML 回帰は 15 件 skip(本体 HTML 無し=未検証)。
- 結果: realistic-auto cold n=5 は fair(6 リーフ・pick 125/125 一致)。詳細安定 -21%、転送 -45%、frame p95 は有意差なし。SwiftShader のみ・実GPU未検証。
- 未解決: zoom-in で legacy が leaf を 1 枚多く選ぶ(pick 差は 0)、discarded 経路未通過、移動中のちらつき未計測、pick 応答差(17 vs 9ms)、warm、serve.mjs 安全化、Windows 実GPU、R2/CDN。

## 2026-12-07 zoom-in 差の原因修正(ブランチ claude/issue-75-20261207-0448)
- 親 SHA: `d86e36e`(claude/issue-75-20261207-0035)。コード修正コミット `3030216`。PR #76 / 他ブランチへは push していない。
- 原因: タイル AABB が名目格子で、実範囲(regionRad)は西へ最大 38m はみ出す。select.js の tilesFromManifest を regionRad 由来(名目格子との和)に修正。smoke5: 8/8 視点 leaf 一致・pick 食い違い 0。テスト 28 pass。実GPU未検証。
- 未着手: 到着後 discard の決定論テスト、移動中のちらつき計測、pick 応答差(9.2/17.4ms)の切り分け、realistic-auto 再計測、warm 各5回、serve.mjs 安全化、Windows 実GPU、R2/CDN、24区。

## 連続pan/zoom 品質(コード d879308、親 abbf1e0、ブランチ claude/issue-75-20261207-1037)
- 追加: pan-path.mjs、SharedSelect.coverageState、取得ゲート(GATE_N=2, 移動時のみ)、LOD期待時の子leaf保持、lateDropped 計数、setDelay(試験用)。
- 結果は RESULTS.md 末尾。3Mbps の blank 約3.8秒は帯域律速で未解決。8視点 smoke 8/8 PASS・604/604 ID一致を維持。npm test は 104 fail で基点と同一。
- PR #76 ブランチへは push していない(権限制約は回避せず)。

## 動的LOD先読み n=3 比較(ブランチ claude/issue-75-20261207-1335)
- 親 SHA: `0526457`(claude/issue-75-20261207-1244、コード変更なし)。成果 SHA は報告コメント参照。PR #76 / 他ブランチへは push していない。
- 結果: pf-n3 12/12 完走。3Mbps blank 中央 4020→2785ms(-31%)で目標(半減)未達 → 採用保留(既定は dyn のままなので、保留中は既定を off にするか要判断)。通常条件の先読みは 2/3 未使用で +1.51MB。詳細は RESULTS.md 末尾。実GPU未検証。

## 2026-12-08 先読み既定 off 化 + serve.mjs 安全化
- 親 SHA: 95c79d2 (claude/issue-75-20261207-1335)。ブランチ: claude/issue-75-20261208-0033。PR #76 へは push していない。
- ① pf 既定を dyn→off(index.html / pan-path.mjs)。dyn は `?pf=dyn` / `--pf dyn` の明示指定で試験可能。既存 pf-n3 の数値は未変更。
- ② 先読み改善の最小試作は未着手(時間配分を①③に充てたため)。既定 off のまま保留。再開: pf-compare.sh(RESULTS 参照)。
- ③ serve.mjs: resolveInside(path.relative+realpath、dotfile/秘密拡張子/package.json 拒否)、不正%エンコード/NUL=400、GET/HEAD 以外 405、Range(206/416)、fileURLToPath/pathToFileURL(Windows)、圧縮結果キャッシュ(同期圧縮は ETag+enc 毎に1回)、--host(既定 127.0.0.1)。
- テスト: tests/shared-city-foundation.test.cjs 40/40 pass(既存37+新規3)。ブラウザ実測(8視点 smoke 等)は今回未再実行 = 未検証。npm test 全体の104 fail 差分・HTML回帰skipは未確認。実GPU未検証。

## 2026-12-08 配信安全化後のブラウザ回帰 + pick 診断(ブランチ claude/issue-75-20261208-0426)
- 親 SHA: `c557d55`(claude/issue-75-20261208-0033)。PR #76 / 他ブランチには push していない。成果コミット SHA は報告コメント参照。
- 修正: shared の overview SVG が 404(urlMap キー不一致)→修正、MIME 拡充、圧縮キャッシュ 64MB 上限、`pickScene`(光線×region-OBB で非交差 Model を pick 中だけ非表示。`?pickcull=0` で無効)。
- 検証: smoke8/smoke9 PASS(604/604)、discard fixture PASS、テスト 42/42、npm test は基点と同数(104 fail 既存)。実GPU未検証。
- pick 差の原因: pick コスト=pick 光線が境界球で交差する Model 数×約17ms。shared は球(半径≈370m)が隣接タイルと交差し 2〜4 個描画、legacy は region-OBB で 1 個。pickcull で約 -50%。
- 後続: cold/warm 各5回(pick 含む再測定)、Windows 実GPU 手順と合格基準、R2/CDN ローカル設計、先読み改善は既定 off のまま保留。

## 2026-12-08 最終性能計測 cold/warm 各5回(ブランチ claude/issue-75-20261208-0549)
- 親(基点・計測対象コード)SHA: `8c46a33`(claude/issue-75-20261208-0426)。成果コミットSHAは報告コメント参照。PR #76 / 他ブランチには push していない(権限制約は回避せず)。
- 結果: realistic-auto cold/warm 各5回 20/20 完走、fair。pick 応答 legacy 同等(8.7ms)、転送 -45%(cold)/0B(warm)、詳細安定 約 -15〜16%。SwiftShader のみ・実GPU未検証、30FPS 判定不能。RESULTS.md 末尾参照。
- 追加: `WINDOWS_GPU.md`(実GPU手順+合格チェックリスト)。コード変更なし。テスト 42/42 pass。npm test 全体の104 fail 差分と html-regression(15 skip=未検証)は今回未再取得。
- 未着手: pilot の pointer/click イベント検証(click handler 無し)、range250/220 pick 格子、worker 資産配信、Windows 実GPU 計測、先読み改善(既定 off 保留)、R2/CDN ローカル設計。

## 2026-12-08 第3段階残検証 + R2/CDN ローカル準備 + Windows GPU 手順(ブランチ claude/issue-75-20261208-0642)
- 親(基点)SHA: `fcbc979`(claude/issue-75-20261208-0549)。成果コミット SHA は報告コメント参照。PR #76 / 他ブランチには push していない(権限制約は回避せず)。
- ① pilot 限定の実 pointer/click(`index.html`、本番HTML未変更)。`click-test.mjs` で実イベント/ドラッグ無視/miss/連打/復元/range250・220(150点, legacy と canonicalId 一致)を PASS(SwiftShader)。worker 配信は未発生=**未検証**。
- ② `r2-layout.mjs`: plan(dry-run)/stage/verify/switch/rollback。公開ゲート未承認なら stage 拒否(fail closed)、allowlist、原子的ポインタ切替。実R2・認証情報・アップロードなし。24区概算は推定(仮定明記)。
- ③ `WINDOWS_GPU.md` 更新、`gpu-check.mjs`(renderer 確認。SwiftShader は無効)、select-smoke/click-test に `--gpu`(Windows 実動作は未検証)。**実GPU未計測=住吉区最終合格は保留**。
- 回帰: 8視点 smoke10 PASS(604/604)、テスト 45/45、npm test 104 fail は基点と**失敗ID一致**、html-regression 15 skip=未検証。決定論 discard fixture は今回未再実行。
- 先読みは pf=off のまま。前回の cold/warm n=5(trials-final-n5)は変更せず保存。
- 次: Windows 実GPU 計測(WINDOWS_GPU.md)→ 住吉区合格判定 → R2/CDN 設計の承認(別承認)→ 24区(別Issue)。

## 2026-12-08 第5段階 24区展開準備(ブランチ claude/issue-75-20261208-1027)
- 親(基点)SHA: `d33f83f`(claude/issue-75-20261208-0642)。成果コミット SHA は報告コメント参照。PR #76 / 他ブランチには push していない。
- 追加: `tools/shared-city/ward24.mjs`(棚卸し・区 manifest・都市 index・区選択/キャッシュ/更新状態機械の純関数・dry-run)、`WARD24.md`、`results/ward24/`。`lib.mjs`/`r2-layout.mjs` は layersDir/overview を任意化しただけ(既存出力不変)。
- 結論: 3D Tiles 化済みは 5 区の限定取得のみ(約5.1%)、17 区は未取得。住吉+西の dry-run と境界/ID/座標回帰は PASS。実GPU未検証・正式24区展開は保留。
- 次: Windows 実GPU → 住吉合格 → 東住吉/平野の 3D Tiles 化(隣接区回帰)→ 残区取得(別 Issue)→ 24区 overview → R2/CDN 承認(別)。

## 2026-12-08 既存本体との合流(ブランチ claude/issue-75-20261208-1136)
- 親(基点)SHA: `314917d`(claude/issue-75-20261208-1027)。成果コミット SHA は報告コメント参照。PR #76 / 他ブランチには push していない。本番 HTML 未変更。
- 追加: `tools/shared-city/ext45-adapter.mjs`(既存 45E/45I/37C 成果物→共通 manifest、alias、index.json 互換、位置ずれゲート)、`inventory-local.mjs`(PC 上の既存24区成果物の読み取り専用棚卸し)、`tests/shared-city-ext45-adapter.test.cjs`(9件)、`INTEGRATION_PLAN.md`、`results/integration/adapter-dryrun.json`。`r2-layout.mjs` の ALLOW_KINDS に tileset/meta/lod0 を追加(他 kind は遮断のまま)。
- 検証: 既存50+新規9=59/59 pass。住吉+西の dry-run(38/38, 56/56 一致)。基点+#66補完41ファイルの合成 worktree で補完テスト59/59(パス重複0)。
- 未検証: PC 上の生成済み24区(CI から到達不可)、本体 HTML への接続(§4 の 2・3)、西区の道路ゲート、8視点604/604・discard fixture・npm test 104 fail 差分・html-regression(skip)は今回未再実行。実GPU/正式24区/実CDN 未検証。
- 次: ユーザーが PC で `inventory-local.mjs` を実行し totals/comparison/gaps を共有 → 24区を adaptExt45Ward で dry-run → 本体への接続(別承認)。

- [Issue #75 S#1 cold-start] 基点 `685fbd8` → ブランチ `claude/issue-75-20261214-1457`。wg done を fit 飛行終了まで確定しない修正(`wgFlying`)。S#1 cold 5/5、S#1〜4 回帰 既存12/12・補完4/4。詳細は RESULTS.md 第16段階。

## 2026-12-28 24区台帳 + 版別保存(ブランチ claude/issue-75-20261228-0440)
- 親(基点)SHA: `aa73ceb`(#77 claude/issue-77-20261228-0226、#75 4ed30dc を含む)。#77 には push していない。成果 SHA は報告コメント参照。
- 追加: city-vault.mjs / vault-demo.mjs / ward-ledger.mjs / tests/shared-city-vault.test.cjs / VAULT_AND_LEDGER.md / results/vault/。実R2 未接続(blocked)。
- 次: 区ごとの再取得ジョブ分割(8.45GB)、Overture 2026-12-16.0 への一括更新の可否判断、S3 クライアント追加の別承認、「不足6区」の定義確認。

## 2027-01-01 福島 R2 保存アーカイブの読取専用ビュー(ブランチ claude/issue-75-20270101-0736)
- 親(基点)SHA: `1cd9ebd`(claude/issue-75-20261231-1356)。実R2・Secrets 未接続。コード=`724c94c`(fukushima-view*.mjs、serve-main の任意 cesiumDir)。
- 追加: fukushima-view.mjs / fukushima-view-demo.mjs / fukushima-view-ci.mjs / docs/ops/livecity-r2-fukushima-view.yml.txt(オーナー設置用・未実行) / tests 2本 / results/fukushima-view/。
- オーナー手順: yml.txt を main に `.github/workflows/livecity-r2-fukushima-view.yml` として Web で新規作成→Actions から手動実行(Secrets は既存4個。LIST/GET のみ)。
- 次: 実Actions実行結果の確認、image digest 固定、道路/町名/駅を含むアーカイブ版、実GPU。

## 第41段階 引継ぎ (2027-01-01)
- 基点 96a222f(第40段階)。`public/osaka24-fast.js` の `?fastopt=`: 未指定=`f32,lazy`(採用)、`?fastopt=`(空)=第40段階相当、`single` は不採用の試験用。単一HTMLは再生成済み(`--check` up-to-date)。
- 新規ツール: `osaka24-img-diff.mjs`(PNG画素差・依存なし)、`osaka24-lod41-summary.mjs`、`osaka24-perf-ab.mjs` に `--phases overview,mid,back --shots-dir --release-wait`、GPUバッファ/ヒープpeak/RSS計装。結果 `results/osaka24-lod41/`。
- 未検証: 実GPU、実データ、パン中の抑制実測、中景の生成待ち約2.4s。詳細は RESULTS.md 第41段階。
