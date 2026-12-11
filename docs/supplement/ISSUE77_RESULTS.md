# Issue #77 結果 / 引継ぎ（2026-12-08）

## 結論
- 補完レイヤーを既存地図 `public/mission37g-osaka-24ward-mvp.html` に `?supplement=1`（既定OFF）で**接続した（コード）**。新規の別地図なし。`?shared=1` は未接続のまま。
- **実際の地図で補完建物が見えるかは未確認。** CIには補完の実データ（`map-data/supplement/manifest.json` 等）も本体の実3D Tilesも存在しない。候補/承認/描画/クリック/失敗の実測は全て**未実施（実データ側 0 件ではなく「測定不能」）**。

## 実在HEAD（2026-12-08 `git ls-remote`）
| 対象 | ブランチ | HEAD | Issue記載との差 |
|---|---|---|---|
| #66 | claude/issue-65-20261114-0017 | `c39f651` | 一致 |
| #74 | claude/issue-73-20261125-1414 | `1a535a6` | 一致 |
| #75 最新 | claude/issue-75-20261208-1136 | `61d536a` | 一致（PR #76 のブランチ `…0239`=`041dab2` は古い。他に `…1027`=`314917d`） |
| #76 | claude/issue-75-20261206-0239 | `041dab2` | 古い |
`INTEGRATION_PLAN.md` が #66 を `f65039e` と記すが、現在は `c39f651`（`f65039e` の子孫。差はローカルoverlay系3コミット）。
main と #66/#74/#75 は**履歴が無関係**（unrelated histories）。本ブランチは `61d536a` を基点に、#66 の補完41ファイルを `git checkout <ref> -- <path>`（パス重複0）で追加した。

## 変更
- 補完41ファイル（#66 `c39f651` から、新規パスのみ。workflow は含めない）
- 本体HTML 最小差分（`PR74-connection-patch.md` の3挿入）:
  1. viewer直後: `?supplement=1` のときだけ動的import＋`connectSupplement`＋`enable()`。`allowUnpublishable` は渡さない。
  2. クリック: `picked.id.layer==='supplement'` を既存 poi 処理の直後で分岐し、`stats.supplementClick` に記録して return（既存 `bldg_` パネル・写真と混ぜない）。※パッチ案のUI表示は未実装。describe結果の画面表示は次工程。
  3. `wgSelect`/`wgClear` の `++bldgGen` 直後に `SUP.onGroupChange()`（OFFなら無操作）。
- 座標 `znorth-neg-v1` / `PROJ` は未変更。

## 検証（fixture と real の区別）
| 項目 | 結果 | 種別 |
|---|---|---|
| 補完テスト（supplement-*, building-supplement-diff） | 59/59 pass | fixture |
| 共通基盤＋ext45アダプタ（shared-city-*.test.cjs） | 59/59 pass（#75報告の50件＋アダプタ9件） | fixture |
| mission219b / mission37g | 31/31 pass | 静的 |
| html-regression.test.js | 15件すべて **skip**（標準パスに該当HTMLなし）＝未検証 | — |
| `verify-preview-browser.mjs`（Chrome158, software GL） | OFF時プリミティブ0=OK、ON後 state=ready、ON/OFF画素差 2.78%＝描画は確認。**ただしクリック検証は失敗**: `SceneTransforms.wgs84ToWindowCoordinates is not a function`（ハーネス側のCesium版API差。アダプタ不具合とは未確定） | **synthetic（架空建物）** |
| 本体HTMLを実ブラウザで `?supplement=1` 起動 | **未実施**（本体の3D Tilesが無い） | — |
| 建物・道路・河川整合、6地域切替、駅/町名/写真の回帰 | **未実施**（実データ必要）。HTML変更は上記3挿入のみで、既定OFF時は動的importも通信も発生しない設計 | — |
| 24区実データ・実GPU・`?shared=1`・ext45 manifest 共存 | **未実施** | — |

## 住吉区400m 実測表（3項目の実測値）
候補数 / 承認数 / 描画成功 / クリック成功 / 失敗 = **未測定**。参考候補12棟は「表示済み」ではない。
ブロッカー: ① CIに元GML・PLATEAU実データなし ② `public/map-data/supplement/` に manifest が無い（`publishable!==true` は仕様上描画されない） ③ 権利ゲート不変更。
最短手順（PC・既存資産を再利用）: `tools/supplement/run-sumiyoshi-local-map.cmd`（#66 c39f651 のlocalhost限定自動ON導線）→ 住吉区ローカル地図を開き、`stats.supplementClick`／supplement adapter の state と件数を記録。結果JSONの `totals` だけ貼付。

## 次の具体的障害
1. PCで住吉の実manifestを生成し `?supplement=1` で実描画→Chrome確認（最優先）。
2. クリック時の画面表示（`describe()` を既存パネル外に出す）。
3. verify-preview-browser のクリック検証を、本体の固定Cesium版に合わせて直す。
4. 24区資産は `docs/shared-city-foundation/INTEGRATION_PLAN.md` §3 の `inventory-local.mjs`（読み取り専用）をPCで実行。
5. `?shared=1` 接続（既定OFF・localhost限定）は未着手。

---
# 追記（第2弾・2026-12-08、基点 157828b）
## 実施
- **クリックハーネス修正**: 本体は Cesium 1.121.1。`SceneTransforms.wgs84ToWindowCoordinates` は無く `worldToWindowCoordinates` を使う（本体も後者）。`verify-preview-browser.mjs` / `verify-local-overlay-browser.mjs` を `worldToWindowCoordinates || wgs84ToWindowCoordinates` に修正。**修正後のブラウザ再実行は未実施**（この実行環境ではChrome検証を走らせていない）。
- **補完建物の画面表示**: `selectSupplementBuilding(info)` を本体HTMLに追加。既存の建物パネルを `textContent` のみで再利用し、「補完建物（PLATEAU未収録の候補）」、高さ根拠（実測/推定/未確認/不明）、出典・ライセンス・データセット、写真/住所を紐付けない旨を表示。補完クリック時のみ動作し、OFF時は `SUP` が null のため従来クリック経路は不変。

## テスト（fixture。実データ・実ブラウザではない）
- 補完 / 共通基盤+ext45 / mission219b / mission37g をまとめて実行: **149 tests, 149 pass, 0 fail, 0 skip**。
- 新規UI関数はブラウザ未実行。実マウス入力・miss/drag/連打/区切替/解除の回帰は**未検証**。

## 未実施（合格扱いにしない）
- ②`?shared=1` 本体接続、③4フラグ組合せの実タイル回帰（住吉・西）、html-regression 15 skip の解消、④PC向け手順の最新版検証、実GPU・24区実データ。
- 住吉400m: 候補/承認/描画/クリック/失敗は引き続き**未測定**。12候補は「表示済み」ではない。

---
## 2026-12-09 再確認と実行結果（run 48227869399、ブランチ claude/issue-77-20261209-0421）

### 引継ぎ確認
- 直近ブランチ `claude/issue-77-20261209-0142` HEAD=`0ddb107`、親=`b4c131e`（成果あり: ?shared=1 既定OFF接続の5ファイル+194行。前回のコメントが定型文だけだったのはコメント更新の失敗で、コミットは存在）。
- 本ブランチは `0ddb107` に揃えた上で追加コミット。

### 実測（Chrome 158 / 実Cesium 1.121.1 / ソフトウェアGL / 合成建物＝実データではない）
- `node tools/supplement/verify-preview-browser.mjs`: 修正前は unknown の click が picked=false（ok:false）。
  原因は Cesium API ではなく**ハーネスの座標**: (15,15) は外周と内周の間の空白で輪郭線に当たらない。外周辺上 (10,25) に修正。
- 修正後: ok=true、JSエラー0、OFF時プリミティブ0、ON後の画素差2.782%、
  実マウス(CDP)クリックで 高さ不明(輪郭のみ)・推定高さの両方の選択パネル表示を確認（2/2）。
  `worldToWindowCoordinates` への修正が有効であることも確認。
- テスト: supplement/diff/shared/mission219b/mission37g 計 155/155 pass。

### 実補完manifest・元GMLの所在
- リポジトリ内・CI上に実補完 manifest／元GML／overlay は**存在しない**（`find` で `*.gml`・supplement manifest ともに0件）。
  `public/map-data/osaka-city/buildings/osaka-sumiyoshi/` は既存PLATEAUタイルで補完候補ではない。
- 欠けているもの: Overture 実候補取得結果（uvx＋ネットワーク）、住吉の元GML、`run-sumiyoshi-local-map.mjs --no-serve` の出力。
- よって 候補数/元GML照合後数/実描画数/クリック数は**すべて未測定**（12候補も表示済みとは扱わない）。

### 未実施
- `verify-local-overlay-browser.mjs`（本体地図＋overlay）は合成overlayの作成が必要で今回未実行（`--overlay-dir` に manifest.json が無く fatal）。
- ?shared=1 の実タイル検証、23区の可用性計画の更新。

### PCでの最小手順（ユーザー操作）
1. PR74相当のcheckoutを別worktreeに用意（既存資産は移動・上書きしない）。
2. `tools\supplement\run-sumiyoshi-local-map.cmd <checkout dir>` を実行 → http://127.0.0.1:8765/ で非公開表示。
3. 確認する数値: 候補数 / 元GML照合後の残数 / 描画数 / クリック成功数 / 失敗数。

## 2026-12-09 PC既存資産の新証拠への対応（inventory-local 追加）
- 新証拠: `LiveCity-3DTiles-Out-24` は `sumiyoshi-a1` + `pc23/<区>-a1`。東住吉 source.json は **PLATEAU 大阪市2024 LOD1由来**（38489棟）。
  変換成功＝「現況欠損0棟」ではない。2024→2025の差は補完候補ではない。
- 追加: `tools/supplement/inventory-local.mjs` / `inventory-local.cmd`（旧 issue で言及されていた inventory-local はリポジトリに存在しなかったため新規作成）。
  source/build-report/verify-report の小JSON（2MB超は不読）のスカラー値のみ読み、区ごとの基準年(2024/2025/不明)・棟数を出力。絶対パス・形状は出さない。読み取り専用。
- 実行（PC・ユーザー側のみ）: `tools\supplement\inventory-local.cmd` → `temp\inventory-summary.json` を貼り付け。
- 2025版の所在（リポジトリ内記述のみ・実体は未確認）: private Release `livecity-3d-data` / `plateau2025-converted`（`plateau2025-<ward>.tar.gz`、MISSION141_README）、nishi は手元 `temp/mission81`、24区QA workflow は `tools/mission109/qa-private-2025-24ward.workflow.yml`（未インストール）。CIからは未検証。
- 補完候補数/描画数/クリック数: 実データ未測定のまま。基準が2025の区のみを補完比較の対象とし、2024のみの区は「基準年2024・未検証」と表記する。

## 2026-12-10 実PC inventory 結果と住吉区の狭い追加探索

- 実PC実行: wardDirs=24、23区は 2024版由来・source/build-report/verify-report すべて ok、合計 539182 棟（23区分の基準タイル棟数。補完数ではない）。`sumiyoshi-a1` は3種JSONもattrs/ids/lod/tiles/tilesetも無し。**消失とは断定しない**（空スタブ・別ネスト・別名・別パスの可能性）。
- 追加: `inventory-local.mjs` が空に見える ward を自動検出し、(a) その内側2階層までの source/build-report/tileset/tiles の有無、(b) root・pc23 直下の住吉系名称ディレクトリ、(c) root 兄弟の LiveCity*/3DTiles* ディレクトリ内の住吉系名称、を **名前とstatのみ**で出力（`emptyWardProbe`, `sumiyoshiLocationProbe`）。再帰スキャン・内容読込・書込・移動なし、絶対パス非出力。
- `.cmd` 文字化け修正は 44b0ad2 で済み、実PCで動作を確認済み（ユーザー報告）。回帰テストあり。
- 2025版 private release: CIの `gh` から `masamasa26346497-eng/livecity` 及び `livecity-3d-data` の release は参照不可（not found / 解決不可）。**存在未確認**。
- 実測値: 候補数・元GML照合後数・実描画数・クリック成功数は引き続き未測定。合成Chrome検証の合格は実補完の証拠ではない。

### PCでの1回分の手順
1. 本ブランチを別worktreeに取得し `tools\supplement\inventory-local.cmd` を再実行。
2. 出力の `emptyWardProbe` / `sumiyoshiLocationProbe` と、`gh release list -R masamasa26346497-eng/livecity-3d-data`（自分のgh権限）の結果を貼付。

## CI実測（2026-12-10 run 48574871476・住吉区400m・実データ）
- 取得元: PLATEAU 2025 大阪市 (G空間情報センター CKAN `plateau-27100-osaka-shi-2025`, 4メッシュ, 233.5MB展開) と Overture buildings 2026-11-18.0。いずれも無償・認証なし。CI上で再現（過去 run 47823675723 と同数）。
- 件数: Overture候補 948 → 既存一致 449 / 保留 487 / 新規候補 12 → 元GML再照合後 12（除外0, 5タイル）。12棟すべて高さ不明（輪郭のみ）、`publishable=false`（license未確認）。
- 描画・クリック（`tools/supplement/verify-real-overlay-preview.mjs`, 実Chrome158+Cesium1.121.1, ソフトウェアGL, 隔離プレビューページ, loopbackのみ）: OFF時built=0 / ON後 ready / 12棟中 投影12・pick12・実マウスクリックでパネル（補完建物・出典・高さ区分）12/12 成功, 失敗0, JSエラー0。
- 制約: これは補完レイヤー単体の隔離ページでの実データ描画。本体 `mission37g-osaka-24ward-mvp.html` では未実行（本体は publishable!==true の manifest を読まない＝権利ゲートが機能）。24区のうち実データ検証済みは住吉区の400m評価範囲のみ。12棟は「採用確定」ではなく provisional。
- 出力はすべて集計のみ。形状・ID・スクリーンショットは保存・公開していない（ランナー破棄で消える）。
- private release `livecity-3d-data`: CIトークン（この repo 限定のインストールトークン）では `repos/.../livecity-3d-data` が 404。404 は「存在しない」と「トークンに見えない private」を区別できない。過去 run mission108(2026-11-04 success)/mission94 は別途Secret経由で読めていた。権限は変更していない。住吉区の補完比較には公開データで足り、private は不要。

## WebGL初期化失敗（CesiumWidget構築エラー）の調査と診断フォールバック（2026-12-11）
- 事実: 本体 `new Cesium.Viewer`（Cesium 1.121.1）は try/catch なしで、WebGL不可だと Cesium 標準ダイアログのみで停止していた。
- 実Chrome158（SwiftShader）では通常条件で Viewer 生成成功（再現せず）。`--disable-3d-apis` で WebGL を無効にすると再現し、新しい診断パネルが表示された。
- 実機（ユーザー環境）の原因（GPU/ドライバ/ブラウザ設定/アプリ）は未特定。断定しない。
- 変更: 1回目失敗→WebGL1要求で1回再試行→失敗なら診断パネル（webgl2/webgl1可否・renderer・Cesium版・試行・エラー先頭）を表示し停止。成功時の挙動・座標・オプションは不変。
- 検証: `node tools/supplement/verify-webgl-fallback-browser.mjs`（A:WebGL有効=Viewer生成/パネルなし、B:無効=パネル表示。ok）。`tests/webgl-fallback-wiring.test.js` ほか97/97 pass。
- 未実施: 公開Vercel URLへのアクセス検証（CIから未実施）、実GPU、実データ補完表示（本件とは別）。
