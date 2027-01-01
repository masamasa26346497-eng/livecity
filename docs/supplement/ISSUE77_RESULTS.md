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

## 本体HTMLでの実候補12棟の非公開ローカル実表示検証（2026-12-11 / CI・loopbackのみ）

**基点**: `6514c16`（`claude/issue-77-20261211-1400`）。前回 run 48672896626 のブランチはリモートに存在せず、失われた成果コミットは無かった。
**取込**: 現ブランチに無かった PR66 head(`72308ca`) の `tools/lib/{local-overlay,citygml-footprint-recheck,plateau2025-jsonl-extract,plateau2025-source-adapter,cdp-browser}.js`、`public/supplement-layer/*`（高さ不明の当たり判定ポリゴン入り adapter）、`tools/supplement/local-overlay/*`、`local-overlay-server.mjs`、`verify-local-overlay-browser.mjs` と対応テストだけを `git checkout pr/66 -- <paths>` で取込（他は無変更・削除なし）。

### 実データ（CI再取得・前回 ba6e6b3 と同数）
PLATEAU 2025（G空間情報センターCKAN, 4メッシュ19187棟）+ Overture 2026-11-18.0 の住吉区評価bbox(400m): 候補948 → 新規候補12 → 元GML再照合後 12（除外0・5タイル）。12棟すべて高さ不明・`publishable=false`（license未確認）。

### 本体 `mission37g-osaka-24ward-mvp.html` 上の実測（実Chrome158 / Cesium 1.121.1 / ソフトウェアGL / 127.0.0.1のみ）
| 項目 | 結果 |
|---|---|
| 候補数 / 描画に渡した数(built) | 12 / 12（5タイル全読込、requests 6、failed 0） |
| 画面投影 / pick成功 | 12 / 12 |
| 実マウスクリック→本体パネル | 12/12。`stats.supplementClick.id` が狙った建物IDと一致 12/12、「補完建物（PLATEAU未収録の候補）」12/12、出典+データセット表示 12/12、「写真・住所を紐付けません」12/12、高さ不明表示 12/12 |
| ON/OFF | OFF: state=off・Primitive 25→20、再ON: state=ready・25に復帰 |
| JSエラー | 0（consoleに既知の towns-24.json 未接続メッセージのみ。補完と無関係・従来から） |
| 既存建物との重複（`check-overlay-overlap.mjs`、本体が読む旧住吉タイル35031棟のフットプリントに対し格子近似） | 重なり>5%: 0棟 / 重なり0: 12棟。最近傍の既存建物まで 0.12〜6.6m（隣接。分棟/合棟の疑いは判定していない） |
| 座標・地表ズレ | 候補は `znorth-neg-v1` のまま、既存建物と同じ meters-local。カメラ600m・pitch -90 で全12棟が画面内。地形/3D地表との高さズレ検証は**未実施**（輪郭は標高0のクランプ描画） |

### 発見した問題と根本原因（2件）
1. **ハーネスの待機不足**（`picked=0`→5/12）: 「候補へ移動」後はタイルが再評価され `loadedTiles` が一時的に0になる。`built>0` だけで待つと再構築前に pick して全滅。→ `loadedTiles>=manifestTiles` かつ inflight=0、さらに8フレーム描画まで待つよう修正。
2. **overlay独自クリックハンドラが本体のクリック処理に負ける**（実際の利用不具合）: 本体は LEFT_CLICK で補完以外を押すと `clickTown()` が町丁目ハイライトの Primitive を追加する。overlay の独自ハンドラは本体の後に走るため、ハイライトに pick を奪われ補完建物が選べなかった（実測: ハイライトを show=false にすると pick が復帰）。→ **本体自身の補完経路(SUP/`selectSupplementBuilding`)を非公開ローカル時にも使う**よう最小差分で変更。本体は先に pick するので町丁目選択に邪魔されない。
   - 本体HTML差分: `window.__lcLocalPrivateSupplement`（loopback確認サーバの `capture.js` だけが注入）があるときだけ `?supplement=1` なしでも SUP を非公開overlayへ接続し `localPrivateAllowUnpublishable` を渡す。公開/Previewには注入が無く従来どおり。adapter 側が loopback 以外では常に false。`publishable` ゲートは不変。
   - 回帰: `tests/supplement-main-local-private-wiring.test.js`（3件）。

### テスト
補完・PLATEAU2025・WebGL・mission219b/37g・shared-main の関連テスト 139 + 新規3 pass、fail 0、skip 0（fixture）。実Chrome実測は上表（実データ）。

### 未達・制限（成功扱いしない）
- 12棟は **provisional**（高さ不明・license未確認・`publishable=false`）。採用確定0。公開不可のまま。
- 実GPU未確認（SwiftShader）。公開Vercel上の実データ表示は不可（権利ゲートのため意図通り）。
- 実データ検証済みの区は住吉区の400m評価範囲のみ。24区の網羅ではない。
- 本体の `?wardgroups=1` 等フラグ併用・6地域切替下での補完表示、地形クランプ高さ、道路/河川との整合は未検証。
- 再現: `node tools/supplement/run-sumiyoshi-local-map.mjs --pr74-root . --no-serve --out-root <tmp>`（要 `uvx`）→ `node tools/supplement/verify-local-overlay-browser.mjs --pr74-root . --overlay-dir <tmp>/overlay --out <new.json>`。出力は集計のみ。

## 保留487棟の重複判定の安全基準（提案。**12棟へ自動昇格しない**）
実測（前回）: 保留487のうち396棟は「重なり95%以上かつ頂点偏差1cm未満」。同一建物の二重取り込み（Overture が PLATEAU を取り込んだ出典重複）の疑い。
1. **補完対象に昇格させない**のが既定。昇格条件は全て満たす場合のみ: (a) 元GML(2025)の建物ポリゴンと交差面積比<5%、(b) 既存IDの `matchedExistingIds` が空、(c) 出典が PLATEAU 由来でないことを `sourceRefs` で確認、(d) 目視/別証拠(航空写真等・権利許諾済み)の人手承認。
2. 「重なり≥95% かつ 頂点偏差<1cm」(396棟)は**重複確定として除外側**に倒す（Overture/PLATEAU は独立証拠ではない。同一ジオメトリの再配布）。除外は件数のみ記録し、昇格は不可。
3. 残り91棟（部分重なり: 分棟/合棟/位置ずれ）は「保留」維持。IoU 0.5–0.95 を分棟合棟、<0.5 を位置ずれ候補として区別し、**自動判定せず**件数だけ報告。判定には元GMLの建物単位属性(bldg:measuredHeight, gml:id)の突合が必要。
4. 高さ不明は押し出さず輪郭のみ（現行どおり）。license未確認は `publishable=false` のまま。
※ 396/91 の内訳は前回計測値の再掲で、今回の run では再計測していない（487の内訳は未再計測）。

## 住吉区全域・24区への分割処理計画（提案。今回は未実装）
- 単位: 2025 PLATEAU の3次メッシュ（約1km×1km）。住吉区 evaluation bbox 400m は4メッシュ=233.5MB展開。住吉区全域は概算で十数メッシュ（約1GB展開）、24区で約200〜300メッシュ。**実メッシュ数は source-lock を `planScanFromEval` に区bboxを渡して算出してから確定**（今回未算出）。
- 実行: メッシュ単位でバッチ（1ジョブ=最大8メッシュ/約0.9GB展開、`--max-mb` 上限付き）→区ごとに overlay を生成。メッシュ取得は無償・認証なし。有料API・追加課金なし。Overture は区bboxごとに1回（uvx、無償）。
- 上限: 1実行あたり取得 ≤1GB、Overture 1回/区、失敗は再試行しない（既存方針）。workflow 追加は権限上できないため、既存の実行入口は `run-sumiyoshi-local-map.mjs`（bbox 引数化が次の作業）。
- 出力は集計のみ・形状非公開。区ごとに候補/保留/新規/元GML再照合後/描画/クリックを別カウントで記録。

## 共通基盤 Issue #75 へ共有する契約（manifest/建物ID/座標のみ）
- 座標: `znorth-neg-v1`（meters-local。`x=東, z=北が負`）。変更しない。
- 補完建物ID: `supp:<source>:<source-uuid>`。既存PLATEAU建物の canonicalId(`bldg_*`) とは名前空間が別で衝突しない。
- manifest: `{tiles:[{file}], publishable:boolean, license, attribution...}`。`publishable!==true` は公開パスで読まない（loopbackの非公開確認のみ例外）。
- 本体との接続点は `connectSupplement({baseUrl})` と `selectSupplementBuilding()` のみ。R2/ロード設計は #75 側で、本Issueでは実装しない。

## 住吉区全域チャンク処理（実測。2026-12-12, CI上, 非公開・集計のみ）
親 `823dcb6`。**これは実データ測定だが、採用確定ではない（確定0・license未確認・全候補 publishable=false・高さ不明）。**

### 行政区境界の根拠・分割
- 境界: 国土数値情報 N03 2026（基準日 2026-01-01）の住吉区(27120)。`data/processed/osaka-city/boundaries/administrative-boundaries.json`（`boundaryDataStatus: official`、znorth-neg-v1）。区bbox = 135.486962,34.586154,135.523668,34.624912。
- 分割: 区ポリゴンと交差する3次メッシュ(約1km)単位=**15チャンク**（`tools/lib/ward-chunks.js`）。400m回帰bbox（135.4928,34.6047,135.4972,34.6083）は 1チャンク(51357329)に含まれ、回帰基準として別枠集計。
- オーバーラップ: 各チャンクは既存建物の走査帯（周辺2タイル=200m）を持つ。チャンク境界またぎ・区境またぎは「重心が区ポリゴン内」かつ `supp:<source>:<uuid>` の重複排除で処理。
- キャッシュ/上限: PLATEAU 2025 メッシュは共有キャッシュへ resume 取得（同一メッシュを再取得しない）。累計取得上限 `--max-total-mb`（既定1300）超過でチャンクを開始しない。失敗は再試行せず停止。`state.json` でチェックポイント。
- 入力固定: PLATEAU 2025（source-lock の ETag 検証付き）、Overture `2026-11-18.0`。

### 実行結果
| 項目 | 実測 |
|---|---|
| チャンク | 15中 **14完了 / 1 判定不能 / 失敗0 / 未実行0** |
| 判定不能 | 51357318（区西端の幅約50m細片。隣接メッシュがPLATEAU lock外で判定可能タイル0=`no-judgeable-area`）。**0件=新規なし、とは解釈しない** |
| PLATEAU 2025 取得 | 28メッシュ / 1187.92MiB 展開（lock記載。実取得・変換成功。全体約70〜110秒） |
| 変換済みPLATEAU建物（チャンク和、重複込み） | 110,623 |
| 区内Overture候補（重心が区内・400m回帰bbox外、**チャンク横断で一意化**） | **32,897** |
| ├ 既存PLATEAU一致 | 20,924 |
| ├ 保留 | 11,200（numerically-ambiguous-boundary 8,067 / no-existing-coverage 2,004 / partial-overlap-unclear 641 / possible-offset-of-existing 322 / threshold-borderline 142 / too-small 24） |
| └ 暫定新規（元GML再照合後も残った） | **773**（高さ不明 773相当、再照合で除外 0） |
| 400m回帰bbox（別枠） | 区内一意898: 一致425 / 保留461 / **暫定新規12** → 前回の「12」を**チャンク方式で再現（回帰OK）** |
| 区ポリゴン内マージoverlay（400m込み） | **785棟**（=773+12）。区外重心 2,796除外、id重複 7除外、チャンク複数出現ID 633（分類不一致10は保守側に倒す） |
- 区全域の新規候補 773（400m外）は、400m外の実測で**新しい領域**。ただし「保留11,200」の大半は境界数値あいまい（既存と同一形状の二重取込疑い）であり、**昇格・外挿していない**。旧400mの396/91を全域へ外挿していない。
- no-existing-coverage 2,004 は、lock外メッシュ(区の端)に接して既存側の走査が不完全な領域。新規扱いにせず保留。
- 未網羅: 51357318 チャンク（細片）の判定。区ポリゴン外は対象外。

### 本体HTML＋非公開overlay の実Chrome検証（チャンク 51357410 の overlay=118棟, loopback, Chrome158, ソフトウェアGL）
| 項目 | 結果 |
|---|---|
| overlayタイル取得 | 30/30 取得、失敗0 |
| 描画に渡した棟数（built） | **118/118** |
| JSエラー | 0 |
| ON/OFF | OFF=Primitive 20、再ON=50（ON時と同数）→ OK |
| 実マウスクリック（等間隔サンプル **6棟**。全件ではない） | 画面投影6、pick成功4、canvas到達2、本体パネル表示 **2/2**（ID一致2、「補完建物（PLATEAU未収録の候補）」2、出典2、写真・住所非紐付け2、高さ不明表示2）。残り2は本体UI(SPAN/DIV)が覆っていて到達不可、2は pick 不成功 |
| 全体 ok | **false**（サンプル6棟のうちクリック成功2。**クリック合格とは言えない**） |
- 24棟サンプルの初回実行は `Internal error`（pick走査がソフトウェアGLで過負荷と推定。原因は未確定）で中断。118全件クリックは30分超でも終わらず中止。
- 既存建物との重複・地表/道路河川の位置ズレは、このチャンクでは**未計測**（`check-overlay-overlap.mjs` は未実行）。wardgroups同時使用・実GPUも未検証。
- 区全域785棟を一度に重ねた描画は未実施（チャンク1つのみ検証）。

### 再現
`PATH=$HOME/.local/bin:$PATH node tools/supplement/run-ward-chunks.mjs --release 2026-11-18.0 --include-regression`（出力は `temp/ward-run/sumiyoshi/`。gitignore済み。`--dry-run` で計画のみ、`--chunks id,id` / `--max-chunks N` で段階実行）。検証: `node tools/supplement/verify-local-overlay-browser.mjs --pr74-root . --overlay-dir <chunk>/overlay --eval-bbox <chunk bbox> --max-targets 6 --out <new.json>`。
テスト: `tests/ward-chunks.test.js` 5件（公式境界のみ受理 / 15チャンク / 一意集計の保守側 / 区外・重複除外）。関連98件 pass・fail0・skip0（fixture）。

### 次の最小工程
1. 失敗/未到達クリック（UI被覆・pick不成功）の原因切り分け：被覆していないカメラ位置の選択、pick走査負荷の削減。
2. 残りチャンクの overlay を同方式で描画・クリック検証、`check-overlay-overlap.mjs` で既存建物との重複計測。
3. 保留のうち 8,067（境界あいまい）の再点検基準を適用した再分類（昇格しない）。
4. 他の23区へ: 区ごと N03 境界は同ファイルにあり、`--ward-code` と回帰bbox引数化で展開可。PLATEAU lockに無い区端メッシュは判定不能になる点に注意。`.github/workflows` は変更権限なし。

## Issue #77 次工程（クリック障害の切り分け・785棟全域の非公開表示）【実データ・実Chrome158・ソフトウェアGL・127.0.0.1のみ】
基点 8e2a5e9（このブランチは同SHAから開始）。`temp/` は新しいチェックアウトで空だったため、CI上で15チャンクを再実行して再現した（形状・ID・座標は temp/ のみ。コミット/artifactなし）。

### 再現（前回値と一致）
区内Overture一意 32,897 / 既存一致 20,924 / 保留 11,200 / 暫定新規 773、400m回帰bbox 一意898: 新規12。チャンク 14完了・判定不能1（51357318）・失敗0・未実行0。PLATEAU 2025 取得 28メッシュ 1187.92MiB、処理合計109秒。マージ overlay **785棟 / 208タイル**（区外重心 2,796・id重複 7 除外）。採用確定0、publishable=false のまま。

### 優先1: クリック障害の切り分け（hit test と pick の分離）
- 原因（実測）: 本体は canvas が1280x748の全幅で、**左の区リスト・右パネル・ミニマップ・（確認用）左下HUDが canvas の上に正当に重なる**。チャンク51357410の6標本・既存視点の再計測では、走査点のうち最前面が canvas だったのは 40点のみ、UIが覆っていた点 1,222点（SPAN/LABEL/DIVなど）、画面外 1,331点。**イベントが届かない不具合ではなく、視点が悪く標本がUIの下/画面外にあっただけ**。本体HTML・UIは変更していない（パネルを透過させると本来のUI操作を壊すため）。
- 修正（ハーネスのみ）: `verify-local-overlay-browser.mjs` に (a) pick前に `elementFromPoint` で hit test を行い、覆われた点は採用しない (b) スキップ理由を offscreen / occluded / pickMiss / timeout / other に分類して記録（ソフトウェアGLの時間切れは機能不具合と区別）(c) `--fly` で標本を真上300mの画面中央へ据える (d) `--per-target-ms`。
- 定量比較（チャンク51357410、等間隔6標本、同一ハーネス）:

| 条件 | pick成功 | canvas到達 | 本体パネル表示 | skipped内訳 |
|---|---|---|---|---|
| ベースライン（視点固定。前回報告） | 4/6 | 2/6 | 2/2 | — |
| 本ブランチ・視点固定（hit test込み再計測） | 2/6 | 2/6 | 2/2 | offscreen 2 / occluded 2 / pickMiss 0 / timeout 0 |
| 本ブランチ `--fly` | **6/6** | **6/6** | **6/6**（ID一致6・補完建物表記6・出典6・写真住所非紐付け6・高さ不明表示6） | すべて0 |

  ※ベースラインの pick 4/6 は覆われた点でも pick を数えていた。hit test込みでは 2/6 が正しい。JSエラー0。

### 優先2: 区全域785棟の非公開表示 — 実装の欠陥2件を発見・修正
区全域マージoverlay（run-ward-chunks の finalize 出力）は、これまで**本体のレイヤーで一度も読み込めていなかった**:
1. マージmanifestに `schema` / `tileSize` が無く、`enable()` が `manifest-schema` で失敗（0棟表示）。
2. マージタイルに `layer:'supplement'` が無く、`prepareTile` が全タイルを `tile-shape` で拒否（取得22/23失敗）。
→ `tools/supplement/run-ward-chunks.mjs` を修正（層の共通項目を引き継ぎ、タイルに layer/tileSize を付与）。`publishable:false` は変更なし。回帰テスト `tests/supplement-click-harness-wiring.test.js`（5件）。

修正後の実測:
- 全208タイルを本体レイヤーの `prepareTile` に通した結果: **208/208 受理、785棟受理、スキップ0**。うち高さ不明（輪郭のみ）**770**、高さ値あり15（Overture由来の高さ。確定値ではない）。
- 本体HTML＋loopback overlay（`--fly`、区全域785の層から等間隔24標本）: タイル要求23・**失敗0**、描画に渡した数（その視点での built）83、読込タイル16、JSエラー0。**標本24/24 が 投影・pick・canvas到達・実マウスクリック→本体パネル表示 まで成功**（ID一致24・出典24・補完建物表記24・写真住所非紐付け24）。skipped=0。
- ON/OFF: OFF=Primitive 20、再ON=36（ON時と同数）、state復帰 ready → OK。
- **範囲の限定**: 補完レイヤーは視点周辺のタイルだけ遅延取得するため、**785棟を同時に画面へ載せた描画ではない**。「785棟すべて描画/クリック済み」ではない（クリックは24標本=3.1%、全件ではない）。チャンク別の標本分布は未集計（等間隔のためチャンクごとの保証なし）。

### 優先3: 重複・道路・区境界
- `check-overlay-overlap.mjs`（785棟 vs 本体が読む旧住吉タイル35,031棟=PLATEAU2024由来、40x40格子近似）: **重なり>50%: 0棟 / >5%: 2棟 / 重なり0: 749棟**、最近傍の既存建物まで 0〜34.8m。重大な二重取込はなし。ただし >5% の2棟と最近傍≈0mの棟は未精査（分棟合棟かは未判定）。
- 道路・河川・地表との位置ズレ: **未計測**（代表地点の比較は未実施）。wardgroups併用・実GPU・既存建物のクリック回帰も未実施。
- 51357318（区西端の細片）: 必要メッシュ 51357308 は PLATEAU Osaka 2025 の lock(270 bldg) に無い。CKAN `plateau-27140-sakai-shi-2024`（堺市・2024年版・別年度）は存在するが、(1)当該メッシュが含まれるかは未確認 (2)基準年が異なり 2024→2025 差を補完候補と誤認する恐れ、のため**取得せず未判定のまま**。「0棟」とは扱わない。権限変更・迂回なし。
- 保留11,200は昇格していない。

### 再現コマンド
`node tools/supplement/verify-local-overlay-browser.mjs --pr74-root . --overlay-dir temp/ward-run/sumiyoshi/overlay-merged --eval-bbox 135.486962,34.586154,135.523668,34.624912 --max-targets 24 --fly --per-target-ms 90000 --out temp/verify/<新規>.json`

### Issue #75 向け共有（コード直接変更なし）
マージ補完manifestの必須項目: `schema:"livecity-supplement-layer-v1"`, `tileSize`, `coordinateConvention:"znorth-neg-v1"`, 各タイル `layer:"supplement"`。補完ID `supp:<source>:<uuid>`。`publishable` が true でない限り公開経路は読まない。

### 未解決
全域785の同時描画、既存建物クリック回帰、道路/河川/地表ズレ、wardgroups併用、実GPU、ライセンス公開条件、51357318 の判定、他23区。

## 復旧・小分け実行（2026-12-13 / ブランチ claude/issue-77-20261213-0518、基点 1d488f8）

### 前回 run 49049085483 の成果監査
- リモートに `claude/issue-77-20261213-0104` は**存在しない**（`git branch -r` で確認）。保存された成果は無く、推測せず `1d488f8`（claude/issue-77-20261212-1932）を固定基点に再開。
- 401 はコメント更新（post-run）段階。Actions success は結果保存の成功を意味しない。今回は**コミットとpushを先に行い**、その後にコメント更新した。Secrets/権限は変更していない。

### (B) 位置整合（実データ・住吉400m・`check-overlay-alignment.mjs`）
再取得: PLATEAU2025+Overture 2026-11-18.0 から候補12棟（再照合除外0。前回同数）。比較対象は本体が読む `mission37c-layers/osaka-sumiyoshi-9tile` の道路と、同bbox内の既存PLATEAU建物(旧住吉タイル)900棟。同一変換 znorth-neg-v1、補正なし。
| 指標 | 補完12棟 | 既存PLATEAU 900棟 |
|---|---|---|
| 重心→最寄り道路中心線 p10/p50/p90/max (m) | 5.9/12.6/24.8/27.3 | 5.6/10.3/19.4/51.9 |
| 外周が道路帯(公称半幅)に触れる | 0/12 | 41/900 (4.6%) |
- 補完は既存と同程度に道路から離れており、道路帯へ食い込む棟は無い。一律ズレの兆候は見えない（ただし12棟でサンプルは小さく、位置誤差を m で確定したものではない）。
- **河川は未検証**: この400m内に水路線が0本（`waterLinesUsed:0`）。河川付近の地点は未測定。
- 未検証: 地表クランプ高さ/画面投影上のズレ、LOD切替、wardgroups=1、区境界付近。

### (A) 既存建物クリック回帰（実Chrome158・ソフトウェアGL・loopback・`verify-existing-click-regression.mjs`）
本体は起動時に既存建物を表示しない（区選択が必要）。ハーネスは建物区セレクタで住吉区(27120)を選び、本体自身の経路で既存PLATEAU 3D Tilesを読み込んでから実マウス(CDP)でクリック。
| フェーズ | 狙った既存建物クリック | 選択ID一致 | パネルID一致 | 補完クリック状態が立たない | 空クリックのJS例外 |
|---|---|---|---|---|---|
| 補完ON | 5 | 5 | 5 | 5 | 0 |
| 補完OFF | 5 | 5 | 5 | 5 | 0 |
| 補完再ON | 5 | 5 | 5 | 5 | 0 |
- 15/15 成功、JSエラー0、レイヤー状態 ready→off→ready。skipped 0。UIに覆われた格子点(約90)は走査から除外（成功に数えない）。
- 範囲: 1フェーズ5棟のみ（全棟ではない）。駅/町名クリックの回帰、wardgroups併用は未実施。補完12/12クリックの再実行は今回していない（前回 `1d488f8` の 24/24 を維持と扱い、再測定はしていない）。
- 発見: 既存建物が未ロードのままだとクリック回帰は計測不能（初回2回は pickable=0）。ハーネスを修正済み。

### 未判定（明示）
- 重なり>5%の2棟、西端チャンク 51357318: 未判定のまま（今回は再実行していない）。
- 785棟/208タイル・24/24は前回結果の維持。今回の再取得は400mのみ（1GB超の再取得なし）。
- 次の最小実験: 河川に近い地点（waterways.json の線から50m以内）をbboxに取り、同ツールで河川距離を測る。

### 再現コマンド
`node tools/supplement/run-sumiyoshi-local-map.mjs --pr74-root . --no-serve --out-root temp/local400` → `node tools/supplement/check-overlay-alignment.mjs --overlay-dir temp/local400/overlay --layers-dir public/mission37c-layers/osaka-sumiyoshi-9tile --buildings-dir public/map-data/osaka-city/buildings/osaka-sumiyoshi --eval-bbox 135.4928,34.6047,135.4972,34.6083 --out temp/verify/<新規>.json` / `node tools/supplement/verify-existing-click-regression.mjs --pr74-root . --overlay-dir temp/local400/overlay --step 60 --out temp/verify/<新規>.json`

## 河川付近の位置整合＋チャンク別ブラウザ検証（2026-12-13 / ブランチ claude/issue-77-20261213-0624、基点 409e65a）

### 再現
15チャンクを再実行（`run-ward-chunks.mjs --release 2026-11-18.0 --include-regression`、152秒）。マージoverlay **785棟**・前回同数。採用確定0、`publishable=false` 不変。

### P0 河川（本体が実際に読む `mission37c-layers/osaka-sumiyoshi-9tile/waterways.json` の線12本＝細江川ほか）
- `select-river-sites.mjs`（新規）: 785棟のうち河川線から **50m以内 18棟 / 150m以内 57棟**（中心距離の中央値 50m以内群=30.4m）。5地点（200m格子）に分布。
- `check-overlay-alignment.mjs`（河川指標 within50m/within20m を追加。候補は評価bbox内のみ集計に修正）で、河川沿い範囲（local x -3300..-1500, z -900..-300）を同一指標で比較。znorth-neg-v1・補正なし:
| 範囲 | 補完棟 | 既存PLATEAU棟 | 補完 重心→道路 p50/p90 | 既存 p50/p90 | 補完 河川50m内/20m内/外周が河川線に触れる | 既存 同 |
|---|---|---|---|---|---|---|
| 西 | 15 | 509 | 10.6/72.9 | 9.4/22.2 | 5/2/0 | 201/71/0 |
| 中 | 16 | 955 | 10.7/23.5 | 9.2/20.4 | 3/1/0 | 253/86/2 |
| 東 | 27 | 822 | 13.8/25.8 | 12.6/22.3 | 9/2/0 | 264/89/8 |
| 全体(重複を含まない和) | 107 | 4695 | 13.2/27.8 | 10.5/22.2 | 18/5/0 | 847/280/11 |
- 補完は河川線への最短距離 9.1m 以上で、河川線に食い込む棟は0。既存PLATEAUは11棟が河川線に触れる（河川線データの精度か既存建物側のずれ。本調査では原因未判定）。
- 西範囲の補完p90=72.9m は道路から離れた1〜2棟（外れ値）で、一律ズレではない。ただし補完18棟のサンプルであり、**位置誤差をmで確定した値ではない**。
- 未検証: 画面投影上の視覚的ズレ、地表クランプ高さ、LOD切替、wardgroups=1、河川 `area`（池）との関係、道路・河川データ自体の精度。

### P1 14チャンク別 実Chrome158・本体HTML・loopback（`verify-local-overlay-browser.mjs --fly`、ソフトウェアGL、実データ）
各チャンクの評価bboxで、マージoverlay785棟の層から**チャンクにつき3標本**を実マウスクリック。
- 14/14チャンクが ok=true、JSエラー0。標本 **42**: 投影42・pick42・canvas到達42・本体パネル42（補完建物表記42、ID一致42、写真・住所非紐付け42）。skipped 0（offscreen/occluded/pickMiss/timeout/other とも0）。
- タイル取得: 全14視点の要求合計323、failed 0（視点間の重複を含む延べ数。208タイル中の「実走査した一意タイル数」は未集計）。1視点あたり約16タイルを遅延ロード。
- レイヤーON/OFF/再ON: 14/14 で OFF→Primitive 20、再ON で ON時と同数に復帰。
- 51357318（判定不能）は未実施。範囲の限定: 標本は1チャンク3棟（計42棟=785棟の5.4%）。全件クリックではなく、**785棟の同時描画ではない**（遅延描画）。既存建物クリック回帰は前回 15/15 を維持（今回再測定していない）。
- 各視点で既存建物タイル取得に http4xx/5xx が十数件あり（既存3Dタイル側の未収録範囲と推定、補完層の failed とは別、原因未精査）。

### 未判定・保留（変更なし）
- 重なり>5%の2棟: 保留のまま（分棟合棟疑い、昇格・公開しない）。51357318: 未判定（51357308 が lock 外。堺市2024は無条件に混ぜない）。保留11,200は昇格しない。
- 実GPU、wardgroups併用、他23区、ライセンス公開条件は未着手。

### 再現コマンド
`node tools/supplement/select-river-sites.mjs --overlay-dir temp/ward-run/sumiyoshi/overlay-merged --layers-dir public/mission37c-layers/osaka-sumiyoshi-9tile --within 50 --out temp/verify/<新規>.json` / `check-overlay-alignment.mjs --overlay-dir temp/ward-run/sumiyoshi/overlay-merged ... --eval-bbox <河川沿いlon/lat> --out temp/verify/<新規>.json` / チャンク別: state.json の evalBbox を `verify-local-overlay-browser.mjs --eval-bbox ... --max-targets 3 --fly` に渡す。

## 河川近接18棟の画面検証＋既存3Dタイルの4xx/5xx切り分け（2026-12-13 / ブランチ claude/issue-77-20261213-1004、基点 8d3bbf0）

### 再現
CIで15チャンクを再実行（115秒）。マージoverlay **785棟**（前回同数）。採用確定0、`publishable=false` 不変。51357318 は判定不能のまま。

### P0 河川50m以内の補完18棟（実データ・実Chrome158・本体HTML・loopback・ソフトウェアGL。`verify-river-sites-browser.mjs`）
各棟について、河川最近点との中点の真上150mへ移動→投影・河川描画の読み戻し→棟の真上へ移動→pick→実マウスクリック。`znorth-neg-v1`、補正なし。
| 項目 | 結果（分母18） |
|---|---|
| 訪問 / 画面投影 / 画面内 | 18 / 18 / 18 |
| 河川最近点の周囲(±4px)に本体の河川線色(青系)が描画されている | 18/18 |
| 投影距離比（実測px距離 ÷ 実距離m×px/m） min / p50 / max | 0.9928 / 0.9956 / 0.9983 |
| pick / canvas到達 / 本体パネル(補完建物・出典) / ID一致 | 18 / 18 / 18 / 18 |
| skipped（offscreen/occluded/pickMiss/timeout/other） | 0/0/0/0/0 |
| JSエラー | 0 |
- 河川線までの距離は 9.1m〜(p50=30.4m)。**投影比は0.993〜0.998**で、建物と河川の相対位置が本体の画面上でも実距離どおり（誤差0.2〜0.7%）。一律平行移動の兆候なし（補正もしていない）。
- 比がわずかに1未満なのは透視投影と地表高さ0での近似によるもので、位置誤差mの確定値ではない。
- **未判定**: 河川線の幅(公称4.5〜6px線)・OSM精度では「接地/河川との前後関係」は確定できない。補完は高さ不明（輪郭のみ）のため建物の立体としての接地は測れない。河川 `area`(池)、地表クランプ高さ、LOD切替、wardgroups=1 は未検証。

### P1 既存3DタイルのHTTP 4xx/5xx（種別別集計。実Chrome・loopback）
補完overlayと既存系を種別ごとに数えた（`verify-river-sites-browser.mjs` / `verify-existing-click-regression.mjs` の `network`）。住吉区を選択して既存建物を読み込んだ回の内訳:
| 種別 | 要求 | 4xx/5xx | 内容 |
|---|---|---|---|
| 補完overlay(`/__lc_data/`) | 195 | 0 | |
| 道路・河川レイヤー | 12 | 0 | |
| 既存3D tiles/建物 | 13 | 1 | `ext-3dtiles/index.json` 404 |
| その他静的 | 61 | 4 | `mission145-data/towns-24.json` 404、`towns-24.local.json` 404、`stations-24.local.json` 404、`favicon.ico` 404 |
| 外部 GSI `xyz/blank/z/x/y.png` | 43 | 15 | 404 |
- **既存の建物3Dタイル自体の4xx/5xxは0件**。前回の「十数件」の正体は上記の合計（GSI blank地図タイル 11〜15、ext-3dtiles/index.json 1、towns/stations/favicon 3〜4）。
- 原因の区別:
  - `ext-3dtiles/index.json`: リポジトリの `public/` に存在しない（PC/CIで生成する共通基盤の配信物）。本体は null として扱う（`?shared=1`/ext45 を使わない既定では不要）。**データ未配置**であり、ダミーで成功扱いしていない。
  - `towns-24.json`: `public/mission145-data/` に `stations-24.json` はあるが `towns-24.json` が無い（町名レイヤーが「未接続」表示になる。生成手順は本体のエラーメッセージ記載の `mission145-build-towns.cjs`。e-Stat ZIP が必要）。**データ未配置**。補完の成否とは独立。
  - `*.local.json`: localhost専用の任意の優先ファイル。無ければ公開版へフォールバックする設計で、不具合ではない。
  - GSI `blank`: 国土地理院の白地図タイルのうち、配信範囲外（海上等）のズームレベルで404を返す。外部サービスの仕様で、リポジトリ側の修正対象ではない（最大14ズームまで指定）。補完overlayの成功では隠していない（種別を分けて計上）。
- 修正が必要なコード/パス不具合は見つからなかったため、本体HTMLは無変更。

### 回帰（実Chrome・実データ）
- 既存建物クリック 補完ON/OFF/再ON: 5/5, 5/5, 5/5 = **15/15**（選択ID一致・パネルID一致・補完状態が立たない、JSエラー0）。
- 14チャンク42/42・785棟/208タイル契約: コード変更なし（今回は再測定していない。維持）。

### 未判定・未達（変更なし）
- 重なり>5%の2棟、51357318、保留11,200: 未判定のまま。実GPU、wardgroups併用、他23区、ライセンス公開条件は未着手。
- 次の最小工程: 河川areaとの関係、wardgroups=1併用での補完表示、`towns-24.json` の生成（町名クリック回帰の前提）。

### 再現コマンド
`node tools/supplement/run-ward-chunks.mjs --release 2026-11-18.0 --include-regression` → `node tools/supplement/verify-river-sites-browser.mjs --pr74-root . --overlay-dir temp/ward-run/sumiyoshi/overlay-merged --layers-dir public/mission37c-layers/osaka-sumiyoshi-9tile --out temp/verify/<新規>.json` / `node tools/supplement/verify-existing-click-regression.mjs --pr74-root . --overlay-dir temp/ward-run/sumiyoshi/overlay-merged --step 60 --out temp/verify/<新規>.json`

---

## 追記（2026-12-13 / wardgroups・町名・重複候補・51357308・ライセンス判定資料）

基点 `f07cf52`。座標・形状・ID・町名の全文リストは含まない（集計のみ）。`publishable=false`、採用確定0は不変。

### 再現
`uvx` が CI に無かったため `pip install --user uv`（無償）で導入し、15チャンクを再実行: **14完了 / 判定不能1(51357318) / 失敗0**、マージoverlay 785棟・208タイル（前回と同数）。

### 1. `?wardgroups=1` と補完（実Chrome158・ソフトウェアGL・loopback・実データ）
`verify-river-sites-browser.mjs --wardgroups 1 --within 1e9 --stride 60`（補完を12棟サンプル）。
- 初回は地域グループの解決に失敗し、グループ未選択のまま走った（`groupId=null`）。その結果は**wardgroups選択の検証には使えない**ため破棄し、ハーネスを修正（DOMの `button[data-group]` から住吉区グループを解決）。
- 修正後: 住吉区を含むグループを選択でき、状態 `done`、補完 `ready`。補完 12/12 が pick・canvas到達・本体パネル(ID一致12)まで成功、JSエラー0、skipped 0。
- **未検証**: グループ選択後に本体が読み込んだ区は 0（`loadedWards=0`、`firstBuildingMs=null`）。この配布物には wardgroups 用の区別3Dタイル群が無く、wardgroups 下の既存建物・道路河川・区切替は**実行できていない**。「wardgroups併用で既存建物と共存」は未達。
- `?shared=1`（#75共通基盤）との完全接続は未実施（`ext-3dtiles/index.json` 未配置のまま）。#75のブランチには触れていない。

### 2. 町名表示
- `towns-24.json` が404の原因: 生成物が未コミット/未配置。生成経路は既存（`tools/download/estat-town-boundaries.js` → `tools/mission145-build-towns.cjs`）。
- 出典: e-Stat 令和2年国勢調査 小地域（町丁・字等）境界データ 大阪府（統計GIS、`dlserveyId=A002005212020`）。ZIP 7,179,528 bytes、sha256 `e8cede9a…a3a351`。**この環境で実際に取得**し、`towns-24.local.json` を生成（1,905町丁・24区、他市除外7,030、座標系 znorth-neg-v1）。生成物は `public/mission145-data/*.local.json` として gitignore 済みで**コミットしていない**。生成ツール・スキーマは既存。
- 実Chrome（`tools/supplement/verify-towns-browser.mjs`）:

| 項目 | 結果 |
|---|---|
| 本体のマウント | 1,905町丁 / 23区（住吉区は37D側で別処理） |
| 住吉区 実マウスクリック | 8クリック中 **パネル表示7、名称が期待の町名と一致7**、1件はパネル不開（未精査。住吉区の町ポリゴンは101/104のみ形状あり） |
| パネル名が生成データに無い | 0 |
| 他区ラベル（高度1500m） | 平野区 18枚・阿倍野区 22枚で、表示名はすべて生成データ内（架空名0）。**東住吉区は表示0枚（tier=ward）で未確認** |
| JSエラー | 0 |
- 重要: 住吉区の町ポリゴンは `geometryStatus: legacy-unverified`（HTML由来の暫定形状）のまま。e-Stat生成データは**ラベル点のみ**で境界は再配布しない設計。
- 他区の町ラベルは pick 対象外（設計）のためクリック不可。ハーネス全体の `ok=false`（東住吉区0枚・1クリック不開のため）。合格扱いしない。
- 未検証: 駅名/施設ラベルとの回帰、e-Stat統計GIS固有の利用条件原文（下記）。

### 3. 重複候補の判定（`tools/supplement/analyze-overlap-candidates.mjs`、PLATEAU2025元GML由来 `existing-2025` と旧2024住吉35,031棟、同一座標 znorth-neg-v1、格子60×60）
- 785候補のうち、重なり>5%: 2024比 **1棟**、2025比 **1棟**（前回「2棟」は40×40・bbox近傍の近似で、今回の精査で1棟に。>50%は0）。
- その1棟: 理由コード `partial-overlap-shape-approximation-suspect`（2025既存と部分重なり、図形近似/分棟合棟の疑い）。→ **保留（採用しない）**。
- 最近傍が1m未満（接する）: 2024比 153棟 / 2025比 155棟 → すべて `adjacent-touching-hold`（共有壁・分棟の疑い。確定できないため保留推奨）。
- 実際の隔離（overlayからの除外）は未実施。`decision` は `recommend-hold` のみ。保留11,200は昇格していない。
- 再現: `node tools/supplement/analyze-overlap-candidates.mjs --overlay-dir temp/ward-run/sumiyoshi/overlay-merged --old-dir public/map-data/osaka-city/buildings/osaka-sumiyoshi --chunks-dir temp/ward-run/sumiyoshi --out temp/verify/<新規>.json`。テスト `tests/supplement-overlap-classify.test.js`（5件）。

### 4. 51357318 / 51357308
- メッシュ算術で 51357308 = lon 135.475–135.4875, lat 34.5833–34.5917。住吉区N03ポリゴンの格子サンプル(200×200)では**区の面積が0**（区の外側＝南の大和川・堺市側）。51357318 も同サンプルで0（区は幅約50mの細片）。
- 大阪市2025のCKAN(`plateau-27100-osaka-shi-2025`)に 51357308 は無い。堺市は**2024年版のみ**を確認（2025版は検索で未検出）。版・行政境界が違うため混合しない。
- 結論: 判定に必要な隣接コンテキストが無く **unknown のまま**。「0棟」ではない。**取得可能な同年の無償公式データは確認できていない**。

### 5. データ層の権利・出典（判定資料。採用/公開の判断はユーザー）
| 層 | 権利者・条件（確認できた範囲） | 公開ゲート上の扱い |
|---|---|---|
| PLATEAU 大阪市2025 | 国土交通省。CKANのlicenseは「PLATEAU Site Policy 『3.著作権について』に拠る」。サイトポリシーはクレジット表記のうえ複製・再配布・加工・商用利用が可能（政府標準利用規約/CC BY 4.0等）。加工時は加工した旨の記載が必要、国が作成したかのような公表は禁止。https://www.mlit.go.jp/plateau/site-policy/ ・ https://www.geospatial.jp/ckan/dataset/plateau-27100-osaka-shi-2025 | 出典表記と加工表記が必須。個別法令の制約有無は未確認 |
| Overture buildings 2026-11-18.0 | Overture公式の帰属ページは Buildings テーマを **ODbL** とし、由来ごとに OSM(ODbL・© OpenStreetMap contributors)、Microsoft(ODbL)、Google Open Buildings(CC BY 4.0)、Esri Community Maps(CC BY 4.0)、Zenodo 8174931(CC BY 4.0)等を併記。https://docs.overturemaps.org/attribution/ ・ https://opendatacommons.org/licenses/odbl/ | **ODbLの継承（派生データベースの公開条件）が候補の公開可否の主論点**。各候補の `sourceDatasets` は zenodo:8174931（CC BY 4.0）だが、候補ごとの個別ライセンス確認と、リリース2026-11-18.0に対する帰属ページ原文の再確認は未完。法務判断が必要 |
| 既存 大阪2024 LOD1 | PLATEAU大阪市2024由来（source.json）。上記PLATEAUポリシーに準ずると想定されるが、**2024版の個別条件は未記録（未確認）** | 比較用のみ。補完層には含めない |
| 国土数値情報 N03 | 国土交通省。サイトの総則では著作権は国交省に帰属、権利表記が無い限り公共データ利用規約(PDL1.0)、データごとの条件は個別ページを優先。出典例「国土交通省国土数値情報ダウンロードサイト」、加工時は加工した旨を記載。https://nlftp.mlit.go.jp/ksj/other/agreement.html | **N03個別ページの使用許諾条件は未取得（未確認）** |
| e-Stat 小地域境界(統計GIS) | e-Stat利用規約: 政府標準利用規約2.0準拠・CC BY 4.0互換・商用可、出典と加工の旨を記載。https://www.e-stat.go.jp/terms-of-use 。ただし**境界データ（統計GIS）固有の「統計地理情報システムの利用について」は未取得**。町名生成物は座標付きの派生物のためローカルのみ保持 | 公開前に統計GIS固有規約の確認が必要 |
- 公開ゲート条件（現行どおり維持）: `licenseVerified=true` かつ `license≠unknown` かつ attribution 非空、候補が人手承認済み、高さ区分が明示、の全てを満たすまで `publishable=false`。今回はこれらを満たす根拠が揃っていないため**変更なし**。
- 上表は公式ページの要約であり、法的助言ではない。原文リンクで最終確認が必要。

### 未達（成功扱いしない）
wardgroups下の既存建物/区切替/道路河川、`?shared=1` 接続、東住吉区の町ラベル、町クリック1件の不開原因、2025のID対応、785棟の全件表示/クリック、51357318の判定、他23区、実GPU、ライセンス確認の完了。

---

## 2026-12-15 住吉区再検査と24区棚卸しの自動化(基点 `4ed30dc` = claude/issue-75-20261214-2315、作業ブランチ claude/issue-77-20261215-2140)

### A. 住吉区 実データ検査(CI・実Chrome158・ソフトウェアGL・loopback。集計のみ。形状/ID/座標/スクショは非保存・temp/ は gitignore)
- 15チャンクを再実行(123秒): 区内マージ overlay **785棟**(前回同数)、区外重心 2,796・id重複 7 を除外、`publishable=false`、採用確定 0。51357318 は前回同様 unknown(必要メッシュ 51357308 が PLATEAU 大阪2025 lock 外)。
- 既存建物クリック回帰(補完 ON/OFF/再ON、本体 mission37g、実マウス): 5/5 + 5/5 + 5/5 = **15/15**(選択ID一致・パネルID一致・補完状態が立たない、skipped 0、JSエラー 0)。補完ON時に既存建物と補完が同一sceneにある状態での測定。
- 補完クリック(785棟から等間隔24標本、`--fly`): 投影24/pick24/canvas到達24/本体パネル24(出典24・高さ不明表示24)、skipped 0、タイル要求23・失敗0、JSエラー0。**785棟の同時描画・全件クリックではない**。
- 未実施: cold 5回の再測定、FPS/速度(実GPU不在)、パン/ズーム連続、Windows 実GPU。**headless の結果を実GPU合格とは扱わない**。

### B. 24区の既存ローカル資産の読取専用・自動棚卸し(CIからユーザーPCは直接読めない)
- 実PCの構成は `<root>/sumiyoshi-a1` と `<root>/pc23/<ward>-a1`(1段ネスト)。従来の `tools/shared-city/inventory-local.mjs` は root 直下だけを走査しており **pc23 配下を見落としていた**。修正: `pc23` を深さ1で走査、ward id を `osaka-<ward>` に正規化、tileset.json が無い区は件数のみ `emptyWardDirs` と `gaps` に出す(消失とは断定しない)。件数は tileset extras、無ければ build-report totals から取る。
- launcher(`start-livecity-private.cmd` → `tools/shared-city/start-private.mjs`)が起動時に `%LOCALAPPDATA%` の既知3フォルダを**自動で**棚卸しし、`logs/ward24-inventory.json`(匿名・ローカルのみ)と1行サマリを出力。失敗しても起動は継続。手動 PowerShell は不要。移動・書換え・送信なし。
- テスト: `tests/shared-city-inventory-nested.test.js`(3件、fixture)と `shared-city-foundation` が pass。

### C. 24区 区別状況表(出所を区別。「実在/部分/未検証」)
| 区分 | 区 | 根拠 |
|---|---|---|
| repo実測・限定3DTiles(5区 29,359棟) | 住吉 10,546 / 西 3,893 / 北 2,698 / 中央 5,629 / 天王寺 6,593 | WARD24.md(測定)。区全体ではなくメッシュ単位 |
| repo内 JSON PoC のみ(2区) | 東住吉 / 平野 | WARD24.md |
| repo内未確認(17区) | 都島・福島・此花・港・大正・浪速・西淀川・淀川・東淀川・東成・生野・旭・城東・鶴見・阿倍野・住之江・西成 | **CIから見えないだけで、存在しないとは断定しない** |
| ユーザーPC報告(23区・539,182棟、2024由来、source/build/verify 全ok) | pc23 配下 | 2026-12-10 の実PC inventory(ユーザー提供)。**CIでは再検証不能**。住吉 `sumiyoshi-a1` は当該時点で空/別構成(未特定) |
- 旧 root 574,213 と区分類後 574,112 は別母集団として混同しない(INTEGRATION_PLAN.md)。539,182 は23区分のみで、24区完成数・補完数ではない。

### D. 補完の区別状況
- 補完の実データ測定は **住吉区のみ**(候補 785 暫定、採用 0)。他23区は未着手で、785棟は他区へコピーしていない。
- 23区展開には区別の PLATEAU 2025 メッシュ取得(住吉全域で 28メッシュ/1.19GiB)と Overture 取得が要る。`run-ward-chunks.mjs` は N03 の区コードで動くが、回帰 bbox が住吉固定のため `--ward-code` 引数化が次の最小工程(今回は未実装)。
- 未検証区のUI表示(「未確認」表示)、24区 区index の本体への段階接続は今回未実装。偽建物での補完はしていない。

### E. 未達(完了とは称さない)
24区の実データ検証は 0区完了(住吉区のみ部分検証)。実GPU・Windows実機の速度・wardgroups 下の既存建物・51357318・保留11,200・ライセンス確認は未了。

## 2026-12-16 5区の本体(mission37g)実接続 実測(基点 `94515f5` → 作業ブランチ claude/issue-77-20261216-0415)

### 実行不能だった原因(ハーネス側の欠陥3件。本体HTMLは無変更)
1. 区セレクタ `#sel-bldg-ward` の option は非同期構築(今回の実測で約18秒後)。待たずに選ぶと `no-option` となり buildingState が `none` のまま。→ option 出現を待つ。
2. 走査コードのテンプレート文字列に `STEP` が未展開で ReferenceError。さらに旧コードがエラーを握り潰して「候補0」と見えていた。→ `${STEP}` に修正、エラーは `scanError` に記録。
3. pick 走査が 24px 格子×20回で SwiftShader では15分でも終わらなかった。→ 既定 72px・最大6回、区ごとに `.partial` 途中保存と stderr 進捗ログ。
- 既存本体に `?wardgroups=1` は不要。**既定フラグ**で、区セレクタ選択だけで本体自身の経路が各区 tileset を読む(`ext45` index 経由)。

### 5区 実測(実データ=repo実在の限定3D Tiles(PLATEAU2024由来)、Chrome158、headless SwiftShader=**実GPUではない**、loopback、集計のみ)
集計JSON: `docs/supplement/ward5-main-e2e-aggregate.json`(ID・座標・形状・画像なし)。再現: `node tools/shared-city/ward5-main-e2e.mjs --out <新規.json> --clicks 5`(約3分)。
| 区 | tileset棟数(部分) | 本体状態 | 可視建物数 | pick候補 | 実クリック成功/試行(選択ID一致・パネル一致) | 位置ゲート(葉中心が区ポリゴン内) |
|---|---|---|---|---|---|---|
| 住吉 27120 | 10,546 | ready | 3,532(視点内) | 38 | 5/5 | 9/9 pass |
| 中央 27128 | 5,629 | ready | 5,569 | 52 | 5/5 | 15/15 pass |
| 北 27127 | 2,698 | ready | 2,698 | 30 | 5/5 | 12/13 **fail** |
| 西 27106 | 3,893 | ready | 3,893 | 29 | 5/5 | 15/15 pass |
| 天王寺 27109 | 6,593 | ready | 6,593 | 43 | 5/5 | 12/12 pass |
- 合計: クリック 25/25、JSエラー 0、致命エラー無し。ネットワークの 4xx は loopback の 4件のみ(`towns-24.json`・`towns-24.local.json`・`stations-24.local.json`・favicon、いずれも既知の未配置/任意ファイル。建物 tile の失敗は 0)。
- 北の位置ゲート fail: 外れた葉1枚は区境界から約26m、葉bbox 485×373m。bbox中心判定では境界タイルで外れうるため**座標ズレの証拠とは断定しないが、ゲート基準は緩めず fail のまま記録**。より適切な基準(bbox と区ポリゴンの交差)は次工程。
- `visibleBuildings` は「視点で可視になった棟数」であり区全域ではない。限定 tileset(メッシュ単位)なので**区全体の完成ではない**。
- 区切替(連続)、道路・河川との距離(住吉以外は repo に roads/waterways 無し→未計測)、実GPU、FPSは**未検証**。

### local-wards(PC 23区の読取専用採用)
- `tests/local-wards.test.js` 3/3 pass(fixture: pc23ネスト検出、件数不整合・区コード不一致・verify失敗・glb無しは不採用、入力ディレクトリ不変、絶対パス非出力、採用区のみ `/ext-3dtiles/<ward>/` で配信・未採用404・パストラバーサル拒否)。
- **実PCデータでの実測は不可**(CIからPCは読めない)。launcher 実行時に `logs/ward24-inventory.json` へ匿名結果が出る設計。本ラウンドでは local-wards 経由の実Chrome描画は未実施。
- 785棟のローカル表示経路は変更していない(`94515f5` は serve-main に `localWards` 無指定時の挙動不変の追加のみ)。

### 401(コメント更新失敗)について
`GET /issues/comments/... 401 Bad credentials` は GitHub 側の Claude Code app トークンの認証失敗で、Webアプリ/本パイプラインのバグではない。Secrets・workflow・権限は変更していない。成果は先に commit/push して保持し、コメント更新は再試行ループにしない。

---

## 2026-12-16 24区完成に向けた第1回(基点 7b583d5、ブランチ claude/issue-77-20261216-0503)

**24区のうち実データで全項目検証が完了した区: 0**(`wardsVerifiedComplete=0`)。以下は部分実測であり、24区完成ではない。

### (b) 位置ゲートの形状判定化(基準の緩和ではなく置換)
- 旧: 葉region**中心**が区ポリゴン内。境界を跨ぐタイルは中心が区外になり得る(北区 12/13、境界から約26m)。
- 新: 葉region**bbox が区ポリゴンと交差**(角が内側/ポリゴン頂点がbbox内/辺が交差)。交差しない葉が1枚でもあれば fail。旧指標は `centerInside/centerRatio` として併記し、離れている場合は `disjointLeaves/maxDisjointM`(m)で記録する。
- 実リポジトリの5区(住吉/西/北/中央/天王寺)に新ゲートを静的適用(ブラウザ不要): **5区すべて pass**(`docs/supplement/ward24-manifest.json` の `repoTiles.sets[].positionGate`)。北区の「外れ」葉は bbox が区に掛かっていた。座標ズレの検出能力は維持(離れた bbox は fail。fixture テスト `tests/ward-position-gate.test.js` 5件)。
- これは「タイルが区の範囲に置かれている」ことの確認で、道路・河川との位置整合ではない(5区の roads/waterways は住吉以外 repo に無く、未測定)。

### (c) 24区の匿名 manifest
`node tools/shared-city/ward24-manifest.mjs --out <新規.json> [--local-wards logs/ward24-local-wards.json]` → `docs/supplement/ward24-manifest.json`。区ID/区コード/件数/状態コード/チャンク・メッシュ数のみ。座標・形状・ID・絶対パスなし。値は measured / reported / missing / not-measured を区別。
- repo に3D Tilesがある区: 5(計 29,359棟、測定)。ユーザーPCの区: CIでは `not-checked-in-ci`(launcher の `logs/ward24-local-wards.json` をマージして初めて実測になる。ここが唯一の人手が必要な検査)。
- 補完チャンク計画(オフライン, N03公式境界, PLATEAU2025 lock照合): 24区合計 459チャンク。lock外メッシュを含むチャンクは `chunksMeshesPartialInLock` / `chunksNoMeshInLock` に分離(未判定を0棟と扱わない)。**実行済み 住吉14+東住吉3(下記)のみ**。

### (a) 23区ローカル資産の自動配信
`start-private.mjs` が既に起動時に `local-wards`(検証→採用→loopback配信、読取専用)を自動実行する(前回 94515f5)。今回は変更なし。実PCでの実測は未実施(fixture 3/3のみ)。

### (d) 隣接区(東住吉区 27121)への補完パイプライン汎用化と実測
- `run-ward-chunks.mjs`: 回帰bboxは住吉のみに適用(`regressionBboxFor`)、他区は null。作業ディレクトリは区コード別(`temp/ward-run/ward-<code>`)。`--regression-bbox w,s,e,n` で明示指定可。住吉 dry-run は従来と同値(15チャンク/28メッシュ/1187.92MiB)。住吉の785棟や回帰bboxは流用していない。
- 東住吉 dry-run: 20チャンク/38メッシュ/約1640MiB(既定上限1300MiBを超えるため全域は分割実行が必要)。
- **実測(実データ。PLATEAU 2025 + Overture 2026-11-18.0、CI、集計のみ)**: 20チャンク中 **3チャンク**(51357402/411/412)を実行、メッシュ取得 272MB。失敗0、未判定0。
  - 区内一意(チャンク横断): Overture 1,029 / 既存一致 160 / 保留 847 / 暫定新規 **22**(高さ不明が大半)。
  - 保留の内訳: no-existing-coverage 710(既存2025の抽出が及ばない範囲。新規へ昇格しない)、numerically-ambiguous-boundary 112、partial-overlap-unclear 14、possible-offset-of-existing 4、too-small 7。
  - 51357402 は区南端の幅約90mの細片で、区内候補1。Overture候補の大半(331/332)は区外(隣接堺市側)で、区の件数に混ぜていない。
  - 採用確定 0、`publishable=false`、license 未確認、高さ不明は不明のまま。
- **本体HTML上の実Chrome(158, ソフトウェアGL, loopback, `verify-local-overlay-browser.mjs --fly`)**: overlay 22棟のうち標本8棟で、投影8/8・pick 8/8・canvas到達8/8・本体パネル(補完建物・出典)8/8・ID一致8/8・写真/住所非紐付け8/8。ON/OFF/再ON 正常(OFF時 Primitive 20 に戻る)、JSエラー 0。標本は22棟の36%で全件ではない。実GPU未確認。4xxは既知の未配置(towns-24等)のみ。
- 東住吉の残り17チャンク、他22区は未実行。

### 未達(次のコード作業)
1. 東住吉の残り17チャンク(分割実行、`--max-total-mb`、再開可)。ward-summary のマージ overlay を全域化。
2. 他区は `run-ward-chunks.mjs --ward-code <code> --release 2026-11-18.0` で区別に実行(lock外メッシュ区: 此花/淀川/東淀川/西淀川/生野/旭/鶴見/住之江/平野 などは部分判定)。
3. 既存2024由来建物(PC23区)の `local-wards` 実PC実測、24区の道路河川整合、ID重複(区横断)、Windows GPU計測導線。
4. `.github/workflows` は権限上変更不可のため、24区の一括実行は本 job 内の逐次実行に限られる。

---

## 2026-12-16 東住吉区(27121) 全20チャンク実処理(基点 2cf06af、ブランチ claude/issue-77-20261216-0600)

**24区のうち実データで全項目検証が完了した区: 0**。東住吉は「補完候補の抽出・照合」を区全域で実測し、本体での描画/クリックは**チャンク別サンプル**のみ。既存2024タイル(PC23区)との重複計測・道路河川整合・実GPUは未実施。

### 実測(実データ。PLATEAU 2025 + Overture 2026-11-18.0 + N03 2026-01-01。集計のみ: `docs/supplement/ward-27121-aggregate.json`)
- チャンク 20/20 完了、失敗0、判定不能0、予算スキップ0。メッシュ 38 / 1640.44MB 取得(無償公開データ)、所要 149秒。CIは `uvx` を `pip install --user uv` で導入(無償)。
- 区内一意(チャンク横断・区ポリゴン内): Overture **38,427** / 既存PLATEAU一致 14,581 / 保留 23,202 / 暫定新規 **644**。複数チャンクにまたがるID 910、分類衝突 1(保守側)。
- 保留の内訳: 境界が数値的に曖昧 14,574 / 既存2025の被覆外(no-existing-coverage) 8,077 / 部分重なり不明 262 / 既存のずれ疑い 207 / 小さすぎ 17 / 閾値境界 64 / 候補重複 1。**保留は昇格していない**(特に no-existing-coverage 8,077 は「新規」ではなく未判定)。
- マージ overlay: **643棟 / 175タイル**(区外重心 2,183 と id重複 15 を除外)。高さは不明のまま(確定値なし)。採用確定 **0**、`publishable=false`、license 未確認。manifest は schema `livecity-supplement-layer-v1` / `tileSize` 200 / `layer:supplement` / `znorth-neg-v1`。
- 住吉の785棟は流用していない。回帰bboxは東住吉に無し(null)。

### 本体HTML上の実Chrome(158、headless SwiftShader=**実GPUではない**、loopbackのみ、`verify-local-overlay-browser.mjs --fly`、チャンク別3棟サンプル)
- 20/20 チャンクが ok。標本 **60**(643棟の9.3%。全件ではない): 投影 60/60、pick 60/60、canvas到達 60/60、本体パネル(補完建物・高さ不明・出典) 60/60、ID不一致 0、skipped(offscreen/occluded/pickMiss/timeout/other) 全0。
- 補完タイル要求 延べ216・失敗0、描画に渡した棟数 延べ715(視点間重複を含む)、JSエラー 0。ON/OFF は各チャンクで ready を確認(再ON/OFFの個別判定は今回の集計には含めていない)。

### launcher → local-wards → 本体サーバの統合(CI。fixtureであり実PCではない)
- `tests/start-private-local-wards-e2e.test.js`(2件 pass): `autoAdoptLocalWards`(start-private が起動時に実行)に fixture の pc23 ネスト+区コード不整合区を渡し、匿名レポート `logs/ward24-local-wards.json`(絶対パス無し)出力 → `createMainServer` で採用区のみ `/ext-3dtiles/index.json`・tileset が 200、未採用は 404、ルート無しでも例外にならないことを確認。
- 実PCの23区は CIから読めないため**未実測**(架空の実測はしていない)。

### 未達・次工程
- 東住吉: 既存2024タイルとの重複計測(repo に東住吉の3D Tiles 無し。PC側 local-wards 採用後に可能)、全643棟の表示網羅、道路・河川整合、wardgroups併用、実GPU、保留 8,077(被覆外)の別ソースによる再判定。
- 他22区: `run-ward-chunks.mjs --ward-code <code> --release 2026-11-18.0 --max-total-mb 2000`(東住吉は約150秒で完走できた)。次候補は平野(lock外メッシュ有=部分判定)・阿倍野等。区ごとに実在元データ確認が必要。
- 再現: `pip install --user uv; node tools/supplement/run-ward-chunks.mjs --ward-code 27121 --release 2026-11-18.0 --max-total-mb 2000`、チャンク別検証は state.json の evalBbox を `--eval-bbox ... --max-targets 3 --fly` へ。

## 2026-12-16 福島(27103)・阿倍野(27119) 実データ処理と匿名化修正（親 888aed1）

**匿名化/再開の修正（`tools/supplement/run-all-wards.mjs`）**: `wardBbox`（区座標）と入れ子 `mergedOverlay`（パス等を含み得る）を出力から除去し、`mergedOverlayCounts`（件数のみ）に置換、`boundary` は出典・基準日・kind のみ。再開判定を `isWardComplete` に変更し、失敗/予算スキップ/未実行が残る区を「完了」としてスキップしない（従来は `chunksNotRun===0` のみで、失敗・skipped-budget も完了扱いになっていた）。テスト `tests/run-all-wards-anonymize.test.js`（2件）。

**実データ（PLATEAU 2025 + Overture 2026-11-18.0 + N03 2026-01-01、CI、集計のみ。`docs/supplement/wards/<code>.json`）**

| 区 | チャンク | 取得 | Overture区内 | 既存一致 | 保留 | 暫定新規 | 統合overlay |
|---|---|---|---|---|---|---|---|
| 阿倍野 27119 | 14/14完了 | 1400.71MB | 25,114 | 15,569 | 9,128 | 417 | 404棟 |
| 福島 27103 | 6/13完了、判定不能3、converter-skip停止4（self-intersection 4棟）、失敗0 | 702.24MB | 6,323 | 5,514 | 640 | 169 | 168棟 |

- 福島は 7チャンクが未判定（判定不能3=lock外メッシュ、converter-skip 4=変換器が自己交差で棟を落としたため安全側で停止）。**福島の「新規169」は完了チャンク6/13の値で、区全域ではない。**
- 全候補 `publishable=false`、採用確定0、高さは不明のまま。保留は昇格していない。
- 阿倍野の本体Chrome検証（チャンク別3棟、`--fly`、headless SwiftShader=実GPUではない）は下記の完了分のみ。

**回帰2件の原因**: `tests/ward-tile-coverage.test.js` の実データ検証は、`buildings/manifest.json` の先頭4区の区別manifestを読むが、このチェックアウトには `osaka-sumiyoshi` しか配置が無く `checked=0` で `assert` 失敗（環境依存）。コードの不具合ではなく配置不足。全区を走査し、検証対象0なら skip 相当に修正。もう1件（validator の生成済みデータ前提）は 888aed1 では再現しなかった（`ward-building-datasets` は 13 pass）。

**検収表**: `tools/supplement/ward24-acceptance.mjs`（`docs/supplement/ward24-acceptance.md` を生成。未測定は「未測定」、ブラウザ未検証の区は完了にしない）。テスト `tests/ward24-acceptance.test.js`。**24区のうち完了は 0。**

**阿倍野 本体Chrome（実データ・headless SwiftShader＝実GPUではない・loopback、`verify-local-overlay-browser.mjs --fly`）**: 14チャンク中 **6チャンク**のみ検証（時間予算で中断。残り8チャンクは未検証）。標本18棟（404棟の4.5%）で投影18/18・pick 18/18・canvas到達18/18・本体パネル（補完建物・高さ不明・出典）18/18・ID不一致0・JSエラー0・タイル失敗0・ON/OFF/再ON 6/6。集計: `docs/supplement/ward-27119-browser-aggregate.json`。**阿倍野は処理14/14完了だが、ブラウザ検証が部分のため「完了」ではない。**


## 2026-12-16 検収ゲート独立化と追加4区の実データ処理(branch claude/issue-77-20261216-1026、親 c9bbd28)

### コード
- `ward24-acceptance.mjs`: ゲートを独立化(supplementChunks / browserAllChunks / existing3d / mainConnection / roadsRivers / overlapExisting / holdUnknown / realEvidence / windowsGpu)。各 pass/fail/unmeasured。未測定は未達、分母0(0/0)は pass にしない。ブラウザ検査はチャンク全数(chunksVerified===chunksTotal)かつ全標本 pick/panel 成功が必須。過去報告の転記値(provenance=reported)は realEvidence を pass にしない。表の件数は `uniqueInWardOutsideRegressionBbox`(チャンク横断一意)を使い、チャンク重複を含む `inWardTotals` とは区別。
- `run-all-wards.mjs` `isWardComplete`: 判定不能(lock外)・converter-skip停止・失敗・予算skip・未実行・0チャンクは完了扱いにしない(=再開時に再評価)。テスト追加。
- 住吉(27120)・東住吉(27121)・阿倍野(27119 browser)の既存集計を取り込み、24行の検収表 `docs/supplement/ward24-acceptance.md` を生成。**完了 0/24**(全区が windowsGpu 未測定、roadsRivers・overlapExisting も未測定のため)。27120 の数値は過去報告の転記(reported)で今回再測定していない。

### 追加4区の実データ処理(CI、PLATEAU2025/Overture 2026-11-18.0/N03、集計のみ。全 publishable=false、採用0、保留の昇格なし)
| 区 | チャンク done/total | 未完内訳 | 取得 | 区内一意 | 既存一致 | 保留 | 暫定新規 | overlay棟 |
|---|---|---|---|---|---|---|---|---|
| 27111 | 8/10 | 判定不能2 / converter-skip0 / 失敗0 | 641.71MB | 9285 | 5716 | 3405 | 164 | 164 |
| 27115 | 7/11 | 判定不能0 / converter-skip4 / 失敗0 | 711.04MB | 12630 | 7113 | 5234 | 283 | 293 |
| 27109 | 7/13 | 判定不能0 / converter-skip6 / 失敗0 | 743.74MB | 2162 | 650 | 1481 | 31 | 31 |
| 27124 | 17/17 | 判定不能0 / converter-skip0 / 失敗0 | 593.2MB | 23356 | 16906 | 5609 | 841 | 842 |

- 完了(全チャンク done)は鶴見 27124 のみ。ブラウザ検証は未実施のため検収は未達。
- 浪速(27111)の判定不能2は `no-judgeable-area`(lock外メッシュに接する細片)。0棟とは解釈しない。
- 福島(27103)・東成(27115)・天王寺(27109)のconverter-skip停止は全て `self-intersection`(PLATEAU輪郭の自己交差を `mission36k-convert-citygml-runtime.mjs` が skip)。落ちた棟の近傍を「新規」にしない安全側ガードで停止している。修復(buffer等)は輪郭形状を変えるため今回は未実施。次工程: 自己交差棟だけ別扱い(既存側に存在するものとして近傍を保留に固定)にしてチャンクを継続する案を検討。
- 阿倍野の残り8チャンクのChrome検証は未実施(時間配分のため。6/14のまま)。

## 2026-12-16 検収ゲート厳格化と追加区処理(基点 d7b83c1)
- ゲート修正: holdUnknown は「保留−根拠付き除外(holdResolved.excluded)」が0、かつ判定不能/converter-skipが0のときだけ pass。大量保留・判定不能は fail。existing3d/mainConnection は partial でない tileset かつ期待棟数以上のときだけ pass(部分カバレッジは fail)。テスト 8/8。
- 実データ(CI、集計のみ): 都島27102 11/14完了(判定不能1・converter-skip2、暫定新規240)、旭27117 15/16(判定不能1、新規468)、城東27118 12/16(失敗1・未実行3、新規412)、此花27104 0/43(失敗1: "No GML files found"、未調査)、生野27116 0/15(Overture STAC 429 Too Many Requests=外部レート制限、データ不備ではない)。城東の失敗も同種の可能性があるが未確認。
- 完了は 0/24。自己交差による停止の扱いは変更していない(影響範囲を証明する実装は未着手＝停止維持)。lock外メッシュの正式無償ソース確認、鶴見・阿倍野の追加ブラウザ検証、道路河川/重複の導線は未着手。

## 2026-12-16 12:26 追加（基点 6c15e55）
- Overture 429: `tools/lib/retry-backoff.js`（Retry-After尊重・指数バックオフ上限120秒・429のみ最大4回・逐次1本のまま。回避/並列化なし）を `run-ward-chunks.mjs` に接続。同一release STACメタデータの再利用は overturemaps CLI 内部で行われ外から差し込めないため未実装（429継続時は `overture-rate-limited` で停止）。
- 此花の `No GML files found`: 43チャンク中、lock内に覆う建物メッシュが0のチャンクで変換器が空ディレクトリを読んで失敗していた。「取得失敗」でも「建物0棟」でもなく lock外=未判定。`not-judgeable` として記録し継続するよう修正。公式無償ソース側の実在確認（lock外メッシュが別途配布されているか）は未実施。
- 自己交差棟の近傍保留固定: 影響範囲を保守的に証明する実装ができていないため未実装。停止維持（変更なし）。
- 検収ゲート: holdUnknown/realEvidence は全チャンク done(>0)が必須、0チャンク処理は未測定。回帰テスト追加。
- 実データ再実行（匿名集計は docs/supplement/wards/<code>.json）: 生野 10/15（判定不能1・converter-skip4）、城東 16/16 完了、此花 35/43（判定不能8=lock外）。全て publishable=false・採用0。
- 未実施: 既存3D生成・本体接続の実データ検証、ブラウザ検証（3区とも）、道路河川・重複、実GPU。完了 0/24。


## 2026-12-16 24区の既存3Dを公式PLATEAU2025から区全域で再生成し、本体で実測(基点 90ff6c4)

**方針**: CIからユーザーPCは読めないため、PC資産に依存せず、リポジトリ既存の再現可能経路 `tools/mission79-run.mjs`(PLATEAU 大阪市2025 CityGML v5、公式 source-lock、HTTP Range取得 → `mission36k-convert-citygml-runtime` → N03区ポリゴンで分類 → 500m tile + 3D Tiles、gml:id 無改変)を24区すべてに実行した。座標は znorth-neg-v1 のまま。生成物(`temp/`)は gitignore のためコミットしない。ここに載せるのは匿名集計のみ(`docs/supplement/existing3d/<区コード>.json`)。

**本体接続**: `ward5-main-e2e.mjs --local-root <dir>` を追加。`local-wards.mjs` の検証(区コード・件数一致・skipped=0・glb有り)を通した区だけを、本体の `/ext-3dtiles/<ward>/`(`?ext45=1`)経路で loopback 配信し、実Chrome(headless SwiftShader=**実GPUではない**)で本体の区セレクタ→読込→pick→実マウスクリック→パネルID一致まで測る。本体HTMLは無変更。

**結果(実データ・CI)**: 24区すべて local-wards 採用(rejected 0)、本体 buildingState=ready、葉region bbox と N03区ポリゴンの交差 全区 100%、JSエラー 0、クリック(区あたり3、パネルID一致) **72/72**(東淀川は修正後に再測定)。合計 **615,234棟**(2024旧root 574,213棟との差 +41,021は 2024→2025 の版差で、補完候補ではない)。skipped 0、canonicalId 一意(全区 buildings=uniqueCanonicalIds)。

| 区コード | 区 | 2025再生成棟数 | 2024 manifest | 差 | 500m tile | 区を覆うメッシュが lock 内 | skipped | 道路内率(identity) | 本体 | 葉bbox∩区 | クリック一致 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 27102 | miyakojima | 17651 | 13199 | 4452 | 35 | 14/14 | 0 | 0.36% | ready | 35/35 | 3/3 |
| 27103 | fukushima | 13412 | 11159 | 2253 | 27 | 13/13 | 0 | 0.4% | ready | 27/27 | 3/3 |
| 27104 | konohana | 17615 | 13437 | 4178 | 88 | 35/43 | 0 | 0.86% | ready | 88/88 | 3/3 |
| 27106 | nishi | 12603 | 12098 | 505 | 30 | 10/10 | 0 | 0.61% | ready | 30/30 | 3/3 |
| 27107 | minato | 17200 | 15489 | 1711 | 44 | 16/16 | 0 | 0.77% | ready | 44/44 | 3/3 |
| 27108 | taisho | 19459 | 17363 | 2096 | 52 | 20/20 | 0 | 0.59% | ready | 52/52 | 3/3 |
| 27109 | tennoji | 14235 | 14244 | -9 | 29 | 13/13 | 0 | 0.51% | ready | 29/29 | 3/3 |
| 27111 | naniwa | 10283 | 10133 | 150 | 29 | 10/10 | 0 | 0.55% | ready | 29/29 | 3/3 |
| 27113 | nishiyodogawa | 27381 | 23242 | 4139 | 67 | 24/25 | 0 | 0.27% | ready | 67/67 | 3/3 |
| 27114 | higashiyodogawa | 35336 | 34685 | 651 | 64 | 24/25 | 0 | 0.21% | ready | 64/64 | 3/3 |
| 27115 | higashinari | 22631 | 21976 | 655 | 28 | 11/11 | 0 | 0.17% | ready | 28/28 | 3/3 |
| 27116 | ikuno | 45427 | 46212 | -785 | 51 | 15/15 | 0 | 0.1% | ready | 51/51 | 3/3 |
| 27117 | asahi | 24962 | 22424 | 2538 | 40 | 15/16 | 0 | 0.14% | ready | 40/40 | 3/3 |
| 27118 | joto | 32380 | 32447 | -67 | 48 | 16/16 | 0 | 0.16% | ready | 48/48 | 3/3 |
| 27119 | abeno | 26498 | 26924 | -426 | 37 | 14/14 | 0 | 0.26% | ready | 37/37 | 3/3 |
| 27120 | sumiyoshi | 35032 | 35031 | 1 | 52 | 15/15 | 0 | 0.2% | ready | 52/52 | 3/3 |
| 27121 | higashisumiyoshi | 38338 | 38489 | -151 | 60 | 20/20 | 0 | 0.22% | ready | 60/60 | 3/3 |
| 27122 | nishinari | 32032 | 29204 | 2828 | 42 | 14/14 | 0 | 0.24% | ready | 42/42 | 3/3 |
| 27123 | yodogawa | 35296 | 34289 | 1007 | 66 | 25/26 | 0 | 0.24% | ready | 66/66 | 3/3 |
| 27124 | tsurumi | 25309 | 22068 | 3241 | 51 | 17/17 | 0 | 0.4% | ready | 51/51 | 3/3 |
| 27125 | suminoe | 27425 | 21608 | 5817 | 116 | 40/42 | 0 | 0.69% | ready | 116/116 | 3/3 |
| 27126 | hirano | 46473 | 44434 | 2039 | 88 | 25/25 | 0 | 0.12% | ready | 88/88 | 3/3 |
| 27127 | kita | 19601 | 15779 | 3822 | 52 | 20/20 | 0 | 0.65% | ready | 52/52 | 3/3 |
| 27128 | chuo | 18655 | 18279 | 376 | 52 | 19/19 | 0 | 0.86% | ready | 52/52 | 3/3 |

- 「区を覆うメッシュが lock 内」は `tools/supplement/ward-lock-coverage.mjs`(`docs/supplement/ward-lock-coverage.json`)。**lock外メッシュを含む区(此花27104=35/43、西淀川27113、淀川27123、東淀川27114、旭27117、住之江27125)は区の一部しか生成できておらず、全域とは主張しない**(検収 existing3d は fail)。lock外メッシュの公式無償ソースでの有無は未確認。
- 「道路内率」は建物重心が PLATEAU 道路ポリゴンに入る率(identity 変換が他の反転/回転候補より十分低い=向き整合)。**河川は未計測**。道路ベクタ層(`layers-report.json`)は再生成していないため、本体の道路/河川レイヤー共存は未検証(各区 `/ext-3dtiles/<ward>/layers-report.json` が1件ずつ404)。
- 東住吉・平野など PC版(2024由来)との棟数突合は、PCを読めないため未実施。

**本体E2Eで見つけた欠陥と修正(東淀川 27114)**: PLATEAU の高さ欠損マーカー(29997)を持つ建物2棟で tileset の region 上端が 29997m になり、本体が区選択後にカメラを高度46kmへ飛ばして可視タイル0・pick候補0(クリック不能)になった。`mission79-build-ward-2025.cjs` に 40E と同じ方針を追加(attrs は原値のまま、描画押出しのみ固定仮高さ3m、件数は `source.json counts.heightSentinelDisplayFallback`)。再生成後 region 上端128m、本体で候補33・クリック3/3。他23区は region 上端 < 1000m で影響なし。回帰テスト `tests/existing3d-aggregate.test.js`(静的配線)。

**検収表**(`docs/supplement/ward24-acceptance.md` 再生成): existing3d / mainConnection は lock 全被覆の18区で pass、他ゲート(補完・holdUnknown・realEvidence・roadsRivers・overlapExisting・windowsGpu)が未達または未測定のため **完了 0/24**。

### 未達・次工程
- 実GPU/FPS(Windows)、河川整合、道路ベクタ層の区別再生成(tran GML は取得済み。`mission45i-build-layers-24.cjs` 系を区別に適用)、wardgroups併用、補完overlayと再生成tileの同一シーン重なり。
- 補完(Overture照合)の未了区: 前回までの集計のとおり(福島・東成・天王寺・生野・都島・旭・城東・此花は一部チャンク未了)。今回は既存3D生成を優先したため補完の追加実行はしていない。
- lock外メッシュの6区。自己交差による補完チャンク停止は従来どおり停止維持(根拠なく解消扱いにしていない)。

## launcher: loopback ポート自動フォールバック (Windows 実機 EADDRINUSE 127.0.0.1:8790 対応)
- 既定(8790)が使用中なら 127.0.0.1 の 8791〜8799 を有限個だけ順に試す(`listenWithFallback`)。占有プロセスは停止しない。0.0.0.0 は使わない。
- 実際に起動したポートで URL を作りブラウザを開き、ログに「どのポートが使用中で、どこで起動したか」を出す。
- `--port N` を明示した場合は利用者指定を尊重し、自動変更せず明示エラー。EADDRINUSE 以外のエラーは隠さず即失敗。
- テスト: tests/start-private-port-fallback.test.js(5件, fixture: 占有→フォールバック→HTTP接続、連続占有、全占有、strict、非EADDRINUSE)。実PCでの実行は未確認。
- 住吉の tileset 探索: inventory-local は root 直下 `sumiyoshi-a1` を探索済みで、tileset.json が無ければ空スタブ/別構成として gaps に出し、local-wards は `unconfirmed`(未確認)として配信しない。実PCの住吉所在はCIから確認できないため未確認のまま(消失とは断定しない)。探索ロジックは変更していない。

## 2026-12-16 15:xx UTC 城東(27118): 道路層生成・本体接続・同一シーン検証(branch claude/issue-77-20261216-1526、基点 6142349)

- 起動ポート修正(6142349)は変更していない。`.github/workflows`・Secrets・権限は未変更。形状/ID/座標は未コミット(`temp/` は gitignore)。
- **道路層**: `tools/supplement/build-ward-road-layer.mjs` が公式 PLATEAU 2025 tran GML(lod1MultiSurface)から区の道路面を生成(znorth-neg-v1・補正なし)。
  城東: tran Road 20,678 → 面 15,238(区bbox+150m外 5,394 を除外、自己交差19・零面積21は棄却、地下6除外、穴104)。
  `layers/layers-report.json` を出力 → 本体の `layers-report.json` の 404 が解消し、本体の `wardVec.state=ready`・roads 15,238 を描画(実Chrome)。
  残る 404 は `waterways/parks/railways.json`(元データ無し=空扱い)。
- **位置整合(道路のみ)**: 建物重心が道路面に入る率 0.15%(32,380点中50。前回 0.16% と一致。低いほど整合)。**河川は未測定**: PLATEAU 2025 大阪市の source-lock は bldg/tran のみで水域の公式ソースが無い。他の無償ソース(国土数値情報・GSI等)の被覆確認は未実施。
- **同一シーン(実Chrome158 headless SwiftShader=実GPUではない、本体HTML `?ext45=1&supplement=1`、overlayはメモリ配信)**
  - 既存3D(2025再生成 32,380棟)+道路層+補完overlay(587棟/157タイル)が同一シーンで ready、JSエラー0。
  - 補完標本12/587(2%): 投影12・canvas到達12・pick(supplement)12・実クリック12・ID一致12・パネル「補完建物」12・既存への誤発火0。
  - 既存建物クリック(同シーン)5/5(ID・パネル一致、補完誤発火0、候補38)。
  - ON/OFF復元は layer に setVisible が無くこのハーネスでは未測定。
- **既存との重複(全587候補)**: 2025再生成の既存建物フットプリント68,002(区外メッシュ分を含む=保守側)と40x40格子近似で比較。重なり>50% 0・>5% 0・0<重なり≤5% 22・重なり0 565。最近傍<1m 170棟(接触/隣接。分棟合棟かは判定していない)、近傍に既存なし2。
- 補完チャンク再現: 16/16 完了、区内一意 28,120 / 既存一致 15,690 / 保留 11,844 / 暫定新規 586(前回と同値)。採用確定0・publishable=false。
- **検収表**: 「旧repo内3D棟数(部分tileset)」「2025再生成棟数」「lock被覆」「道路層/河川」を別列に分離。lock外メッシュを含む6区は existing3d/mainConnection=NG のまま。完了 0/24。
- 未達: 河川整合、他23区の道路層、城東の補完全候補のクリック(標本のみ)、実GPU/FPS、保留11,844、wardgroups併用。
- 再現: `node tools/mission79-run.mjs --ward joto --max-mb 1200` → `build-ward-road-layer.mjs --ward joto --tran temp/mission79/joto-work/tran --ward-dir <joto-2025> --layers-out temp/layers-root/joto/layers` → `run-ward-chunks.mjs --ward-code 27118 --release 2026-11-18.0` → `verify-ward-same-scene.mjs`。

### 道路層の他区展開(lock内で区全域を覆う17区を追加。CI実データ、本体ブラウザ検証は城東のみ)
- 同じ手順(`mission79-run` → `build-ward-road-layer`)で都島・福島・西・港・大正・天王寺・浪速・東成・生野・阿倍野・住吉・東住吉・西成・鶴見・平野・北・中央を生成(各区 `docs/supplement/roads/<code>.json`、匿名集計のみ)。
- 建物重心が道路面に入る率は 0.10〜0.68%(全区で1%未満=識別変換のまま整合の傾向)。**この17区は本体での描画・クリックは未検証**(生成と数値のみ)。城東のみ本体描画 15,238 面を実Chromeで確認。
- lock外メッシュを含む6区(此花・西淀川・淀川・東淀川・旭・住之江)は道路層を作っていない(区の一部しか覆えないため。「未生成」と表示)。
- 河川は全区で未測定(公式 source-lock に水域なし)。roadsRivers ゲートは全区で未測定のまま。

## 2026-12-16 位置ずれ P0 診断(branch claude/issue-77-20261216-1546、基点 847e466 = claude/issue-77-20261216-1526。6142349 起動ポート修正を含む)

ユーザー実機の「建物と道路/河川/鉄道が噛み合わない」報告について、CI で再現できる範囲を実測した。**ユーザー画面そのもの(PC の2024由来23区タイル + 45I の OSM 由来ベクタ)は CI から見えず再現していない。原因の断定はしない。**

静的追跡: 本体の投影は `PROJ`(clat 34.604208 / clon 135.525020 / mpd 111320)1箇所、建物変換器(37B)と同一(45Y 監査 identical:true)。本体に tileset の modelMatrix / 平行移動は無い。2025再生成の建物・tran 道路は同じ原点・規約。

実測(CI、PLATEAU 2025 公式、補正なし。集計のみ。`docs/supplement/offset-scan/`):
1. 建物重心 vs 道路面の平行移動スキャン(`scan-road-building-offset.mjs`、±40m / 4m刻み): 城東・平野・住吉・東住吉・北・中央の6区すべてで **最小は (0,0)**(重心が道路面に入る率 0.11〜0.62%。4m 動かすだけで 3〜4.5% に上昇=4m 以内の分解能で相対ずれ無し)。
2. 描画頂点(GLB→tileset 変換→ECEF→測地→局所座標)の重心 − attrs 代表点(`verify-rendered-vs-attrs.mjs`、城東・平野・北 各10タイル標本): median dx=dz=0。描画頂点 vs 道路面も最小は (0,0)。→ tileset の変換チェーンに平行移動なし。
3. 旧(2024由来)タイル attrs vs 2025再生成 attrs の同一 gml:id の位置(`compare-2024-2025-positions.mjs`、北2,698棟・中央5,629棟): 全件差 0m。→ 2024→2025 の版差による位置ずれなし。
- 結論(測定の範囲): このリポジトリが生成する建物(2024/2025)と tran 道路は同一座標で整合。実機の不整合は、(a) PC 側の OSM 由来ベクタ(45I: 道路・河川・鉄道)と PLATEAU の元データ差、(b) PC 側 23区タイルの生成差、(c) 描画上の高さ差(道路 ellipsoid 1.4m、斜め視点)のいずれかが候補。**CI では (a)(b) を測れていない=未確認**。河川・鉄道は PLATEAU に公式ソースが無く未測定。
- 一律平行移動の補正は一切入れていない(過去の dx=-5,dz=-15 に相当する定数は再利用していない)。
- 「なんばパークス」パネル: `wgSelect` は `clearBuildingPick()` を呼ぶが `clearSelection()` は呼ばないため、施設(POI)選択パネルは区グループ切替後も残る。POI は施設データの緯度経度から開く別系統で、建物タイルの位置とは無関係(座標ずれの証拠ではない)。挙動は変更していない。
- 再現: `node tools/mission79-run.mjs --ward <id> --max-mb 1500` → `build-ward-road-layer.mjs` → `scan-road-building-offset.mjs --ward-dir temp/mission79/<id>-2025 --roads .../layers/roads.json` / `verify-rendered-vs-attrs.mjs --tileset ...`。
- 未達: PC 実データでの測定、OSM 由来ベクタの位置差、河川・鉄道、実GPU、本体ブラウザ上の画面投影での再確認。

## 2026-12-16 位置診断の自動化(PC 2024タイル × 45I OSM 道路/河川/鉄道)と河川ソース確認 — ブランチ claude/issue-77-20261216-1626(親 15f6da2)

- **実機のずれは未再現・未修正**。ここで追加したのは「診断」のみで、座標補正・一律平行移動は入れていない(znorth-neg-v1 不変)。
- 新規 `tools/supplement/diagnose-local-alignment.mjs`(読取専用・匿名集計・外部送信なし)。読むのは attrs/ か tile_*.json、tileset.json、layers/{roads,waterways,railways}.json のみ。
  - frame: 座標規約ラベルと、恒等/x反転/z反転/x,z入替/両反転の各仮説での「建物重心が道路20m以内に入る率」(恒等が最大かつ2位の1.3倍以上で同一frame)。別 world frame を検出する。
  - offset: 道路を ±40m(4m刻み)動かして、建物重心が中心線±6m に入る率の最小位置を探索(最小が (0,0) 付近なら相対ずれ無し)。河川・鉄道は最寄り距離の分位。
  - height: tileset root region 上端が 1000m 超なら sentinel(29997 等)による膨張として検出(東淀川で本体カメラが高高度へ飛ぶ原因として既出)。道路 ellipsoid 高と建物高の差、描画投影、wardgroups 切替は本体ブラウザ側で別測定(この診断では未測定)。
- launcher(`start-private.mjs`)が採用区ごとに自動実行し、`logs/ward24-alignment.json`(ローカルのみ・匿名)と1行サマリを出す。道路層が無い区は `layers-missing`(合格にしない)。失敗しても起動は止めない。ユーザー操作は不要(既存の起動のダブルクリック1回のまま)。
- **CIで再現できる実データ**(リポジトリ内の旧住吉タイル=2024由来 35,031棟 × OSM 由来 `mission37c-layers/osaka-sumiyoshi-9tile` の道路969・河川20・鉄道67。PC の 2024タイル×45I に最も近い組合せ。集計 `docs/supplement/alignment-diag/sumiyoshi-legacy.json`):
  - 座標規約はすべて znorth-neg-v1。道路frame: 恒等 48.3% / z反転 35.1% / 入替 3.4% / x反転・両反転 0% → 恒等が最大で同一 frame。
  - 道路オフセット走査(3,000標本): (0,0) が最小(5.3%)で相対ずれ検出なし。重心→最寄り道路 p50 11.9m / p90 44.7m。
  - 河川(4,000標本, R=150m): 3m以内 0、20m以内 34、p50 76.9m。鉄道: 3m以内 0、20m以内 79。建物が河川・鉄道に乗る兆候なし。
  - この範囲は道路層が覆うのは住吉の9tile(約2.1km四方)のみ。区全域ではない。
  - 限界: **PC の実 45I と 2024タイルは CI から読めない**。このCI結果は PC の実機症状の原因を確定しない。実機の数値は launcher の `logs/ward24-alignment.json` が出す(匿名)。
- **河川の公式無償ソース確認**(PLATEAU 2025 大阪市の source-lock は bldg/tran のみで水域なし):
  - 国土数値情報 河川データ W05(nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-W05.html): 大阪府(27)あり(`W05-09_27_GML.zip`, 1.56MB)、近畿は **2009年度**、JGD2000 緯度経度、**使用許諾は「非商用」**。→ 古く、商用/公開に使えない。ローカル非公開の整合測定にのみ使える候補(取得・利用はまだしていない。範囲・約款の原文確認が先)。
  - 国土地理院 基盤地図情報(水域)の被覆・利用規約は、今回の確認ページに記載が無く **未確認**。
  - よって城東の河川を含む同一シーン実測は **未実施**(河川=ソース無/未測定のまま)。
- 検収表(`docs/supplement/ward24-acceptance.md`): 城東の同一シーン実測(補完クリック 12/12標本・パネル12、既存 5/5、overlay 587棟・157タイル、ON/OFF 未測定)を **ゲート外の別列「同一シーン標本」**として反映。標本であり全チャンク検証ではないため browserAllChunks 等のゲートや「完了」は変えていない(完了 0/24)。
- テスト(fixture): `tests/diagnose-local-alignment.test.js` 7件(整合/道路上配置のずれ検出/x反転frame/規約ラベル不一致/region膨張/河川空/launcher匿名ログ・layers-missing・例外耐性)、`ward24-acceptance` 11件ほか関連 37/37 pass、fail 0、skip 0。
- 未達: PC 実データでの診断結果、画面投影・高さ差(道路 1.4m vs 建物)・wardgroups 切替の自動診断、河川の同一シーン実測、実GPU、他23区。

## 2026-12-16 城東: 描画後座標・ON/OFF・区グループ切替の旧選択残留・全16チャンク標本 — branch claude/issue-77-20261216-1726(親 a954794)

環境: 実データ(PLATEAU 2025 を CI で再生成した城東 32,380棟 + tran 道路 15,238面 + 補完overlay 587棟)、実Chrome158 headless SwiftShader(**実GPUではない**)、loopback、本体HTML。補完は `publishable=false`・採用0のまま。集計のみ(ID/座標/形状は含まない)。
- **欠陥を再現し修正**: 補完建物を選択してパネルを開いた後に区グループを選択/解除すると、パネルが閉じず旧選択が残った(`clearBuildingPick` は `selectedCanonicalId` のみを見るが、補完は null にするため)。
  - 修正前(`docs/supplement/joto-wardgroups-switch-prefix.json`): グループ選択後 open=true、解除後も open=true(残留 2/2)。
  - 修正後(`...-fixed.json`): グループ選択後 open=false、再選択→解除後も open=false(残留 0/2)。補完 primitive は切替後に再構築(472)。
  - 変更は `public/mission37g-osaka-24ward-mvp.html` の3箇所(`stats.supplementPanelOpen` の追加と `clearBuildingPick` での解除)のみ。座標・投影は不変。
  - 静的テスト `tests/supplement-panel-residual-wiring.test.js` 4/4 pass。実ブラウザの検証は上記。wardgroups下で既存建物の区別読込(`loadedWards`)までは検証していない(読込は本体の ext45 経路のみ)。
- **描画後のワールド座標(pickPosition→局所座標)と attrs 代表点の差**(81棟標本、nadir 450m。`joto-same-scene-onoff-render.json`): dx p50 −1.36m(p10 −10.2 / p90 +4.4)、dz p50 −1.01m(p10 −9.2 / p90 +4.4)。屋根上端−attrs高さ p50 0m。重心と代表点の定義差による散らばりで、系統的な数十m級平行移動は検出されず。**CIの2025再生成データでの値で、ユーザーPCの2024由来タイルには当てはまらない**。補正はしていない。
- **sentinel region 膨張**: 城東の tileset では再現せず(region 上端は 1000m 未満、東淀川のみの既知事象)。画面上のカメラ高度異常も無し。
- **補完overlay ON/OFF**(adapter の `disable()/enable()`): ON primitive 168 → OFF 163、OFF中 pick 不可 → 再ON 168・pick 可。復元 true。(以前「未測定」だった項目)
- **全16チャンク標本**(`joto-same-scene-perchunk.json`、各チャンクの評価bbox内から2棟、計32): 投影 32/32・canvas到達 32/32・実クリック 32/32・補完として pick 30/32・ID一致 30/32・パネル「補完建物」32/32。不一致は chunk 6 と 12 の各1棟。**失敗2件は未診断**(近接する別候補を拾った可能性があるが未確認)。既存建物クリック 3/3(補完誤発火0)。JSエラー0。標本は587棟の5.5%。ハーネス全体は ok=false(上記2件のため)。
- 本体の 404(ext-3dtiles/joto サブパス3件、towns/stations *.local.json 等)は従来どおり。
- **河川(確認のみ・取得なし)**: 国土地理院コンテンツ利用規約(gsi.go.jp/kikakuchousei/kikakuchousei40182.html)は、特段の記載が無い限り公共データ利用規約(PDL1.0)、出典記載必須、加工時は加工した旨を記載。**基盤地図情報(水域)の被覆と固有条件は同ページに記載なし=未確認**。国土数値情報 W05 は 2009年・非商用(前回記録)。城東の河川整合は未実施。
- **PC固有で代替不能な部分**: PC の 2024由来23区タイル + OSM 由来 45I ベクタの相対位置。launcher 起動で出る `logs/ward24-alignment.json` の `totals`(frame不一致・相対ずれ検出・region膨張の数だけ)が唯一必要。
- 再現: `run-ward-chunks.mjs --ward-code 27118` → `verify-ward-same-scene.mjs --ward joto --local-root <pc23/joto-a1 の実コピー(ハードリンク可。symlinkは不可)> --layers-root ... --overlay-dir .../overlay-merged --ward-dir <joto-2025> --chunk-state .../state.json --per-chunk 2 [--wardgroups 1]`。
- 未達: 完了 0/24 のまま(城東も browserAllChunks・実GPU・河川・保留11,844 が未達)。未処理区の補完は今回は追加していない。

## 2026-12-16 城東 ID不一致の原因切り分け・検収表の標本列更新 — branch claude/issue-77-20261216-1826(親 fe5a34f)

環境: 実データ(城東 PLATEAU 2025 再生成 32,380棟 + 補完overlay 587棟、CIで再生成)、Chrome headless SwiftShader(**実GPUではない**)、loopback、本体HTML。道路層は今回未生成(`--layers-root` なし)。集計のみ(ID/座標なし)。`publishable=false`・採用0。
- ハーネス(`verify-ward-same-scene.mjs`)に不一致の原因分類を追加: `drillPick` の種別、最近傍候補までの距離、クリック結果が自己/他候補/無し、辺中点での再pick(`edgeProbe`)。**標本は差し替えず、失敗行は失敗のまま残す**。
- 再実行(チャンク別): per-chunk 2 = 32標本は 32/32 一致(前回の chunk6/12 の2件は**再現せず**。前回は pick 30/32・ID 30/32)。per-chunk 4 = 63標本を2回: 62/63・62/63。
  - 1回目の不一致 chunk8: `sc.pick` が既存建物を返したが、実クリックでは自己IDを選択(ID一致=成功、pick判定のみ不一致)。drillPick に補完あり=既存建物と重なる位置で最前面が既存。
  - 2回目以降も再現した chunk15(最近傍候補まで115m、高さ不明): 重心の pick も実クリックも無し(`pick-miss`)。**同一候補の辺中点では補完を pick できた**=補完は描画・pick 可能で、重心が輪郭のみ描画の面外/外れた点であることが有力(ハーネスの観測点の問題)。ただしクリック処理の欠陥でないとまでは断定しない。edgeProbe の self=false は ID フィールド名未確認のため(要追確認)。
  - 遮蔽(occluded-by-existing)・隣接候補の誤選択(adjacent-candidate-selected)は今回の実測では0。
- 検収表の城東列を最新(63標本・ID一致62・既存5/5・ON/OFF復元OK・ハーネスNG)に更新。ゲート・完了判定は不変(完了 0/24)。集計: `docs/supplement/ward-27118-same-scene.json`、`joto-mismatch-diag.json`。
- テスト 18/18 pass(fixture)。
- 未達(今回未着手): 自己交差 converter-skip の安全な隔離継続、未実行区の追加補完処理、lock外の出典・条件確認、道路・河川再計測、実GPU、保留11,844。

## 自己交差converter-skipの隔離(Issue #77 / 親 5db5f1b)

- 実装: `mission36k-convert-citygml-runtime.mjs` が自己交差で落とした棟の**外接矩形のみ**(形状・IDなし)を `<jsonl>.quarantine.json` に出力。`extractPlateau2025Existing({quarantineSelfIntersections:true})` は「skipが自己交差のみ」かつ「sidecar件数=skip件数」のときだけ受理し、矩形に触れるタイルを未被覆にする(=その近傍の候補は `no-existing-coverage` で保留。新規・欠損確定にしない)。他理由混在・件数不一致・sidecar不在は従来どおり停止。既定はOFF(`--quarantine-self-intersections` 指定時のみ)。
- 影響範囲の限界: 外接矩形は落とした棟自体の範囲で、隣接棟への影響は 3×3近傍ルール(各タイル+8近傍)で保守的に吸収。rectがスキャン範囲外ならタイル影響0(都島はtiles 0)。
- 実データ(PLATEAU2025 / Overture 2026-11-18.0 / N03、CI、集計のみ。旧集計は `*.before-quarantine.json` に保存):

| 区 | 前 | 後 | 隔離棟/タイル | 暫定新規(前→後) |
|---|---|---|---|---|
| 都島 27102 | 11/14 (skip2,判定不能1) | 13/14 (判定不能1) | 4/0 | 240→254 |
| 福島 27103 | 6/13 (skip4,判定不能3) | 10/13 (判定不能3) | 4/1 | 168→281 |
| 西 27106 | 未実行 | 9/10 (判定不能1) | 5/2 | 236 |
| 北 27127 | 未実行(旧repo部分tilesetのみ) | 20/20 | 9/2 | 605 |
| 中央 27128 | 未実行 | 19/19 | 9/1 | 557 |

- 前後の差は「完了チャンクが増えた分」を含み、隔離そのものの効果ではない(判定件数の増加=区全域に近づいた分)。重複: 統合overlayの id重複 0、区外重心 0。福島の classConflicts 8 は保守側(保留)に倒している。
- 全候補 `publishable=false`、採用確定0、高さ不明は不明のまま。保留は昇格していない。
- 北・中央は補完チャンク全完了だが、ブラウザ全チャンク検証・河川・実GPU・保留解決が未達のため**検収は完了でない**(24区完了 0/24)。
- 未実施: 城東 chunk15 の輪郭辺 自己ID確認(ブラウザ実測が必要)。旧失敗記録(`ISSUE77_RESULTS.md` 上の記述)は消していない。
- テスト: `tests/plateau2025-jsonl-extract.test.js` に隔離4件追加(fixture・合成)。

### 隔離の他区適用と港・大正・平野・西成の処理、北・中央の本体ブラウザ標本(Issue #77 / 2026-12-16 20:26 UTC)
基点 `f8a6455`。環境: PLATEAU2025 / Overture 2026-11-18.0 / N03、CI(実データ)。ブラウザは Chrome158 headless SwiftShader(**実GPUではない**)・loopback。全候補 `publishable=false`、採用確定0、保留は昇格していない。

**隔離矩形の検証(取り込み側 `plateau2025-jsonl-extract.js`)**: sidecar を受理する条件に、座標規約 `znorth-neg-v1`、全値が有限、min<=max、局所座標 ±60km 内、2km四方以下を追加。1つでも満たさなければ従来どおり `converter-skipped` で停止。fixture テスト +1(21/21 pass)。実データの sidecar(生野4・東成4・天王寺6)は全て受理された。

| 区 | 前(旧集計は `*.before-quarantine.json` に保存) | 後 | 隔離 棟/タイル | 区内一意 | 一致 | 保留 | 暫定新規(一意) | overlay |
|---|---|---|---|---|---|---|---|---|
| 生野 27116 | 10/15 | 14/15(判定不能1=lock外) | 4/2 | 40,739 | 12,318 | 27,974 | 447 | 452 |
| 東成 27115 | 7/11 | 11/11 | 4/4 | 21,844 | 12,294 | 9,128 | 422 | 432 |
| 天王寺 27109 | 7/13 | 13/13 | 6/2 | 13,278 | 5,143 | 7,918 | 217 | 216 |
| 港 27107 | 未実行 | 16/16 | 0/0 | 14,521 | 9,468 | 4,780 | 273 | 273 |
| 大正 27108 | 未実行 | 20/20 | 0/0 | 15,840 | 11,993 | 3,343 | 504 | 504 |
| 平野 27126 | 未実行 | 25/25 | 0/0 | 47,104 | 9,671 | 36,252 | 1,181 | 1,171 |
| 西成 27122 | 未実行 | 14/14 | 0/0 | 27,828 | 10,463 | 16,967 | 398 | 398 |

- 失敗・converter-skip停止は全7区で0。生野の判定不能1は lock外メッシュで未判定のまま(0棟とは扱わない)。
- 前後の差は隔離の効果だけではない(完了チャンクが増えた分を含む)。隔離で未被覆になったタイルの近傍は `no-existing-coverage` で保留(新規にしない)。
- **overlay と一意候補数の差の理由**: overlay はチャンク単位の「暫定新規」をID重複排除・区内重心判定で統合、一意集計はチャンク横断で分類が割れたIDを保守側(保留)に倒す。そのため分類衝突のある区(港・大正・平野 各1)や ID が複数チャンクに現れる区で一致しない。生野(+5)・東成(+10)で overlay が多い理由は未調査。
- 城東の旧失敗記録(chunk6/12・chunk8/15)は変更していない。

**北・中央の本体ブラウザ標本**(`docs/supplement/browser/27127-same-scene.json`, `27128-same-scene.json`。既存3Dは公式PLATEAU2025の再生成。チャンク別2棟まで):
| 区 | overlay | 標本 | 投影/canvas/pick(補完)/実クリック/ID一致/パネル | 既存クリック | ON/OFF復元 | JSエラー |
|---|---|---|---|---|---|---|
| 北 | 606棟/177タイル | 25(4.1%・13チャンクから) | 25/25/25/25/25/25 | 5/5 | OK | 0 |
| 中央 | 559棟/182タイル | 33(5.9%・17チャンクから) | 33/33/33/33/33/33 | 5/5 | OK | 0 |
- 標本のみ。候補0のチャンクが北7・中央2あり標本なし。全候補クリックではない。
- **道路層は本体で読まれなかった**(`wardVec.state=no-layers`)。`--layers-root` の指定形状が合っていない可能性(未調査)。道路整合は今回未測定。生成側の建物重心in道路率は北0.62%・中央0.57%。
- 実GPU・河川・保留・wardgroups併用は未達。完了 0/24 のまま。

## 2026-12-16 21:26 西淀川・淀川・東淀川・住之江の補完処理と overlay 整合修正 (親 c132bdb)
- **overlay が一意候補数を超える原因(特定・修正)**: 統合は「ID重複排除+区内重心」だけで、あるチャンクで hold/matched と判定された sourceId が別チャンクで new だと overlay に残っていた(一意集計は保守側へ倒すため不一致)。`mergeBuildings` に `excludeSourceIds`(`nonNewIds`)を追加し、1チャンクでも new 以外なら暫定表示から除外。結果: 4区で overlay 棟 = 一意の暫定新規(重複・区外重心 0)。除外件数は `mergedOverlayCounts.heldByCrossChunkClass`。生野・東成の旧overlay(+5/+10)は本修正の再実行前の値で、再実行はしていない(原因は同種と推定、未検証)。テスト: `tests/ward-chunks.test.js` 7/7 pass(fixture)。
- **実データ(CI, PLATEAU2025 lock内のみ, Overture 2026-11-18.0, `--quarantine-self-intersections`)**: 西淀川 24/25(判定不能1=lock外) 区内一意22,776/一致16,040/保留6,029/暫定新規707; 淀川 25/26(判定不能1) 30,641/14,575/15,599/467; 東淀川 24/25(判定不能1) 32,362/20,076/11,547/739(別チャンク保留で除外1); 住之江 40/42(判定不能2) 24,207/9,924/13,119/1,164。失敗・converter-skip停止 0。隔離 3/48/18/0棟。全候補 publishable=false、採用確定0、高さ不明。lock外チャンクは未判定(0棟ではない)。
- **未実施**: 北・中央の layers-root 修正(原因仮説: 道路層はCIの一時領域に生成した分のみで今回未生成のため `no-layers`。再現・修正は未実施)、港・大正・平野・西成の実ブラウザ標本、新4区のブラウザ検証。完了は 0/24。

## 北・中央・港・大正・平野・西成: 道路層つき同一シーン実測 / 生野・東成 overlay 整合(2026-12-16 run 49920525339)
環境: CI、PLATEAU 2025(lock内)、Overture 2026-11-18.0、N03 2026-01-01。ブラウザ=Chrome158 headless SwiftShader(**実GPUではない**)、loopback、本体HTML `?ext45=1&supplement=1`、overlayはメモリ配信。全候補 `publishable=false`・採用確定0。集計のみ(ID/座標/形状/画像なし)。

### 前回 `wardVec.state=no-layers` の原因(確認済み)
道路層(`layers-root/<ward>/layers/{roads,layers-report}.json`)を生成せず `--layers-root` も渡していなかったため。`mission79-run` → `build-ward-road-layer --layers-out` → `--layers-root` を渡すと、6区すべてで `wardVec.state=ready` となり道路が描画された。

### 6区の同一シーン標本(補完の標本クリックは実マウス。**全候補ではない**)
| 区 | 道路面(描画) | 建物重心in道路 | overlay | 標本 | pick(補完) | ID一致 | パネル表示 | 既存クリック | JSエラー |
|---|---|---|---|---|---|---|---|---|---|
| 北 27127 | 16,078 | 0.62% | 605棟/177タイル | 25 | 20 | 21 | 25 | 5/5 | 0 |
| 中央 27128 | 11,008 | 0.57% | 557棟(旧558) | 33 | 26 | 26 | 32 | 5/5 | 0 |
| 港 27107 | 9,178 | 0.68% | 273棟/102タイル | 12 | 10 | 10 | 12 | 5/5 | 0 |
| 大正 27108 | 9,803 | 0.53% | 504棟/135タイル | 15 | 13 | 14 | 15 | 5/5 | 0 |
| 平野 27126 | 19,822 | 0.11% | 1,168棟/287タイル | 24 | 23 | 23 | 24 | 5/5 | 0 |
| 西成 27122 | 15,735 | 0.24% | 398棟/107タイル | 13 | 12 | 12 | 13 | 5/5 | 0 |

- 標本は北25(605の4.1%)・中央33・港12・大正15・平野24・西成13。**ID一致は 106/122**。不一致16件の原因は**未診断**(城東では「既存建物が最前面で pick を奪う」「輪郭のみ描画で重心が面外」の2型を確認済みだが、この6区では分類していない)。標本は差し替えていない。ハーネス全体は ok=false(不一致あり)のまま。
- 補完 ON/OFF: pick は 6区すべてで ON=可・OFF=不可・再ON=可。primitive 数は遅延読込で変動し一致しない区がある(4/6不一致)ため、検収表は「pick切替OK(prim数不一致)」と併記。
- `/ext-3dtiles/<ward>` 404 が 12〜21件: 水路/公園/鉄道等の未生成レイヤ要求と推定(URL別の内訳は未確認)。町名データ(towns-24.json)404 は既知の未配置。
- **道路との位置整合は「重心in道路率」のみ**(0.11〜0.68%、補正なし)。河川は全区ソース無で未測定。
- 北は前回 2チャンクが予算スキップ(`--max-total-mb 1300`)だったため `2200` で再実行し 20/20 完了、overlay 550→605棟。

### overlay と一意候補数の差(生野+5・東成+10)の原因
前回仮説(他チャンクでの保留/一致)は**該当せず**(`heldByCrossChunkClass=0`)。実データで切り分けた結果、差の棟は sourceId が**どのチャンクの分類表(classes.json)にも無い**候補だった(Overture側の重心判定では区外/未分類だが、変換後フットプリントの重心だけが区内)。`mergeBuildings` に `allowedSourceIds` を追加し、分類表に無い sourceId は暫定表示から除外(保守側)。再マージ後の overlay と一意の暫定新規: 北605/605・中央557/557・港273/273・大正504/504・西成398/398・生野447/447・東成422/422。**平野のみ overlay 1,168 < 一意 1,181**(差13: 変換後重心が区外17等。保守側の乖離で、再現は未精査)。
`notClassifiedExcluded` の件数は区外候補も含む(以前の `outsideWardCentroid` はこの除外が先に効くため大半が0になる)。

### 集計の欠陥修正
`run-all-wards.mjs anonymize` は `mergedOverlay.outsideWard/duplicates` を読んでいたが、実際のキーは `outsideWardCentroid/duplicateIds` で、**匿名集計の「区外重心」「ID重複」は従来すべて0になっていた**。過去の「重複0・区外0」報告のうち、この集計経由のものは信頼できない(元の `ward-summary.json` は temp 破棄済みで再計算不可)。修正+回帰テスト追加。今回再集計した8区(上記6区+生野・東成)は正しい値(`docs/supplement/wards/<code>.json`、旧は `*.before-recount.json`)。

### 未達
- 6区とも補完標本のみ(全候補ではない)。実GPU/FPS、河川、保留(各区)、既存建物との重複計測(今回は城東のみ既実施)、wardgroups併用は未実施。
- 生野の lock外1チャンクは未判定のまま。検収表は**完了 0/24**。
- 再現: `mission79-run --ward <id>` → `build-ward-road-layer --layers-out temp/layers-root/<id>/layers` → `run-ward-chunks --ward-code <code> --quarantine-self-intersections --max-total-mb 2500` → `verify-ward-same-scene --layers-root temp/layers-root --local-root <ハードリンクdir> --chunk-state ... --per-chunk 1|2` → `aggregate-ward-run.mjs`。

## ID不一致の原因分類・平野の差13・anonymize誤キーの再計測(2026-12-16 run 49931373317 / 親 5f33387)
環境: CI、PLATEAU2025(lock内)、Overture 2026-11-18.0、N03。ブラウザ検証は**今回未実行**(下記)。全候補 `publishable=false`・採用確定0。集計のみ(ID・座標・形状は非保存)。

### 平野(27126)の差13: 分類済み(実データ再実行 25/25)
`reconcileOverlay` を追加(`tools/lib/ward-chunks.js`)。一意新規 1,181 と overlay 1,168 の差 13 は **全件「変換後フットプリントの重心が区ポリゴン外」(outsideCentroidOnly=13)**。再照合での脱落(notEmittedByRecheck)=0、その他理由=0、overlay側の逆方向差=0。保守側(overlayが少ない)の差で、候補が増える方向の不整合ではない。区外重心 17・ID重複 17(いずれも匿名化修正後の実測値)。

### anonymize 誤キーの影響区
旧集計(`notClassifiedExcluded` キー無し)は「重複/区外=0」が常に出力されていた。検収表は該当区を **「未検証(旧anonymize誤キー)」** とし、`realEvidence` ゲートも合格にしない(`overlayIntegrity`)。再計測できた区(同一lock内・隔離つきで再実行):
| 区 | チャンク | 旧集計(誤) 重複/区外 | 再計測 重複/区外 | overlay | 一意新規 |
|---|---|---|---|---|---|
| 都島 27102 | 13/14 | 0/0 | **2/1** | 253 | 254 |
| 平野 27126 | 25/25 | (修正後値のみ) | 17/17 | 1,168 | 1,181 |
| 鶴見 27124 | 17/17 | 0/0 | **15/2**(別チャンク保留で除外2) | 839 | 841(旧集計の858はチャンク和側の値で一意値ではない) |
都島は「0/0」が誤りだったことを実測で確認(旧overlay 253/254 の差1は区外重心)。旧集計の残りの区(約11区: 福島・此花・西・天王寺・浪速・西淀川・東淀川・淀川・住之江・旭・城東・阿倍野)は**未再計測=未検証のまま**(元データは破棄済み、再実行が必要)。分類なしID除外・保留ID除外は `mergeBuildings` の現行ロジックで再実行時に自動適用される。

### 実測時 overlay 数と再集計値の区別(中央・北・平野)
検収表の「統合overlay棟」は**再集計値**(最新の統合ロジック)。本体Chromeの標本を測った時点の overlay 数は別:
| 区 | 本体標本測定時 overlay | 再集計値 | 差の理由 |
|---|---|---|---|
| 中央 27128 | 559(21:26前のマージ) | 557 | 未分類ID除外の適用後に2棟減(保守側) |
| 北 27127 | 606 | 605 | 同上(1棟) |
| 平野 27126 | 1,168 | 1,168 | 一致。ただし一意新規 1,181 との差13は区外重心 |
標本クリックの結果は**測定時 overlay** に対するもので、再集計後の overlay への再測定ではない。

### 未実施(成功扱いしない)
- **6区のID不一致16件(城東1件含む)の同一標本での原因再分類**: ハーネスは今回、原因分類を拡張した(`cause`: lazy-load-in-flight / id-mapping(same sourceId) / occluded-by-existing(self under) / pick-miss / adjacent-candidate-selected / projection-offscreen / ui-occluded。集計 `mismatchCauses`)が、前回の元データ・標本は破棄済みで、**今回は本体Chromeを起動していない**。したがって16件の原因は依然「未診断」。再現: `mission79-run` → `build-ward-road-layer` → `run-ward-chunks` → `verify-ward-same-scene --layers-root ...`(1区約10〜50分)。
- 最小修正と道路同時表示での再検査: 原因未確定のため未実施。
- 旧anonymize区の再計測は上表の3区のみ。残りは「未検証」。

### 404 の URL別分類(ハーネス実装のみ。今回の実測は未実施)
`tools/lib/url-class.js` で loopback/外部を分け、種別(ward-layers-report / ward-vector-layer:waterways|parks|railways|roads / ext3dtiles-shared-index / ext3dtiles-sidecar / towns-data / stations-data / favicon / external-map-tile)別に `R.bad` へ集計する。前回の「12〜21件」の内訳は推定のまま(実測再集計は次回の本体実行時)。

### 河川: 既存資産の棚卸し(取得なし)
- リポジトリ内の河川実データは `public/mission37c-layers/osaka-sumiyoshi-9tile/waterways.json`(OSM由来・住吉の9タイルのみ・1.1MB)だけ。
- PLATEAU 2025 source-lock は bldg/tran のみ(`MISSION210_ROADS_WATER.md`)。wtr 未取得。OSM(ODbL)は帰属・share-alike のレビュー前で本体へ載せていない。
- 24区のOSM変換済み(45I)はユーザーPCのみで、CIから読めない。
- よって **河川整合は全区で未測定**。`roadsRivers` ゲートは合格にしない。

### 検収表
`docs/supplement/ward24-acceptance.md` を再生成(列「overlay重複/区外」追加)。旧誤キー集計の13区は「未検証」と表示。**完了 0/24**。実GPU・保留・全域・正式採用は未達のまま。

## 2026-12-17 再集計(旧anonymize誤キー区) — Issue #77

環境: CI(GitHub Actions)、PLATEAU2025 lock内のみ、Overture 2026-11-18.0、N03、隔離(--quarantine-self-intersections)あり。全候補 publishable=false、採用確定0、保留の昇格なし。形状/ID/座標は未保存。headlessブラウザ検証・道路整合は今回**未実施**。

- `run-all-wards.mjs --recount-unfixed`: 旧集計(notClassifiedExcluded無し)の区を再実行。旧集計は `<code>.before-recount2.json`。
- 再集計で重複/区外が実測になった区: 都島・此花・西・浪速・西淀川・東淀川・天王寺・旭・城東・阿倍野・淀川。
- **福島(27103)・住之江(27125)は Overture 429 で停止し、再開実行(resume)の結果が不正(福島の暫定新規 281→4,721、住之江 1,164→5,653)。** 再開時に既存被覆の判定が欠けた疑いだが未調査。この値は採用せず `<code>.resumed-suspect.json` に隔離、`<code>.json` は旧集計(誤キー=重複/区外は未検証)のまま。`<code>.rate-limited-run.json` は429停止直後の記録。**要調査: resume が既存キャッシュ削除後に「新規」を過大に出す。**
- 住吉(27120)・東住吉(27121)は旧形式の集計で `wards/` 外。未再集計。

### 区別(一意・チャンク横断)
| 区 | チャンク | 一意 | 一致 | 保留 | 暫定新規 | overlay | 重複/区外 |
|---|---|---|---|---|---|---|---|
| 27102 | 13/14 | 16331 | 9943 | 6134 | 254 | 253 | 2/1 |
| 27103 | 10/13 | 12186 | 9662 | 2243 | 281 | 281 | 0/0 |
| 27104 | 35/43 | 15418 | 11225 | 3396 | 797 | 797 | 13/0 |
| 27106 | 9/10 | 11911 | 8496 | 3179 | 236 | 236 | 4/0 |
| 27107 | 16/16 | 14521 | 9468 | 4780 | 273 | 273 | 8/0 |
| 27108 | 20/20 | 15840 | 11993 | 3343 | 504 | 504 | 9/0 |
| 27109 | 13/13 | 13278 | 5143 | 7918 | 217 | 216 | 3/1 |
| 27111 | 8/10 | 9285 | 5716 | 3405 | 164 | 164 | 1/0 |
| 27113 | 24/25 | 22776 | 16040 | 6029 | 707 | 707 | 15/0 |
| 27114 | 24/25 | 32362 | 20076 | 11547 | 739 | 739 | 16/0 |
| 27115 | 11/11 | 21844 | 12294 | 9128 | 422 | 422 | 10/0 |
| 27116 | 14/15 | 40739 | 12318 | 27974 | 447 | 447 | 4/0 |
| 27117 | 15/16 | 23534 | 15395 | 7676 | 463 | 461 | 5/2 |
| 27118 | 16/16 | 28120 | 15690 | 11844 | 586 | 584 | 10/2 |
| 27119 | 14/14 | 24463 | 15160 | 8899 | 404 | 404 | 13/0 |
| 27122 | 14/14 | 27828 | 10463 | 16967 | 398 | 398 | 4/0 |
| 27123 | 25/26 | 30641 | 14575 | 15599 | 467 | 467 | 5/0 |
| 27124 | 17/17 | 23356 | 16906 | 5609 | 841 | 839 | 15/2 |
| 27125 | 40/42 | 24207 | 9924 | 13119 | 1164 | 1164 | 0/0 |
| 27126 | 25/25 | 47104 | 9671 | 36252 | 1181 | 1168 | 17/17 |
| 27127 | 20/20 | 18170 | 15038 | 2527 | 605 | 605 | 13/0 |
| 27128 | 19/19 | 18085 | 15513 | 2015 | 557 | 557 | 10/0 |

## 福島・住之江 resume異常の原因と修正（2026-12-17, 親 b933691）

- 原因（コードで確定）: `run-all-wards.mjs` は区ごとに `cache-bldg` を削除するが、`state.json` の `cacheMeshes`（取得済み記録）は残る。再開時に記録を信じて再取得せず、実GMLが欠けたまま `--declared-meshes` で被覆済みと申告 → 既存被覆なしの候補が過大に「新規」へ（福島 281→4,721、住之江 1,164→5,653）。
- 修正: 取得済み判定をディスク上の実GML(非0バイト)に限定（`reconcileCacheMeshes`）。申告メッシュの実GMLが欠ければ `cache-incomplete` で判定中止（`missingGmlMeshes`）。
- 実データ(PLATEAU2025 lock内, Overture 2026-11-18.0, 429は発生せず)の回帰:
  - 福島27103 中断なし: 10/13完了・判定不能3・失敗0、一意12,186・一致9,662・保留2,243・暫定新規281・overlay281。
  - 同区で完了3チャンクを失敗扱い+キャッシュ全削除→再開: chunksDone/一意集計/overlay すべて中断なしと一致、`staleCacheMeshesDropped=20`（バグ経路を通過し再取得）。
  - 住之江27125 中断なし: 40/42・判定不能2、一意24,207・一致9,924・保留13,119・新規1,164・overlay1,164。旧(隔離前の正常値)と一致。resume再現は未実施。
- 集計を `wards/27103.json`,`27125.json` に再保存（旧は `*.before-resume-fix.json`、異常値 `*.resumed-suspect.json` は隔離維持）。重複/区外は福島 5/0、住之江 40/0。
- 未達: 本体Chromeでのクリックvs ID不一致の再現・原因分類は未実施。lock外判定不能(福島3・住之江2)は未判定。保留は昇格なし。全区全ゲート未達、完了0/24。

## 城東のクリックID不一致: 再現・原因分類・最小修正(2026-12-17, 親 04ade73)
環境: CI、PLATEAU2025(lock内)で城東を再生成(既存3D 32,380棟・tran道路15,238面・補完overlay 584棟/16チャンク完了)、本体HTML、Chrome158 headless SwiftShader(**実GPUではない**)、loopback。全候補 publishable=false・採用0。集計のみ(ID/座標/形状は非保存)。

### 再現(全16チャンク×各4棟=63標本。標本は差し替えない)
- 修正前(`docs/supplement/browser/27118-click-id-before-fix.json`): pick(補完)59/63・ID一致59/63・パネル「補完建物」62/63。既存建物クリック 5/5。JSエラー0。ok=false。不一致4件(chunk0/8/15×2)。前回の chunk6/12 の2件と同一標本ではない(別run・別標本。nondeterministic要素あり)。
### 原因分類(不一致4件。`...-causes-probe.json` で8・15チャンクを再現して判別)
1. **道路面による pick 奪取(実不具合・2件)**: 重心が道路面(roads.json area)内の高さ不明候補。本体は道路面を地表+約1.1mに描くが、補完の当たり判定fillは地表0m。drillPick は [other(道路), sup] で道路が手前。辺中点・再pickでも self は取れない。→ **選択不能**。
2. **重心が輪郭外(ハーネスの標本点の問題・1件)**: 頂点平均の重心が凹形状の外。内部代表点では self を pick できる(interiorProbe self=true)。実クリック不具合ではない。
3. **既存建物による遮蔽/描画未確定(1件)**: 初回 pick が既存建物、drillPick に sup が下にある。同点の再pick(待機後)では self 取得=一過性。分類は「既存遮蔽(一過性)」で原因は断定しない。
- 併せてハーネスの欠陥を修正: 補完の ID は `pk.id.featureId` で、従来の `pk.id.id` は常に undefined だったため `pickedSupIsSelf/drillContainsSelf/edgeProbe.self` は常に false だった(前回の「ID フィールド名未確認」の答え)。
### 最小修正
- `public/supplement-layer/supplement-cesium-adapter.js`: 輪郭のみ候補の当たり判定fill高を `z0 + 2.2m`(`PICK_FILL_LIFT_M`、道路1.4m/鉄道2.0mより上)に。輪郭線の位置・表示、座標系 znorth-neg-v1、本体HTMLは不変。fill は alpha 0.12 のため道路上に極薄の色が載る(許容。要目視確認、実GPU未確認)。
- ハーネス: `featureId` 修正、`centroidInsideFootprint/centroidInRoadArea/interiorProbe/retryProbe`、`--point interior`、`--only-chunks`(チャンク選択のみ・内部判定による標本除外なし)。
### 修正後の再検査(同一手順、63標本。`...-after-fix.json`)
- pick(補完)**61/63**・ID一致**61/63**(修正前59/63)・パネル62/63・投影/canvas到達 63/63。道路面起因の2件は消失。
- 残る2件: chunk8 の既存遮蔽(一過性、retryでself)、chunk15 の重心輪郭外(interiorProbe self=true)。**どちらも標本は差し替えず失敗のまま記録**。ハーネス全体 ok=false。
- 既存建物クリック 5/5(補完誤発火0)。JSエラー0。
- ON/OFF: pick は ON=可/OFF=不可/再ON=可。ただし primitive 数は ON135/OFF149/再ON158で、遅延ロードで変動するため「primitive数一致での復元」は **未達(restoredフラグ false のまま)**。
- 404: towns-data2・stations-data1・favicon・ext3dtiles-sidecar1・外部GSI地図タイル11・waterways/parks/railways 各2(元データなし)。
### 未達
- 城東以外(北・中央・港・大正・平野・西成)の再現・再検査は未実施(今回は城東のみ。他区の16件は未診断のまま)。上記原因は他区で同種かの確認が必要。
- 住之江のキャッシュ全削除→再開同等性、全チャンク(標本以外)クリック、実GPU、河川、保留、全域、正式採用は未達。検収表は更新せず**完了 0/24**。
- 再現: `mission79-run --ward joto --max-mb 1500` → `build-ward-road-layer --layers-out temp/layers-root/joto/layers` → `run-ward-chunks --ward-code 27118 --release 2026-11-18.0 --quarantine-self-intersections --max-total-mb 2500` → `cp -al temp/mission79/joto-2025 temp/localroot/pc23/joto-a1` → `verify-ward-same-scene --ward joto --local-root temp/localroot --layers-root temp/layers-root --overlay-dir temp/ward-run/ward-27118/overlay-merged --chunk-state .../state.json --per-chunk 4 [--only-chunks 8,15] [--point interior]`。

## 2026-12-17 北・中央・港…の再検査工程(親 453d497、ブランチ claude/issue-77-20261217-0426)
環境: CI、PLATEAU 2025(lock内)、Overture 2026-11-18.0、N03、隔離あり、本体HTML、Chrome158 headless SwiftShader(**実GPUではない**)、loopback。全候補 `publishable=false`、採用0、保留昇格なし。集計のみ(ID/座標/形状/画像なし)。HTTP 429 は発生せず。
- **ハーネス変更**(`verify-ward-same-scene.mjs`): (1) ON/OFF復元を遅延ロード安定待ち(primitive数が2秒間隔で3回同値、最大40秒)の後に判定し、`reEqualsOn` と `settled` を記録。(2) fill持上げ(+2.2m)の位置整合 `fillAlignment`(nadir・内部代表点で pickPosition を局所座標へ戻す)を追加。テスト `tests/same-scene-settle-wiring.test.js`。
- **城東(27118) 全16チャンク×各4棟=63標本(同一手順・再生成)**: 補完 pick 61/63、ID一致 61/63、パネル62/63、投影/canvas 63/63、既存クリック5/5(補完への誤発火0)、JSエラー0、`ok=false`(失敗は失敗のまま)。不一致2件は前回と同じ chunk 8(既存建物に遮蔽: `occluded-by-existing`)と chunk 15(重心が凹形状の輪郭外)。
- **城東 chunk 8/15 を内部代表点(`--point interior`)で再検査**(`browser/27118-chunk8-15-interior-probe.json`): 標本8、pick 7/8、ID一致 7/8。**chunk 15 は解消**(重心が輪郭外だったことが原因で、クリック機能の欠陥ではない)。**chunk 8 は残存**: 候補が既存建物の下に入り、既存側が選択される(`realMisfire=1`)。既存建物と重なる位置にある可能性があるため、**重複疑いとして保留側で扱う**(昇格・削除はしていない。別途の重複精査が必要)。
- **fill持上げの影響**: nadir 視点で pick 12/12(城東)・12/12(港)、水平差 |dx|,|dz| 最大 0m(測定分解能内)、輪郭のみ候補の pick 高さ中央値 2.2m(= +2.2m。道路1.4m/鉄道2.0mより上)。持上げは水平位置を変えない。**斜め視点の視差(最大 2.2m×tan(傾き))と見た目(alpha 0.12 の極薄色)は未測定**。座標の補正は一切していない。最小修正の必要は今回の測定では見つからず、コード変更なし。
- **ON/OFF**: 城東全体run: ON=158→OFF=150→再ON=158(安定後に厳密一致、pick 可/不可/可)。城東 chunk8/15 再検査run: 146→136→144(安定済みだが2差、pick 可/不可/可)。港: 150→138→150(厳密一致)。**primitive 数の厳密一致はカメラ位置に依存して揺れる**ため、pick 切替を主判定、厳密一致は参考とする。
- **港(27107) 本体同一シーン(再生成: 既存3D 17,200棟・道路9,178面・補完16/16チャンク、一意14,521/一致9,468/保留4,780/暫定新規273/overlay273)**: `--point interior` で 34標本(各チャンク最大3棟)、pick 34/34、ID一致 34/34、パネル 34/34、既存クリック5/5、JSエラー0、`ok=true`。前回(12標本・点は頂点平均)の ID一致 10/12 から、**標本数と標本点の定義が異なる**ため直接の改善比較はできない。tile 404 は未生成レイヤ(waterways/parks/railways)・外部GSI・sidecar 等で、補完の失敗ではない。標本 34/273(12.5%)で全候補ではない。
- **北・中央・大正・平野・西成**: 今回は本体再検査を**未実施**。前回の ID不一致16件の原因は未診断のまま(城東の知見=凹形状重心外・既存遮蔽が同種の可能性があるが、未確認)。次回は `--point interior` で同手順を実行する。
- **住之江(27125)中断再開の同等性**: 中断なし(40/42完了、判定不能2=lock外)の集計と、完了3チャンクを failed 扱い＋キャッシュ全削除→再開(再評価は3チャンク。他37チャンクは保存済み結果を使用)の集計を比較: 一意 24,207、一致 9,924、保留 13,119、暫定新規 1,164、overlay 1,164、**完全一致**(差は取得メッシュ数・MB・時刻のみ=キャッシュ削除の結果)。`staleCacheMeshesDropped=48`。`wards/27125.resume-equivalence.json`。限界: 再評価したのは3チャンクのみ、429での中断再開ではない(429未発生)。
- 検収表(`ward24-acceptance.md`)を再生成: 港・城東の標本列を最新実測に更新(旧集計は `ward-27107/27118-same-scene.before-0426.json` に退避)。**完了は 0/24**。
- 未達: 実GPU、河川、保留(城東 11,844・港 4,780 等)、lock外チャンク、北・中央・大正・平野・西成・生野・東成・天王寺等のブラウザ全チャンク検証、斜め視点でのfill見た目、chunk 8 の重複精査。

## 2026-12-17 北・中央・大正・平野・西成: 内部代表点での本体同一シーン全チャンク再検査(親 afbb01b、ブランチ claude/issue-77-20261217-0526)
環境: CI、PLATEAU2025(lock内)で既存3D再生成→tran道路層→補完チャンク(隔離あり)→本体HTML(`?ext45=1&supplement=1`)・Chrome158 headless SwiftShader(**実GPUではない**)・loopback。`--point interior --per-chunk 3`(各チャンク最大3棟)。全候補 publishable=false・採用0・保留昇格なし。集計のみ(ID/座標/形状/画像は非保存、`docs/supplement/browser/<code>-same-scene-interior.json`)。標本は差し替えず、失敗は失敗のまま。
| 区 | overlay(棟/タイル) | 標本 | pick(補完) | クリック | ID一致 | パネル | 既存クリック | JSエラー | ok |
|---|---|---|---|---|---|---|---|---|---|
| 北 27127 | 605/177 | 37 | 37 | 37 | 37 | 37 | 5/5 | 0 | true |
| 大正 27108 | 504/135 | 44 | 44 | 44 | 44 | 44 | 5/5 | 0 | true |
| 西成 27122 | 398/107 | 37 | 37 | 37 | 37 | 37 | 5/5 | 0 | true |
| 中央 27128 | 557/182 | 48 | 46 | 48 | 47 | 48 | 5/5 | 0 | **false** |
| 平野 27126 | 1,168/286 | 70 | 67 | 70 | 68 | 69 | 5/5 | 0 | **false** |
- 前回(頂点平均・各区12〜33標本)の ID一致 北21/25・中央26/33・大正13/15・平野23/24・西成12/13 に対し、内部代表点では北・大正・西成が全標本一致。**標本数・標本点の定義が異なるため厳密な改善比較ではない**。ただし北・大正・西成の旧不一致は「重心が輪郭外」型だった可能性が高い(分類は未実施・断定しない)。
- 残る不一致: 中央 chunk14(ID一致47/48、pick 46/48)、平野 chunk2・chunk17 ほか(ID一致68/70、pick 67/70、realMisfire 1、`occluded-by-existing` 1・`pick-miss` 1・`unknown` 1)。中央は `unknown` 1・`pick-miss` 1。**ハーネスは ok=false のまま、標本差し替えなし**。既存建物に遮蔽された型は重複疑いとして保留側で維持(昇格・削除なし)。
- 補完候補0のチャンク: 北7/20、中央2/19、平野1/25、西成1/14、大正0(標本なし=未検証)。
- **overlay集計差**: 北605/605・大正504/504・西成398/398・中央557/557(測定時559→557は未分類ID除外)で一意新規と一致。**平野のみ 1,168 < 一意 1,181(差13)**: 前回 `reconcileOverlay` で全件「変換後フットプリント重心が区ポリゴン外」と分類済み(保守側の差)。今回も overlay 1,168 で同値(再現)。「解消」ではなく**原因分類済みの保守側差として維持**。
- 道路: 区別 `wardVec.state=ready`。重心in道路: 西成0.24%・平野0.11%(今回再生成分。他は `docs/supplement/roads/`)。河川は全区でソース無し=未測定。
- **未実施**: 城東 chunk8 の元GML・輪郭・高さ・canonicalId 精査(城東の再生成に約1h要するため今回は時間不足。既存結果=保留側扱いのまま)、住吉・東住吉の旧匿名集計再検査、北・中央・大正・平野・西成の全候補クリック、実GPU、河川、lock外、保留解決、正式採用。**検収表(`ward24-acceptance.md`)は今回再生成していない**(上表は別掲)。完了は 0/24。

## 2026-12-17 城東 chunk8 ほか残存不一致の元GML照合 + 5区の検収表反映(親 ad6cae6、ブランチ claude/issue-77-20261217-0726)
環境: CI、PLATEAU2025(lock内)・Overture 2026-11-18.0・隔離あり。**ブラウザは起動していない**(城東全域の再生成は約1h要するため、必要チャンク(1〜3メッシュ)のみ `run-ward-chunks --chunks` で再実行。各15〜21秒)。全候補 publishable=false・採用0・保留昇格なし・削除なし。集計のみ(`docs/supplement/browser/*-overlap-analysis.json`、ID/座標/形状なし)。
### 検収表
- 北・中央・大正・平野・西成の内部代表点・全チャンク再検査(前回)を `ward-<code>-same-scene.json` に反映(旧は `*.before-0517.json` に退避)、`ward24-acceptance.md` を再生成。標本のみで全候補ではない。中央 47/48・平野 68/70 は ハーネスNG のまま表示。**完了 0/24**。
### 元GML照合(新規 `tools/supplement/analyze-chunk-overlay-vs-existing.mjs`。チャンクの候補を同チャンクの existing-2025.jsonl と同一座標系で比較)
前提: 「chunk N」は本体ハーネス側の番号で、計画順(`run-ward-chunks --dry-run` の順)と同一と**仮定**してメッシュに対応づけた(城東 8→52350432、中央 14→52350421、平野 2→51357414・17→51357453)。ハーネス側の番号付けとの一致は未検証。標本の特定候補は記録されていないため、チャンク内の**全候補**を分析した。
| チャンク | チャンク内候補 | 周辺既存(2025) | 重心が既存輪郭内 | 重なり>5% | 重なり>0 | 最近傍<1m(隣接) | 隔離矩形 |
|---|---|---|---|---|---|---|---|
| 城東 52350432 | 13 | 21,379 | **0** | 0 | 1 | 4 | 0 |
| 中央 52350421 | 39 | 16,603 | **0** | 0 | 4 | 12 | 0 |
| 平野 51357414 | 18 | 12,438 | **0** | 0 | 0 | 3 | 0 |
| 平野 51357453 | 56 | 21,615 | **0** | 0 | 2 | 7 | 0 |
- 結論: 元GML(2025)の輪郭上では、4チャンクのどの候補も既存建物の輪郭に重心が入っていない。したがって城東 chunk8 の「既存建物に遮蔽(`occluded-by-existing`)」は**GML輪郭の重複では説明できない**。有力な仮説(未検証): (a) 最近傍<1m の隣接既存建物(城東13候補中4)の高い屋根・壁が斜めの pick で手前に来た、(b) ブラウザ描画の既存3Dと jsonl の高さ・形状の差。ブラウザ再計測(該当チャンクのみ)が次の最小工程。
- 重複疑い(重なり>5%)は 0。重なり>0 の7棟(城東1・中央4・平野2)は軽微な接触で、分棟合棟かは未判定。これらは保留側(`recommend-hold`)で維持し、昇格・削除はしない。
- 判定は footprint(GroundSurface)・面積のみ。canonicalId(gml:id)・高さの突合(候補は高さ不明)はこの分析では未実施。中央 chunk14・平野 chunk2/17 の不一致(`unknown`/`pick-miss`)の原因は未確定のまま(GML上は遮蔽型ではないことのみ判明)。
### 平野13棟
- overlay 1,168 と一意 1,181 の差13は、全件「変換後フットプリントの重心が区ポリゴン外」(`reconcileOverlay` 分類済み)。**区外分類として維持し、採用・昇格しない**。
### 未達
- 城東 chunk8 の本体ブラウザ再現(該当チャンクのみの再生成+検証)、中央14/平野2・17 の原因確定、既存建物高さ・canonicalId 突合、実GPU、河川、lock外、保留、正式採用。完了 0/24。
### 再現
`node tools/supplement/run-ward-chunks.mjs --ward-code 27118 --release 2026-11-18.0 --chunks 52350432 --quarantine-self-intersections --max-total-mb 800` → `node tools/supplement/analyze-chunk-overlay-vs-existing.mjs --chunk-dir temp/ward-run/ward-27118/chunk-52350432 --out <新規.json>`

## 2026-12-17 中央 chunk「14」の実メッシュID対応と本体Chrome再検査(親 4d07a9d、ブランチ claude/issue-77-20261217-0826)
環境: CI、PLATEAU2025(lock内)、Overture 2026-11-18.0、隔離あり、本体HTML(`?ext45=1&supplement=1`)、Chrome158 headless SwiftShader(**実GPUではない**)、loopback。全候補 publishable=false・採用0・保留昇格なし。集計のみ(`browser/27128-chunk52350421-chunkid-recheck.json`、ID/座標なし)。
### chunk番号と実メッシュIDの対応(実証)
- 従来ハーネスの「chunk N」は `state.json` の `chunks` の**挿入順の添字**で、メッシュIDを記録していなかった。`run-ward-chunks --dry-run` の計画順は昇順IDで、中央(19)では 14=52350421、平野(25)では 2=51357414・17=51357453、城東(16)では 8=52350432。**全チャンクを1回で計画順に実行した state ならこの対応が成り立つ**が、`--chunks` 指定や再実行を含む state では成り立たない(今回の単一チャンク再実行では添字0=52350421)。
- 修正: ハーネスが `state.chunks` のキーを `chunkId` として標本・`perChunk`・`mismatchDiag` に記録(`--only-chunk-ids` 追加)。テスト `tests/same-scene-chunkid-wiring.test.js`(fixture、静的)。前回の「14→52350421」は計画順での仮定で、**過去の run の state での対応は事後には検証不能**(state 破棄済み)。今回は chunkId を実記録。
### 中央 52350421 のみ再生成・再検査(既存3D 2025再生成 18,655棟+道路11,008面+補完39棟/16タイル)
- 標本は**チャンク内の全39候補**(`--per-chunk 39 --point interior`)。投影 39/39、canvas 39/39、実クリック 39/39、パネル「補完建物」39/39、**補完pick 37/39、ID一致 37/39**。既存建物クリック 5/5(補完誤発火0)、JSエラー0、`ok=false`(失敗2件を残す)。同条件で2回実行し、**同じ2件が再現**(失敗は差し替えず)。
- 失敗2件はどちらも高さ不明(輪郭のみ)候補。ローカル診断(ID入り、非コミット)の結果:
  - 真上(pitch -90°): `drillPick` の順序が [other(layer=`poi`), 自己候補]。**自己候補は drillPick に含まれる(=描画・pick可能)が、最前面を施設POI(layer=poi)のマーカーが覆っている**。実クリックは何も選択せず(`clickedNone`、realMisfire 0)。1件は輪郭辺では自己pickが成功(edgeProbe self)。
  - 斜め(pitch -45°、南から北向き、高度200m): 最前面は既存建物(`existing`)で、自己候補は背面側(drill の最後)。つまり斜めでは既存建物に隠れる。
- 結論: この2件は**遮蔽(POIマーカーが真上で、既存建物が斜めで手前)であり、候補のID対応・座標ずれ・クリック処理の欠陥ではない**。最小修正の対象は実証できなかったため**コード修正なし**(POIを補完より後ろへ回すとPOI選択を壊す)。「POI由来」は pick 対象の `id.layer==='poi'` による判定で、POIの実体(どの施設か)は未確認。
- 重複: 前回の GML 照合(39候補、重心が既存輪郭内0・重なり>5% 0)と整合。canonicalId・既存高さとの突合は未実施(候補は高さ不明のままで、保留維持)。
### 範囲・未達
- 標本は中央**1チャンク**(39棟)のみ。平野 chunk2/17 と城東 chunk8 の再検査は**未実施**(平野は約25チャンクで再生成と検証に時間を要する)。城東 chunk8(「既存遮蔽」型)が同じPOI型かどうかは**未確認**。
- 検収表(`ward24-acceptance.md`)は変更していない(今回は中央の単一チャンク再検査で、全チャンク標本の置換ではない)。実GPU、河川、lock外、保留、正式採用は未達。**完了 0/24**。
- 再現: `mission79-run --ward chuo` → `build-ward-road-layer ... --layers-out temp/layers-root/chuo/layers` → `run-ward-chunks --ward-code 27128 --chunks 52350421 --quarantine-self-intersections` → `cp -al temp/mission79/chuo-2025 temp/localroot/pc23/chuo-a1` → `verify-ward-same-scene --ward chuo --local-root temp/localroot --layers-root temp/layers-root --overlay-dir temp/ward-run/ward-27128/overlay-merged --chunk-state .../state.json --per-chunk 39 --point interior --diag-local <非公開パス> --out <新規.json>`(約7分)。

## 2026-12-17 平野 51357414/51357453・城東 52350432 の限定再生成と chunkId 付き本体Chrome検査(親 51164e2、ブランチ claude/issue-77-20261217-0926)
環境: CI、PLATEAU2025(lock内)・Overture 2026-11-18.0・隔離あり、本体HTML(`?ext45=1&supplement=1`)、Chrome158 headless SwiftShader(**実GPUではない**)、loopback。全候補 publishable=false・採用0・保留昇格なし。集計のみ(`browser/27118-chunk52350432-chunkid-recheck.json`、`browser/27126-chunk51357414-51357453-chunkid-recheck.json`。ID/座標なし)。ローカル診断(ID入り)は temp のみで非コミット。
### 実行(各区: mission79-run(--max-mb 1200)→ build-ward-road-layer → `run-ward-chunks --chunks` → verify-ward-same-scene `--per-chunk N --point interior`)
- 城東: 既存3D再生成・道路 15,238面。`--chunks 52350432` は 9 秒。平野: 既存3D再生成・道路 19,822面。`--chunks 51357414,51357453` は 13 秒。(城東の再生成は約1h、との旧記載は不正確で、今回は mission79-run が数分で完了。`--max-mb 400` の既定では計画が拒否されるため 1200 を指定。)
### chunkId 付き結果(標本=そのチャンクの overlay 内の**全候補**。実メッシュIDで記録)
| 区/チャンク | 標本(=全候補) | 投影/canvas/クリック | 補完pick | ID一致 | パネル | 既存クリック | JSエラー | ok |
|---|---|---|---|---|---|---|---|---|
| 城東 52350432 | 7 | 7/7/7 | 7 | **7/7** | 7 | 5/5 | 0 | true |
| 平野 51357414 | 18 | 18/18/18 | 18 | **18/18** | 18 | (同一run) | 0 | — |
| 平野 51357453 | 35 | 35/35/35 | 34 | **34/35** | 35 | 5/5(run全体) | 0 | false |
- 平野 run 全体: 53標本、ID一致 52/53、既存 5/5、補完誤発火 0。失敗1件は差し替えず記録。
- **旧「城東 chunk8」「平野 chunk2/17」は同一失敗と断定しない**(旧ハーネスは state の挿入順の添字で、メッシュIDを持たない。対応は仮定)。今回、城東 52350432 は全候補 7/7 一致で、旧 chunk8 の「既存遮蔽」は**再現しなかった**。ただし旧失敗がこのメッシュだったかは検証不能。旧記録は消していない。
- 候補数が前回の GML 照合(城東13・平野18/56)と違う理由: 今回は統合overlay(保留・分類なし・区外重心を除外後)の件数(城東7・平野18/35)。照合は jsonl 全体を見ていた。
### 平野 51357453 の失敗1件(高さ不明)の分離(ローカル診断)
- 真上: drillPick 順 [施設POI(layer=poi), 自己候補, 道路(roads.json)]。**自己候補は pick 可能だが最前面を POI マーカーが覆う**。実クリックは何も選択せず(`clickedNone`、他候補への誤発火 0)。
- 斜め(pitch -45°): 最前面は道路(roads.json の tran)、次が自己候補。**道路面が手前**。重心は道路面内(`centroidInRoadArea=true`)。
- 結論: POIによる遮蔽(真上)+道路面の重なり(斜め)で、ID対応・座標・クリック処理の欠陥とは言えない。先の fill 持ち上げ(+2.2m)後も斜めで道路が手前になる点は**未解決の見え方の課題**。POIを後ろへ回すと POI 選択を壊すため**コード修正はしていない**。既存建物の選択も変更なし。
### 検収表
- `ward24-acceptance.md` に別欄「単一チャンク限定再検査(ゲート外)」を追加(中央 52350421 の **37/39**、城東 7/7、平野 52/53)。**ゲート・完了には影響しない**(単一チャンクのみ、全チャンク標本の代わりにならない)。テスト追加済み(fixture、16件 pass)。**完了 0/24**。
### 未達
- 高さ不明・canonicalId 未照合は保留維持。全チャンク再検査(城東16・平野25・中央19)は未実施。次の計画: 区ごとに全チャンクの `--chunks` 無し再生成(`run-all-wards`)後に `--per-chunk 40 --only-chunk-ids` で実施。実GPU・河川・lock外・斜め視点での道路手前問題・正式採用は未達。

## 城東(27118) 16チャンク全域の再生成と本体Chrome検査(chunkId固定・Issue77 run 50031201904)
環境: CI、PLATEAU2025(lock内)・Overture 2026-11-18.0・隔離あり、Chrome158 headless SwiftShader(**実GPUではない**)、loopback、本体HTML `?ext45=1&supplement=1`+道路層。全候補 publishable=false・採用0・保留/高さ不明/canonicalId未照合の昇格なし。集計のみ。
- 再生成: `mission79-run --ward joto`(38秒)→`build-ward-road-layer`(道路15,238面)→`run-ward-chunks --ward-code 27118 --quarantine-self-intersections`(**16/16チャンク完了、103秒**)。overlay 584棟/156タイル(一意の暫定新規と整合: overlayMinusUniqueSourceIds=-2、区外重心2のため)。
- 本体Chrome(`--per-chunk 6 --point interior`、chunkId=メッシュIDで固定、`docs/supplement/browser/27118-allchunks-fixedid.json`): 16/16チャンクを検査。**標本93/584(15.9%)、未検査491**。投影93・canvas到達93・クリック93・パネル93、pick(補完)92、ID一致**92/93**。既存建物クリック5/5(補完への誤発火0)、JSエラー0、道路層ready、ON/OFF復元OK(pick 可/不可/可、primitive 175→166→175厳密一致)。ハーネス全体 ok=false。
- 失敗1件: chunk 52350423 の1棟が pick-miss(高さ不明・重心/輪郭由来の疑い。**遮蔽ではなく、真のID不一致とも断定していない**)。標本は差し替えず記録。前回の城東chunk8(=52350432)は今回6/6一致(同一標本ではない)。
- **全584候補のクリックは未達**: 全件実行は30分超で終わらず(1標本あたり推定数十秒)中止、標本6/チャンクに縮小。
- 平野・中央の同検査は時間の都合で未実施(前回値のまま)。renderedVsAttrs は matched=0(未測定扱い)。
- 未達: 実GPU、河川、斜め視点、保留11,844、canonicalId/高さの照合、全候補クリック。**完了 0/24**。

## 2026-12-17 城東 chunk 52350423 の全件検査(穴考慮の代表点後)と引継ぎ監査(親 7bcc7de、ブランチ claude/issue-77-20261217-1414、run 50072899578)
環境: CI、PLATEAU2025(lock内)・Overture 2026-11-18.0・隔離あり、本体HTML `?ext45=1&supplement=1`+道路層、Chrome158 headless SwiftShader(**実GPUではない**)、loopback。全候補 publishable=false・採用0・保留昇格なし。集計のみ(`browser/batches/27118-52350423.json`、ID/座標なし)。
### 引継ぎ監査
- 実HEAD `7bcc7de`(親 `fe84a77`)を確認。前回の城東584棟バッチ(チャンク単位)の**実測集計は、リポジトリに保存されていなかった**(`docs/supplement/browser/` に batch 集計なし、temp は破棄済み)。よって前回バッチ結果は**未確認**として扱う。
- 再生成を再現: `mission79-run --ward joto --max-mb 1200`、道路層15,238面、`run-ward-chunks --ward-code 27118`(16/16、145秒)、overlay **584棟**(前回と同値、overlayMinusUniqueSourceIds=-2)。
### chunk 52350423(穴=中庭を考慮した内部代表点、`--supplement-only`、全候補)
- 候補**88/88を検査**(旧は標本6のうち1件失敗)。投影88・canvas88・実クリック88・パネル88、補完pick **87/88**、ID一致 **87/88**、JSエラー0。所要約12分(ソフトウェアGL)。
- 失敗1件は残存: drillPick=[other, sup] で自己候補は含まれ(`drillContainsSelf`)、輪郭辺では自己pick成功(`edgeProbe.self`)、最前面は `other`(種別は施設POI/道路のいずれか、本診断では未特定)。**遮蔽型で、ID対応・クリック処理の欠陥とは断定しない**。標本の差し替えなし、コード修正なし(POIを後ろへ回すとPOI選択を壊すため)。
- 代表点の穴考慮修正(7bcc7de)の効果: 旧失敗(重心が輪郭外)型ではなく、遮蔽型が残ったことを確認。ただし旧失敗と**同一候補かは検証不能**。
### 584棟全件検査の再開点
- 完了チャンク: 52350423(88棟、87/88)のみ。**未検査: 残り15チャンク(約496棟)**。1チャンク約12分のため、1ジョブでの全件は不可。再開: `run-click-batches.mjs --ward joto --ward-code 27118 ... --batch-dir docs/supplement/browser/batches-27118 --budget-min 25`(完了チャンクはスキップ、同一chunkIdは最新1件のみ採用=重複計上なし)。
- 既存建物クリック・ON/OFFは `--supplement-only` のため今回未実施(前回値 5/5・復元OK のまま)。
### 位置ずれ系(別系統)の選定
- 最新 `a62c89a`(旧経路比較)・`2edf483`(平野/東住吉境界)の記録を再確認: 建物変換器と本体ベクタ描画の最終ECEF差は <0.01m、2025 tran との平行移動/回転(福島・西・北・中央)は(0,0)/0°。修正対象は**未特定**。PC版2024建物×45I(OSM)は CI で読めず、**実機で未確認**。無根拠な一律移動はしない。
- 次の最小実装(未実施・別ブランチ): 旧OSMタイルの焼き込み原点/縮尺の仮説表(原点経度丸め1.83m一定、球面mpd 4.6〜20.2m等)と launcher の `logs/ward24-alignment.json` totals を照合する。今回は新規コードなし。
### 未達
- 城東 残り15チャンク、中央14/平野2・17の同種検査、canonicalId・既存高さ照合、実GPU、河川、lock外、保留、正式採用。**完了 0/24**。

## 2026-12-17 城東 残りチャンクの全候補検査・再開(親 a28414f、ブランチ claude/issue-77-20261217-1626、run 50100748272)
環境: CI、PLATEAU2025(lock内)・Overture 2026-11-18.0・隔離あり、本体HTML(`?ext45=1&supplement=1`)+道路層、Chrome158 headless SwiftShader(**実GPUではない**)、loopback。全候補 publishable=false・採用0・保留/高さ不明/canonicalId未照合の昇格なし。集計のみ(`browser/27118-allcandidates-resume-1217-1626.json`、`browser/batches/`。ID/座標なし)。ID入り診断は /tmp のみで非コミット。稼働中ジョブは自分のみと開始前に確認。
### 再現
再生成(mission79-run 約40秒、道路層 15,238面、`run-ward-chunks` 16/16・126秒、overlay 584棟、overlayMinusUniqueSourceIds=-2)は前回と同値。`run-click-batches --budget-min 22 --batch-dir docs/supplement/browser/batches`(`--supplement-only`、`--point interior`)。既存の 52350423(87/88)は同 batch-dir の既存ファイルを再利用し、**重複計上なし**(同一chunkIdは最新1件)。
### 結果(全候補を検査したチャンクのみ。実Chrome・実データ)
| chunkId | 候補 | クリック | pick(補完) | ID一致 | パネル |
|---|---|---|---|---|---|
| 52350412 | 3 | 3 | 3 | 3 | 3 |
| 52350413 | 13 | 13 | 13 | 13 | 13 |
| 52350414 | 41 | 41 | 41 | 41 | 41 |
| 52350415 | 17 | 17 | 16 | 16 | 16 |
| 52350422 | 8 | 8 | 8 | 8 | 8 |
| 52350423(既存証跡) | 88 | 88 | 87 | 87 | 88 |
| 52350424 | 72 | 72 | 72 | 72 | 72 |
- **全候補検査済み 7/16チャンク、242/584棟(41.4%)**。クリック 242、補完pick 240、ID一致 **240/242**、失敗2(pickMiss 2・idMismatch 2: 52350415 の1件、52350423 の1件)。**今回新規に検査したのは6チャンク(154棟、153/154)**。
- 未検査 342棟(9チャンク: 52350425, 432, 433, 434, 442, 443, 444, 453, 454)。52350425 は ETIMEDOUT(ソフトウェアGL。バッチ25分上限内で未完了)で**未完・不合格でも合格でもなく未検査**。`batch-*-52350425.json` に fatal を記録し、再開時は再実行される。
### 52350415 の失敗1件(高さ不明)の分類(ローカル診断)
- 真上・斜めとも pick は自己候補を返し、drillPick には**自己候補のみ**(他レイヤーに覆われていない)。しかし実マウスクリックでは何も選択されなかった(`clickedNone`、他候補への誤発火なし)。
- したがって **遮蔽型ではない**。原因は未特定(遅延読込の途中でクリックした、または高さ不明の輪郭のみ候補の実クリック時 pick 位置差、のいずれかの可能性。未検証)。標本は差し替えず、コード修正なし(原因が実証できていないため)。52350423 の1件は前回どおり遮蔽型(POI/道路)で、同種ではない。
### ゲート・範囲
- ゲート維持: 正式採用0、canonicalId・既存高さ照合、河川、権利、実GPU、保留11,844、lock外は未達。既存建物クリック・ON/OFFは `--supplement-only` のため今回未実施(前回値のまま)。位置ずれ系とは統合せず、住吉は対照にしていない。
- **完了 0/24**。
### 再開
`node tools/supplement/run-click-batches.mjs --ward joto --ward-code 27118 --local-root temp/localroot --layers-root temp/layers-root --overlay-dir temp/ward-run/ward-27118/overlay-merged --chunk-state temp/ward-run/ward-27118/state.json --batch-dir docs/supplement/browser/batches --agg-out <新規json> --point interior --budget-min 22`(pending=9、先頭 52350425 から。25分上限を超える場合は `--only-chunk-ids` で分割)。

## 2026-12-17 城東 未検査チャンクの追加検査(親 ece007a、ブランチ claude/issue-77-20261217-1726、run 50113601261)
環境: CI、PLATEAU2025(lock内)・Overture 2026-11-18.0・隔離あり、本体HTML(`?ext45=1&supplement=1`)+道路層、Chrome158 headless SwiftShader(**実GPUではない**)、loopback。全候補 publishable=false・採用0・保留/高さ不明/canonicalId未照合の昇格なし。集計のみ(`browser/27118-allcandidates-resume-1217-1726.json`、`browser/batches/`)。稼働中ジョブは自分のみと開始前に確認。
- 再生成(mission79-run→build-ward-road-layer 15,238面→run-ward-chunks 100秒、overlay 584棟)は前回と同値。`run-click-batches` に `--skip-chunk-ids` を追加し、タイムアウトした 52350425 を後回しにして他の未検査チャンクを先に検査(17分予算)。既存の完了チャンクは同 batch-dir を再利用し**重複計上なし**。
- 結果(集計): 全候補検査済み **11/16チャンク、377/584棟**、クリック377、補完pick 374、ID一致 **374/377**、失敗3(pickMiss 3・idMismatch 3: 52350415 の1件、52350423 の1件(既存証跡)、**今回新規の 52350432 の1件**)。52350432 は前回 chunkId 付き再検査では 7/7 一致だったが今回 6/7 で、**実行間で結果が揺れる(原因未特定、標本差替えなし)**。未検査はチャンク割当済み候補を除き 207棟(うち 5チャンク pending: 52350425, 443, 444, 453, 454。443 は ETIMEDOUT で、合否ではなく未検査。batch に fatal を記録し再開時に再実行)。
- 52350415 の非遮蔽クリック不一致の再現・原因特定は**未実施**(予算22分を未検査チャンクの検査に使い切った)。標本の差替えなし、コード修正なし。
- 52350425 は分割・再開用の小分け化は未着手(`--skip-chunk-ids` で後回しにできるのみ)。再開: 同コマンド(完了チャンクはスキップ)。
- 未達: 実GPU、河川、canonicalId/高さ照合、保留11,844、lock外、正式採用。位置系 1ad1d75 は触れず補正なし、住吉は対象外。**完了 0/24**。

## 2026-12-18 城東 残りチャンクの検査と候補単位の再開可能な小分け(親 35c97cc、ブランチ claude/issue-77-20261217-2026、run 50149823934)
環境: CI、PLATEAU2025(lock内)・Overture 2026-11-18.0・隔離あり、本体HTML(`?ext45=1&supplement=1`)+道路層、Chrome158 headless SwiftShader(**実GPUではない**)、loopback。全候補 publishable=false・採用0・保留/高さ不明/canonicalId未照合の昇格なし。集計のみ(`browser/27118-allcandidates-resume-1218-0525.json`、`browser/batches/`)。開始時に実HEAD 35c97cc(ブランチ `claude/issue-77-20261217-1726`)を確認し、作業ブランチを合わせた。
### 実装(候補単位の小分け)
- `verify-ward-same-scene.mjs`: `--candidate-offset/--candidate-limit`(チャンク内の決定的な候補順の連続区間)。バッチ行に `range` を記録。
- `tools/lib/click-batches.js`: 同一チャンクの range バッチを和集合で集計し、全区間が [0,候補数) を覆ったときだけ完了。隙間があれば pending のまま、同一区間の再実行は二重計上しない、fatal は無視。
- `run-click-batches.mjs --slice N`: 1バッチN候補。タイムアウトしたチャンクは繰り返さず次へ(fatal記録)。再開時は連続して覆われた先頭区間を飛ばす。`tests/click-batches-ranges.test.js`(4件)+既存7件 = 11/11 pass(fixture)。
### 実測(再生成: 城東 overlay 584棟は前回と同値。クリックは実Chrome・実データ)
- 全候補検査済み **13/16チャンク、485/584棟**。クリック485、補完pick 481、ID一致 **482/485**(pickの不一致4と ID不一致3は、52350415・52350423・52350432 の既存失敗＋集計差。**失敗は消していない**)、パネル483。
- 今回新規: 52350444 は 40/40 全一致(通常バッチ)。52350425 は小分け2回(20+8)で 28/28 全一致(前回 ETIMEDOUT だったものが完了)。
- 52350443(70候補)は小分けで 40/70 まで(r0・r20 完了、r40 は途中でタイムアウト=未検査)。**未完・合否ではなく未検査**。
- 52350453・52350454 は予算(22分)内に検査できず**未検査**(453 は通常バッチで ETIMEDOUT)。未検査は計99棟。
- 52350415 の非遮蔽失敗・52350432 の揺れ・52350423 の遮蔽型は、今回再診断していない(失敗として維持)。
### ゲート・範囲
- 検収表(`ward24-acceptance.md`)を最新集計に同期(城東の全候補検査列のみ。ゲートは不変)。**完了 0/24**。
- 位置系 1ad1d75 は触れず補正なし(福島・西のPC旧資産実測待ち)、住吉は位置対象/対照から除外。canonicalId・高さ・河川・権利・実GPU・正式採用は未達。#75統合は後続。
### 再開
`node tools/supplement/run-click-batches.mjs --ward joto --ward-code 27118 --local-root temp/localroot --layers-root temp/layers-root --overlay-dir temp/ward-run/ward-27118/overlay-merged --chunk-state temp/ward-run/ward-27118/state.json --batch-dir docs/supplement/browser/batches --agg-out <新規json> --only-chunk-ids 52350443,52350453,52350454 --slice 20 --point interior --budget-min 20`(1スライスはCIで約3〜4分)。

## 2026-12-18 城東 残り99棟の再開(親 ad16d38、ブランチ claude/issue-77-20261217-2126、run 50161415106)
環境: CI、PLATEAU2025(lock内)・Overture 2026-11-18.0・隔離あり、本体HTML(`?ext45=1&supplement=1`)+道路層、Chrome158 headless SwiftShader(**実GPUではない**)、loopback。全候補 publishable=false・採用0・保留/高さ不明/canonicalId未照合の昇格なし。集計のみ(`browser/27118-allcandidates-resume-1218-0640.json`、`browser/batches/`。ID/座標なし)。開始前に実HEAD ad16d38、他の稼働中Actionsが無いこと(自分のrunのみ)を確認。
### 再現・入力整合
再生成(mission79-run→道路層15,238面→`run-ward-chunks` 16/16・126秒)は overlay **584棟**・overlayMinusUniqueSourceIds=-2 で前回と同値。割当候補584・チャンク未割当0。入力が変わっていれば range の和集合が [0,候補数) を覆わず pending になるが、今回その兆候なし(チャンク別候補数が既存証跡と一致)。
### 結果(`--slice 20`、実Chrome・実データ。失敗は消していない)
- 52350443(70): r40・r60 を再検査し完了。通常 pick 68・ID一致 69・パネル 69/70。**過去の r20/r40 の batch-failed(タイムアウト)記録は残し**、同一区間の成功行のみ採用(二重計上なし)。
- 52350453(42): r0/r20/r40 完了。pick 41・ID一致 42/42。
- 52350454(27): r0(20棟)のみ完了(20/20)。残り r20(7棟)は未検査。
- 全候補検査済み **15/16チャンク(+454の20棟)、577/584棟**。クリック577、補完pick 571、ID一致 **573/577**、パネル 574、失敗: pickMiss 6・idMismatch 4。未検査 **7棟**(52350454 の r20)。52350454 r0 の一部に ETIMEDOUT の記録あり(再実行で成功)。
- 52350415/423/432 の既存失敗、および非遮蔽の不一致は、今回**再診断していない**(失敗として維持)。
### ゲート・範囲
- 検収表を同期(城東の全候補検査列のみ。ゲートは不変)。**完了 0/24**。標本/全候補検査の成功は合格ではない。
- 位置系(福島・西はPC旧資産の実測待ち)は触れず補正なし、住吉は位置対象/対照から除外。canonicalId・高さ・河川・権利・実GPU・正式採用は未達。
### 再開
`node tools/supplement/run-click-batches.mjs --ward joto --ward-code 27118 --local-root temp/localroot --layers-root temp/layers-root --overlay-dir temp/ward-run/ward-27118/overlay-merged --chunk-state temp/ward-run/ward-27118/state.json --batch-dir docs/supplement/browser/batches --agg-out <新規json> --only-chunk-ids 52350454 --slice 20 --point interior --budget-min 8`(pending=1、r20 から)。
### 追記: 52350454 r20 完了(`browser/27118-allcandidates-resume-1218-0650.json`)
- 52350454 の残り7棟を検査し 27/27 全一致。**全16チャンク・584/584棟を全候補検査済み**(クリック584、補完pick 578、ID一致 **580/584**、パネル 581、失敗: pickMiss 6・idMismatch 4。**失敗は消していない**。未検査0)。
- ただしこれはブラウザ全候補クリック検査の完了であり**合格ではない**: 失敗4〜6件(52350415・423・432・443 等)の原因は未診断、canonicalId・高さ照合、河川、実GPU、保留11,844、権利は未達。**完了 0/24**。

## 2026-12-18 城東 不一致4・pick miss6の限定診断(親 461ecc0、ブランチ claude/issue-77-20261217-2226、run 50172648298)
環境: CI、PLATEAU2025(lock内)・Overture 2026-11-18.0・隔離あり、本体HTML(`?ext45=1&supplement=1`)+道路層、Chrome158 headless SwiftShader(**実GPUではない**)、loopback。全候補 publishable=false・採用0・保留/高さ不明/canonicalId未照合の昇格なし。集計のみ(安定ID・座標は `temp/diag`=gitignore のローカルのみ)。開始前に実HEAD 461ecc0 と、自分以外に稼働中のrunが無いことを確認(同時刻に完了済みのrun 1件のみ)。
### 重複関係(既存batchの集計から。失敗は除外・差替えなし)
| チャンク/区間 | 検査 | pick miss | ID不一致 | パネル不一致 | 既存cause |
|---|---|---|---|---|---|
| 52350415 | 17 | 1 | 1 | 1 | pick-miss(重心外/高さ不明) |
| 52350423 | 88 | 1 | 1 | 0 | pick-miss(同上) |
| 52350432 | 7 | 1 | 1 | 1 | occluded-by-existing |
| 52350443 [60,70) | 10 | 1 | 1 | 1 | occluded-by-existing |
| 52350443 [20,40) | 20 | 1 | 0 | 0 | unknown |
| 52350453 [20,40) | 20 | 1 | 0 | 0 | unknown |
- pick miss 6件のうち4件は ID不一致と重なる(415/423/432/443後半)。残り2件(443前半・453)は pick のみ不一致で、**実クリックでは自己IDを選択できている**。
### 再生成と再検査(実データ)
- 再生成は mission79-run→道路層→run-ward-chunks。overlay 156タイル・584棟で前回と同値。再検査は `--diag-local` で非公開ローカル診断。
- **52350415 は今回 17/17 全一致で、前回の不一致は再現しなかった**(実行間で揺れる。原因は未確定。失敗記録は消さない)。
- **52350432 は pick のみ不一致1件が再現**(ID一致 7/7)。同一点の真上 pick は自己候補を返し、斜め(pitch -45°)の pick は既存建物を最前面に返し自己候補は drillPick の2番手。→ 斜め視点での既存建物屋根による遮蔽型(座標ずれ・ID対応の欠陥ではない)。
### 再検査結果(6区間・162棟、実Chrome・実データ、JSエラー0。集計 `browser/27118-failure-diagnosis-1218.json`)
| 区間 | 検査 | pick | ID一致 | 判定 |
|---|---|---|---|---|
| 52350415 | 17 | 17 | 17 | 前回失敗は**再現せず**(実行間の揺れ、原因未特定) |
| 52350432 | 7 | 6 | 7 | pickのみ再現。真上は自己、斜めは既存建物が最前面(**斜め遮蔽型**) |
| 52350423 | 88 | 87 | 87 | 再現。真上 pick で POI(xr:poi)が自己候補の手前、斜めは自己。**POIマーカーが優先**(クリックは何も選択されず) |
| 52350443[20,40) | 20 | 20 | 20 | 再現せず(正常対照) |
| 52350443[60,70) | 10 | 9 | 9 | 再現。斜め遮蔽型(真上は自己) |
| 52350453[20,40) | 20 | 20 | 20 | 再現せず(正常対照) |
- 合計 162棟中 pick 159・ID一致 160・パネル 162。**遮蔽型3件(432・443後半=既存建物の屋根、423=POI)は座標・ID対応・クリック処理の欠陥ではなく、高さ不明の輪郭のみ候補が他要素の背後に入る表示上の性質**と判断。再現しなかった3区間は原因未特定(揺れ)。
- 区別: 座標=真上 pick で自己候補が取れるため位置ずれの証拠なし/ID=一致または自己のdrill候補あり/ハーネス=初回pickタイミング(443前半・453は今回クリアのため遅延ロード由来の可能性、未検証)。
- **コード修正なし**: 根拠のある欠陥が実証されず、POI優先や既存建物優先を変えると既存クリックを壊すため。過去の失敗記録・標本は消去・差替えなし。
- 未実施: 全件(584)再検査(再生成後の6区間のみ)、既存建物クリック・ON/OFF(`--supplement-only`)、canonicalId・高さ照合、河川、実GPU、保留11,844、権利。福島・西のPC旧資産診断は未測定、住吉は対象外、補正なし。**完了 0/24**。検収表は全件検査(584/584・ID一致580)と合否を別扱いのまま、ゲート変更なし。
### 再開点
再生成 `mission79-run --ward joto --max-mb 1500` → `build-ward-road-layer`(layers-out temp/layers-root/joto/layers) → `run-ward-chunks --ward-code 27118 --release 2026-11-18.0 --quarantine-self-intersections` → `cp -al temp/mission79/joto-2025 temp/localroot/pc23/joto-a1`、その後 `verify-ward-same-scene --only-chunk-ids <id> [--candidate-offset N --candidate-limit M] --supplement-only --point interior --diag-local <非公開パス>`。次の最小工程: 斜め遮蔽型の高さ不明候補に対し、pickを真上固定にする/POI優先の仕様判断(オーナー判断が必要)、既存建物クリック回帰の再実施。

## 2026-12-18 中央(27128) 全候補検査バッチ(第1回・再開可能)
親 c4bc0ed。実データ・CI・Chrome headless SwiftShader(実GPUではない)・loopback。城東の証跡(584/584検査、ID一致580/584、遮蔽型3)は変更せず保持し、城東の追加調査はしていない。
- 再生成: mission79-run(約67秒)→道路層 11,008面→run-ward-chunks(151秒、overlay 557棟、overlayMinusUniqueSourceIds=0。前回と同値)。
- `run-click-batches --slice 20 --point interior --budget-min 19`(真上相当の内部代表点。斜め遮蔽は別記録): 19チャンク中 **5チャンク完了**、検査 **87/557(15.6%)**、pick(補完)79、ID一致82、パネル86、失敗 pickMiss 8・idMismatch 5・未クリック0。**未検査 470候補・pending 14チャンク**(うち 52350329 は ETIMEDOUT=ソフトウェアGLの時間切れで機能不具合とは区別)。
- 合格ではない: allCandidatesChecked=false。合格条件は緩めていない。失敗の原因分類(遮蔽/凹形状/pick奪取)は未実施。ID入り診断は非公開 /tmp のみ(コミットなし)。
- 再開: `mission79-run --ward chuo --max-mb 1500` → `build-ward-road-layer --ward chuo --tran temp/mission79/chuo-work/tran --ward-dir temp/mission79/chuo-2025 --layers-out temp/layers-root/chuo/layers` → `run-ward-chunks --ward-code 27128 --release 2026-11-18.0 --quarantine-self-intersections --max-total-mb 2000` → `cp -al temp/mission79/chuo-2025 temp/localroot/pc23/chuo-a1` → `run-click-batches ... --batch-dir docs/supplement/browser/batches-27128 --agg-out <新規json>`(完了チャンクはスキップ)。
- 平野(27126)・他区は今回未着手。正式採用0、publishable=false、河川/実GPU/canonicalId・高さ突合/lock外ゲート維持。

## 2026-12-18 中央(27128) 全候補検査 第2回(再開、親 dab3108、run 50192222284)
開始前に実HEAD dab3108(ブランチ `claude/issue-77-20261217-2348`)を確認。稼働中Actionsは自分のrunのみ(競合なし)。環境: CI、PLATEAU2025(lock内)・Overture 2026-11-18.0・隔離あり、本体HTML+道路層、Chrome headless SwiftShader(**実GPUではない**)、loopback。全候補 publishable=false・採用0。集計のみ(ID・座標なし)。
- 再生成: overlay **557棟**・overlayMinusUniqueSourceIds=0(前回と同値。入力不変)。
- `run-click-batches --slice 20 --point interior --budget-min 20`(`batches-27128` に追記。前回の87棟は区間の和集合で**重複計上なし**)。
- 累計: 19チャンク中 **10チャンク全候補検査済み**、検査 **246/557(44%)**、クリック246、補完pick 235、ID一致 **238/246**、パネル 244。失敗: pickMiss 11・idMismatch 8・未クリック0。**未検査 311棟・pending 9チャンク**(52350410/411/412/420/421/422/430/431/432)。
- 小分け再試行: 52350329 は今回完了(前回 ETIMEDOUT)。52350410 の r0(20) は ETIMEDOUT=ソフトウェアGLの時間切れで、機能不具合とは区別(未検査として残る)。
- 失敗の原因分類(遮蔽/凹形状/pick奪取)は**未実施**(検査完了を優先)。前回の 52350421 の失敗記録は保持。
- **合格ではない**: allCandidatesChecked=false。検収表(`ward24-acceptance.md`)の中央行を最新集計(246/557、ID一致238)に更新。ゲート不変、**完了 0/24**。
- 再開: 前回記載の再生成コマンド後、`run-click-batches --ward chuo --ward-code 27128 ... --batch-dir docs/supplement/browser/batches-27128 --agg-out <新規json> --slice 20 --point interior --budget-min 20`(完了区間はスキップ)。
- 平野(27126)の再開点: 全候補検査は未着手(標本70棟・限定チャンク53棟のみ)。再生成後 `run-click-batches --ward hirano --ward-code 27126 ... --batch-dir docs/supplement/browser/batches-27126 --slice 20 --point interior`。1168棟・25チャンクのため複数回に分ける。
- 未達: 実GPU、河川、canonicalId/高さ照合、保留、lock外。福島・西のPC旧資産は未測定、住吉は位置対象/対照から除外、一律補正なし。正式採用0。

## 2026-12-18 中央(27128) 全候補検査 第3回(再開、親 d7e3032、run 50209308176)
開始前に実HEAD d7e3032(ブランチ `claude/issue-77-20261218-0026`)を確認。稼働中Actionsは自分のrunのみ(競合なし)。環境: CI、PLATEAU2025(lock内)・Overture 2026-11-18.0・隔離あり、本体HTML+道路層、Chrome headless SwiftShader(**実GPUではない**)、loopback。全候補 publishable=false・採用0。集計のみ(ID・座標なし)。
- 再生成: overlay 557棟(前回と同値)。mission79(約1分)→道路層→run-ward-chunks(87秒)。
- 52350410(95候補)は前回 slice20 で ETIMEDOUT のため **slice 5 に小分け**: 30/95 まで進み [30,35) で再び ETIMEDOUT(ソフトウェアGLの時間切れ。機能不具合とは区別、未検査として残る)。
- その後 他チャンクを slice 20・14分予算で実行。累計(重複計上なし、`browser/27128-allcandidates-resume-1218-b2.json`): 19チャンク中 **11チャンク全候補検査済み**、検査 **350/557(62.8%)**、クリック350、補完pick 337、ID一致 **341/350**、パネル 347。失敗: pickMiss 13・idMismatch 9・未クリック0(失敗は消さず・差替えなし)。未検査 207棟・pending 8チャンク(52350410/412/420/421/422/430/431/432)。52350412 [20,40) は ETIMEDOUT。
- ETIMEDOUT の失敗原因は匿名集計のみ(batchFailures)。失敗の原因分類(遮蔽/凹形状/pick奪取)は未実施。
- **合格ではない**: allCandidatesChecked=false。検収表の中央行を更新。ゲート不変、**完了 0/24**。
- 福島・西のPC旧資産の位置診断: 未入手のため未測定(補正なし)。住吉は対象・対照から除外。既存建物・POI優先は変更なし。canonicalId・高さ・河川・実GPU・lock外・保留・正式採用は未達。
- 再開: 前回記載の再生成コマンド後、`run-click-batches ... --batch-dir docs/supplement/browser/batches-27128 --agg-out <新規json> --slice 20 --point interior --budget-min 20`。52350410 と 52350412 は `--only-chunk-ids <id> --slice 5` で個別に。

## 2026-12-18 中央(27128) 全候補検査 第4回(再開、親 30bfc5d、run 50217098388)
開始前に実HEAD 30bfc5d を確認(ブランチ `claude/issue-77-20261218-0226`)。稼働中Actionsは自分のrunのみ(競合なし)。環境: CI、PLATEAU2025(lock内)・Overture 2026-11-18.0・隔離あり、本体HTML+道路層、Chrome headless SwiftShader(**実GPUではない**)、loopback。全候補 publishable=false・採用0。集計のみ(ID・座標なし)。
- 再生成: mission79(23秒)→道路層11,008面→run-ward-chunks(427秒)。overlay 557棟・overlayMinusUniqueSourceIds=0(前回と同値)。
- 52350410 は **slice 2** で [30,95) を完走(前回は slice 5 の [30,35) で ETIMEDOUT)。52350412 も slice 2 で進行。同じ失敗の反復なし。
- 累計(重複計上なし、`browser/27128-allcandidates-resume-1218-b3.json`): 19チャンク中 **12チャンク全候補検査済み**、検査 **435/557(78.1%)**、クリック435、補完pick 419、ID一致 **423/435**、パネル 430。失敗: pickMiss 16・idMismatch 12・未クリック0(失敗は消さず・差替えなし)。未検査 122棟・pending 7チャンク(52350412/420/421/422/430/431/432)。batchFailures 0(ただし最後のバッチ実行は予算打切りでプロセスが kill され、その集計は batch-dir から再集計)。
- 失敗の原因分類(遮蔽/凹形状/pick奪取)は未実施。
- **合格ではない**: allCandidatesChecked=false。検収表の中央行を更新。ゲート不変、**完了 0/24**。
- 福島・西のPC旧資産の位置診断: 未入手のため未測定(補正なし)。住吉は対象・対照から除外。既存建物・POI優先は変更なし。canonicalId・高さ・河川・実GPU・lock外・保留・正式採用は未達。
- 再開: 前回記載の再生成コマンド後、`run-click-batches ... --agg-out <新規json> --slice 20 --point interior --budget-min 10`(timeout は budget+10分以上に)。52350412 は `--only-chunk-ids 52350412 --slice 2`。

## 2026-12-18 中央(27128) 全候補検査 第5回(完走、親 5ec905f、run 50248067738)
開始前に実HEAD 5ec905f(親30bfc5d)を確認。稼働中Actionsは自分のrunのみ(競合なし)。環境: CI、PLATEAU2025(lock内)・Overture 2026-11-18.0・隔離あり、本体HTML+道路層、Chrome headless SwiftShader(**実GPUではない**)、loopback。全候補 publishable=false・採用0。集計のみ(ID・座標なし)。
- 再生成: mission79→道路層11,008面→run-ward-chunks(106秒)。overlay 557棟・overlayMinusUniqueSourceIds=0(前回と同値)。
- 52350412 は slice 2 で完走。52350430 は slice 10 で ETIMEDOUT(ソフトウェアGLの時間切れ、機能不具合とは区別)→ slice 3 で再試行し完走。他チャンクも小バッチ。
- 累計(重複計上なし、`browser/27128-allcandidates-resume-1218-b4.json`): **19/19チャンク全候補検査済み、557/557棟検査**、クリック557、補完pick 531、ID一致 **536/557**、パネル 547。失敗: pickMiss 26・idMismatch 21・未クリック0(失敗は消さず差替えなし)。未検査0。
- **合格ではない**: ID一致 536/557 のため allCandidatesChecked=false。原因分類(遮蔽/凹形状/POI優先/pick奪取)は未実施。城東の既知型(斜め既存屋根・POI)と同種かは未確認。
- 検収表の中央行を更新。ゲート不変、**完了 0/24**。既存建物クリック・ON/OFF は今回再測定していない(`--supplement-only`)。
- 福島・西のPC旧資産: CIから読めず未入手のため位置診断は未測定(補正なし)。住吉は対象・対照から除外。canonicalId・高さ・河川・実GPU・lock外・保留・正式採用は未達、既存建物/POI優先は変更なし。
- 再開点(次): 失敗47件(pickMiss26/idMismatch21)を `--candidate-offset/--candidate-limit` で該当区間のみ再検査し、`--diag-local`(非公開)で真上/斜め・POI/既存屋根/凹形状に分類。平野(27126)の全候補検査は未着手。

## 2026-12-18 中央(27128) 失敗47件の再検査・分類(親 4cb6fe9、run 50294880526)
開始前に実HEAD 4cb6fe9 と稼働中Actions(自分のrunのみ、競合なし)を確認。環境: CI、PLATEAU2025(lock内)・Overture 2026-11-18.0・隔離あり、本体HTML+道路層、Chrome headless SwiftShader(**実GPUではない**)、loopback。全候補 publishable=false・採用0。集計のみ(ID・座標は非公開 /tmp のみ、コミットなし)。
- 再生成: mission79(34秒)→道路層11,008面→run-ward-chunks(97秒)。overlay 557棟(前回と同値)。
- 失敗のあった11チャンクを slice 10・28分予算で再検査: **152候補を再クリック**、補完pick 143、ID一致 144、パネル 149、失敗17(pickMiss 9・idMismatch 8)。ETIMEDOUT 1区間(52350400 [70,80))=GL時間切れ(機能不具合と区別)。予算切れで一部チャンクは未再検査。
- 非公開 diag-local で分類できた9行(真上/斜め drillPick): **POIマーカーが真上で自己の手前 5**、**斜めで既存建物屋根が手前 4(重複あり)**、**真上・斜めとも自己が最前面で再現せず 3**(遅延ロード/初回pickタイミングの揺れと推定、未検証)。**全9行で自己候補は drillPick に含まれる**=座標・ID対応・クリック処理の欠陥の証拠なし。凹形状・道路面pick奪取は0(前回の fill 持ち上げ修正が有効の傍証、断定はしない)。
- **コード修正なし**: POI優先・既存屋根優先を変えると既存建物/POIクリックを壊すため、オーナー判断事項。残る失敗8行は diag 未取得で未分類。既存建物/POIクリック・ON/OFF回帰は今回未再測定(`--supplement-only`)。重複の可能性(既存と候補の輪郭重なり)は前回の元GML照合(重心が既存輪郭内0)から変わらず。
- 福島・西のPC旧資産位置診断: CIから読めず未入手のため**未測定**(住吉除外・一律補正なし)。河川・canonicalId/高さ突合・実GPU・lock外・保留・正式採用は未達。検収表ゲート不変、**完了 0/24**。
- 再開点: 同コマンドで `--only-chunk-ids` を失敗チャンクに絞り `--slice 5`、`--batch-dir temp/batches-recheck2`、`--diag-local <非公開>`。集計: `browser/27128-failure-recheck-1218.json`、`27128-failure-classification-1218.json`。

## 2026-12-18 西(27106) repo内2024部分資産×2025再生成の位置比較(親 2a0c0bc、run 50337835138)
開始前に実HEAD 2a0c0bc を確認(稼働中Actionsは自分のrunのみ、競合なし)。環境: CI、PLATEAU2025(lock内)再生成(mission79)、`public/mission37h-3dtiles/nishi-sample`(2024由来・2メッシュ・3,893棟、repo内の部分資産)。集計のみ。
- 同一 gml:id **3,893/3,893 一致**、中央値 dx=dz=0、p50/p90/p99/max すべて 0m、1m超 0・5m超 0(`pipeline-trace/nishi-2024-vs-2025.json`)。2024→2025で位置は動いていない。
- **比較できないもの(未測定)**: 西のOSM(45I)道路・河川・鉄道は repo に無く(`mission37c-layers` は住吉のみ)、PC旧資産は未入手。よって「2024建物×45I」の位置診断は**未測定**。福島は repo 内に2024資産自体が無く未測定。住吉は除外、一律補正なし。

## 2026-12-18 中央(27128) 失敗行の再検査(第2回・親 2a0c0bc、run 50337835138)
環境: CI、PLATEAU2025(lock内)・Overture 2026-11-18.0・隔離あり、本体HTML+道路層11,008面、Chrome headless SwiftShader(**実GPUではない**)、loopback。全候補 publishable=false・採用0。集計のみ(ID・座標は非公開 /tmp)。
- 再生成: overlay 557棟・overlayMinusUniqueSourceIds=0(前回と同値)。CIに `uvx` が無く最初のチャンクが `ENOENT` で失敗したため `pip install --user uv` で導入して再実行(失敗は原因確認のうえ再実行、結果は19/19完了)。
- 失敗のあった12チャンクを slice 3・24分予算で再検査: セッション内クリック **100**、pick 88、ID一致 92、パネル 93、失敗 pickMiss12・idMismatch8、batchFailures 0。完走は4チャンクのみで **457候補は今回未再検査**(予算切れ。slice 2–5 の再開は未完了、再開点は下記)。
- diag-local 12行(今回の失敗行): 自己は**全12行で drillPick に含まれる**。分類(排他): 真上・斜めとも自己が最前面(今回は再現せず)**1**、真上は自己最前面だが斜めで既存建物が手前**6**、真上でPOI等の他要素が手前**5**。前回の9行と合わせても座標/ID対応の欠陥の証拠なし。前回「未分類8」のうち今回再取得できた分は上記に含まれ、再現しない行は1(ロード安定後の再試行でも自己最前面=pick揺れの可能性、断定せず)。
- **コード修正なし**(POI優先・既存屋根優先は既存クリックを壊すためオーナー判断事項。変更せず)。既存建物クリック・ON/OFF回帰は今回未再測定(`--supplement-only`)。重複指標: 前回の152再クリック失敗17と今回の100中20は同一候補を含み得るため合算しない。
- 福島・西: 西の repo内2024部分資産(3,893棟)×2025は全件0m一致(`pipeline-trace/nishi-2024-vs-2025.json`)。45I(OSM)と比べる資産が repo に無く**未測定**、福島も2024資産なし。住吉除外・一律補正なし。
- 再開点: `mission79-run --ward chuo` → 道路層 → `PATH=$HOME/.local/bin:$PATH run-ward-chunks --ward-code 27128 ...` → `run-click-batches ... --slice 3 --only-chunk-ids 51357491,52350329,52350339,52350400,52350401,52350402,52350410,52350411,52350412,52350420,52350421,52350422,52350430,52350431,52350432`。
- 河川・canonicalId/高さ突合・実GPU・lock外・保留・正式採用は未達、検収表ゲート不変、**完了 0/24**。

## 2026-12-18 福島(27103)・西(27106) 位置ずれ: repo内の45I変換コード・座標規約の読み取り専用照合(親 5bc0c31、run 50371215908)
開始時に実HEAD 5bc0c31(ブランチ `claude/issue-77-20261218-1626`)を確認。稼働中Actionsは自分のrunのみ(競合なし)。住吉は対象・対照から除外。一律移動なし。コード変更なし(照合のみ)。
- **座標規約**: ビューア本体(`mission37g-osaka-24ward-mvp.html` の `PROJ`)と 37C テーマ層ビルダーは clat 34.604208 / clon 135.525020 / mpd 111320、x=(lon-clon)·cos(clat)·mpd、z=-(lat-clat)·mpd で一致(静的照合)。
- **45Iビルダー(`mission45i-build-layers-24.cjs`)**: 旧OSMタイルの局所座標を**読み取るだけ**で、座標の再投影・平行移動・回転は行わない。`mission45j-align`は規約ラベル(`znorth-neg-v1`)・bbox・N03区ポリゴン突合・8通りの軸変換仮説の**検証専用**で、補正は掛けない。旧タイルmanifestには投影原点・mpdが**記録されない**(同ライブラリが明記)ため、旧タイルが別原点で焼かれていた可能性はコードだけでは否定できない。
- **比較可能な実データ**: repo内に福島・西の旧OSMタイル(45I元)は無い(`public/map-data/osaka-city` は buildings/boundaries 等のみ、`mission37c-layers` は住吉のみ)。既存の生成済み道路集計 `docs/supplement/roads/27103.json`・`27106.json` は PLATEAU2025 tran 由来で、建物と同一ソース・同一投影のため「旧2024×45I」の代替にならない(既報: 全ゾーン最小(0,0))。河川・鉄道は両区ともソース無し。
- **結論**: 福島・西の「建物×45I(OSM)」位置診断は**未測定**。原因の確定・修正前後比較なし。PC側の `logs/ward24-alignment.json` totals が唯一の実測手段(新規の手作業要求はしていない)。実GPU・斜め視点は未測定。

## 2026-12-18 中央(27128) 未完区間の再検査(第3回・親 5bc0c31、run 50371215908)
環境: CI、PLATEAU2025(lock内)・Overture 2026-11-18.0・隔離あり、本体HTML+道路層11,008面、Chrome headless SwiftShader(**実GPUではない**)、loopback。全候補 publishable=false・採用0。集計のみ(ID・座標は非公開 /tmp、コミットなし)。
- 再生成: overlay 557棟・overlayMinusUniqueSourceIds=0(前回と同値、19/19チャンク)。完走済み4チャンク(51357399/51357490/52350309/52350319)と前回再検査済みの先頭側は除外し、後半8チャンク(52350411/412/420/421/422/430/431/432)のみを `--only-chunk-ids --slice 3 --force`・新規 batch-dir で実行。
- 結果(24分予算): **52350411 の 42/54 候補のみ**クリック(pick 41、ID一致 42、パネル 42、失敗 pickMiss 1・idMismatch 0)。ソフトウェアGLが遅く、**残り7チャンクは未着手**。候補単位の重複は前回再検査と一致する可能性があり(安定IDを非公開にしているため未照合)、合算しない。
- **再開用匿名チェックポイント**: `docs/supplement/browser/batches-27128-recheck3/`(バッチ集計のみ)と `27128-recheck3-1218.json`。再開: 再生成後 `run-click-batches ... --batch-dir <このディレクトリのコピー> --slice 3 --point interior --only-chunk-ids 52350411,52350412,52350420,52350421,52350422,52350430,52350431,52350432`(`--force` なしで完了区間を自動スキップ)。runner は予算切れで `--agg-out` を書かなかったため、`aggregateBatches` で batch-dir から再集計した。
- 既存建物クリック・ON/OFF回帰は今回未再測定(`--supplement-only`)。POI/既存屋根優先は変更なし。canonicalId・高さ・河川・実GPU・lock外・保留・正式採用は未達。検収表は更新せず(ゲート不変)、**完了 0/24**。

## 2026-12-19 福島・西 PC旧資産の読取専用診断手順 + 中央(27128) 再開(第4回・親 7691d2a、run 50410145884)
開始時に実HEAD 7691d2a(ブランチ `claude/issue-77-20261218-1926`)を確認。#75/#78/#79 のブランチには触れていない。住吉は対象・対照から除外。一律移動なし。
- **新規: `tools/supplement/diagnose-pc-wards.mjs`(+ `.cmd`: ASCII・CRLF・引用符・errorlevel)**。既存ツール再利用(inventory-local の defaultRoots / local-wards の discoverLocalWards / diagnose-local-alignment の diagnose)。既定は福島(27103)・西(27106)のみ、`sumiyoshi` は要求しても除外。出力は匿名集計のみ(絶対パス・ID・座標・形状なし、`noCorrectionApplied:true`、自動送信なし)。区ごとの状態: `tiles-not-found` / `layers-missing`(45I無し=比較不能で合格にしない) / `measured`。rejected でも attrs があれば診断のみ試行(本体へは配信しない)。使い方(PCで将来必要になった場合のみ・1回): `tools\supplement\diagnose-pc-wards.cmd` → `%TEMP%\pc-wards-alignment.json` の `totals` を確認。**CIには実PC資産が無いため実データでの位置差は未測定**(fixture テスト 2件のみ: 住吉除外、未発見/45I無しを測定扱いにしない、読取専用、パス非出力、.cmd 規約)。
- **中央(27128) 再開**: 再生成(mission79→道路層→run-ward-chunks 19/19、overlay 557棟)後、匿名チェックポイント `batches-27128-recheck3` のコピーを `--force` なしで再開。対象8チャンク(52350411/412/420/421/422/430/431/432)、slice 3・interior、22分予算。環境: CI、本体HTML+道路層、Chrome headless SwiftShader(**実GPUではない**)、loopback。全候補 publishable=false・採用0。
  - 今回までの集計(前回分+今回): **クリック 123、補完pick 119、ID一致 120、パネル 120、失敗 pickMiss 4・idMismatch 3、batchFailures 0**。完全に検査済みになったチャンクは 2(52350411・52350412)。**残り6チャンク(52350420/421/422/430/431/432)は未検査**。チャンク割当集計で未割当 403 があるのは、前回までの別 batch-dir 分とチャンク対応の違いによる集計上の見え方で、**未検査候補 434 を「検査済み」とは扱わない**。
  - 失敗7件の原因分類は今回 diag 未取得(`--diag-local` なし)のため**未分類**。POI優先・既存屋根優先は変更なし。コード修正なし。既存建物クリック・ON/OFF回帰は今回未再測定(`--supplement-only`)。
  - 保存: `browser/batches-27128-recheck4/`(バッチ集計のみ)、`browser/27128-recheck4-1219.json`。再開: 再生成後、このディレクトリのコピーを `--batch-dir` に、`--only-chunk-ids 52350420,52350421,52350422,52350430,52350431,52350432 --slice 3 --point interior`(`--force` なし)。
- 注意: 最初の再生成で、バックグラウンド起動が二重になり一時的に出力先競合(`refusing: --out exists`)が出た。自分の起動した処理のみ待って再実行し、最終結果は上記(19/19)。
- 検収表は更新せず(ゲート不変)。canonicalId・高さ・河川・実GPU・lock外・保留・正式採用は未達、**完了 0/24**。

## 2026-12-19 福島・西の「判定不能」原因解消(継ぎ目バグ) + 中央(27128) recheck5(親 cedc035、run 50425138357)
開始時に実HEAD cedc035 を取得し独立ブランチ `claude/issue-77-20261219-1025` を作成。稼働中Actionsは自分のrunのみ。#75/#78/#79 には触れていない。福島・西のPC実測は未入手のため補正なし、住吉除外。
### 1. 福島3・西1チャンクの原因(実データで確定)
- 従来説明の「lock外メッシュ」は**誤り**。ward-lock-coverage と同じ計画で、福島・西とも必要メッシュは全て lock 内(欠落0)。
- 実原因: `rectInUnion`(tile が複数メッシュの和集合に含まれるか)が、隣接メッシュの共有辺を別々に投影した際の浮動小数ずれ(極薄の隙間セル)を「未被覆」と判定。メッシュ継ぎ目をまたぐ200mタイルが全て未被覆になり、区西端の細片(評価幅約56m、継ぎ目上のタイル1列)では判定可能タイル 0 → `no-judgeable-area`。
- 修正: 幅 1e-4m 未満のセルを判定から除外(`tools/lib/plateau2025-jsonl-extract.js`)。実際の隙間(1m)は未被覆のまま。回帰テスト追加(`tests/plateau2025-jsonl-extract.test.js`)、関連31件 pass(fixture)。
- 実データ再実行(CI、PLATEAU2025 lock内、Overture 2026-11-18.0、隔離あり、集計のみ): **福島 13/13 完了**(旧10/13)。再判定した3チャンクの Overture 候補 242件は**全て区ポリゴン外**で、区の件数への加算は 0(一意12,186・新規281は不変)。**西 10/10 完了**(旧9/10)。
- **重要な副作用**: 継ぎ目をまたぐタイルが判定可能になるため、継ぎ目付近の `no-existing-coverage` 保留が減る。西(再実行)は 一致 8,496→10,481、保留 3,179→1,121、暫定新規 236→**310**、overlay 236→310。**修正前に集計した他区(福島以外)の数値は保守側(保留過多)で、再集計すれば暫定新規が増える見込み**(未再計測)。新規は元GML再照合後の値だが、保留の昇格ではなく判定可能範囲の拡大による。全候補 publishable=false・採用0・高さ不明のまま。旧集計は `wards/27103.before-seamfix.json`・`27106.before-seamfix.json` に保持。
- 西の overlay 310棟・福島 281棟のブラウザ検証は**未実施**(福島は overlay 不変、西は旧236棟のみ別途検査歴なし=未測定)。
### 2. 中央(27128) recheck5(残り6チャンク、`--diag-local`、非公開IDは /tmp のみ)
- baseline(557棟)を維持するため、再生成時のみ旧 `rectInUnion`(cedc035版)を一時使用し overlay 557棟を再現(修正版では中央の overlay が変わる=別母集団。**本検査の結果は旧557棟に対するもの**)。
- 環境: CI、本体HTML+道路層、Chrome headless SwiftShader(**実GPUではない**)、loopback。チェックポイント `batches-27128-recheck4` のコピーを再開、slice 3・interior、18分予算。
- 累計(recheck4+今回、重複計上なし): クリック **196**、補完pick 185、ID一致 **188**、パネル 190、失敗 pickMiss 11・idMismatch 8、batchFailures 0。完全検査済みチャンク 4(52350411/412/420/421)。**未検査候補 361(=557−196)、未完チャンク15(52350422 は部分)**。全候補検査は未達。
- diag-local 7行(今回の失敗行のうち取得できたもの): 自己は**全7行で drillPick に含まれる**。真上でPOI等が手前 4(うち斜めで既存屋根が手前 1・自己最前面 1・他 2)、真上は自己最前面 3(斜めで既存屋根が手前 1、再現せず 2)。座標・ID対応・クリック処理の欠陥の証拠なし。残り12失敗行は diag 未取得で未分類。POI/屋根優先は変更なし(オーナー判断事項)。
- 回帰(同一シーン、チャンク52350431/432、補完各2標本): 補完pick/ID一致/パネル 2/2、**既存建物クリック 5/5**(選択ID・パネル一致、補完への誤発火0)、**ON/OFF**: pick ON=可・OFF=不可・再ON=可(primitive 88→81→87、厳密一致せず=遅延ロードによる揺れ)、JSエラー 0。
- 保存: `browser/batches-27128-recheck5/`(バッチ集計のみ)、`27128-recheck5-1219.json`、`27128-regression-1219.json`。再開: 再生成(旧 rectInUnion で557棟再現)後、このディレクトリのコピーを `--batch-dir` に、`--only-chunk-ids 52350422,52350430,52350431,52350432 --slice 3 --point interior`。
- 初回検査(557/557・ID一致536)と再検査(失敗区間・小標本)は別集計。再検査の成功を初回の合格に読み替えない。
### 3. 未達
- 検収表を再生成(福島・西の行のみ変化、**完了 0/24**)。中央の全候補検査、西310棟のブラウザ検証、他区の継ぎ目修正後の再集計、河川・canonicalId/高さ突合・実GPU・lock外(旭・住之江・此花等)・保留・正式採用は未達。福島・西のPC旧資産診断は引き続き未測定(補正なし)。

## 2026-12-19 福島(27103)・西(27106) 本体同一シーン(道路層つき)の初回実測(親 4075244、run 50443193387)
開始時に実HEAD 4075244(`claude/issue-77-20261219-1025`)を確認し、独立ブランチへ。#75/#78/#79 には触れていない。住吉除外。一律補正なし。環境: CI、PLATEAU2025(lock内)・Overture 2026-11-18.0・隔離あり・継ぎ目修正済み、本体HTML+道路層、Chrome headless SwiftShader(**実GPUではない**)、loopback。全候補 publishable=false・採用0。集計のみ。
- 再生成: 福島 13/13・西 10/10 チャンク完了(失敗0)。道路層: 福島 7,970面(重心in道路 0.34%)、西 8,786面(0.55%)。**河川はソース無し=未測定**。
- overlay: 福島 **324棟/92タイル**(一意の暫定新規 325、区外重心1)。**前回記録の281とは異なる**: 原因は未調査(継ぎ目修正後の再判定チャンクの影響の可能性があるが未確認)。西 **310棟/112タイル**(一意310と一致)。
- 本体クリック(`run-click-batches --slice 5 --point interior`、20分予算、**標本のみ**):
  - 福島: クリック 57、補完pick 56、ID一致 56、パネル 56、失敗 pickMiss1・idMismatch1。**完全検査チャンク 3/13**、未検査候補 267/324。
  - 西: クリック 59、pick 56、ID一致 53、パネル 53、失敗 pickMiss3・idMismatch6。**完全検査チャンク 1/10**、未検査候補 251/310。
  - タイムアウト各1バッチ(ソフトウェアGLの遅延と推定、機能不具合とは断定しない)。失敗行の原因分類は diag を /tmp 非公開に保存したのみで、**今回未分類**(西のID不一致6件は要調査)。
- 既存建物クリック・ON/OFF回帰、真上/斜め比較は今回未測定。道路との位置整合は生成側の重心in道路率のみで、画面投影での実測は未実施。
- 旭・住之江・此花の継ぎ目修正後の再集計は**未実施**(時間切れ)。中央は既存チェックポイントを維持し再検査していない。
- 保存: `browser/27103-same-scene-1219.json`・`27106-same-scene-1219.json`、バッチ `browser/batches-27103-1219/`・`batches-27106-1219/`、`wards/27103.json`・`27106.json`(旧は `*.before-0219run.json`)。再開: 同コマンドを同 batch-dir で再実行(完了チャンクは自動スキップ)。
- 検収表は更新せず(ゲート不変)。河川・canonicalId/高さ突合・実GPU・lock外・保留・正式採用は未達。**完了 0/24**。

## 2026-12-19 福島(27103)・西(27106) 道路位置整合の真上/斜め投影差、福島 281→324 の原因、西 ID不一致の再検査(親 c397641、run 50454248074)
開始時に実HEAD c397641(`claude/issue-77-20261219-0426`)を確認し独立ブランチへ。他の稼働ジョブなし(0426 より古い `1025` ブランチは親子関係なし・不使用)。住吉は対象・対照から除外。一律移動・補正なし。環境: CI、PLATEAU2025(lock内)、Overture 2026-11-18.0、隔離あり、本体HTML、Chrome headless SwiftShader(**実GPUではない**)、loopback。旧PC資産(2024×45I)は CI から読めず**未測定**(以下は全て 2025 再生成の既存3D + tran 道路層)。全候補 publishable=false・採用0。
### 1. 道路沿い建物の真上/斜め画面投影差(新規 `tools/supplement/measure-road-building-projection.mjs`、標本=区ごと6棟、h≥8m・道路面頂点30m以内)
|  区 |  視点 |  pick(既存)/ID一致 |  屋根pick位置の水平誤差 p50/p90 |  屋根-足元の画面オフセット/高さ |  足元-道路の画面距離−実距離 p50 |
|  福島 |  真上 |  6/6・6/6 |  0 / 0 m |  0 |  −0.18 m |
|  福島 |  斜め45° |  6/6・5/6 |  0.08 / 33.3 m |  0.699 |  −0.31 m |
|  西 |  真上 |  6/6・6/6 |  0 / 0 m |  0 |  −0.24 m |
|  西 |  斜め45° |  6/6・3/6 |  15.8 / 56.1 m |  0.698 |  −1.08 m |
- 真上では屋根pick位置が attrs 代表点と**完全一致**(誤差0)、道路との画面距離も実距離と0.2〜0.3m差。座標ずれの兆候なし。
- 斜め45°の屋根-足元オフセットは高さの約0.70倍(理論 cos45°≈0.707)で、**高さ視差であり位置ずれではない**。斜めで水平誤差が大きい行は、手前の別建物(より高い)が代表点位置を覆い pick が別建物になった(ID不一致)ためで、遮蔽と推定(個別の分類は未実施)。
- 河川はソース無し=**未測定**(既存の適法な資産は repo に住吉9タイルのみ=除外対象)。標本は区あたり6棟で全建物ではない。集計は `docs/supplement/projection/27103-1219.json`・`27106-1219.json`。ID・座標は含まない。
### 2. 福島の暫定新規 281→324 の原因(全チャンク再実行で再現・確定)
- 継ぎ目修正(rectInUnion)後の run は、`run-ward-chunks` の再開仕様により**再判定が必要だった3チャンクだけ**更新され、残り10チャンクは修正前の結果(`no-existing-coverage` 保留 1,583)のまま集計されていた(記録281)。
- 修正後ロジックで**全13チャンクを再実行**: 一意 12,186 は不変、一致 9,662→11,095、保留 2,243→766、`no-existing-coverage` 1,583→0、暫定新規 281→**325**(overlay 324、区外重心1)。前回記録 324/325 と一致=決定的に再現。差の+44は保留からの昇格ではなく、継ぎ目付近で既存被覆が判定可能になった分。
- **最小修正**: `run-ward-chunks.mjs` に `JUDGE_VERSION` を追加。state の版が異なる場合、done/not-judgeable チャンクを破棄して再評価(`chunksInvalidatedByJudgeVersion` を記録)。回帰テスト `tests/ward-judge-version.test.js`(1件 pass)。**他区(旭・住之江・此花など継ぎ目修正前に集計した区)の再集計は未実施**で、保守側(保留過多)の数値のまま。
### 3. 西の ID 不一致の再検査(chunk 52350307/308、`--slice 5 --point interior --diag-local /tmp`、`--supplement-only`)
- 同2チャンクの再検査: クリック **84**、補完pick 79、ID一致 **83**、パネル 84、pickMiss 5・idMismatch 1。前回(同チャンク: 52350307 は ID一致 31/34、52350308 は先頭25棟で 22/25)より高いが、**標本集合が同一でない**(候補順の区間分割は同じだが非決定的な待機の影響)ため厳密な前後比較ではない。
- 失敗行の診断(5行、非公開 /tmp): **自己候補は真上pickで4/5が自己最前面**(1件は他primitiveが前面)、クリック結果は**5行とも未選択**。斜め視点では既存屋根が前面の行が2。したがって座標・ID対応の欠陥の証拠はなく、「クリックが選択を返さなかった」=遅延ロード/タイミングまたはPOI・既存屋根の優先と推定するが**確定していない**。コード修正なし(POI/屋根優先はオーナー判断事項)。
- 西の残り8チャンク(52350309ほか)は今回未検査。完全検査チャンク 2/10、未検査候補は残る。保存: `browser/batches-27106-1219b/`、`27106-recheck-1219b.json`。
### 4. 検収表・未達
- 検収表を再生成(福島行: 一致 11095・保留 766・新規 325/overlay 324・重複7/区外1/未分類除外164 に更新)。ゲートは不変で**完了 0/24**。今回の標本実績は表の「ブラウザ」列には未反映(集計スキーマが異なるため。本節が正)。
- 未達: 旧PC資産2024×45Iの実測、河川、canonicalId/高さ突合(候補は高さ不明)、実GPU、旭・住之江・此花の判定不能再集計、他区の継ぎ目修正後の再集計、保留・正式採用。
- 再開: `mission79-run --ward fukushima|nishi` → `build-ward-road-layer --layers-out temp/layers-root/<ward>/layers` → `measure-road-building-projection --ward <ward> --local-root <ハードリンクdir> --layers-root temp/layers-root --ward-dir temp/mission79/<ward>-2025 --out <新規json>`。西の補完クリックは `run-ward-chunks --ward-code 27106 ...` → `run-click-batches --only-chunk-ids 52350309,... --slice 5 --point interior`。

## 2026-12-19 旧PC資産診断の可視性確認、西(27106)の未選択/ID不一致 対照実験(親 5f67b7c、run 50465146118)
開始時に実HEAD 5f67b7c(`claude/issue-77-20261219-0626`)を確認。他の稼働ジョブ・同一指示の重複なし(`1025` ブランチは 02:03 UTC の古い別系統)。#75/#78/#79 には触れず、住吉は対象・対照外、一律移動・補正なし。
### 1. 旧PC資産(2024×45I)・河川
- `diagnose-pc-wards.mjs`(読取専用、福島・西)をCIで実行: 要求2区/**測定0**/タイル無し2(`no-directory`)。**CIから旧PC資産は不可視**=福島・西の旧資産の位置ずれは**未測定**(2025再生成の標本とは別物で、高さ視差と混同しない)。実機の `logs/ward24-alignment.json` totals が唯一の代替手段。
- 河川: repo内の既存適法資産は住吉9タイルの `waterways.json` のみ(住吉は除外)。福島・西は**未測定**。PLATEAU lock に水域なし。
### 2. 西 対照実験(新規 `--control`、`verify-ward-same-scene`/`run-click-batches`)
失敗行(ID不一致/未選択)のみ、(a) 補完タイル inflight=0 が3回連続するまで待機 → 同一点を再クリック、(b) drillPick の最前面種別を記録。行は失敗のまま(成功に置換しない)。回帰: `tests/same-scene-control-wiring.test.js`(fixture、pass)。
環境: CI、西を再生成(PLATEAU2025 lock内 10/10チャンク、overlay 310棟)、道路層8,786面、Chrome headless SwiftShader(**実GPUではない**)、loopback、`--slice 5 --point interior`、約30分予算。集計 `browser/27106-control-1219.json`。
- 標本 **49/310(15.8%)**、クリック49、**ID一致43**、失敗6(全て初回は pick-miss 分類)。全候補合格ではない。
- 対照(失敗6行): 待機完了 6/6 → 再クリックで**自己を選択 5/6**、未選択のまま 1/6(最前面は補完でも既存建物でもない別種=POI等と推定、未確認)。
- 解釈: 失敗の大半(5/6)は**ロード/タイミング起因**で、座標・ID対応の欠陥の証拠なし。ただし再クリックは時間経過も含むため、「inflight 待ち」特有の効果とは断定しない。1件の POI 等優先は変更せず(オーナー判断事項)。コード修正は入れていない(再現した欠陥なし)。
- 中断: 予算切れで標本は 10/62 バッチ相当まで。既存建物クリック・ON/OFF 回帰は今回**未測定**(前回値のまま)。
### 3. 未実施・未達
- 福島の標本、旭・住之江・此花の判定版更新後再集計は**未実施**(時間、1バッチ約2.5分)。検収表は再生成せず(ゲート不変)。canonicalId/高さ突合・河川・実GPU・lock外・保留・正式採用は未達。**完了 0/24**。
- 再開: `mission79-run --ward nishi` → `build-ward-road-layer ... --layers-out temp/layers-root/nishi/layers` → `cp -al temp/mission79/nishi-2025 temp/localroot/pc23/nishi-a1` → `run-ward-chunks --ward-code 27106 --quarantine-self-intersections` → `run-click-batches ... --slice 5 --point interior --control --only-chunk-ids 52350308,...`。

## 2026-12-19 旭(27117)・住之江(27125)・此花(27104) の判定版(JUDGE_VERSION)更新後再集計(親 ff28cf8、run 50476081879)
開始時に実HEAD ff28cf8(`claude/issue-77-20261219-0826`)を確認。他の稼働ジョブ・同一指示の重複なし(Actions上は本runのみ in_progress)。起動ブランチが main 起点で `tools/supplement` が無かったため ff28cf8 に合わせて作業。#75/#78/#79 は未変更、住吉は対象・対照外、一律移動・補正なし。
環境: CI、PLATEAU2025(lock内)、Overture 2026-11-18.0、N03、自己交差隔離あり、HTTP 429 なし。実GPUではない。全候補 `publishable=false`、採用 0、保留の昇格なし。集計のみ(ID・座標・形状なし)。旧集計は `docs/supplement/wards/<code>.before-judgever.json`。
### 結果(旧=判定版導入前、新=今回。一意はチャンク横断)
| 区 | チャンク | 一意 | 一致 旧→新 | 保留 旧→新 | no-existing-coverage 旧→新 | 暫定新規(一意) 旧→新 | overlay 旧→新 | 重複/区外 新 |
|---|---|---|---|---|---|---|---|---|
| 旭 27117 | 15/16(判定不能1=lock外) | 23,534 | 15,395→20,872 | 7,676→2,054 | 6,635→692 | 463→**608** | 461→606 | 12/2 |
| 住之江 27125 | 40/42(判定不能2=lock外) | 24,207 | 9,924→15,107 | 13,119→7,489 | 9,674→894 | 1,164→**1,611** | 1,164→1,611 | 59/0 |
| 此花 27104 | 35/43(判定不能8=lock外) | 15,418 | 11,225→12,946 | 3,396→962 | 2,614→46 | 797→**1,510** | 797→1,510 | 52/0 |
- 一意総数は3区とも不変。変化は継ぎ目(rectInUnion)修正で既存被覆が判定可能になった分(no-existing-coverage の大幅減)。福島 281→325 と同じ機構。失敗・converter-skip は 0。
- **注意(未検証)**: 暫定新規が 旭+145、住之江+447、此花+713 増えた。保留からの昇格はしていない(判定ロジックの再評価結果)が、此花は新規が一意の約9.8%と大きく、**偽の新規(既存との重複)を含む可能性を排除できていない**。ブラウザ検証・既存輪郭との重複計測(`analyze-chunk-overlay-vs-existing`)は今回未実施。この3区の新値は暫定で、検収には使わない。
- lock外チャンク(旭1・住之江2・此花8)は未判定のまま。「0棟」とは扱わない。取得もしていない。
- 検収表 `ward24-acceptance.md` を再生成。ゲートは不変で**完了 0/24**。福島・西の標本/対照実験(本ファイル前2節)はゲート外の実績で、全区合格を意味しない。
### 旧PC資産(CIから不可視)の実機での診断手順(同じ空診断をCIで繰り返さない)
CI は `diagnose-pc-wards` で福島・西とも測定0(`no-directory`)。唯一の代替は実機での読み取り専用診断:
1. このブランチを別 worktree に取得(既存資産は移動・上書きしない)。
2. 次のどちらか1回: `tools\supplement\diagnose-pc-wards.cmd`(福島・西、住吉は除外)、または `node tools/supplement/diagnose-pc-wards.mjs --out "%TEMP%\pc-wards-diag.json"`。全区の棚卸しは `tools\supplement\inventory-local.cmd`。
3. 出力 JSON(匿名・パス/ID/座標なし)の `totals`(frame不一致・相対ずれ検出・region膨張の件数)と区別の `status` だけを Issue に貼る。自動送信はしない。
- 河川: 福島・西の既存許可済みソースは**無し**(repo 内の適法資産は住吉9タイルのみ=除外、PLATEAU lock に水域なし)。**未測定を維持**。
### 未達
- 3区の新規増加の妥当性検証(重複計測・ブラウザ)、旭・住之江・此花の既存クリック/ON-OFF 回帰、福島・西以外の区の再集計(継ぎ目修正後)、実GPU、河川、canonicalId/高さ突合、lock外、保留、正式採用。
- 再開: `node tools/supplement/run-all-wards.mjs --wards <code,...> --quarantine-self-intersections`(要 uvx)。

## 2026-12-19 此花(27104) 暫定1,510棟の既存輪郭との重複計測(親 b879824、実データ・CI、実GPUではない)
- 再現: `PATH=$HOME/.local/bin:$PATH node tools/supplement/run-ward-chunks.mjs --ward-code 27104 --release 2026-11-18.0 --max-total-mb 1500 --quarantine-self-intersections`(126秒、35/43完了・判定不能8=lock外、失敗0)→ 各チャンクに `analyze-chunk-overlay-vs-existing.mjs`。一意の暫定新規は前回同値 **1,510**(overlay 1,510、区外重心0、保留ID/未分類ID除外後)。
- 母集団: 解析対象は overlay を持つ **33チャンク**のチャンク別候補の和 **1,935**(チャンク間重複・除外前。一意1,510とは別の母集団)。周辺既存(2025・30m近傍)は延べ292,252。overlay 無し10チャンクのうち8は lock外(未判定。0棟とは扱わない)、2は候補0。
- 閾値: 被覆率>=0.5=既存と重複、被覆既存>=2=分棟合棟疑い、重心が既存輪郭内=保留、被覆>0.05=形状近似保留、1m未満=接触。
- 結果: 重なり>50% **0**、>5% **0**、>0 41、重なり0 1,894。重心が既存輪郭内 **1**(partial-overlap・保留、面積比<0.5)。隣接(1m未満)210(分棟合棟かは未判定)。隔離矩形に近接する候補0。→ 偽新規(既存と重複する新規)の確定は0。重なりのある41棟と接触210棟は保留側で、昇格も削除もしていない。
- 限界: 輪郭・面積のみ。canonicalId・高さの突合は未実施(候補は高さ不明)。lock外8チャンクは未判定。ブラウザ標本クリック・既存クリック・ON/OFF回帰は今回未実施(ゲート外実績にも追加しない)。旧PC資産・河川は未測定のまま。住吉は対象外。検収表は変更なし、**完了0/24**。publishable=false、採用0。

## 2026-12-20 此花(27104) 本体同一シーンの標本クリック(親 fae9057、run 50504719964、CI・実GPUではない)
開始時に実HEAD fae9057(`claude/issue-77-20261219-1226`)を確認(起動ブランチは main 起点のため合わせた)。#75/#78/#79 未変更、住吉は対象外、一律移動なし。全候補 publishable=false、採用0、保留の昇格なし。集計のみ(ID/座標/形状なし)。
- 再生成: `mission79-run --ward konohana --max-mb 1500`(45秒)→`build-ward-road-layer`(道路 21,852面、重心in道路 0.67%)→`run-ward-chunks --ward-code 27104 --quarantine-self-intersections`(141秒、overlay **1,510棟**=一意の暫定新規と一致、overlayMinusUniqueSourceIds=0)→`cp -al temp/mission79/konohana-2025 temp/localroot/pc23/konohana-a1`。
- 母集団の区別: 一意 **1,510**(overlay) / チャンク別延べ 1,935(別母集団)。lock外8チャンクは未判定のまま(0棟扱いなし)。重なり41・接触210・重心内1は保留維持(昇格・削除なし)。
- 補完クリック(`run-click-batches --slice 5 --point interior`、28分予算、本体HTML+道路層 wardVec=ready): **118棟**を実マウスでクリックし、補完pick **118**、ID一致 **118**、パネル「補完建物」118、notClicked/pickMiss/idMismatch **0**、batch失敗0、JSエラー0。完全検査できたチャンクは 43 中 **10**(候補0のチャンクを含む)、**未検査の候補 1,392**、pending 33チャンク。118/1,510(7.8%)は標本で、全候補合格ではない。
- 同一シーンの確認(チャンク 51357370/371、各3棟): 補完6/6(投影・pick・ID・パネル一致)、**既存建物クリックは候補1棟のみで 1/1**(補完への誤発火0)、JSエラー0、primitive built=417/読込タイル13。**既存クリックの標本が1棟しか取れておらず回帰として弱い。ON/OFF復元はこの run では出力されず未測定。**
- 404(補完とは別): stations/towns/favicon、ext3dtiles sidecar、GSI外部タイル、waterways/parks/railways 層(元データ無し)。
- 未達: 残り33チャンクの補完クリック、既存クリック・ON/OFF回帰の十分な標本、canonicalId/高さ突合(候補は高さ不明=暫定表示)、旧PC資産・河川(未測定)、実GPU、lock外8、保留、正式採用。検収表は変更せず、これはゲート外証跡。**完了 0/24**。
- 再開: 上記再生成後、`run-click-batches ... --batch-dir docs/supplement/browser/batches-27104 --agg-out <新規json> --slice 5 --point interior`(完了チャンクはスキップ)。

## 2026-12-20 此花(27104) 補完クリック再開バッチと既存クリック/ON-OFF(親 3a91782、CI・実GPUではない)
開始時に実HEAD 3a91782(`claude/issue-77-20261219-1526`)を確認(起動ブランチは main 起点のため合わせた)。#75/#78/#79 未変更、住吉は対象外、一律移動なし。全候補 publishable=false、採用0、保留の昇格なし。集計のみ。
- 再生成: `mission79-run --ward konohana`→`build-ward-road-layer`(道路 **21,852面**、重心in道路 **0.67%**=118/17,615)→`run-ward-chunks --ward-code 27104`(144秒、overlay 1,510=一意の暫定新規、差0)。
- **ON/OFF復元(実測)**: チャンク51357370/371、51357381/382、52350313/314 の3実行で、ON=97 → OFF=85(pick不可)→再ON=97(pick可)、settled=true、`restored=true`、JSエラー0。**3実行は同一ワード・別チャンクの繰返し**であり、全チャンクの保証ではない。
- **既存建物クリック(同シーン)は引き続き不足**: 6実行中、既存候補が取れたのは3実行で各1棟(1/1, 補完への誤発火0)、他3実行は0件。`--existing-alt`/`--existing-step`(新規オプション。既定値は従来のまま450m/72px)で 250m・900m/36px を試したが改善せず**0件**。原因は未特定(既存タイルの遅延ロード/走査点の遮蔽の可能性、未検証)。**既存クリック回帰の分母は今回も実質1〜3棟で、合格とは言えない**。
- 補完クリック再開バッチ(`run-click-batches --slice 5 --point interior`、22分予算): 今回のバッチ後の累計(集計 `browser/27104-click-agg-1220.json`)= **クリック 203 / 一意母集団 1,510(13.4%)**、補完pick 197、ID一致 201、パネル 201、**失敗: pickMiss 6、idMismatch 2**(前回118/118は全成功。失敗行は失敗のまま記録、標本差替えなし)。完全検査チャンク **10/43 のまま**(前回の118と今回の203は累計で、重複計上していない)。未検査候補 1,307、pending 33チャンク。51357371 の区間[200,205)は ETIMEDOUT。チャンク割当は 252 候補のみで、**未割当 1,258**(`candidatesAssignedToChunks`/`unassignedToChunks`)は評価bbox外の扱いで、未検証。
- 失敗8件の原因分類は未実施(ID・座標を含む診断は非公開のため今回未取得)。城東・西の既往から「ロード/タイミング」型が多いと推定されるが、此花では**未確認**。
- 未達: lock外8チャンク(0棟扱いなし)、重なり41・接触210・重心内1(保留維持)、高さ不明(暫定表示)、canonicalId突合、河川(ソース無・未測定)、旧PC資産(CI不可視・未測定)、実GPU、残り33チャンク、正式採用。検収表は更新せず(ゲート不変)。**完了 0/24**。福島・西の位置整合証跡は不変。
- 再開: 上記再生成後に `run-click-batches ... --batch-dir docs/supplement/browser/batches-27104 --agg-out <新規json> --slice 5 --point interior`(完了済みはスキップ)。

## 2026-12-20 此花(27104) 失敗8件の分類・未割当1258の原因・既存クリック改善(親 169f313、CI・実GPUではない)
開始時に実HEAD 169f313(`claude/issue-77-20261219-2026`)を確認(起動ブランチは main 起点のため合わせた)。#75/#78/#79 未変更、住吉は対象外、一律移動なし。全候補 publishable=false、採用0、保留の昇格なし。集計のみ(ID/座標/形状なし)。前回の203件の証跡(`browser/27104-click-agg-1220.json`、`batches-27104/`)は変更せず保持。
- 再生成(同一手順): overlay 1,510棟(差0)、道路 21,852面・重心in道路 0.67%。`roads/27104.json` を追加。
- **失敗8件(pickMiss6/idMismatch2)の分類**: 失敗計数8は**6標本**に由来する(集計は pick失敗とID不一致を別計数するため、クリックが none だった2標本は両方に数えられる)。6標本はすべて chunk 51357371 の区間[130,135][135,140][165,170][170,175][180,185][190,195]に1件ずつ。内訳: (a) sc.pick が none だが実クリックは自己IDを選択=4標本(pickMissのみ・ID一致)、(b) クリックも none=2標本(pickMiss+idMismatch。辺・再pickでは自己=true)。いずれも inflightTiles=0、重心は輪郭内、道路面内ではなく、drill に既存建物なし。
- **再現試験**: 失敗した全区間(5棟×6区間=30候補)を実Chromeで2回再実行 → **60/60** で pick・ID一致・パネルとも成功、JSエラー0(`browser/27104-failure-rerun-1220.json`)。**再現せず**。よって機能欠陥ではなく、flyTo 後のタイル再構築中に pick が none になる一過性(ロード安定)型と推定。遮蔽(drill に既存なし)・座標投影(重心は輪郭内)・ID対応(sameSourceIdDifferentId=false)は否定的。ただし元の失敗を直接再現できていないため「推定」。元の失敗は集計から消さない。
- ハーネス: 失敗時に同一点を再pickして `pick-transient(click-ok,repick-self)` / `pick-transient(click-none,repick-self)` と分類する(行は成功に置換しない)。
- **未割当1258の原因(確定)**: 候補→チャンクのbbox割当は欠陥ではなく、集計 `aggregateBatches` が「バッチ行のあるチャンク」の候補しか合算しなかったため、未実行33チャンクの候補が「未割当」に化けていた。全1,510棟を評価bboxへ割当て直すと **割当1,510・未割当0・bbox重複0**。修正: `tools/lib/chunk-assignment.js`(決定的割当、先に一致したチャンクが所有)を集計とハーネスで共用(従来のハーネスは標本化済み候補のみ所有扱いで、区間実行時にbbox重なり部の母数が変わり得た)。再集計: 母数1,510、完全検査チャンク10/43、クリック203(pick197/ID201/パネル201)、未検査1,307、未実行チャンク32(`browser/27104-allcandidates-resume-1220-recount.json`)。203件は不変。
- **既存クリック標本の改善**: 従来の走査位置(候補の中央)では既存候補が1棟だった。`--existing-dense --ward-dir` で既存2025建物が最も密な250m格子(410棟)へ飛び、スキャン失敗時は8秒待って再走査。結果: 既存候補 **1→46**、クリック 8、選択ID一致 **6/8**・パネル一致 6/8(**2件失敗・原因未分類**)、補完誤発火0、補完 6/6、JSエラー0、ok=false。`browser/27104-existing-dense-1220.json`。ON/OFF: pick ON可→OFF不可→再ON可(restored)、primitive 98→86→95(**厳密一致せず**=遅延読込で変動)。ON/OFF復元は前回3実行+今回1実行で証跡あり(全チャンクの保証ではない)。
- 検収表(此花行): 道路21,852面/0.67%、同一シーン標本(補完201/203・既存6/8・ON/OFF pick切替OK/prim不一致・ハーネスNG)、全候補検査10/43・未検査1,307を反映(ゲート外)。prim数一致の表示は `reEqualsOn` を優先するよう修正(従来は restored を一致と表示していた)。**完了 0/24**。
- 未達: 残り33チャンクの補完クリック(1,307棟)、既存クリック失敗2件の分類、元の失敗8件の直接再現、lock外8、重なり・接触の保留、高さ(不明)、canonicalId突合、河川(ソース無)、旧PC資産(CI不可視)、実GPU、正式採用。福島・西の位置整合証跡は不変。
- 再開(小バッチ): 再生成後 `run-click-batches ... --slice 5 --point interior --budget-min 20`(完了区間はスキップ、未実行チャンクの候補数も母数に入る)。

## 2026-12-20 此花(27104) 補完クリック小バッチ再開(親 94fd48b、CI・実GPUではない)
開始時に実HEAD 94fd48b(`claude/issue-77-20261220-0726`)を確認(起動ブランチは main 起点のため合わせた)。競合・重複実行なし。#75/#78/#79 未変更、住吉は対象外、一律移動なし。全候補 publishable=false、採用0、保留の昇格なし。集計のみ。
- 再生成: `mission79-run --ward konohana --max-mb 1500`(40秒)→`run-ward-chunks --ward-code 27104 --quarantine-self-intersections`(129秒、overlay 1,510=一意と一致、差0)→道路層(21,852面、重心in道路0.67%)。
- 補完クリック(`run-click-batches --slice 5 --point interior --budget-min 18`、1バッチ=5候補): 累計(前回203+今回86、重複計上なし)= **クリック289 / 母数1,510(19.1%)**、補完pick 283、ID一致 287、パネル 287、失敗は **pickMiss 6・idMismatch 2 のまま増加なし**(今回追加分の失敗0、batch失敗0)。母数1,510・割当1,510・未割当0。完全検査チャンク **13/43**(+3)、未検査 **1,221**、未実行29チャンク、pending 30。集計 `browser/27104-allcandidates-resume-1220b.json`(旧 `27104-click-agg-1220.json` は不変)。
- 既存クリック失敗2件(前回 6/8)・primitive復元の不一致の診断、失敗8件(6標本)の直接再現は**今回未実施**(時間をバッチ前進に使った)。前回の60/60再試験は元の失敗の解消確定ではなく、分類は「推定(一過性)」のまま。
- 未達: 残り1,221棟のクリック、既存クリック失敗2件の分類、primitive数の厳密復元、lock外8、河川、canonicalId・高さ突合、重なり41/接触210/重心内1(保留維持)、旧PC資産、実GPU、正式採用。検収表を再生成(此花行は全候補検査 13/43・289棟に更新、ゲート不変)。**完了 0/24**。
- 再開: 上記再生成後 `run-click-batches ... --batch-dir docs/supplement/browser/batches-27104 --slice 5 --point interior --budget-min 18 --agg-out <新規json>`(完了区間はスキップ)。

## 2026-12-20 福島(27103)・西(27106) 位置整合: 河川ソースの解決と水面×建物の実測(親 cdc4201、CI・実GPUではない)
開始時に実HEAD cdc4201(`claude/issue-77-20261219-2326`)を確認。実行中のActionsは本run以外なし(競合なし)。住吉は対象・対照から除外。一律移動なし。此花289/1510・未検査1221・既存クリック失敗2・primitive復元未診断の証跡は不変(未上書き)。全候補 publishable=false、採用0。
- **河川ソース(解決)**: PLATEAU 2025 大阪市 CityGML(公開CKAN)に wtr は無い(MISSION211の記録)。既存承認済み資産 `tools/cloud/gsi-water-layers.mjs`(国土地理院 optimal_bvmap-v1 z16 WA=水域面ポリゴン、OSMは不使用)を再利用。新規取得先・課金・認証なし。出典は国土地理院(基盤地図情報を含む)。**水域面であり河川中心線ではない**。
- **再利用した既存証跡**(`docs/supplement/regional-scan/`、道路×建物): 福島5/5・西7/7ゾーンが aligned(平行移動・回転とも原点最小)。前ブランチ 4566b1f 由来のファイルを本系統へ取り込み(再測定ではない)。
- **新規実測**(新規 `tools/supplement/measure-ward-water-alignment.mjs`、PLATEAU2025再生成の建物 × GSI WA、補正なし、集計は `docs/supplement/water-alignment/`):
  - 福島: 建物13,412・水面67面(1,234,528㎡、GSI 42タイル)。**重心が水面内 10(0.07%)**、水面から20m以内113・50m以内642・150m以内4,478、最寄り距離 p50 102.7m / p90 141.3m(150m以内のみ)。
  - 西: 建物12,603・水面77面(555,045㎡、49タイル)。**重心が水面内 4(0.03%)**、20m以内409・50m以内1,037・150m以内5,153、p50 99.1m / p90 140.3m。
  - 重心が水面内の建物は計14棟のみで、系統的な水面との重なり(=大きな平行移動)は見えない。
- **注意(縮退指標)**: 道路で使った平行移動/回転走査を水面に適用すると、福島で1ゾーンが "translation" と出たが、重心in水面が数棟のため最小位置が走査端(-24m)に寄るだけの**ノイズ**で、位置ずれの根拠にしない(JSONに注記)。水面に対する有意判定は未確立。
- **限界(未測定)**: GSI WA 自体の位置精度、水面に接する建物の足元の見た目、道路と同一シーンの本体描画、実GPU・斜め視点、PC版2024×45I(OSM)経路(CIに無し)。本体への水面層の配線・描画は行っていない(Mission211のビルド経路は既存)。区の道路×水面の同時描画での位置確認は次工程。
- 検収表のゲートは変更なし(河川の整合は引き続き「未測定」扱い。今回は水面の相対位置の数値のみ)。**完了 0/24**。
- 再現: `node tools/mission79-run.mjs --ward fukushima --max-mb 1500` → `node tools/supplement/measure-ward-water-alignment.mjs --ward fukushima --ward-dir temp/mission79/fukushima-2025 --out <新規json>`。

## 2026-12-20 福島(27103)・西(27106) GSI WA 水面層の本体同一シーン検証(親 143c920、CI・headless SwiftShader=実GPUではない)
開始時に実HEAD 143c920(親 cdc4201)を確認。リモートに競合する新ブランチなし(0726 は祖先)。起動ブランチは main 起点のため 143c920 に合わせた。住吉は対象・対照外。一律移動なし(znorth-neg-v1・原点固定)。全候補 publishable=false、採用0。此花等の既存証跡は不変。集計のみ(ID/座標/形状なし)。
- **接続方式**: 本体HTMLは変更していない。本体は区レイヤー `<ward>/layers/waterways.json`(kind:'area')を既存経路(`WARD_VEC_FILES.waterways`→`makeAreaLayer`)で読む。GSI WA(`tools/cloud/gsi-water-layers.mjs`、承認済み資産)が出す同形式の waterways.json を置いたときだけ描かれる=**opt-in(ファイルが無ければ従来どおり=既定OFF)**。回帰テストで本体HTML無変更を確認。
- **再生成**(同一手順): `mission79-run --ward fukushima|nishi` → `build-ward-road-layer`(道路7,970/8,786面、重心in道路 0.34%/0.55%) → `measure-ward-water-alignment --layers-out`(waterways.json、建物13,412/12,603・水面67/77、前回値と一致) → `cp -al` で local-root(pc23/<ward>-a1) → 新規 `tools/supplement/measure-water-building-scene.mjs`。
- **同一シーン結果**(本体 `?ext45=1`、既存3D+道路層+水面層、標本=水面内全件+水面縁50m以内6棟):
  - 福島(水面内10): 本体描画 waterways **67面**・roads 7,970面。16標本。**真上**: pick 16/16・canonicalId一致 16/16、足元−水面縁の画面距離と実距離の差 p50 0m・最大 **0.06m**。**斜め45°**: pick 16/16・ID一致 15/16、差 p50 −0.83m・最大 9.95m(高さ視差・縦縮みを含む参考値)。JSエラー0。
  - 西(水面内4): 水面 **77面**・roads 8,786面。10標本。**真上**: pick 10/10・ID一致 **9/10**、差 最大 0.05m。**斜め45°**: pick 10/10・ID一致 **5/10**(near50 は 1/6)、差 最大 10.84m。JSエラー0。
  - 水面内の建物は福島10+西4=**計14棟**(重心が水面内。0.07%/0.03%)。14棟とも真上で pick・ID一致(inWater 10/10・4/4)。
  - **水面層 OFF対照**(福島、同一標本、真上のみ): 水面ファイル無し・描画 roads のみ。pick 16/16・ID一致 16/16・差 最大 0.06m で ON と同一 → 水面面が既存建物の pick を奪った形跡なし(福島)。**西のOFF対照は未実施**。
- **座標・投影の結論**: 真上では足元−水面縁の画面/実距離の差が 0.06m 以下で、建物と水面層の座標変換・原点・軸・投影は整合している(平行移動・回転を示す差なし)。水面走査の縮退指標(重心in水面が数棟で最小が走査端に寄る)は根拠にせず、移動も補正もしていない。斜めの差・ID不一致は高さ視差・隣接建物の屋根を拾った可能性が有力だが**原因は未分類**(西の斜め ID一致 5/10 は未診断。水面起因かの切り分けは西OFF対照が未実施のため不能)。
- **旧PC経路との差**: CI は PLATEAU2025 再生成+GSI WA。PC の 2024 由来タイル+OSM(45I)は CI から不可視で**未再現**。水面は GSI 由来で OSM とは別ソース。PC 実機の整合は `logs/ward24-alignment.json` でのみ確認可能(未確認)。
- **足元の見た目**(接地/前後関係)は目視していない(headless・スクリーンショット非保存)。補完overlayと水面の同一シーン、wardgroups 併用、実GPUは未実施。
- **検収表**: 福島・西の道路層欄に水面標本(ゲート外)を追記。`roadsRivers` ゲートは未測定のまま(同一シーン標本は標本であり河川整合の合格ではない)。**完了 0/24**。集計: `docs/supplement/water-scene/`(27103-on/27106-on/27103-off)、`docs/supplement/roads/27103.json`・`27106.json` の `waterScene`。
- 再現: 上記再生成後 `node tools/supplement/measure-water-building-scene.mjs --ward fukushima --local-root temp/localroot --layers-root temp/layers-root --ward-dir temp/mission79/fukushima-2025 --out <新規json>`(OFF対照は waterways.json を除いた layers-root と `--water-json` を指定)。
- テスト: `tests/measure-water-building-scene.test.js`(3件)+検収表+水面計測 計19件 pass(fixture)。実測値は実データ・実Chrome。

## 2026-12-20 西(27106)・福島(27103) 水面ON/OFF×真上/斜め45°の同一標本比較とID不一致の原因分類(親 ba8ba22、CI・headless SwiftShader=実GPUではない)
開始時に実HEAD ba8ba22(`claude/issue-77-20261220-0226`)を確認(起動ブランチは main 起点のため合わせた)。リモートの他ブランチ 0726/0126 は祖先側で競合なし。住吉は対象・対照外。一律移動・補正なし(znorth-neg-v1・原点固定)。全候補 publishable=false、採用0。本体HTML無変更。集計のみ(ID/座標/形状なし)。
- ハーネス: `measure-water-building-scene.mjs` に `drillPick`(8件)と `classifyMismatch` を追加。ID不一致を「自IDが drill に含まれる(=手前の別建物の屋根が先に当たる)」「隣接建物の距離・高さ差」で分類。回帰テスト追加(4件 pass、fixture)。
- 再生成: 同一手順(道路 西8,786/福島7,970面、水面 77/67面、建物 12,603/13,412)。標本は前回と同じ決定的選定(西10、福島16)。
- **結果**(`docs/supplement/water-scene/27106-{on,off}-classified.json`、`27103-{on,off}-classified.json`):

| 区 | 水面 | 真上 pick/ID一致 | 斜め45° pick/ID一致 | 不一致の原因 | JSエラー |
|---|---|---|---|---|---|
| 西 | ON | 10/10・9 | 10/10・5 | roof-occlusion-by-taller-neighbor 真上1・斜め5 | 0 |
| 西 | OFF | 10/10・9 | 10/10・5 | 同一(同じ標本・同じ原因) | 0 |
| 福島 | ON | 16/16・16 | 16/16・15 | 斜め1: roof-occlusion(隣接10.3m・隣が5.4m高い) | 0 |
| 福島 | OFF | 16/16・16 | 16/16・15 | 同一 | 0 |

- **結論(実測)**: 水面ON/OFFで pick・ID一致・不一致の内訳が完全に同一 → 水面層は既存建物の pick を奪っていない。不一致は全件 `ownInDrill=true` で、自建物は pick 可能だが、手前に来た背の高い隣接建物の屋根が先に当たる型(斜め45°では高さ視差で想定どおり)。座標・投影・ID対応の欠陥を示す証拠はなく、**局所修正は不要と判断し本体は変更しない**。
- 留意: 西の真上1件は隣接建物の重心が271mと離れていた。大きな敷地の建物の重心距離である可能性があるが、**フットプリントでの確認は未実施**(原因分類は屋根遮蔽型だが、この1件は確度が低い)。
- 未実施(成功扱いしない): 補完overlay・wardgroups併用の小標本(今回未着手)、足元の見た目の目視、実GPU、PC版2024×45I経路(CI不可視)、西・福島以外の区、検収表ゲート(河川は引き続き未測定、**完了 0/24**)。
- 再現: `mission79-run --ward nishi` → `build-ward-road-layer` → `measure-ward-water-alignment --layers-out` → `cp -al` → `measure-water-building-scene --water-json ...`(OFFは waterways.json を除いた layers-root)。

## 2026-12-20 西(27106) 真上の低確度1件(隣接重心271m)の原因確認(親 a6fbf77、CI・headless SwiftShader=実GPUではない)
開始時に実HEAD a6fbf77(`claude/issue-77-20261220-0426`)を確認。他の実行中runなし。起動ブランチは main 起点のため a6fbf77 に合わせた。住吉は対象・対照外。一律移動・補正なし。本体HTML無変更。全候補 publishable=false、採用0。集計のみ。
- 再生成: `mission79-run --ward nishi`(30秒)→道路層(8,786面)→GSI WA水面(77面)→`diagnose-lowconf-pick.mjs`(新規)。標本は前回と同じ決定的選定(10)で、真上 pick 10/10・ID一致 9/10 を**同値で再現**。
- フットプリント(元GML変換jsonl・同一座標系): 自建物は面積9.4㎡・最大径4.4m・高さ3m(重心は自輪郭内)。pickされた建物は頂点142・最大径524m・面積5,807㎡・凸包充填率0.16(細長い凹形状)・高さ8.9m。ray命中点(pickPosition)は自輪郭内(距離0)、pick建物の輪郭からは137m離れる。drillPick は [pick建物, 自建物]。
- 検証: ①同一視点・同一画素で3秒間隔5回再pick → **自建物 5/5**、pick建物 0/5(一過性)。②pick建物の輪郭bbox(24×24格子、約21m間隔、高度807m真上)でそのIDが輪郭外>8mに当たる点 0(命中15点、最大0.4m外)。
- **結論**: 輪郭が遠方まで広がる建物による恒常的なpick奪取ではなく、**視点移動直後の一過性の当たり**(初回pickが安定前に採用された)と見るのが実測に整合。座標・投影の欠陥の証拠なし → **本体変更なし**。ただし一過性の機構(LOD/読込の更新)は未特定。②の格子は21m間隔で、4m級の小面積の局所はみ出しは検出できない(未検証)。
- 前回の分類「roof-occlusion-by-taller-neighbor」は、この1件については**訂正**: 遮蔽でなく一過性。斜め45°の5件(隣接15〜27m・隣が高い)は今回のスクリプトでも ID不一致で、屋根遮蔽型の分類は維持(今回は再pick未実施)。
- 未実施: 福島・西の補完overlay+wardgroups+道路・水面の同時描画小標本(overlay生成にOverture取得が必要で今回の枠では未着手)、実GPU、旧PC版2024×45I(CI不可視、未再現)。**完了 0/24**。検収表ゲートは変更なし(標本・診断のみ)。
- 再現: `node tools/supplement/diagnose-lowconf-pick.mjs --ward nishi --local-root temp/localroot --layers-root temp/layers-root --ward-dir temp/mission79/nishi-2025 --jsonl temp/mission79/nishi-work/nishi.jsonl --out <新規json> --views nadir`。集計 `docs/supplement/water-scene/27106-lowconf-diagnosis.json`。テスト `tests/diagnose-lowconf-pick.test.js`(3件、fixture)。

## 2026-12-20 西(27106) 補完overlay × (wardgroups | 道路+GSI水面) 同一シーン小標本(親 61c1c0d、CI・headless SwiftShader=実GPUではない)
開始時に実HEAD 61c1c0d(`claude/issue-77-20261220-0726`)を確認。他に実行中の新ブランチなし。住吉は対象・対照外。一律移動なし(znorth-neg-v1)。全候補 publishable=false、採用0。本体HTML無変更。集計のみ。Overture取得は既承認の無料公開データ(2026-11-18.0)のみ。
- 再生成(同一手順): mission79(西)→道路層8,786面→GSI WA水面77面→補完チャンク **10/10完了**(失敗0・判定不能0・converter-skip0・予算skip0。以前の記録は9/10・lock外1で、今回の隔離/seam修正後の再実行で変化。差の理由は未精査)→ overlay 310棟・112タイル(一意新規と一致、除外0)。
- **A: 道路+水面+補完(wardgroupsなし)** `docs/supplement/browser/27106-overlay-roads-water-1220.json`: wardVec ready(roads 8,786 / waterways 77 描画)。補完標本18(チャンク別2棟・内部代表点): 投影18・画面内18・canvas到達18・**初回の補完pick 17/18**・実クリックID一致18・パネル18・誤発火0。既存建物クリック 5/5。ON/OFF: pick ON可/OFF不可/再ON可、安定後 primitive 166→153→166(厳密復元)。JSエラー0。
- **B: wardgroups=1 併用** `27106-overlay-wardgroups-1220.json`: 補完 18/18 pick・ID一致・パネル、既存5/5、ON/OFF復元(170→157→170)、グループ選択/解除で補完パネル残留なし(residual false)。JSエラー0。**ただし wardVec が state=none で道路・水面層は読まれず(wardgroups経路では区ベクタ層を読まない可能性。未調査)** → wardgroups下の道路・水面同時描画は**未達**。
- 初回pickと安定後pickの別集計: Aの初回pick 17/18(1件pick不一致だがクリックではID一致)は失敗として残す。安定後の再pick集計はこのハーネスに未実装。
- 標本は18/310(チャンク割当できた候補18のみ。残り292は標本選定の割当外=未検査)。全候補合格ではない。足元投影・水面との真上差は今回未測定(前回の水面実測 最大0.06m を参照)。
- 未達: 福島の同実測、wardgroups下の道路・水面、292候補の検査、実GPU、旧PC資産、canonicalId・高さ突合、保留、正式採用。**完了 0/24**(検収表ゲート変更なし)。
- 再現: `mission79-run --ward nishi` → `build-ward-road-layer --tran temp/mission79/nishi-work/tran` → `measure-ward-water-alignment --layers-out` → `cp -al` → `run-ward-chunks --ward-code 27106 --quarantine-self-intersections` → `verify-ward-same-scene --ward nishi ... --per-chunk 2 --point interior [--wardgroups 1]`。

## 2026-12-20 西(27106) wardgroups=1 の「wardVec=none」の原因特定(親 f8481af、CI・headless SwiftShader=実GPUではない)
開始時に実HEAD f8481af(`claude/issue-77-20261220-0826`)を確認。他の新ブランチなし。住吉は対象・対照外。本体HTML無変更・一律移動なし(znorth-neg-v1)。全候補 publishable=false、採用0。集計のみ。
- **原因(実測で確定)**: アプリ不具合ではなく**ハーネスの読み取り違い**。wardgroups では区ベクタ層は単区経路の `stats.wardVec` でなく `vecAll`/`stats.vec45i.mounted` に載り、かつ「その区を含むグループ」を選択して初めて mount される。従来ハーネスは区セレクタで区を選んでから `stats.wardVec` を読んでいたため、常に state=none になっていた。
- 修正(`verify-ward-same-scene.mjs`): wardgroups 時は `__lcWG.select` で `allowedWards` に区コードを含むグループを選び、`vec45i.mounted[code]` を計測(`R.wgVec`)。回帰テスト `tests/supplement-same-scene-wiring.test.js` +1(3/3 pass、fixture)。
- 実測(西、再生成同手順: mission79→道路8,786面→GSI WA水面77面→補完10/10チャンク→overlay 310棟): グループ選択 2グループ目で成立(tried 2)。`vec45i.mounted` = level mid、**roads 8,786面 + waterways 77面が wardgroups 下で描画**(roads:mid は 0)。firstRoadMs/firstWaterMs 588、vec lastError なし。
- 同一シーン標本(小標本18/310、チャンク別2棟・内部代表点): 投影18・画面内18・canvas18・pick(補完)18・クリックID一致18・パネル18・誤発火0。既存建物クリック 5/5。ON/OFF: pick 可/不可/可、primitive 170→157→170(厳密復元)。グループ選択/解除で補完パネル残留なし。JSエラー0。404は stations/towns-data・GSI外部タイル15・railways/parks(未生成層)のみ。
- **残292棟は標本割当外=未検査**。初回pick/安定後pickの別集計、足元投影、福島は今回未実施(次回)。非wardgroups側の初回 pick 17/18 は失敗として残す(`ward-27106-same-scene.json` は非wardgroups run を採用)。実GPU・河川整合・保留・正式採用は未達。**完了 0/24**(検収表ゲート変更なし、西の標本欄のみ更新)。
- 再現: 上記再生成後 `verify-ward-same-scene --ward nishi --local-root temp/localroot --layers-root temp/layers-root --overlay-dir temp/ward-run/ward-27106/overlay-merged --chunk-state temp/ward-run/ward-27106/state.json --per-chunk 2 --point interior --wardgroups 1 --out <新規json>`(約4分)。集計 `docs/supplement/browser/27106-overlay-wardgroups-1220b.json`。

## 2026-12-20 福島(27103) 既存3D+道路7,970面+GSI水面67面+補完324棟の同一シーン小標本(親 80a4afc、CI・headless SwiftShader=実GPUではない)
開始時に実HEAD 80a4afc(`claude/issue-77-20261220-0926`)を確認(起動ブランチは main 起点のため合わせた)。住吉は対象・対照外。一律移動・補正なし(znorth-neg-v1)。本体HTML無変更。全候補 publishable=false、採用0。集計のみ(ID/座標/形状なし)。
- 再生成: mission79(福島)→道路層7,970面→GSI WA水面67面→補完チャンク **13/13完了**(失敗0・判定不能0・converter-skip0・予算skip0)→overlay **324棟・92タイル**(一意新規325、区外重心1、未分類ID除外164)。旧記録(10/13、lock外3)との差の理由は**未精査**(完了を過去記録の訂正とは扱わない)。
- **A 通常(?ext45=1&supplement=1)** `docs/supplement/browser/27103-overlay-roads-water-1220.json`: wardVec ready(roads 7,970 / waterways 67)。補完標本18(チャンク別2棟・内部代表点): 投影18・画面内18・canvas18・**初回pick(補完)17/18**・実クリックID一致17・パネル17・誤発火(realMisfire)1。既存クリック 5/5(補完への誤発火0)。ON/OFF: pick 可/不可/可、安定後 primitive 160→147→158(pick切替で復元、厳密一致はせず)。JSエラー0。
  - 不一致1件(chunk 52350317): クリックは何も選ばず、同点の再pickでは自己を取得(`pick-transient(click-none,repick-self)`)。初回pickの一過性。**失敗行は残す**。
- **B wardgroups=1** `27103-overlay-wardgroups-1220.json`: グループ選択で vec45i mount(roads 7,970・waterways 67、level far)。補完 pick 18/18・ID一致18・パネル18・誤発火0。既存 5/5。ON/OFF: pick 可/不可/可、164→151→162。グループ選択/解除でパネル残留なし(residualAfterClear=false)。JSエラー0。`wardVecSingleState=none`は単区経路の値で、wardgroupsではvec45iを見るのが正(前回確定)。
- **初回pick/安定後pickの別集計**: 初回は上記(A 17/18、B 18/18)。安定後の全標本再pick集計はこのハーネスに**未実装**(不一致1件のみ再pickで自己を確認)。
- 足元投影・水面との真上差は今回**未測定**(補完と水面の距離は未計測。既存建物×水面は前回 最大0.06m)。`renderedVsAttrs` は matched 0 で今回未使用。fill水平差 0m(12標本、nadir)。
- 404: stations/towns/favicon、GSI外部タイル13〜15、parks/railways(未生成層)のみ。補完・既存建物タイルの失敗なし。
- **未達**: 標本は18/324のみ(全候補ではない)。西区の残292棟は**今回未着手・未検査**(西の既存初回失敗 17/18 は消さず維持)。足元投影、実GPU、旧PC版2024×45I、canonicalId・高さ突合、保留、正式採用、他区。**完了 0/24**(検収表ゲート変更なし)。
- 再現: `mission79-run --ward fukushima --max-mb 1500` → `build-ward-road-layer --tran temp/mission79/fukushima-work/tran --layers-out ...` → `measure-ward-water-alignment --layers-out` → `cp -al` → `run-ward-chunks --ward-code 27103 --quarantine-self-intersections --max-total-mb 2000` → `verify-ward-same-scene --ward fukushima ... --per-chunk 2 --point interior [--wardgroups 1]`(各約10分)。

## 2026-12-21 初回pick/安定後pickの標本別集計(ハーネス)・福島の標本欄反映・西(27106)残候補の小バッチ(親 6358947、CI・headless SwiftShader=実GPUではない)
- **ハーネス**: `verify-ward-same-scene.mjs` が標本ごとに「初回pick(移動2.5s後)」と「安定後pick(inflight=0が3回連続後に同一点を再pick)」を別に記録し、`pickTiming`(firstPickSup/Self, settledPickSup/Self, resolvedBySettle, regressedAfterSettle, settledKinds)へ集計。失敗行は成功に置換しない。テスト `tests/same-scene-settle-wiring.test.js`(3件 pass、fixture)。
- **福島(27103)**: 既存実測 `browser/27103-overlay-roads-water-1220.json`(補完324棟・標本18・既存5/5)を `ward-27103-same-scene.json` として検収表へ反映。標本の補完 ID一致 **17/18**(不一致1=realMisfireとして保持・消さない)、pick 17、パネル17、ON/OFFのprim数は遅延読込で変動。標本のみ(全候補ではない)。この実測は初回/安定後の別集計ハーネス導入前のため、福島の初回/安定後の別集計は**未取得**。
- **西(27106) 残候補の再開可能バッチ**(`run-click-batches --slice 5 --point interior --only-chunk-ids 52350309,52350316 --budget-min 22`、新規batch-dir `browser/batches-27106-1221`、集計 `browser/27106-allcandidates-resume-1221.json`): 母数310・割当310・未割当0。完全検査チャンク **2/10**(52350309=27候補・52350316=0候補)。**クリック27 / 310(8.7%)**、補完pick 25、ID一致 25、パネル27、失敗は pickMiss 2・idMismatch 2(同一2候補)。初回pick 25/27、安定後pickでも25/27(resolvedBySettle 0、regressedAfterSettle 0。失敗2件の安定後の最前面種別は other=補完でも既存建物でもない描画物。原因は未診断)。batch失敗0。
- **重複計上なし**: 今回は新規batch-dirのみ集計。12/19の `batches-27106-1219(b)`(52350307/308)は同じ再生成か未検証のため今回の合計に**含めていない**。未検査 **283棟**、pending 8チャンク(52350307,308,317,318,319,328,329,339)。
- **未達**: 足元投影・道路/水面整合の新規実測なし(前回の水面実測 最大0.06m を参照のみ)、福島の初回/安定後別集計、西の残283棟、実GPU、旧PC版2024×45I、canonicalId・高さ突合、保留、正式採用。補正・一律移動なし。**完了 0/24**。
- 再現: `mission79-run --ward nishi --max-mb 1500` → `build-ward-road-layer --tran temp/mission79/nishi-work/tran --layers-out temp/layers-root/nishi/layers` → `measure-ward-water-alignment --layers-out` → `ln -s temp/mission79/nishi-2025 temp/localroot/nishi-a1` → `run-ward-chunks --ward-code 27106 --quarantine-self-intersections --max-total-mb 2000`(約1.2分) → `run-click-batches ...`(上記、同コマンドで再開)。

## 2026-12-21(22:25検収後) 西(27106) 残候補の次の1小バッチ(親 48cbc50、CI・headless SwiftShader=実GPUではない)
開始時に実HEAD 48cbc50(`claude/issue-77-20261221-0225`)を確認。同系統の新規ブランチ/実行の競合なし(起動ブランチは main 起点のため 48cbc50 に合わせた)。住吉は対象・対照外。一律移動・補正なし(znorth-neg-v1)。本体HTML無変更。全候補 publishable=false、採用0。集計のみ。
- 再生成(同手順): mission79(西)→道路層→GSI水面→補完チャンク **10/10完了**(失敗0)→overlay **310棟**(前回と同一母集団。母数310・割当310・未割当0)。注: `run-ward-chunks` は `--release 2026-11-18.0` 必須(未指定だと overture-release-required で停止。初回はこれで失敗し、指定して再実行)。
- 新規batch-dir `browser/batches-27106-1221b`、集計 `browser/27106-allcandidates-resume-1221b.json`(`run-click-batches --slice 5 --point interior --only-chunk-ids 52350317,52350318 --budget-min 22`)。
  - 52350317: 54/54 クリック(完了)。52350318: 15/65(range 15–20 が **ETIMEDOUT** で打切り=未検査として残す)。
  - 今回 **クリック69 / pick(補完)69 / ID一致69 / パネル69 / 失敗0**(pickMiss 0・idMismatch 0)。ただし全候補の検査ではない(310中の一部)。初回/安定後の別集計(pickTiming)は今回の集計出力に含まれず **未取得**。
- **重複計上なし**: 52350309・52350316(前回 27棟、`27106-allcandidates-resume-1221.json`)と今回(317・318)はチャンクが異なる。累計の検査済み = 27 + 69 = **96 / 310(31.0%)**、未検査 **214**(52350318 の残50 + 未実行 307,308,319,328,329,339 ほか)。前回の失敗(pickMiss 2・idMismatch 2、52350309)は消さず保持。12/19 の 307/308 は同一再生成か未検証のため合算せず。
- **未達**: 前回 pick 不一致2件の遮蔽物種別・足元投影・道路/水面距離の診断は **今回未実施**(ハーネスのバッチ検査を優先し時間切れ)。福島の小標本比較も未実施。西の残214棟、実GPU、河川、旧PC版2024×45I、canonicalId・高さ突合、保留、正式採用。**完了 0/24**(検収表ゲート変更なし)。
- 再現: `mission79-run --ward nishi` → `build-ward-road-layer --ward nishi --tran ... --ward-dir ... --layers-out temp/layers-root/nishi/layers` → `measure-ward-water-alignment --ward nishi --ward-dir ... --layers-out ...` → `ln -s` → `run-ward-chunks --ward-code 27106 --release 2026-11-18.0 --quarantine-self-intersections --max-total-mb 2000` → `run-click-batches ...`(上記)。

## 2026-12-22 西(27106) 52350309 の不一致2件(pickMiss/idMismatch 各2)の遮蔽物分類・道路/水面距離(親 58fcb55、CI・headless SwiftShader=実GPUではない)
開始時に実HEAD 58fcb55(`claude/issue-77-20261221-1326`)を確認。同系統の新規ブランチ/実行の競合なし。住吉は対象・対照外。一律移動・補正なし(znorth-neg-v1)。本体HTML無変更。全候補 publishable=false、採用0。集計のみ(ID・座標・形状なし)。
- 再生成(同手順): mission79(西)→道路層8,786面→GSI水面77面→補完チャンク10/10・overlay310棟(前回と同一母集団)。注: `--local-root` は **シンボリックリンクだと採用0(localWards adopted 0・wardVec no-layers)になる**ため `cp -al` を使う。
- **再現**: `--only-chunk-ids 52350309 --per-chunk 100000 --candidate-offset 10/25`(`--control --diag-local`)で、前回と同じ2候補が**どちらも再現**(区間10-15: ID一致4/5、区間25-27: 1/2。いずれも道路層つき=wardVec ready)。標本は差し替えず、失敗のまま。
- **遮蔽物の分類(真上200m/45°斜めの drillPick、2件)**: 真上は **2件とも最前面が POIマーカー(`xr:poi`)**、次が自己の補完。既存建物ではない。斜め45°は1件が既存建物2棟が手前、1件は自己が最前面(再現値)。安定後(inflight0×3)の再クリックでも自己を選べず(`reclickNone`)、一過性ではない。1件は同一候補の辺の中点では自己を pick できた(edgeProbe self)。
  - 前回の「既存建物による遮蔽」という推定は、**真上の2件については訂正**(POIマーカーが最前面)。POIが候補の真上画素にある理由(POI位置と候補輪郭の関係)は未特定。ハーネスは画面中央に候補を置くため、足元投影は「画面中央」固定であり、POIとの画素距離は未計測。
- **道路/水面距離(znorth-neg-v1平面、候補の内部代表点→最寄りの面まで)**: 道路面まで 3.8m / 2.7m(重心は道路面内ではない)、水面(GSI WA面)まで 174.8m / 158.8m。水面は近傍に無く、**水面起因ではない**。道路面とは数mで、前回(城東)の「道路面によるpick奪取」の+2.2m fill 修正済みのため道路による奪取は2件とも最前面ではなかった。
- **結論**: 2件とも座標・投影の欠陥の証拠なし。原因は**POIマーカーが同画素の最前面**(本体のクリック優先がPOI→POIカード側)。局所修正の根拠(誤クリックの害・仕様判断)が未整理のため**修正は入れていない**。POI優先は既存仕様の可能性が高く、変更するなら本体仕様の判断が要る(次回の課題)。
- **検収表**: 既存バッチ証跡(1221/1221b、再実行なし)から累計集計 `browser/27106-allcandidates-cumulative-1221.json` を作成し、`ward24-acceptance.md` を再生成。西は **検査96/310(31.0%)・ID一致94/96・未検査214・失敗2件(同一2候補)保持**。累計は27(309/316)+69(317 完了54+318 の 15)でチャンクは互いに素。初回/安定後pickの別集計は1221/1221b集計に**未取得**(未測定のまま)。
- **追加物**: `tools/supplement/classify-pick-occluder.mjs`(新規、集計のみ出力)、集計 `docs/supplement/pick-diag/27106-52350309-occluder.json`、ハーネスの diag-local に局所座標・画素(temp専用、非コミット)。テスト `tests/classify-pick-occluder.test.js`(2件)+検収表・settle 関連 19/19 pass(fixture)。
- **未実施**: 福島の小標本比較、西の残214棟、POIと候補輪郭の関係、実GPU、河川、canonicalId・高さ突合、保留、正式採用。**完了 0/24**。
- 再現: 上記再生成後 `verify-ward-same-scene ... --only-chunk-ids 52350309 --per-chunk 100000 --candidate-offset 10 --candidate-limit 5 --point interior --control 1 --diag-local <temp> --supplement-only --out <新規>` → `classify-pick-occluder --diag-local a,b --layers-root temp/layers-root --ward nishi --out <新規>`。

## 2026-12-22 福島(27103) 既知不一致1件(chunk 52350317)の同一シーン再現試行(親 ad7f2fb、CI・headless SwiftShader=実GPUではない)
開始時に実HEAD ad7f2fb(`claude/issue-77-20261221-1626`)を確認。新規ブランチ/実行の競合なし。住吉は対象外。一律移動・補正なし(znorth-neg-v1)。本体HTML無変更。全候補 publishable=false、採用0。集計のみ。
- 再生成(同手順): mission79(福島)→道路層7,970面(重心in道路0.34%)→GSI水面67面→補完チャンク13/13・overlay 324棟。
- **再現試行(3回)**: `--only-chunk-ids 52350317 --per-chunk 100000 --point interior --control 1 --diag-local --supplement-only`。結果は3回とも **候補2・pick(補完)2/2・ID一致2/2・パネル2/2・JSエラー0**。前回(区全体 per-chunk 2 の通し実行)の 1/2 は**再現せず**。失敗行が無いため drillPick/POI/既存建物/道路・水面距離の**分類対象が得られず、分類は未実施**。前回の「pick-transient(click-none,repick-self)=初回pickの一過性」と整合するが、単独チャンク実行では出ない=通し実行時の負荷/ロード順に依存する可能性。**確定ではない**。前回記録は消さず維持。
- 西52350309 の2件(POIが最前面)とは別事象。福島ではPOI起因の証拠は得られていない。
- **選択導線案(非破壊・未実装、西のPOI優先仕様は無断変更せず)**: (案1) POIと補完候補が同画素のとき、POIカードに「この位置の建物: 補完候補」の副リンクを出す。(案2) drillPick の2番手以降に建物があれば Alt/長押しクリックで建物を優先選択。(案3) 近接POIがある候補では、輪郭クリックのみ建物優先(POIアイコン部は従来通り)。いずれもPOI選択の挙動はデフォルト不変。**回帰条件**: POI単独クリックで従来のPOIカードが開く / 既存建物クリック5/5 / 補完クリックID一致 / OFF時 SUP=null で従来経路 / 西52350309の2件でPOI・補完の両方が到達可能 / JSエラー0。
- 証跡: `docs/supplement/pick-diag/27103-52350317-repro*.json`(3件、匿名集計)。
- **未実施**: 西の残214棟の再開バッチ(時間を福島の再生成に使った)、通し実行での失敗の再現、実GPU、河川、canonicalId・高さ突合、保留、正式採用。検収表(福島行)は数値変更なし。**完了 0/24**。

## 2026-12-22 福島(27103) 斜め45° ID不一致1件の同一シーン再現と遮蔽/座標誤差の分離(親 af5e6ab、CI・headless SwiftShader=実GPUではない・loopback・本体HTML ?ext45=1・2025再生成既存3D+tran道路層、補正なし)
- 先頭確認: 最新リモート `claude/issue-77-2026122*` は af5e6ab(0726) のみで、競合する新しい run/ブランチは無し。
- 再生成: `mission79-run --ward fukushima`(44秒) → `build-ward-road-layer`(7,970面・重心in道路 45/13,412=0.34%、前回と同値) → ハードリンク(`cp -al`。symlink では local-wards が区を採用せず adopted=0 になる) → `measure-road-building-projection`(屋根/足元の drillPick 診断を追加、匿名出力)。
- **再現**: 真上 pick 6/6・ID一致 6/6、斜め45° pick 6/6・ID一致 5/6、pickErrH p90 33.31m。前回(af5e6ab)と**同値で再現**。JSエラー0。集計: `docs/supplement/alignment-1222/27103-oblique-diag.json`(ID・座標なし)。
- **不一致1件の分離**(h=9.3m):
  - 屋根点の drillPick は4件、**自己建物は2番目(ownRank=1)**で、最前面は別の既存建物。→ 自己は pick 可能で、手前の別建物の屋根/壁が先に当たる**遮蔽型**。
  - 足元点(h=0.5m)の pickPosition と期待位置の水平差は **0.54m**。一致5件の屋根 pickErrH は 0.05〜0.09m。→ **座標・投影の誤差を示す証拠なし**(33.31mは最前面の別建物の pick 位置が代表点から離れていることを表す値で、座標ずれではない)。
  - 限界: 最前面建物の高さは属性 `height` が取得できず未取得(frontH=null)。隣接距離・高さ差の定量は未実施。元GML足元との直接比較は、attrs 代表点(元GML由来)との比較に留まる。
- 結論: 遮蔽(手前建物)と座標誤差は分離でき、不一致1件は遮蔽側。コード修正なし。一律移動・補正なし。POI既定仕様は変更なし。
- 未達/未測定ゲート維持: 実GPU、斜め視点の実機見え方、河川整合、西の未検査1チャンク(今回未実施)、保留、lock外、正式採用。検収表(ward24-acceptance)のゲート判定は変更せず、完了は 0/24。標本6件のみで全建物ではない。`publishable=false` 不変。
- 再開点: 上記コマンド列。前回5JSON(福島道路45/13412・水面10/13412、西道路69/12603・水面4/12603)は `docs/supplement/alignment-1222/` に保存済みで、ゲート外の標本列として扱う(水面走査の translation 判定は補正根拠にしない)。

## 2026-12-22 福島・西 道路面/水面に重なる建物の元GML足元との直接照合(親 979b68b、CI・実データ、補正なし・集計のみ)
開始時に実HEAD 979b68b(`claude/issue-77-20261222-0926`)を確認。リモートの `claude/issue-77-2026122*` は 0726(af5e6ab、979b68b の祖先)と 0926 のみで、競合する新規ブランチ/指示なし。作業は 0726 を 979b68b へ進めた上で追加(fast-forward、他ブランチ非変更)。住吉は対象外。本体HTML無変更。全候補 publishable=false、採用0。
- **新規** `tools/supplement/compare-gml-footprint-vs-layers.mjs`(テスト `tests/compare-gml-footprint-vs-layers.test.js` 3件 pass=fixture)。道路面または水面(GSI WA)と足元が重なる建物の等間隔標本を、(A)元GMLの足元posListを**変換器と独立に**再投影 → (B)変換器出力 → (C)描画GLB頂点(tileset→ECEF→局所)の3段で比較し、各段の道路/水面重なり面積(1m格子≈m²)も比べる。ID・座標・形状は出さない。
- 再生成(同手順): mission79(福島/西)→tran道路層(福島7,970面/西8,786面)→GSI水面(福島67面/西は同手順)。集計: `docs/supplement/alignment-1222/27103-gml-vs-layers.json`、`27106-gml-vs-layers.json`。
| 区 | 重なり建物(道路/水面) | 標本(道路/水面) | GML→変換器 最大頂点偏差 | 重心差 | 変換器→描画 最大偏差(照合できた数) | 重なり面積差(GML−変換器) 最大 |
|---|---|---|---|---|---|---|
| 福島 | 157 / 12 | 30 / 12 | 0.01m | 0m | 0.00m(道路14, 水面12) | 11m²(道路)/1m²(水面) |
| 西 | 235 / 10 | 30 / 10 | 0.01m | 0m | 0.00m(道路15, 水面9) | 6m²/1m² |
- **解釈**: 道路面・水面と重なる標本の重なり面積は、元GML再投影でも変換器出力でも一致(差は丸め由来の最大11m²)し、描画頂点も変換器出力と0.00mで一致した。したがって**これらの重なりは変換(座標・transform)で生じた位置不整合ではなく、元データ(PLATEAU建物とtran道路面/GSI水面の定義・年代差)に既にある重なり**と判断できる(標本の範囲で)。重なり面積の最大は道路で福島273m²、西1,009m²(大規模建物が道路面にかかる例)。高架/橋・道路面の定義差の可能性があるが**未分類**。
- **限界**: 標本のみ(福島 道路30/水面12、西 道路30/水面10)。描画頂点の照合は道路標本のうち福島14/30・西15/30しか取れず、残り(福島16・西15、水面西1)は**未照合のまま**(原因未調査)。水面はGSI WA面(河川中心線ではない・精度/年代差を含む)で、河川整合は引き続き未測定。区全体の位置整合は**未達**。実GPU・斜め視点の見え方は未測定。2024由来のPC版×45Iは再現できない。
- **未実施**: 西の未検査214棟の再開バッチ(時間をこの照合と再生成に使った。西の累計 96/310 は変更なし)、canonicalId・高さ突合、保留、lock外、正式採用。前回の福島斜め不一致=遮蔽(足元0.54mはattrs比較のみ)は、今回の元GML直接照合でも座標誤差の証拠がなく整合する(ただし当該1棟自体を元GMLと照合したわけではない)。検収表(`ward24-acceptance.md`)のゲート判定は変更せず**完了 0/24**。
- 再開点: 上記3コマンド列(`mission79-run --ward <w> --max-mb 700` → `build-ward-road-layer` → `measure-ward-water-alignment` → `compare-gml-footprint-vs-layers --n 30`)。次の最小工程は、照合できなかった標本(福島16・西15)の原因確認と、西52350318の残50棟のバッチ再開。

## 2026-12-22 14:26 福島・西 道路/水面重なり建物の描画頂点照合: 未照合の原因分類とID直接対応への修正(親 405342b、CI・実データ、補正なし・集計のみ)
開始時の確認: 実HEAD 405342b(0726)。`claude/issue-77-2026122*` の他ブランチ(0926=979b68b は 405342b を含まない別系統)と稼働中 run(自分のみ)を確認。0726 等へは push していない。作業ブランチは本セッションの専用 `claude/issue-77-20261222-1426`(親 405342b)。住吉は対象外。本体HTML無変更。publishable=false・採用0。
- **未照合(福島16・西15・西水面1)の原因**: (1) 標本の抽出元が jsonl 全件(読込メッシュ全件=福島40,495/西42,060棟)で、**区外の建物(tilesetに無い)が標本に混ざっていた**。(2) 描画頂点との対応が `renderedTile` の戻りに id が無いため「最寄り重心15m」の推測で、誤対応しても成功扱いになりうる構造だった。
- **修正**: `renderedTile` が `id` と `unmatched`(理由: no-glb-vertices-for-feature / no-attrs-row)を返すよう拡張(既存呼出は互換)。照合ツールは ids[featureId] で**ID直接対応**し、描画重心と jsonl 重心が15m以上離れる対応は「誤対応疑い」として照合から外し理由付きで計上(成功扱いしない)。標本は描画対象(tileset ids)のみから抽出し、描画されない重なり建物は N03 区ポリゴンで区外/区内に分類。
- **実測(再生成: 福島41秒・西は同手順)**:
| 区 | 重なり(道路, 描画対象) | 描画対象外の重なり(道路: 区外N03 / 区内未説明) | 標本→照合(道路/水面) | ID対応の相違 | GML→変換器 最大頂点偏差 | 変換器→描画 最大偏差 |
|---|---|---|---|---|---|---|
| 福島 | 71 | 85 / **1** | 30/30・12/12 | 0 | 0.01m | 0.00m |
| 西 | 117 | 118 / 0 | 30/30・9/9 | 0 | 0.01m | 0.00m |
  水面の描画対象外: 福島0・西1(区外)。したがって前回の福島16・西15・西水面1は**区外建物の標本混入**で説明でき、描画頂点の座標不整合ではない。重なり面積差(GML−変換器)の最大は 福島1m²・西3m²(丸め)。
- **未説明1件**: 福島に「N03区内だが tileset に無い」道路重なり建物が1棟(自己交差1棟の変換器スキップとの関係は未確認。原因を断定しない)。
- **限界**: 標本のみ(道路30・水面9〜12)で全建物ではない。canonicalId の独立突合・高さ突合は未実施(IDは jsonl/ids/GLB featureId の内部対応のみ)。水面はGSI WA面で河川整合は引き続き未測定。実GPU・斜め視点は未測定。2024由来PC版×45Iは再現不可。集計: `docs/supplement/alignment-1222/27103-gml-vs-layers-idmatch.json`、`27106-gml-vs-layers-idmatch.json`(ID・座標なし)。
- **fixtureテストの所在・実行証跡**: `tests/compare-gml-footprint-vs-layers.test.js`(前回3件=projectLatLon/gmlFootprintLatLon/overlapPts、今回2件追加=静的配線)。`node --test tests/compare-gml-footprint-vs-layers.test.js` で **5/5 pass**(今回実行)。前回3件は 14e23a2 で追加済み。
- 再現: `mission79-run --ward <w> --max-mb 700` → `build-ward-road-layer --ward <w> --tran <work>/tran --ward-dir <dir> --layers-out <d>` → `measure-ward-water-alignment --ward <w> --ward-dir <dir> --layers-out <d2>` → `compare-gml-footprint-vs-layers --ward-dir <dir> --jsonl <work>/<w>.jsonl --bldg <work>/bldg --roads <d>/roads.json --water <d2>/waterways.json --n 30`。

### 同日 西(27106) 52350318 の全65件クリック検査(親 0c468ed、CI・headless SwiftShader=実GPUではない・loopback・本体HTML ?ext45=1&supplement=1+道路層/GSI水面、補正なし)
- 再生成: mission79(西)→道路層→GSI水面→`run-ward-chunks --ward-code 27106 --release 2026-11-18.0 --quarantine-self-intersections`(10/10完了・91秒・overlay310棟=前回と同一母集団、母数310・未割当0)。
- `run-click-batches --slice 5 --point interior --only-chunk-ids 52350318 --budget-min 20`(13バッチ約15分): **52350318 を65/65件すべてクリック**(以前は15/65で ETIMEDOUT)。pick(補完) **61/65**、ID一致 **65/65**、パネル **65/65**、**pickMiss 4**・idMismatch 0・バッチ失敗0。pickMiss 4件は「pick位置では補完を取れなかったが実クリックの選択IDは一致」の型で、**失敗として保持**(原因分類は未実施。以前の先頭15件が失敗0だったため、今回4件は16〜65件目側と思われるが対応関係は未確認)。
- 累計(`browser/27106-allcandidates-cumulative-1222.json`、52350318 の旧15件を今回65件で置換、309/316/317 は既存集計の値): 検査 **146/310(47.1%)**、ID一致 144/146、pick 140、パネル146、失敗 pickMiss 6・idMismatch 2(全件保持)、**未検査164**、完全検査 4/10チャンク。未実行チャンクは 307,308,319,328,329,339 ほか。再開: 同コマンドを別 `--batch-dir`/`--only-chunk-ids` で。
- 検収表 `ward24-acceptance.md` を再生成(同期)。西行に1221累計と1222累計が併記される(集計ファイルを全て読む仕様)。併記中の「同一候補の pickMiss+idMismatch」という定型文は失敗数が増えた後は不正確(失敗6件は同一候補ではない)ので、**数値表を正とする**。ゲート判定は変更なし、**完了 0/24**。
- 未達: 西の残164棟、河川整合(未測定維持)、canonicalId独立突合・高さ突合、実GPU、斜め視点、保留、lock外、正式採用。福島の区内未説明1棟。

## 2026-12-22 18:26 福島(27103) 区内未説明1棟の原因特定と検収表の累計表記修正(親 ff13b39、CI・実データ、補正なし・集計のみ)
開始時: 実HEAD ff13b39(`claude/issue-77-20261222-1426`)、稼働中の run は自分のみ(競合なし)。既存ブランチへの push なし。住吉は対象外。本体HTML無変更。publishable=false・採用0。
- **福島の未説明1棟(GML→区判定→converter→tileset)**: mission79 再生成(37秒、jsonl 40,495・tileset 13,412=build の inWard と一致、duplicate0・excluded0)。converter の自己交差スキップは別系統(sidecar 1棟、bbox約34×35m、jsonl に入らない)。新規 `tools/supplement/trace-unrendered-inward.mjs` で理由別に集計した結果、当該1棟は**重複ID/隔離bbox内ではなく**、**面積重心(build が区分類に使う点)が区外**で、頂点平均(比較ツールの旧判定点)だけが区内だった。つまり**凹形状の区境界上の分類点の食い違い**で、build が設計どおり区外として除外したもの。変換スキップではない。
- **修正**: `compare-gml-footprint-vs-layers.mjs` の区内外分類点を build と同じ面積重心へ変更(今後は「区内未説明」に出ない)。**過去の集計値(未説明1)は消さず**、本節で説明済みに更新。`docs/supplement/alignment-1222/27103-unrendered-inward-trace.json`(匿名)。テスト `tests/trace-unrendered-inward.test.js` 2件+関連 計7/7 pass(fixture)。限界: 1棟のみの事例で、他区の同種は未走査。
- **検収表**: `ward24-acceptance.mjs` を修正。(1) 同一区の累計集計が複数ある場合、最新以外は「置換済・参考値」と明示。(2) 「同一候補の pickMiss+idMismatch」定型文を廃止し、pickMiss と idMismatch は別事象で候補が重複しうる(足して失敗候補数にしない)と明記。再生成済み。ゲート判定は不変、**完了 0/24**。
- **未実施(成功扱いしない)**: 西52350318 の pickMiss4件の遮蔽/足元/投影/選択経路分類(本体Chromeの再生成+全65件再クリックが必要で、今回の枠では未着手)、西の未検査164棟、河川(WA水面とは別。既存許可済み河川資産はリポジトリ内に住吉9tileのみ=住吉対象外のため未測定維持)、canonicalId・高さ突合、実GPU。

## 2026-12-23 西(27106) 52350318 の pickMiss の本体Chrome再現と遮蔽物分類(親 810f1ec、CI・headless SwiftShader=実GPUではない・loopback・本体HTML、補正なし)
開始時: 実HEAD 810f1ec(`claude/issue-77-20261222-1826-a`)を確認。稼働中の他runなし(自分のみ)。既存ブランチへのpushなし。住吉は対象・対照外。本体HTML無変更・POI仕様維持。publishable=false・採用0。
- 再生成: mission79(西)→道路層8,786面→GSI水面77面→補完チャンク10/10・overlay310棟(同一母集団)。注: ランナーに `uvx` が無いと chunk 52350307 が failed になる(`pip install --user uv` で解消)。
- **再現**: `run-click-batches --slice 5 --point interior --only-chunk-ids 52350318 --control 1 --diag-local`(13バッチ約17分)。52350318 を **65/65クリック**、pick(補完)**60/65**、ID一致 **65/65**、パネル **65/65**、pickMiss **5**(前回は4。件数が1増えたが、同一候補かは未確認=ID非保存)。idMismatch 0・JSエラー/バッチ失敗なし。集計 `browser/27106-52350318-reclick-1223.json`(匿名)。
- **分類**(`classify-pick-occluder`、失敗行の診断のみ=5行、`pick-diag/27106-52350318-occluder.json`): 真上200m では **5件とも最前面は補完候補自身**(POI・既存建物による遮蔽なし)。斜め45°は **2件が既存建物が最前面(自己は2番目)**、3件が自己最前面。→ 遮蔽型は斜め視点の既存建物のみで、**POI起因ではない**(西52350309のPOI型とは別事象)。道路面まで 3.5〜15.5m、GSI水面まで 60〜353m で、水面起因ではない。全て高さ不明の輪郭のみ候補。
- 解釈: クリックの選択ID自体は65/65一致で、「pick位置で補完が取れない」型は、真上では再現せず(診断視点では自己が最前面)、ハーネスのクリック位置/タイミング側の一過性の可能性がある。斜め視点で手前の既存建物に隠れる2件は遮蔽。**座標・投影誤差の証拠なし**。5件それぞれが標本のどのクリックの失敗かの対応は未取得。**局所修正の根拠は不十分のため修正なし**。
- 未達: 西の残 245棟中、今回の再生成で他チャンクは未実行(累計 146/310 は変更せず・検収表未再生成)、河川(WAと別、未測定維持)、canonicalId・高さ突合、実GPU、保留、正式採用。**完了 0/24**。
- 再現: 上記再生成 → `run-click-batches ... --only-chunk-ids 52350318 --control 1 --diag-local temp/diag/d` → `classify-pick-occluder --diag-local <d.*.json> --layers-root temp/layers-root --ward nishi --out <新規>`。

## 2026-12-23 西(27106) 未検査チャンク 52350328・52350339・52350329 の全候補クリック検査(親 a36e498、CI・実データ・headless SwiftShader=実GPUではない・loopback・本体HTML、補正なし)
開始時: リモートの `claude/issue-77-2026122*` は 0726/0926/1426/1826-a/1926(a36e498)のみで、稼働中の他runなし(自分のみ)。a36e498 を親に専用ブランチ `claude/issue-77-20261222-2126`。既存ブランチへのpushなし。住吉は対象・対照外。本体HTML無変更・POI仕様/座標系維持。publishable=false・採用0。`uvx` は既定でランナーに無く `pip install --user uv` で用意(取得は Overture のみ、PLATEAUは mission79 の lock 内)。
- 再生成: mission79(西 34秒)→道路層8,786面(重心in道路0.55%)→GSI水面77面→`run-ward-chunks --ward-code 27106 --quarantine-self-intersections`(72秒、10/10、overlay310棟=前回と同一母集団、未割当0)。
- チャンク別候補数(決定的割当): 307=34、308=50、309=27、316=0、317=54、318=65、319=46、328=3、329=28、339=3(計310)。未検査164=307/308/319/328/329/339。最小の 328・339(各3)を先に実施し、時間内に 329(28)も実施。
- `run-click-batches --slice 5 --point interior --control 1 --only-chunk-ids ...`(batch-dir `browser/batches-27106-1223`)。
| チャンク | 候補 | クリック | pick(補完) | ID一致 | パネル | 状態 |
|---|---|---|---|---|---|---|
| 52350328 | 3 | 3 | 3 | 3 | 3 | 全件 |
| 52350339 | 3 | 3 | 3 | 3 | 3 | 全件 |
| 52350329 | 28 | 28 | 26 | 26 | 28 | 全件 |
- 今回 **34件**: pick 32、ID一致 32、パネル 34、**pickMiss 2・idMismatch 2**(52350329内。pickMissとID不一致は別集計で、同一候補かは匿名集計のためID非保存で未確認。足して失敗候補数にしない)。JSエラー/バッチ失敗なし。
- 累計(`browser/27106-allcandidates-cumulative-1223.json`、1222の146件+今回34件、チャンク互いに素): 検査 **180/310(58.1%)**、pick 172、ID一致 176、パネル180、失敗 pickMiss 8・idMismatch 4(全件保持)、**未検査130**、完全検査 7/10チャンク。前回の 52350318 再クリック65件(`27106-52350318-reclick-1223.json`)は別集計で、累計へ**加算していない**(二重加算なし)。
- 検収表 `ward24-acceptance.md` を再生成(西行は最新累計1223が現行、旧累計は置換済み参考値)。ゲート判定は不変、**完了 0/24**。
- 一過性診断(安定待ち前後の匿名集計)は**未実施**。52350329 の失敗4件の原因分類(遮蔽/ハーネス)も未実施(`--diag-local` 未使用のため非公開診断なし)。
- 未達: 西の残130棟(307=34、308=50、319=46)、河川整合(WAと別・未測定維持)、canonicalId独立突合・高さ突合、実GPU、斜め視点、保留、lock外、正式採用。標本は西のみ・全候補の58%。
- 再開点: 上記再生成後 `run-click-batches --ward nishi --ward-code 27106 --local-root temp/localroot --layers-root temp/layers-root --overlay-dir temp/ward-run/ward-27106/overlay-merged --chunk-state temp/ward-run/ward-27106/state.json --batch-dir browser/batches-27106-1223 --agg-out <新規> --slice 5 --point interior --control 1 --only-chunk-ids 52350307`(同 batch-dir で完了チャンクは自動スキップ)。次は 307(34)→319(46)→308(50)。

## 2026-12-23 西(27106) 52350329 再現・分類と 52350307 全候補クリック検査(親 5055f0d、CI・実データ・headless SwiftShader=実GPUではない・loopback・本体HTML、補正なし)
開始時: リモートの最新は 5055f0d(`claude/issue-77-20261222-2126`)。他の稼働 run は確認できず(自分のみ)。専用ブランチ `claude/issue-77-20261223-0226`(親 5055f0d)。既存ブランチへの push なし。住吉は対象・対照外。本体HTML無変更・POI仕様/座標系/canonicalId/高さ/権利ゲート維持。publishable=false・採用0。
- 再生成: mission79(西 34秒)→道路層8,786面→GSI水面77面→`run-ward-chunks --ward-code 27106`(88秒、10/10、overlay310棟=前回と同一母集団、未割当0)。uvx は `pip install --user uv` で用意。
- **52350329 再クリック(28件、別 batch-dir、累計へ加算しない)**: pick(補完)25、ID一致26、パネル28、**pickMiss 3・idMismatch 2**(前回は 2/2)。pickMiss と idMismatch は別集計で同一候補かは未確認(ID非保存)。集計 `browser/27106-52350329-recheck-1223c.json`。**件数が前回と揺れる=一過性要素あり**(同一候補の対応は未取得)。
- **pickMiss 3件の匿名分類**(`--diag-local`、`pick-diag/27106-52350329-occluder-1223c.json`): 真上の最前面は 補完自身1・POIマーカー1・その他primitive1(道路面距離0m=道路面と重なる位置)。斜め45°は3件とも補完が最前面。いずれも高さ不明の輪郭のみ。水面まで127〜287mで水面起因ではない。→ **POI 1件・道路面重なり 1件・遮蔽なし1件**で単一原因ではない。idMismatch 2件は診断行が出力されず**原因未分類**。安定待ち前後の比較は未実施。**根拠ある局所修正には至らず、修正なし**(座標・投影誤差の証拠なし)。
- **52350307(34件、全件)**: pick 33、ID一致 34、パネル 34、**pickMiss 1・idMismatch 0**、JSエラー/バッチ失敗なし。集計 `browser/27106-allcandidates-batchrun-1223c.json`(batch-dir の既存328/339/329を含むため累計には使わず、307の34件のみ加算)。
- **累計**(`browser/27106-allcandidates-cumulative-1223c.json`、1223累計180+307の34、チャンク互いに素・二重加算なし): 検査 **214/310(69.0%)**、pick 205、ID一致 210、パネル214、失敗 pickMiss 9・idMismatch 4(全件保持)、**未検査96**(52350308=50、52350319=46)、完全検査 8/10(316は候補0)。
- 検収表 `ward24-acceptance.md` 再生成。ゲート判定不変、**完了 0/24**。
- 未達: 西の残96棟、idMismatch の原因分類、安定待ち前後比較、河川(WAと別・未測定維持)、canonicalId独立突合・高さ突合、実GPU、斜め視点の見え方、保留、lock外、正式採用。標本は西のみ。
- 再開点: 再生成後 `run-click-batches ... --batch-dir browser/batches-27106-1223 --agg-out <新規> --slice 5 --point interior --control 1 --only-chunk-ids 52350319`(次は 319→308)。

## 2026-12-23 西(27106) 52350319 全46件クリック検査と診断行ギャップ検出(親 9fcbb6a、CI・実データ・headless SwiftShader=実GPUではない・loopback・本体HTML、補正なし)
開始時: リモート最新 `claude/issue-77-20261223-0226`(9fcbb6a)を確認。稼働中の他 run は自分のみ(競合なし)。既存ブランチへの push なし。住吉は対象・対照外。本体HTML無変更・POI仕様/座標系/canonicalId/高さ/権利ゲート維持。publishable=false・採用0。
- 再生成: mission79(西)→道路層8,786面→GSI水面77面→補完チャンク10/10(overlay310棟=同一母集団)。
- **52350319 を46/46クリック**(batch-dir は新規、10バッチ約17分、`--diag-local --control 1`): pick(補完)45、ID一致45、パネル45、**pickMiss 1・idMismatch 1**。診断行は1行のみで、別候補なら2行出るため**同一候補の可能性が高い**(ID非保存のため断定しない)。JSエラー/バッチ失敗なし。集計 `browser/27106-52350319-1223d.json`。
- 失敗1件の匿名分類(`pick-diag/27106-52350319-occluder-1223d.json`): 真上200mでは最前面がPOIマーカー等で自己は2番目、斜め45°では既存建物が最前面で自己は2番目。高さ不明の輪郭のみ。遮蔽型で、**座標・投影誤差の証拠なし=位置補正なし**。
- **累計**(`27106-allcandidates-cumulative-1223d.json`、1223c の214件+今回46件、チャンク互いに素・再検査は二重加算なし): 検査 **260/310(83.9%)**、pick 250、ID一致 255、パネル259、失敗 pickMiss 10・idMismatch 5(全件保持)、**未検査50**(52350308=50のみ)、完全検査 9/10(316は候補0)。
- **診断行欠落の改善**: `verify-ward-same-scene.mjs` に `failRowsSeen`/`diagRowGap`(失敗行総数−診断行数、`--diag-local` 時のみ)を追加。>0 なら診断行欠落を匿名集計で検知できる。今回のバッチは欠落0を想定(未集計の個別値は未確認)。回帰テスト `tests/same-scene-settle-wiring.test.js` に1件追加、4/4 pass(fixture・静的配線)。
- **未実施**: 52350329 の idMismatch 2件の過去診断欠落の原因確定(再現していない)、安定待ち前後の匿名比較の追加実測、52350308(50棟)、河川(WAと別・未測定維持)、canonicalId・高さ突合、実GPU。検収表 `ward24-acceptance.md` 再生成。**完了 0/24**。
- 再開点: 再生成後 `run-click-batches ... --only-chunk-ids 52350308`(次の最小工程)。

## 2026-12-23 西(27106) 52350308 全50件クリック検査・累計310/310(全件検査≠全件合格)(親 8e77ccf、CI・実データ・headless SwiftShader=実GPUではない・loopback・本体HTML、補正なし)
開始時: リモート最新 `claude/issue-77-20261223-0626`(8e77ccf)を確認。稼働中の他 run は無し(自分のみ)。作業ブランチは 8e77ccf を親にした `claude/issue-77-20261223-0726`(専用)。既存ブランチへの push なし。住吉は対象・対照外。本体HTML無変更・POI仕様/座標系/canonicalId/高さ/権利ゲート維持。publishable=false・採用0。
- 再生成: mission79(西 41秒)→道路層8,786面(重心in道路0.55%)→GSI水面77面→`run-ward-chunks --ward-code 27106 --release 2026-11-18.0 --quarantine-self-intersections`(74秒、overlay310棟=前回と同一母集団、未分類除外177・id重複9)。uvx は `pip install --user uv`。
- **52350308 を50/50クリック**(`run-click-batches --slice 5 --point interior --control 1 --diag-local`、10バッチ約16分、バッチ失敗0): pick(補完)48、ID一致49、パネル50、**pickMiss 2・idMismatch 1**(全件保持)。**diagRowGap は10バッチすべて 0**(失敗行2=診断行2)。集計 `browser/27106-52350308-1223e.json`。
- 失敗2行の匿名分類(`pick-diag/27106-52350308-occluder-1223e.json`): 1行は真上=自己最前面・斜め45°=既存建物が最前面、もう1行は真上=POIマーカーが最前面・斜め45°=自己最前面。道路面まで6.5m(1件目)、水面まで191m。高さ不明の輪郭のみ。**座標・投影誤差の証拠なし=位置補正なし**。
- **累計**(`browser/27106-allcandidates-cumulative-1223e.json`、1223d の260+今回50、チャンク互いに素・再クリック集計は二重加算なし): 検査 **310/310**、pick 298、ID一致 304、パネル309、失敗 pickMiss 12・idMismatch 6(全件保持)、未検査0、完全検査 10/10(316は候補0)。**これは全件検査であって全件合格ではない**(失敗が残る)。標本は西のみ。
- 検収表 `ward24-acceptance.md` 再生成(西行は最新累計1223e)。ゲート判定不変、**完了 0/24**。
- **未実施(成功扱いしない)**: 52350329 の安定待ち前後の匿名比較(今回は時間をバッチ検査に使った。1223c の再クリック28件の idMismatch 2 の診断欠落は再現・分類していない)、福島の既存不一致との比較、道路・河川の局所修正(根拠なしのため修正なし。WA水面とは別、**河川は未測定維持**)、canonicalId独立突合・高さ突合、実GPU、斜め視点の見え方、保留、lock外、正式採用。
- 再開点: 再生成後 `run-click-batches ... --only-chunk-ids 52350329 --diag-local <新規>` を安定待ち有無で比較する実験(次の最小工程)。

## 2026-12-23 西(27106) 52350329 再クリック(安定待ち・診断行ギャップ実測)(親 13750e5、CI・実データ・headless SwiftShader=実GPUではない・loopback・本体HTML、補正なし)
開始時: リモート最新 `claude/issue-77-20261223-0726`(13750e5)を確認。他の稼働runは確認できず。新規専用ブランチ `claude/issue-77-20261223-0926-b`。既存ブランチへのpushなし。住吉は対象・対照外。本体HTML無変更・POI仕様/座標系/canonicalId/高さ/権利ゲート維持。publishable=false・採用0。
- 再生成: mission79(西)→道路層→GSI水面→`run-ward-chunks --ward-code 27106`(65秒、overlay310棟=前回と同一母集団)。
- `run-click-batches --slice 5 --point interior --control 1 --diag-local --only-chunk-ids 52350329`(28件、別batch-dir、**累計へ加算しない**): pick(補完)26、ID一致26、パネル28、**pickMiss 2・idMismatch 2**(前回再検査は 3/2、初回は 2/2=件数は揺れる)。
- **diagRowGap=0**(失敗行2=診断行2、全バッチ)。前回報告で「診断欠落」だった idMismatch の診断行が今回は出力された。ギャップ検出の実測は1回分のみ。
- **安定待ち前後(--control)**: 対象行2、安定待ちで settled=2/2、**resolvedBySettle=0**、stillNone=2。→ 遅延ロード未了が原因ではなく、安定後も同じ位置で選択されない(2件)。
- 匿名分類(`pick-diag/27106-52350329-occluder-1223f.json`): 真上で最前面=POIマーカー1・その他primitive1(道路面距離0m)、斜め45°は2件とも補完が最前面。道路面まで 2.7m/0m、水面まで 127.5m/287.3m。高さ不明の輪郭のみ。**遮蔽型(POI・道路面重なり)で座標誤差の証拠なし=位置補正なし**。同一候補かはID非保存のため未確認。
- 集計 `browser/27106-52350329-settle-1223f.json`(ID・座標なし)。検収表は未再生成(累計不変・ゲート不変)。**完了 0/24**。
- 未実施: 福島の既存不一致の同条件診断、河川(GSI WA面とは別、未測定維持)、canonicalId・高さの独立突合、実GPU、斜め視点の見え方、保留、lock外、正式採用。
- 再開点: 福島 `mission79-run --ward fukushima` 以降を同手順で再生成し `run-click-batches ... --control 1 --diag-local` を不一致チャンクのみに適用。

## 2026-12-23 福島(27103) 既存不一致の西と同条件の診断(親 b5846ae、CI・実データ・headless SwiftShader=実GPUではない・loopback・本体HTML、補正なし)
開始時: リモート最新 `claude/issue-77-20261223-0926-b`(b5846ae)を確認。稼働中の他runなし(自分のみ)。専用の新規ブランチ `claude/issue-77-20261223-1426-fukushima`。既存ブランチへのpushなし。住吉は対象・対照外。本体HTML無変更・POI仕様/座標系/canonicalId/高さ/権利ゲート維持。publishable=false・採用0。
- 再生成: mission79(福島 25秒、13,412棟)→道路層7,970面(重心in道路0.34%)→GSI水面→`run-ward-chunks --ward-code 27103 --quarantine-self-intersections`(70秒、13/13、overlay324棟=前回と同一母集団)。
- 検査: `run-click-batches --slice 5 --point interior --control 1 --diag-local`、チャンク 52350317(2)・52350327(71)・52350337(84のうち65)。バッチ30、診断行ギャップ(diagRowGap)=0、JSエラー0。52350337 の1バッチ(range 65-70)が ETIMEDOUT で未検査(失敗として保持)。
- **結果(福島 138/324検査=42.6%、全件検査ではない)**: pick(補完)132、ID一致137、パネル138、**pickMiss 6・idMismatch 1**(別集計。同一候補かはID非保存のため未確認)。完全検査 2/13チャンク(52350317・52350327)、未検査186棟(328=61、338=79、337残19、347=13、348=9、339=3、349=2)。
- **安定待ち前後(--control)**: 138件中、初回pick 132 → 安定後 137。**resolvedBySettle=5、regressedAfterSettle=0、安定後も未選択=1**。西52350329(resolvedBySettle 0・2件とも安定後も未選択)と**対照的**で、福島の失敗6のうち5は遅延ロード/一過性、1のみ持続。
- **失敗6行の匿名分類**(`pick-diag/27103-1223-occluder.json`): 診断原因 pick-transient 5・pick-miss(重心が輪郭外または高さ不明)1。最前面は 真上: 補完自身5・POIマーカー1、斜め45°: 補完自身5・既存建物1。道路面距離 0〜35.5m(うち2件は5m以内)、水面距離 6.1〜231m(**最小6.1mの1件**のみ水面近傍。他は水面起因を示さない)。全件高さ不明の輪郭のみ。
- **西との比較**: 西(52350329/308/319)は失敗の多くが「POI・道路面重なり・既存建物の遮蔽」で安定後も残る型。福島は大半が一過性で、持続する1件が POI/既存建物遮蔽に近い。**座標・投影誤差の証拠はどちらも無く、位置補正なし**。根拠ある局所修正も無く**コード修正なし**。
- 検収表(`ward24-acceptance.md`)は福島の累計 `browser/27103-allcandidates-cumulative-1223.json` を取り込み再生成(旧標本18件は別集計で二重加算なし)。ゲート判定不変、**完了 0/24**。
- **河川**: 時間内の既存ソース調査は未実施。GSI WA水面(河川中心線ではない)とは別に**未測定維持**。
- **未達**: 福島の残186棟、持続1件と水面6.1m件の同一性確認、canonicalId独立突合・高さ突合、実GPU、斜め視点の見え方、保留、lock外、正式採用。
- 再開点: 福島再生成後 `run-click-batches ... --batch-dir browser/batches-27103-1223 --agg-out <新規> --slice 5 --point interior --control 1 --diag-local <新規> --only-chunk-ids 52350337,52350328,52350338`(完了済みは自動スキップ)。

## 2026-12-24 河川ソース調査(repo/許可済み資産)と福島(27103) 52350337 残19棟の小バッチ検査(親 6ec108f、CI・実データ・headless SwiftShader=実GPUではない・loopback・本体HTML、補正なし)
開始時: リモート最新 `claude/issue-77-20261223-1426-fukushima`(6ec108f)を確認。稼働中の他 run は自分のみ(競合なし)。専用の新規ブランチ `claude/issue-77-20261224-0126`(既存ブランチへの push なし)。住吉は対象・対照外。本体HTML無変更・POI仕様/座標系/canonicalId/高さ/権利ゲート維持。publishable=false・採用0。
- **河川ソース調査(repo内の記録・既存資産のみ、新規取得なし)**: ①PLATEAU 2025 大阪市に水域(wtr)は無い(MISSION211・source-lock)。②承認済み資産 `tools/cloud/gsi-water-layers.mjs`(国土地理院 optimal_bvmap-v1 z16 WA=**水域面**。出典: 国土地理院(基盤地図情報を含む)、OSMは不使用)。**河川中心線ではない**。③OSM(45I)の福島・西分は repo に無く CI から不可視(repo の OSM 資産は住吉9タイルのみ=対象外)。④国土数値情報 W05 は2009年・非商用で不採用。⑤GSI基盤地図情報(水域)固有の被覆・条件の原文確認は未実施。
- **最小実証(再実行)**: 福島を再生成し GSI WA 水面を再構築(`measure-ward-water-alignment`)。建物13,412・道路7,970面(重心in道路0.34%、前回と同値)。水面×建物の同一シーン実測は 2026-12-20 の結果(福島16標本・真上pick16/16・足元−水面縁差 最大0.06m。西も別記)が最新で、本日は再測定していない。**河川整合ゲートは未測定のまま**(水域面であり中心線ではない・WA自体の位置精度未検証・OSM経路はCI不可視)。西の追加実証は未実施。
- 再生成: mission79(福島 23秒)→道路層→GSI水面→`run-ward-chunks --ward-code 27103 --quarantine-self-intersections`(97秒、13/13、overlay324棟=前回と同一母集団)。
- **52350337 残19棟(range 65-84、5件ずつ4バッチ、バッチ失敗0、diagRowGap=0、JSエラー0)**: 投影/canvas到達19/19、pick(補完)19/19、ID一致19/19、パネル19/19。**失敗0・安定待ち(--control)で解消を要した行0**=初回/安定後の差なし(この19件は全件が初回pickで成功)。前回 ETIMEDOUT の r65 バッチ記録(batch-failed)は削除せず保持し、成功した r65 は別ファイル(二重加算なし: 52350337 は 84/84 で候補数と一致)。
- **福島累計**(`browser/27103-allcandidates-cumulative-1224.json`、チャンク互いに素、前回 138 + 今回 19): 検査 **157/324(48.4%、全件検査ではない)**、pick 151、ID一致 156、パネル157、失敗 pickMiss 6・idMismatch 1(前回から不変・全件保持)、**未検査167**(328=61、338=79、339=3、347=13、348=9、349=2)、完全検査 3/13(317・327・337。0候補チャンクを除く)。
- 検収表 `ward24-acceptance.md` 再生成。ゲート判定不変、**完了 0/24**。
- **未達**: 福島の残167棟、持続1件の同一性、河川整合(WAと別・未測定)、canonicalId独立突合・高さ突合、実GPU、斜め視点の見え方、保留、lock外、正式採用。
- 再開点: 福島再生成後 `run-click-batches ... --batch-dir browser/batches-27103-1223 --agg-out <新規> --slice 5 --point interior --control 1 --diag-local <新規> --only-chunk-ids 52350328,52350338`(完了済みは自動スキップ)。

## 2026-12-24 福島(27103) 52350328 全61棟の小バッチ検査と持続失敗の匿名診断(親 d986e2b、CI・実データ・headless SwiftShader=実GPUではない・loopback・本体HTML、補正なし)
開始時: リモート最新 `claude/issue-77-20261224-0126`(d986e2b)を確認。稼働中の他 run は自分のみ(競合なし)。専用の新規ブランチ `claude/issue-77-20261224-0926`(既存ブランチへの push なし)。住吉は対象・対照外。本体HTML無変更・POI仕様/座標系/canonicalId/高さ/権利ゲート維持。publishable=false・採用0。
- 再生成: mission79(福島)→道路層7,970面(重心in道路0.34%、前回同値)→GSI水面→`cp -al`→`run-ward-chunks --ward-code 27103 --quarantine-self-intersections`(92秒、13/13、overlay324棟=前回と同一母集団)。
- **52350328(61棟)を5件×13バッチ(約17分、バッチ失敗0、JSエラー0、`--control 1 --diag-local`)で全件検査**: pick(補完)57、ID一致59、パネル60、**pickMiss 4・idMismatch 2**(別集計。同一候補かはID非保存のため未確認、足して失敗候補数にしない)。診断行ギャップ(diagRowGap)=全バッチ0(失敗行4=診断行4)。
- **初回/安定後の分離(--control)**: 失敗4行のうち **resolvedBySettle 2(遅延ロード/一過性)・安定後も未選択 2(持続)**、regressedAfterSettle 0。持続2件の診断原因はいずれも「重心が輪郭外または高さ不明」(pick-miss)。
- **持続2件の匿名分類**(`pick-diag/27103-52350328-occluder-1224b.json`、診断4行): 道路面まで 4.3〜5.6m(全4行が6m以内)、**水面(GSI WA面)まで 89〜392m=水面起因を示さない**。真上の最前面はPOIマーカー1・その他primitive1・補完自身2、斜め45°は既存建物3・補完1。高さ不明の輪郭のみ。※持続2行がどの診断行かは行順からの推定で未確認。**座標・投影誤差の証拠なし=位置補正なし・コード修正なし**。
- **福島累計**(`browser/27103-allcandidates-cumulative-1224b.json`、チャンク互いに素、前回157+今回61): 検査 **218/324(67.3%、全件検査ではない)**、pick 208、ID一致 215、パネル217、失敗 pickMiss 10・idMismatch 3(旧失敗は全件保持)、**未検査106**(338=79、339=3、347=13、348=9、349=2)、完全検査 4/13(317・327・337・328)。持続失敗の累計(安定後も未選択)は 1→**3**(前回138件での1+今回2。337の19件は失敗0)。
- 検収表 `ward24-acceptance.md` を再生成(福島の現行累計は1224b、旧累計は置換済み参考値、二重加算なし)。ゲート判定不変、**完了 0/24**。
- **河川**: 今回は既存許可資産の新規実測なし。GSI WA水面(河川中心線ではない)とは別に**未測定維持**。上記の水面距離は診断値であり整合ゲートの合格根拠ではない。
- **未達**: 福島の残106棟(338=79、347=13、348=9、339=3、349=2)、持続3件の同一性と原因確定、canonicalId独立突合・高さ突合、実GPU、斜め視点の見え方、保留、lock外、正式採用。
- 再開点: 福島再生成後 `run-click-batches ... --batch-dir browser/batches-27103-1223 --agg-out <新規> --slice 5 --point interior --control 1 --diag-local <新規> --only-chunk-ids 52350338`(完了済みは自動スキップ。次は 338(79)を数バッチずつ)。

## 2026-12-24 福島(27103) 52350338 全79棟の小バッチ検査(親 22d1ba2、CI・実データ・headless SwiftShader=実GPUではない・loopback・本体HTML、補正なし)
開始時: リモート最新 `claude/issue-77-20261224-0026`(22d1ba2)を確認。稼働中の他 run は自分のみ(競合なし)。専用の新規ブランチ `claude/issue-77-20261224-0526-fukushima`(既存ブランチへの push なし)。住吉は対象・対照外。本体HTML無変更・POI仕様/座標系/canonicalId/高さ/権利ゲート維持。publishable=false・採用0。
- 再生成: mission79(福島 23秒)→道路層7,970面(重心in道路0.34%、前回同値)→GSI水面67面→`cp -al`→`run-ward-chunks --ward-code 27103 --quarantine-self-intersections`(61秒、13/13、overlay324棟=前回と同一母集団)。
- **52350338(79棟)を5件×16バッチ(約23分、バッチ失敗0、JSエラー0、`--control 1 --diag-local`)で全件検査**: pick(補完)74、ID一致77、パネル79、**pickMiss 5・idMismatch 2**(別集計、同一候補かはID非保存のため未確認、足して失敗候補数にしない)。diagRowGap=全バッチ0(失敗行5=診断行5)。集計 `browser/27103-52350338-batchrun-1224c.json`、バッチ `browser/batches-27103-1224c/`。
- **初回/安定後(--control)**: 安定待ちの記録があるのは失敗行5のうち2行で、**resolvedBySettle 0・安定後も未選択2(持続)**。残3行は診断原因 pick-transient(click-ok,repick-self)=クリックでは自己が選択され再pickも自己だが、**control未記録のため一過性と確定しない**(未確定維持)。
- **匿名分類**(`pick-diag/27103-52350338-occluder-1224c.json`、診断5行): 道路面まで 0〜11.6m(0m・4m・5.4m・6.3m・11.6m)、**水面(GSI WA)まで 183.7〜673.7m=水面起因を示さない**。真上の最前面は 補完自身3・POIマーカー1・その他primitive1(道路面距離0m=道路面と重なる位置)、斜め45°は 補完自身4・既存建物1。全件高さ不明の輪郭のみ。持続2件がどの診断行か(行対応)はバッチ内の行順からの推定で未確認。**座標・投影誤差の証拠なし=位置補正なし・コード修正なし**。
- **福島累計**(`browser/27103-allcandidates-cumulative-1224c.json`、1224b の218件+今回79件、チャンク互いに素・二重加算なし): 検査 **297/324(91.7%、全件検査ではない)**、pick 282、ID一致 292、パネル296、失敗 pickMiss 15・idMismatch 5(旧失敗は全件保持)、**未検査27**(339=3、347=13、348=9、349=2)、完全検査 5/13(317・327・328・337・338。0候補チャンクを除く)。持続(安定後も未選択)の累計は 3→**5**。
- 検収表: `ward24-acceptance.mjs` の「初回/安定後未取得」固定表記を、累計JSONに `firstVsSettled` がある場合のみ実測値(持続・一過性未確定)へ置換。他の累計(取得なし)は従来どおり「未取得」。`ward24-acceptance.md` を再生成。ゲート判定不変、**完了 0/24**。
- **河川**: 今回は新規実測なし。GSI WA水面(河川中心線ではない)とは別に**未測定維持**。上記の水面距離は診断値で整合ゲートの合格根拠ではない。
- **未達**: 福島の残27棟(339=3、347=13、348=9、349=2)、一過性未確定3行の control 検証、持続5件の同一性と原因確定、canonicalId独立突合・高さ突合、実GPU、斜め視点の見え方、保留、lock外、正式採用。
- 再開点: 福島再生成後 `run-click-batches ... --batch-dir browser/batches-27103-1224d --agg-out <新規> --slice 5 --point interior --control 1 --diag-local <新規> --only-chunk-ids 52350347,52350348,52350339,52350349 --budget-min 23`(残27棟≒6バッチ・約10分)。

## 2026-12-24 福島(27103) 残27棟(52350339/347/348/349)の小バッチ検査 → 福島324棟を全件クリック検査済み(親 ad29109、CI・実データ・headless SwiftShader=実GPUではない・loopback・本体HTML、補正なし)
開始時: リモート最新 `claude/issue-77-20261224-0526`(ad29109)を確認。より新しい `claude/issue-77-2026122*` ブランチは無く、競合する稼働runの兆候なし。専用の新規ブランチ `claude/issue-77-20261224-1326-b`(既存ブランチへのpushなし)。住吉は対象・対照外。本体HTML無変更・POI仕様/座標系/canonicalId/高さ/権利ゲート維持。publishable=false・採用0。
- 再生成: mission79(福島 51秒)→道路層7,970面(重心in道路0.34%、前回同値)→GSI水面→`cp -al`→`run-ward-chunks --ward-code 27103 --quarantine-self-intersections`(106秒、13/13、overlay324棟=前回と同一母集団)。注: 初回は `uvx` 未導入でチャンクが1つで止まった(`pip install --user uv` で解消。失敗の隠蔽なし)。
- **残27棟を5件単位7バッチ(約10分、バッチ失敗0、JSエラー0)で検査**(`browser/batches-27103-1224d/`、集計 `browser/27103-remaining27-batchrun-1224d.json`): 52350339(3)・347(13)・348(9)・349(2)。pick(補完)24、ID一致27、パネル27、**pickMiss 3・idMismatch 0**。診断行3=失敗行3(diagRowGap 0)。
- 失敗3行の匿名分類: 52350347 の1行は真上の最前面が既存建物(drillPick に自己を含む・クリック後の再pickは自己)=**既存建物の遮蔽型**、52350348 の2行は初回pickが none だがクリック後の再pickは自己=**診断原因 pick-transient**。いずれも control(安定待ち)記録は今回のバッチに無く、一過性/持続は**未確定**。座標・投影誤差の証拠なし=位置補正なし・コード修正なし。同一候補かはID非保存のため前回までの失敗との同一性は未確認。
- **福島累計**(`browser/27103-allcandidates-cumulative-1224d.json`、1224c の297件+今回27件、チャンク互いに素・二重加算なし): 検査 **324/324**、pick 306、ID一致 319、パネル323、失敗 pickMiss 18・idMismatch 5(旧失敗は全件保持、足して失敗候補数にしない)、未検査0、完全検査 9/13(残4は0候補チャンクで検査対象外)。持続(安定後も未選択)は前回までの累計5を維持し、今回分は未確定。
- 検収表 `ward24-acceptance.md` を再生成(福島の現行累計=1224d。旧累計は置換済み参考値)。**ゲートは不変・完了 0/24**(全件クリック検査はゲートの一部のみ。河川・実GPU・保留・lock外・正式採用が未達)。
- 西(27106)は 310/310 検査済みだが未合格のまま(今回は未実施)。
- **河川**: 今回は新規実測なし。GSI WA水面(河川中心線ではない)とは別に**未測定維持**。
- **未達**: 一過性未確定/持続の原因確定(control付き再検査)、canonicalId独立突合・高さ突合、実GPU、斜め視点の見え方、河川整合、保留、lock外、正式採用、福島以外の区。
- 再開点: 福島の失敗行(pickMiss 18・idMismatch 5)のうち control 未記録分を `run-click-batches ... --control 1 --diag-local <新規>` で対象チャンク(52350347/348 の失敗行近傍)のみ再検査し、初回/安定後・輪郭内外・遮蔽物を分離。局所修正は根拠が揃った場合のみ別工程で提案。

## 2026-12-24 検収表 firstVsSettled 欠落表記の修正（親 32dbcdc）
- 原因: `27103-allcandidates-cumulative-1224d.json` の `firstVsSettled` に persistentCumulative/ThisBatch/transient の数値が無く、検収表が「持続undefined」と出力していた。
- 修正: `fvsText()`。欠落は「未集計」+「成功扱いしない」と表記し、note記載の過去の持続5は履歴として保持（累計への二重加算なし）。テスト `tests/ward24-fvs-text.test.js` 2件 + 既存 ward24-acceptance 14件 pass（fixture）。
- **未実施**: 福島 52350347/348 の失敗行の control 付き再検査。福島の既存3D・道路層・補完チャンクの再生成が必要（約1時間規模）で、23分枠に入らないため実行していない。実測値は無く、福島の検査は 324/324 一巡・未合格のまま。
- 再開点: 福島を再生成後、`run-click-batches.mjs --only-chunk-ids 52350347,52350348 --control --point interior --diag-local <非公開パス>` を5件単位（`--slice 5`）で実行。結果は新規 `-1224e` 累計として保存し、既存の持続5と別集計にする。
- 不変: 河川(GSI WA)と中心線は別・未測定維持 / publishable=false / 住吉は対象外 / 実GPU未測定。完了 0/24。

## 2026-12-24 福島(27103) 52350347/348 の control 付き再検査と再生成コストの実測(親 27ba77d、CI・実データ・headless SwiftShader=実GPUではない・loopback・本体HTML、補正なし)
開始時: リモート最新 `claude/issue-77-20261224-1426-recheck`(27ba77d)を確認。稼働中の他 run は自分のみ(競合なし)。専用の新規ブランチ `claude/issue-77-20261224-1726`(既存ブランチへのpushなし)。住吉は対象・対照外。本体HTML無変更・POI仕様/座標系/canonicalId/高さ/権利ゲート維持。publishable=false・採用0。
- **再生成コストの実測(「約1時間」は城東の値で、福島は別)**: mission79(福島)20秒 → 道路層7,970面(重心in道路0.34%、前回同値) → `cp -al` → `run-ward-chunks --ward-code 27103 --quarantine-self-intersections` 121秒(13/13、overlay324棟=前回と同一母集団)。**福島の再生成は合計約2.5分**で、反復しても実用上の障害ではない。`uvx` は `pip install --user uv` が必要(CIは毎回未導入)。
- **既存の許可済みローカル資産の棚卸し(読み取り専用)**: CI の `temp/` は毎 run 空・`~/.cache` に建物/GML キャッシュなし・`public/map-data` は住吉(対象外)と osaka-city のみ。**CI 間で再利用できるキャッシュは無い**=永続化できるのは匿名証跡と再開点のみ(実データは Git/artifact に出さない)。
- **検査(52350347=13棟・52350348=9棟、5件単位5バッチ、`--control 1 --diag-local`、バッチ失敗0、JSエラー0、diagRowGap=0)**: 
  - 1224e(`browser/27103-ctrl-347-348-1224e.json`、`batches-27103-1224e/`): 検査22/22、クリック22・ID一致22・パネル22、pick(補完)20、**pickMiss 2**(347 の既存建物最前面型1・348 の pick-transient 1)。ただし control の記録は **0行**。
  - 1224f(`27103-ctrl-347-348-1224f.json`、`batches-27103-1224f/`、harness修正後の再実行・別母集団ではなく同じ22棟): 検査22/22、**pick(補完)22/22・失敗0**。**1224e の2件は再現しなかった**=非決定的(一過性)であることを示唆するが、同一候補かはID非保存のため未確認で、1224e の失敗2件は削除せず保持。二重加算しない(両者は同一22棟の別試行。福島累計 324/324・pickMiss 18 は 1224d を維持)。
- **発見した harness 欠陥(修正)**: `--control` は `row.clicked && !row.idMatch` の行にだけ適用され、**クリックは成功したが初回pickが自己でない行(idMatchOnly 型)には一度も記録されなかった**。これが過去の「control未記録・一過性か持続か未確定」の直接原因。`!row.firstPickSelf` も対象に追加(行は失敗のまま・成功に置換しない)。テスト `tests/same-scene-control-wiring.test.js` を更新、関連 control/settle/検収表テスト pass(fixture)。**修正後の実測では対象行(失敗)が出なかったため、新 control 経路の実データ発火は未確認**。
- 検収表・ゲート判定は不変、**完了 0/24**(福島は 324/324 検査一巡・未合格)。
- **未達**: 新 control 経路の実データでの発火確認(失敗行が出る再検査が必要)、持続5件・一過性未確定の同一性、canonicalId独立突合・高さ突合、河川整合(GSI WA=水域面であり中心線ではない・未測定維持)、実GPU、斜め視点、保留、lock外、正式採用、福島以外の区。
- 再開点: `pip install --user uv` → `mission79-run --ward fukushima` → `build-ward-road-layer --layers-out temp/layers-root/fukushima/layers` → `cp -al temp/mission79/fukushima-2025 temp/localroot/pc23/fukushima-a1` → `run-ward-chunks --ward-code 27103 --quarantine-self-intersections` → `run-click-batches ... --slice 5 --point interior --control 1 --diag-local <新規> --only-chunk-ids <失敗の出やすい 52350337,52350338,52350328>`(約2.5分+検査)。

## 2026-12-24 福島(27103) 52350328/337 の control 付き再検査: 修正済み --control が実データで初めて発火(親 b9e9d02、CI・実データ・headless SwiftShader=実GPUではない・loopback・本体HTML、補正なし)
開始時: リモート最新 `claude/issue-77-20261224-1726`(b9e9d02)を確認。稼働中の他runなし。作業は同HEADからの新規ブランチ(既存ブランチへのpushなし)。住吉は対象・対照外。本体HTML無変更・POI仕様/座標系/canonicalId/高さ/権利ゲート維持。publishable=false・採用0。
- 再生成(CI毎回必要): `pip install --user uv`→`mission79-run --ward fukushima --max-mb 700`(既定400MBは福島594MB超で停止するため。44秒)→道路層7,970面(重心in道路0.34%、前回同値)→`cp -al`→`run-ward-chunks --ward-code 27103 --quarantine-self-intersections`(100秒、13/13、overlay324棟=同一母集団)。
- 検査: `run-click-batches --slice 5 --point interior --control 1 --diag-local <非公開> --only-chunk-ids 52350337,52350338,52350328 --budget-min 25`(18バッチ、約25分で予算切れ)。集計 `browser/27103-ctrl-337-338-328-1224g.json`、`batches-27103-1224g/`。
  - **52350328: 61/61 全件**(pick(補完)58・ID一致59・パネル60、pickMiss 3・idMismatch 2)。**52350337: 20/84**(1バッチ range 20-25 が ETIMEDOUT=未検査として保持)。**52350338: 未実行**。合計 sampled 81・クリック81・pick 77・ID一致79・パネル80、失敗 pickMiss 4・idMismatch 2。
- **control 実発火: 4行**(328 が3行、337 が1行。診断行=失敗行、diag行ギャップなし)。**安定待ち後に自己を選べた(resolvedBySettle) 2行=ロード待ち起因の一過性**(最前面は既存建物。うち1行は 337)、**安定後も未選択(stillNone) 2行=持続**(いずれも 328、最前面は other、drillPick に自己を含む、最近傍候補まで 19.9m/38.9m、高さ不明の輪郭のみ)。
- 持続2件の原因: 既存建物の遮蔽ではなく、輪郭のみ描画で当たり判定が取れない位置(重心が輪郭外/other が最前面)の可能性。**位置ずれの証拠は得られていない**(座標・投影誤差の根拠なし)ため位置補正・コード修正なし。同一候補かはID非保存のため、過去の持続5件・1224e/f との同一性は**未確認**。
- **累計への加算なし**: 328(61)と337(20)は福島累計 324/324(1224d)の既検査候補の再試行であり二重加算しない(福島累計・持続5・pickMiss 18/idMismatch 5 は 1224d を維持)。今回の再試行値は別集計。
- 検収表・ゲート判定は不変、**完了 0/24**。
- **未達**: 52350337 の残り64棟と 52350338(79棟)の control 付き再検査、canonicalId独立突合・高さ突合、河川整合(GSI WA=水域面で中心線ではない・未測定維持。今回は水面診断を実行していない)、実GPU、斜め視点、保留、lock外、正式採用、福島以外。
- 再開点: 上記再生成後 `run-click-batches ... --batch-dir browser/batches-27103-1224h --agg-out <新規> --slice 5 --point interior --control 1 --diag-local <新規> --only-chunk-ids 52350338,52350337 --budget-min 25`(337 は完了済み区間を自動スキップせず新batch-dirのため全件再試行、`--force`不要)。

## 2026-12-25 福島(27103) 52350328 持続行の当たり判定診断 `--persist-probe`(親 3b8f0cd、CI・実データ・headless SwiftShader=実GPUではない・loopback・本体HTML、補正なし)
開始時: リモート最新 `claude/issue-77-20261224-1926`(3b8f0cd)を確認、直近の他run稼働なし。新規ブランチ `claude/issue-77-20261225-1226`(既存ブランチへのpushなし)。住吉は対象・対照外。本体HTML無変更・座標系/canonicalId/高さ/権利ゲート維持。publishable=false・採用0。
- 追加: `verify-ward-same-scene.mjs --persist-probe`(control後も未選択の行だけ、同一候補の内部点・重心・各辺中点・頂点でpick/drillPickし、自己pick可否・最前面種別・道路面内外を匿名集計。行は失敗のまま、ID/座標は出さない)。`run-click-batches.mjs` に透過。配線テスト追加。
- 再生成: mission79(福島)→道路層7,970面(重心in道路0.34%、同値)→`cp -al`→`run-ward-chunks --ward-code 27103 --release 2026-11-18.0 --quarantine-self-intersections`。**初回は Overture HTTP 429 継続(5試行)で停止**。待機後に再開して13/13(回避なし)。注: `--release` 必須(未指定は停止)。
- 検査(52350328 全61棟、5件単位13バッチ、バッチ失敗0、diagRowGap 0): `browser/27103-persist-328-1225a.json`・`batches-27103-1225a/`。クリック61・pick(補完)57・ID一致59・パネル60、**pickMiss 4・idMismatch 2**(1224g の 3/2 とほぼ同形。同一候補かはID非保存のため未確認)。
- control 4行: **安定後に自己を選べた2(ロード待ち起因の一過性)・持続2(stillNone)**=1224g と同数。
- **持続2件の persist-probe(実測、匿名)**: いずれも輪郭のみ描画(高さ不明)・4頂点・内部点は道路面外。
  - 件A(10点): **辺中点4/4・頂点4/4で自己が最前面**。内部点・重心は最前面が `other` で自己でない(ただし **drillPick には自己を含む**)。
  - 件B(10点): 辺中点3/4・頂点2/4で自己が最前面。内部点・重心は最前面が `other`、**drillPick には自己を含む**。最前面種別 other 5・self 5。
  - 道路面内の点: 0(両件)。**道路面による奪取ではない**(1217の道路fill修正後の別型)。
- 解釈: 描画も当たり判定も存在し、**輪郭線上は自己を選べる**。面の内部は、自己より手前に未分類(`other`: 既存建物でも補完でもない描画物)が最前面となり、自己はその背後にある。位置ずれ・座標誤差の証拠なし(辺上で自己が選べる=位置は一致)。`other` の正体(水面/公園/鉄道等のどれか)は**未特定**。GSI WA水面との重なりは今回未測定(河川中心線とGSI WAは別・未測定維持)。
- 修正は**未適用**: 候補は「クリック処理で最前面が `other` のとき drillPick から補完を拾う」だが、本体のクリック経路へ手を入れるため既存建物クリック回帰(5/5)・ON/OFF・POI回帰の再実測が必要。本回は時間内に実測できないため、**根拠(2/2で内部点は drillPick に自己を含む)は揃ったが適用は次工程**。高さ不明を架空高さで補っていない。
- 累計: 328 の61棟は福島 324/324(1224d)の既検査候補の再試行で**二重加算しない**。52350337 の残り64棟と 52350338(79棟)は今回未実施=未達として保持。
- 未達: `other` の正体特定(`primitive.constructor`名の記録を persist-probe に追加するのが次)、drillPick fallback の適用と回帰、337/338 の再開、canonicalId/高さ独立突合、河川整合、実GPU、保留、lock外、正式採用、福島以外。**完了 0/24**。
- 再開点: 再生成(`pip install --user uv`→`mission79-run --ward fukushima --max-mb 700`→道路層→`cp -al`→`run-ward-chunks --ward-code 27103 --release 2026-11-18.0 --quarantine-self-intersections`、429なら待機再開)→`run-click-batches ... --only-chunk-ids 52350338,52350337 --control 1 --persist-probe --slice 5 --point interior --budget-min 25 --batch-dir browser/batches-27103-1225b --agg-out <新規>`。

## 2026-12-25 福島(27103) 52350328 持続行の `other` の正体特定(親 96fbe8f、CI・実データ・headless SwiftShader=実GPUではない・loopback・本体HTML、補正なし)
開始時: 基点 96fbe8f(`origin/claude/issue-77-20261225-1226` が含む)を確認。新規ブランチ `claude/issue-77-20261225-0726-other`(既存ブランチへのpushなし)。住吉は対象・対照外。本体HTML無変更・座標系/canonicalId/高さ/権利ゲート維持。publishable=false・採用0。
- 追加: `--persist-probe` が `other` 最前面を登録レイヤーID(`id.layer`)・id のキー名・primitive 名で匿名分類(`otherTopLayers`/`drillLayerCounts`)。constructor名だけに頼らない。**未分類のまま包括的 drillPick fallback は適用していない**。
- 再実測(52350328 全61棟、5件単位13バッチ、バッチ失敗0、`browser/27103-other-328-1225c.json`、`batches-27103-1225c/`): クリック61・pick(補完)56・ID一致59・パネル60、pickMiss 5・idMismatch 2(1225a の 4/2 と近似だが非決定的で同一候補かは未確認)。control 5行: 安定後に自己を選べた3(ロード待ち起因)・持続2。
- **`other` の正体(持続2件、匿名)**: 件A は `id` がオブジェクトで `layer` 無し(2点)、件B は `idkeys:poi`(primitive 名 r0/xr=Cesium 内部の minified 名 5点)。本体HTMLで `id` が `layer` 無しのオブジェクトなのは施設POIマーカー(`id:{poi:rec}`、depthTest 無効)のみ。**最前面の `other` は施設POIマーカー**(件Bは直接確認、件Aは id 形状と HTML 照合による推定)。drillPick に含まれたのは `layer:supplement` と POI のみで、道路・水面(gsiwater)・公園・鉄道レイヤーは含まれなかった。
- 水面との関係: 該当20点の drillPick に `gsiwater` は無く、**水面が原因という証拠なし**。河川中心線/GSI WA 整合そのものは未測定のまま。
- 修正は**未適用(意図的)**: 内部点でPOIが最前面なのは POI 優先仕様どおりで、輪郭線上は自己を選べる(辺中点7/8・頂点6/8)。位置ずれの証拠なし。「POIより補完を拾う」局所修正は POI 選択を壊すため根拠不足。**既存建物5/5・ON/OFF・POI回帰は本修正が無いため再測定していない**。
- 累計: 328 の61棟は福島 324/324(1224d)の再試行で二重加算しない。337(残64)・338(79)は未実施。検収表不変、**完了 0/24**。
- 未達: 件A のPOI確定(キー名未記録)、337/338、canonicalId/高さ独立突合、河川整合、実GPU、保留、lock外、正式採用、福島以外。
- 再開点: 再生成(`pip install --user uv`→`mission79-run --ward fukushima --max-mb 700`→`build-ward-road-layer --tran temp/mission79/fukushima-work/tran --ward-dir temp/mission79/fukushima-2025 --layers-out temp/layers-root/fukushima/layers`→`cp -al`→`run-ward-chunks --ward-code 27103 --release 2026-11-18.0 --quarantine-self-intersections`、約2.5分)→`run-click-batches ... --only-chunk-ids 52350338,52350337 --control 1 --persist-probe --slice 5 --point interior --budget-min 25`。

## 2026-12-26 福島(27103) 52350337 の 5件単位 control 付き再試行(親 b39aabb、CI・実データ・headless SwiftShader=実GPUではない・loopback・本体HTML、補正なし)
開始時: 基点 b39aabb(`claude/issue-77-20261225-0726-other`)を確認。稼働中の他 run は自分のみ(競合なし)。新規ブランチ `claude/issue-77-20261226-0125`(既存ブランチへのpushなし)。住吉は対象・対照外。本体HTML無変更・POI仕様/座標系/canonicalId/高さ/権利ゲート維持。publishable=false・採用0。
- 再生成(約3分): `pip install --user uv`→`mission79-run --ward fukushima --max-mb 700`(49秒)→道路層7,970面(重心in道路0.34%、同値。`--ward fukushima` 必須)→`cp -al`→`run-ward-chunks --ward-code 27103 --release 2026-11-18.0 --quarantine-self-intersections`(133秒・13/13・overlay324棟=同一母集団・429なし)。
- 検査: `run-click-batches ... --only-chunk-ids 52350338,52350337 --slice 5 --point interior --control --persist-probe --budget-min 28`。集計 `browser/27103-retry-338-337-1226a.json`、`batches-27103-1226a/`(17バッチ・失敗0・JSエラー0)。**チャンク順の都合で 52350337 のみ実行(338 は未実行)**。
  - **52350337: 80/84**(range 0-79。残4=range 80-84 は予算切れで未検査)。クリック80・ID一致79・パネル80・pick(補完)75・pickMiss 5。
  - control 5行: **安定待ち後に自己を選べた4(resolvedBySettle=ロード待ち起因の一過性、いずれも click-ok/repick-self)**、**持続1(stillNone、最前面 other)**。
  - 持続1の persist-probe: 輪郭のみ描画(高さ不明)・4頂点。辺中点3/4・頂点3/4で自己が最前面、内部点・重心は自己でない(drillPick には自己を含む)。最前面 other は `idkeys:poi`(施設POIマーカー、4点)。道路面内の点 0・水面(gsiwater)は drillPick に出ず。**POI優先仕様どおりで、位置ずれの証拠なし。包括 drillPick fallback は適用せず・修正なし**。
  - 一過性4・持続1の内訳: 初回(最前面が補完でない)=5、安定後に解消=4、安定後も未選択=1。POI 起因=1(直接確認)、既存建物/道路/水面起因の持続=0。
- **累計への加算なし**: 337 の80棟は福島 324/324(1224d)の既検査候補の再試行。福島累計・持続5・pickMiss 18/idMismatch 5 は 1224d を維持。今回値は別集計(再試行 1226a)。328 の反復は打ち切り(持続2=POI直接確認1・推定1、前回記録維持)。
- 検収表・ゲート判定は不変、**完了 0/24**。
- 注: 本回は `--layers-root` を渡したが `wardVec.state=no-layers`(道路層が本体で読まれていない)。道路面起因の判定(roadInside)は persist-probe 側の値で、本体の同時描画は未確認=要調査。
- **河川の独立位置診断は未実施**: 河川中心線と GSI WA(水域面)は別。CI 上の許可済み福島の水域データは棚卸しでも無く(`temp/` 空・map-data は住吉と osaka-city のみ)、根拠なしの移動はしていない。河川整合は未測定維持。
- **未達**: 337 の残4(range 80-84)・338(79棟)の control 付き再試行、`no-layers` の原因、canonicalId/高さ独立突合、河川整合、実GPU、保留、lock外、正式採用、福島以外。
- 再開点: 再生成(上記)→`run-click-batches ... --only-chunk-ids 52350338 --control --persist-probe --slice 5 --point interior --budget-min 25 --batch-dir browser/batches-27103-1226b --agg-out <新規>`(337 の残4は `--only-chunk-ids 52350337` で別途。先に 338 が実行されるようチャンク指定を分ける)。

## 2026-12-26 福島(27103) `wardVec.state=no-layers` の原因特定と 52350338 の道路同時描画つき再検査(親 9afbb7e、CI・実データ・headless SwiftShader=実GPUではない・loopback・本体HTML、補正なし)
開始時: 基点 9afbb7e を確認。稼働中の他 run なし。作業は同HEADからのコミット(このセッションは `claude/issue-77-20261225-1726` にのみ push 可。既存ブランチへの他者 push なし)。住吉は対象外。本体HTML無変更・POI仕様/座標系/canonicalId/高さ/権利ゲート維持。publishable=false・採用0。
- **原因(実測で確定)**: `run-click-batches`/`verify-ward-same-scene` を `--layers-root` **なし**で実行すると、道路層が配信されず本体は `no-layers`。同一バッチ(52350338, 5件)を `--layers-root temp/layers-root` ありで実行すると `wardVec.state=ready`・道路 **7,970面**を描画。本体HTML・配信・manifest・URL・区切替のコード不具合ではなく、**再開コマンドに `--layers-root` が無かった**こと(直近の記録が `...` で省略していた)。
- 修正(ハーネスのみ): 結果に `layersRootSupplied`/`roadsDrawn` を記録し、未指定なら警告(`no-layers`は道路同時描画を未検査として扱う)。回帰 `tests/same-scene-layers-root-wiring.test.js`。
- 道路同時描画つきの同一シーン実測(道路層 7,970面): 本体 `?ext45=1` で福島 `buildingState=ready`・`wardVec=ready`。`measure-road-building-projection --n 4`: 真上 pick 4/4・ID一致 4/4・水平誤差 p50 0m、斜め45° pick 4/4・ID一致 3/4(1件は既存建物が最前面=既存の遮蔽型、高さ視差で説明)、JSエラー 0。補正なし。
- 52350338(79棟)の control+persist-probe 付き再検査(道路描画下): **35/79**(予算打切り。残り44未検査)。クリック35・pick(補完)34・ID一致35・パネル35、pickMiss 1・idMismatch 0、JSエラー0。集計 `browser/27103-338-roads-1226b.json`。最初の3バッチは修正前のためサイドカー `roadsDrawn` 無し(ただし `--layers-root` あり・ready)。
- **別途**: 既存建物クリック・POI優先・ON/OFF の同一シーン検査は今回の slice バッチには含まれず**未測定**(既存5/5は過去値のまま)。水面67面の許可済み再現経路の確認と、337残4は**未実施**。河川中心線と水面(GSI WA)は別ゲートのまま未測定。
- 累計は二重加算なし(338 は 324/324 既検査の再試行)。検収表・ゲート不変、**完了 0/24**。
- 再開点: 再生成(`mission79-run --ward fukushima --max-mb 700`→`build-ward-road-layer --ward fukushima ...`→`cp -al`→`run-ward-chunks --ward-code 27103 --release 2026-11-18.0 --quarantine-self-intersections`)→`run-click-batches ... --layers-root temp/layers-root --only-chunk-ids 52350338 --control 1 --persist-probe`(必ず `--layers-root`)。

## 2026-12-26 福島(27103) 道路＋水面(GSI WA 67面)＋既存/補完建物の同一シーン検証(親 a7e3890、CI・実データ・headless SwiftShader=実GPUではない・loopback・本体HTML、補正なし)
開始時: 基点 a7e3890(`origin/claude/issue-77-20261225-1726` 先頭)を確認。`origin/claude/issue-77-20261226-0125` は a7e3890 の祖先で競合なし。稼働中の他runは自分のみ。作業は専用ブランチ `claude/issue-77-20261225-2326`(既存ブランチへのpushなし)。住吉は対象・対照外。本体HTML無変更・座標系/canonicalId/高さ/権利ゲート維持。publishable=false・採用0。
- 追加(ハーネスのみ): `verify-ward-same-scene.mjs` が `waterDrawn`(本体が描いた waterways 面数)を記録。
- 再生成(約4分): `mission79-run --ward fukushima --max-mb 700`→`build-ward-road-layer`(道路7,970面、重心in道路0.34%=同値)→`measure-ward-water-alignment --layers-out`(GSI WA 水面**67面**、承認済み資産 `tools/cloud/gsi-water-layers.mjs` 由来。水域面であり河川中心線ではない)→`cp -al`→`run-ward-chunks --ward-code 27103 --release 2026-11-18.0 --quarantine-self-intersections`(13/13・overlay324棟・429なし)。`--layers-root temp/layers-root` を明示。
- **同一シーン(`27103-roads-water-same-scene-1226.json`)**: `wardVec=ready`、**道路7,970面・水面67面を同時描画**。補完9標本(各チャンク最大1棟): 投影9・canvas到達9・pick(補完)9・クリック9・ID一致9・パネル9・誤発火0。**既存建物クリック 5/5**(ID・パネル一致、補完への誤発火0)。**補完ON/OFF**: pick ON可/OFF不可/再ON可、primitive 158→147→158(厳密一致で復元)。JSエラー0。404は既知の未配置(stations/towns/parks/railways/sidecar/GSI外部タイル)のみ。nadir fill 位置差 0m。
- **水面×建物の位置整合(`water-scene/27103-1226-repro.json`、16標本=水面内10+50m以内6)**: **真上**: pick 16/16・ID一致 16/16・足元−水面縁の画面/実距離差 p50 0m・p90 0.05m・最大 0.06m。**斜め45°**: pick 16/16・ID一致 15/16(不一致1=`roof-occlusion-by-taller-neighbor`、高さ視差)、差 p50 −0.83m・最大 9.95m(高さ視差・縦縮みを含む参考値)。JSエラー0。**12-20 の結果を同値で再現**。平行移動・回転を示す差なし、移動・補正なし。
- 注: 補完標本は 9/324(各チャンク最大1棟)で全候補のクリックではない。道路・水面と補完の位置整合は上記 nadir fill 差のみで、補完×水面の独立測定は未実施。
- **未測定(合格にしない)**: ①**POI優先**(本ハーネスはPOI選択を測らない。過去の他測定で POI が最前面になる仕様は確認済みだが、今回の同一シーンでの回帰は未測定)。②337残4・338残44の再試行(時間配分のため未実施。再開点は下記)。③河川中心線(別ゲート。許可済み福島の中心線ソースなし=未測定維持)。④GSI WA 自体の位置精度。⑤実GPU・斜め目視の見た目。⑥wardgroups併用。
- 累計への加算なし(再試行値は別集計)。検収表・ゲート不変、**完了 0/24**。
- 再開点: 再生成(`pip install --user uv`→`mission79-run --ward fukushima --max-mb 700`→`build-ward-road-layer --ward fukushima --tran temp/mission79/fukushima-work/tran --ward-dir temp/mission79/fukushima-2025 --layers-out temp/layers-root/fukushima/layers`→`measure-ward-water-alignment --ward fukushima --ward-dir temp/mission79/fukushima-2025 --layers-out temp/layers-root/fukushima/layers`→`mkdir -p temp/localroot/pc23; cp -al temp/mission79/fukushima-2025 temp/localroot/pc23/fukushima-a1`→`run-ward-chunks --ward-code 27103 --release 2026-11-18.0 --quarantine-self-intersections --max-total-mb 2000`)→同一シーン `verify-ward-same-scene --ward fukushima --local-root temp/localroot --layers-root temp/layers-root --overlay-dir temp/ward-run/ward-27103/overlay-merged --chunk-state temp/ward-run/ward-27103/state.json --per-chunk 1 --point interior --existing-clicks 5 --out <新規>`、水面 `measure-water-building-scene --ward fukushima --local-root temp/localroot --layers-root temp/layers-root --ward-dir temp/mission79/fukushima-2025 --out <新規>`、338残44は `run-click-batches ... --layers-root temp/layers-root --only-chunk-ids 52350338 --control 1 --persist-probe --slice 5 --point interior --budget-min 25 --batch-dir browser/batches-27103-1226c --agg-out <新規>`。

## 2026-12-26 福島(27103) 補完足元×道路面/水面の独立位置測定と 52350338 全79棟の道路同時描画再検査(親 677e954、CI・実データ・headless SwiftShader=実GPUではない・loopback・本体HTML、補正なし)
開始時: 基点 677e954(`origin/claude/issue-77-20261225-2326`)を確認。`origin/claude/issue-77-20261226-0125` は別系統(古い)で競合なし。稼働中の他 run なし。今回専用ブランチ `claude/issue-77-20261226-0526-wp`(既存ブランチへの push なし)。住吉は対象外。本体HTML無変更・POI仕様/座標系/canonicalId/高さ/権利ゲート維持。publishable=false・採用0。
- 再生成(約4分): mission79(福島)→道路層7,970面(重心in道路0.34%、同値)→GSI WA 水面67面→`cp -al`→`run-ward-chunks --release 2026-11-18.0 --quarantine-self-intersections`(13/13・overlay 324棟・429なし=同一母集団)。`--layers-root` 明示。
- **独立位置測定(ブラウザ不要・新規 `measure-overlay-vs-layers.mjs`、`offset-scan/27103-overlay-vs-layers-1226.json`)**: 補完輪郭324件 vs 道路面7,970・水面67。道路面と重なり>5%: 30件、水面と重なり>5%: 3件。頂点(1,533)のうち道路面内166・水面内18。道路層を±24m(4m刻み)平行移動した走査で、重なり率は **(0,0) が最小(2.47%)**=相対ずれの兆候なし。補正・移動なし。
  - 注: 補完の重なり率(2.47%)は既存建物の重心in道路 0.34% より高い。Overture 輪郭は道路面と接する/一部重なる(隣接・中庭・道路面の粗さ)可能性があり、**座標誤差とは断定しない**。重なり>5%の30件・水面3件は保留側の精査対象(昇格・削除なし)。
- **52350338 全79棟の control+persist-probe つき再検査(道路7,970面を描画、`wardVec`/`roadsDrawn=7970`、5件単位16バッチ、バッチ失敗0、JSエラー0)**: クリック79・pick(補完)74・ID一致77・パネル79・pickMiss 5・idMismatch 2。原因: `pick-transient(click-ok,repick-self)` 3、`pick-miss(centroid-outside-outline-or-height-unknown)` 2。集計 `browser/27103-338-full-roads-1226c.json`。前回(1226b)は35/79で打切り→今回は **79/79 完走**(残44を解消)。
- **累計に加算しない**: 338 の79棟は福島 324/324(1224d)の既検査候補の再試行(別集計)。337 残4は未実施。
- **未測定(合格にしない)**: ①POI優先の同一シーン回帰(本回のバッチは補完のみ。POIが最前面になる仕様は過去実測のまま)。②補完足元の**ブラウザ上での**斜め/真上の独立投影測定(今回は本体座標での静的測定のみ)。③既存建物5/5・ON/OFF は今回未再測定(1226 同一シーンの値を維持)。④河川中心線(許可済み源なし=未測定維持)。⑤実GPU、wardgroups、保留、lock外、正式採用、福島以外。**完了 0/24**。
- 再開点: 再生成(`pip install --user uv`→`mission79-run --ward fukushima --max-mb 700`→`build-ward-road-layer --ward fukushima --tran temp/mission79/fukushima-work/tran --ward-dir temp/mission79/fukushima-2025 --layers-out temp/layers-root/fukushima/layers`→`measure-ward-water-alignment --ward fukushima --ward-dir temp/mission79/fukushima-2025 --layers-out temp/layers-root/fukushima/layers`→`mkdir -p temp/localroot/pc23; cp -al temp/mission79/fukushima-2025 temp/localroot/pc23/fukushima-a1`→`run-ward-chunks --ward-code 27103 --release 2026-11-18.0 --quarantine-self-intersections --max-total-mb 2000`)→`measure-overlay-vs-layers --overlay-dir temp/ward-run/ward-27103/overlay-merged --layers-dir temp/layers-root/fukushima/layers --out <新規>`→337 残4: `run-click-batches --ward fukushima --ward-code 27103 --local-root temp/localroot --layers-root temp/layers-root --overlay-dir temp/ward-run/ward-27103/overlay-merged --chunk-state temp/ward-run/ward-27103/state.json --only-chunk-ids 52350337 --control --persist-probe --slice 5 --point interior --budget-min 25 --batch-dir <新規> --agg-out <新規>`。

## 2026-12-26 福島(27103) 337 残4の再試行・道路/水面重なり保留の同一指標比較(親 51ed17f、CI・実データ・headless SwiftShader=実GPUではない・loopback・本体HTML、補正なし)
開始時: 基点 51ed17f(`origin/claude/issue-77-20261226-0526-wp`)を確認。稼働中の他 run は自分のみ。新規ブランチ `claude/issue-77-20261226-0726-poi`(既存ブランチへのpushなし)。住吉は対象外。本体HTML無変更・座標系/canonicalId/高さ/権利ゲート維持。publishable=false・採用0。
- 再生成(約4分): mission79→道路層7,970面→GSI WA水面67面→`cp -al`→`run-ward-chunks`(13/13・overlay324棟=同一母集団)。`--layers-root` 明示。
- **337 残4(range 80-84、道路7,970面描画・control+persist-probe)**: 標本4・投影4・canvas到達4・pick(補完)4・クリック4・ID一致4・パネル4、JSエラー0。**4/4**。337 は 1226a の80棟と合わせ range 0-84 全てを一度は検査(**別集計、累計へ二重加算しない**)。
- **同一指標の比較(`overlap-cause/27103-1226.json`、新規 `analyze-layer-overlap-cause.mjs`、ブラウザ不要)**: 指標=輪郭内2m格子点が道路面/水面に入る率>5%の輪郭割合(補完・既存とも同一)。補完324件: 道路>5% 30(9.26%)・水面>5% 3(0.93%)。既存2025(overlay bbox+200m、18,055棟): 道路>5% 101(0.56%)・水面>5% 12(0.07%)。補完の方が約16倍高い。
  - 補完の道路>5% 30件の内訳: 重なり>50% が19件(輪郭の大半が道路面内)、20-50% 6、5-20% 5。面積中央値は補完全体36m²・道路>5%群16m²(小さい輪郭に偏る。40m²未満の22件)。
  - 解釈(**原因は未確定**): 平行移動では説明できない(前回走査は(0,0)最小)。小面積・道路面内に大半が入る輪郭の偏りは、Overture 輪郭と tran 道路面の定義差(高架下・駐車場・道路面の粗さ等)か、道路面側の過大の可能性。どちらかの確認は未実施。重心in道路率(別指標)と本指標は直接比較していない。保留30件・水面3件は昇格・削除せず保留維持。
- テスト: `tests/analyze-layer-overlap-cause.test.js`(fixture)。
- **未測定(合格にしない)**: ①POI優先の同一シーン回帰、②補完足元のブラウザ上での真上/斜め投影(静的測定と区別。今回は未実施)、③338 の新規再試行(前回79/79を維持、今回は未実施)、④河川中心線(別ゲート・ソースなし)、⑤実GPU、wardgroups、保留、lock外、正式採用、福島以外。**完了 0/24**。検収表は不変(再試行値は別記)。
- 再開点: 再生成(`pip install --user uv`→`mission79-run --ward fukushima --max-mb 700`→`build-ward-road-layer --ward fukushima --tran temp/mission79/fukushima-work/tran --ward-dir temp/mission79/fukushima-2025 --layers-out temp/layers-root/fukushima/layers`→`cp -al temp/mission79/fukushima-2025 temp/localroot/pc23/fukushima-a1`→`run-ward-chunks --ward-code 27103 --release 2026-11-18.0 --quarantine-self-intersections --max-total-mb 2000`)→`analyze-layer-overlap-cause --overlay-dir temp/ward-run/ward-27103/overlay-merged --layers-dir temp/layers-root/fukushima/layers --existing-jsonl temp/mission79/fukushima-work/fukushima.jsonl --out <新規>`。337 残4は `verify-ward-same-scene --candidate-offset 80 --candidate-limit 5 --only-chunk-ids 52350337 --supplement-only --control --persist-probe --layers-root temp/layers-root ...`。

## 2026-12-26 福島(27103) POI優先の同一シーン回帰と補完足元の真上/斜め投影(親 8b868d6、CI・実データ・headless SwiftShader=実GPUではない・loopback・本体HTML、補正なし)
開始時: 基点 8b868d6(`origin/claude/issue-77-20261226-0726` 先頭)を確認。他の稼働runは確認できず競合なし。新規ブランチ `claude/issue-77-20261226-0926`(既存ブランチへのpushなし)。住吉は対象・対照外。本体HTML無変更・座標系/canonicalId/高さ/権利ゲート維持。publishable=false・採用0。
- 再生成(約8分): mission79→道路層7,970面→GSI WA水面67面→`cp -al`→`run-ward-chunks`(13/13・overlay324棟・92タイル=同一母集団)。`--layers-root` 明示。道路7,970面・水面67面を同時描画(`wardVec=ready`)。
- 追加(ハーネスのみ・新規 `verify-poi-footprint-scene.mjs`): (A)POI優先 (B)補完足元の真上/斜め45°。出力は集計のみ(ID・座標・POI名なし)。集計 `poi-footprint/27103-1226-{1,2}.json`。
- **(A) POI優先(福島の施設967件、補完候補60m以内のPOI 562件から等間隔に16件、各120m真上・実マウス)**: POIパネル表示かつ名称一致 **15/16**、補完選択の奪取 0、既存建物選択の奪取 0。不一致1件の原因は `poi-not-rendered-or-budget-culled`(画面の点数予算で間引かれ、その点に pick 対象が無い。POI優先ロジックの不具合とは言えない)。
  - 限界: 最近接の補完候補までの距離は 8.6〜約56m(輪郭内に重なるPOIは標本に無い)。補完候補から300m超の対照POIは**0件**(候補が区内に分散)で、対照は未測定。カテゴリは tourism/medical/dining/transport。
- **(B) 補完足元の投影(候補の内部点、標本12=各6、道路・水面・既存建物・補完を同時描画)**:
  - 真上: 投影12/12・canvas到達12/12・補完を自己pick **12/12**・pickPosition との水平誤差 p50 0m・最大 0m(測定分解能内)。
  - 斜め45°: 投影12/12・canvas到達12/12・自己pick **5/12**。残り7件の内訳: 既存建物が最前面 6(`covered-by-existing`)、pick-none 1。自己pick時の水平誤差 p50 0.07m・最大 0.07m。
  - 解釈: 座標差は自己pickした点では見られず(真上0m・斜め0.07m)、斜めの不一致は**座標差ではなく遮蔽(手前の既存建物の高さ視差)**として分離できた。ただし斜めで遮蔽された7件の足元位置は、この方法では測れていない(未測定)。pick-none 1件の原因は未診断。
  - 標本は12/324(3.7%、各視点)で全候補ではない。補完は高さ不明の輪郭のみが大半で、pick高さは地表+2.2m(既存fill仕様)。
- JSエラー 0。404 は既知の未配置(stations/towns/parks/railways/sidecar/GSI外部タイル)のみ。
- **検収表・ゲート不変、完了 0/24**。337残4(4/4)・338再試行(79/79)・道路重なり静的測定(補完30/324 対 既存101/18055)は前回までの別記値で、本回の標本と**二重加算しない**。
- **未実施(合格にしない)**: 道路重なり50%超19件の定義差の匿名分類(時間配分のため未実施・保留維持)、斜めで遮蔽された足元の測定、輪郭内POI・遠方対照POI、河川中心線(別ゲート・ソースなし)、実GPU、wardgroups、保留、lock外、正式採用、福島以外。
- 再開点: 再生成(`pip install --user uv`→`mission79-run --ward fukushima --max-mb 700`→`build-ward-road-layer --ward fukushima --tran temp/mission79/fukushima-work/tran --ward-dir temp/mission79/fukushima-2025 --layers-out temp/layers-root/fukushima/layers`→`measure-ward-water-alignment --ward fukushima --ward-dir temp/mission79/fukushima-2025 --layers-out temp/layers-root/fukushima/layers`→`mkdir -p temp/localroot/pc23; cp -al temp/mission79/fukushima-2025 temp/localroot/pc23/fukushima-a1`→`run-ward-chunks --ward-code 27103 --release 2026-11-18.0 --quarantine-self-intersections --max-total-mb 2000`)→`verify-poi-footprint-scene --ward fukushima --local-root temp/localroot --layers-root temp/layers-root --overlay-dir temp/ward-run/ward-27103/overlay-merged --out <新規> --poi-n 8 --poi-offset <N> --fp-n 6 --fp-offset <N> --budget-min 12`(offsetを増やして別標本)。

## 2026-12-26 福島(27103) 道路重なり>50%の19件 匿名原因分類(親 e3a0ed1、CI・実データ・ブラウザ不要の静的測定、補正なし)
開始時: 基点 e3a0ed1(`origin/claude/issue-77-20261226-0926` 先頭と一致)。他の `issue-77-20261226-*` ブランチに新しい更新なし・競合なし。専用ブランチ `claude/issue-77-20261226-2026`(既存ブランチへの push なし)。住吉は対象・対照外。本体HTML無変更・座標系/canonicalId/高さ/権利ゲート維持。publishable=false・採用0。実GPUではなくCI(ブラウザ未使用)。
- 再生成: mission79(福島)→道路層→`run-ward-chunks`。**初回は Overture HTTP 429 で 2/13 完了時に停止**(`overture-rate-limited`)。回避せず約4分待って再開し、13/13・overlay 324棟(一意新規 325、区外重心 1=過去値と同一)。
- 新規 `tools/supplement/classify-road-overlap-cause.mjs`(集計のみ、`docs/supplement/road-overlap-cause/27103-1226.json`)。tran GML を直接読み直し、構造区分(sectionType)・面の高さ(posList の h)・輪郭と面縁の距離・4m以内の平行移動感度で分類。**穴(interior ring)を道路面から除く**(旧 `analyze-layer-overlap-cause` は穴を無視)。
- **補完 324件中 >50% は 19件(前回と同数)**。分類(同一分類を既存にも適用):

| 区分 | 補完19 | 既存 63(18,055中) |
|---|---|---|
| on-elevated-or-bridge-face(橋/高架) | **0** | 3 |
| junction-or-multi-face(交差部/複数面) | 2 | 7 |
| deep-inside-single-ground-face(地表の単一面の奥・4m移動でも5%超) | 4 | 8 |
| edge-straddling-or-sensitive(面縁・4m移動で5%以下に落ちる) | 13 | 45 |

  - 構造区分は ground 13・unknown 6(橋/高架 0)。近傍との面高さ差による高架判定は 0。面数は1面 17・2面 2。輪郭の重心と面縁の距離は <2m 6・2-5m 9・≥5m 4。4m移動で5%以下に落ちる=感度あり 9件。面積中央値 16m²(既存63件は 8m²)。
  - **既存の件数が 63 で前回の 71 と違う理由**: 前回は穴を無視した旧指標、今回は穴を除外した指標。同一指標での比較は今回の表のみ(**前回値と二重加算しない**)。
  - 平行移動の走査(±12m、測定のみ・適用なし): 補完19の最小は (0,+10)、既存63の最小は (-8,+12)で**共通の向きなし**。ただし「重なりが高い集合」を選んでいるため、どの方向へ動かしても下がる(選択バイアス)。平行移動の証拠とは扱わない。全324件の走査(前回)は (0,0) が最小で、相対ずれの兆候なし。
- **解釈(原因は未確定のまま・保留維持)**: ①橋/高架で説明できる補完は 0件(既存は 3/63)。②共通の平行移動は見えない。③13/19 は面縁近傍で小さな移動に敏感、つまり輪郭が道路面の縁にまたがる位置関係で、Overture 輪郭と tran 道路面(lod1 の道路区域=車道+歩道を含む粗い面)の**定義差**と整合的。ただし④4件は面の奥に深く入る(既存にも 8 件ある同種)ため、輪郭側の誤りか道路面側の過大かは、この方法では区別できない。⑤既存建物も同じ分類で 63件が出る(0.35%、補完は 5.9%)ため、道路面の粗さだけでは補完の高さを説明しきれない。**19件はすべて保留のまま。昇格・削除なし。**
- テスト: `tests/classify-road-overlap-cause.test.js`(4件、fixture)+既存 analyze 1件 pass。上の件数は実データ(CI)の値。
- **未測定(合格にしない)**: 19件の個別の元GML・Overture 側の確認(ID突合なし)、道路面 lod3(trafficArea)との比較、ブラウザ上の見た目、河川中心線(別ゲート・ソースなし)、実GPU、wardgroups、保留、lock外、正式採用、福島以外。検収表・ゲートは不変(**完了 0/24**)。
- 再開点: `pip install --user uv`→`mission79-run --ward fukushima --max-mb 700`→`build-ward-road-layer ...`→`cp -al temp/mission79/fukushima-2025 temp/localroot/pc23/fukushima-a1`→`run-ward-chunks --ward-code 27103 --release 2026-11-18.0 --quarantine-self-intersections --max-total-mb 2000`(429 なら待って同コマンドで再開)→`classify-road-overlap-cause --tran temp/mission79/fukushima-work/tran --overlay-dir temp/ward-run/ward-27103/overlay-merged --existing-jsonl temp/mission79/fukushima-work/fukushima.jsonl --out <新規>`。

## 2026-12-26 福島(27103) 道路重なり>50% 面奥4件の元輪郭・道路面定義の突合(親 6ec7f71、CI・実データ・ブラウザ不要の静的測定、補正なし)
開始時: 基点 6ec7f71(`origin/claude/issue-77-20261226-2026` 先頭と一致)。他の `issue-77-20261226-*` ブランチに更新なく競合なし。新規ブランチ `claude/issue-77-20261226-2126`(既存ブランチへの push なし)。住吉は対象・対照外。本体HTML無変更・座標系/canonicalId/高さ/権利ゲート維持。publishable=false・採用0。CI(実GPUではない)。
- 再生成: mission79(福島)→道路層→`run-ward-chunks`(13/13・overlay 324棟、**429なし**、前回と同一母集団)。
- **LOD3 trafficArea の有無(先に確認)**: 取得済み tran GML 16タイル中 **LOD3(`lod3MultiSurface`)を含むのは 52350329 の1タイルのみ**(LOD3面775、TrafficArea 41・AuxiliaryTrafficArea 20)。LOD1 道路面は 14,023。面奥4件の周囲20m以内に LOD3 面は**0**(既存側の同分類8件も 0)=**LOD3 との同一指標比較は未測定**(`no-lod3-coverage-near`)。LOD3 を持つ範囲が福島の一部に限られるため、「LOD3 で解消/悪化」の判断材料は無い。
- 新規 `tools/supplement/trace-road-deep-cause.mjs`(集計のみ、`docs/supplement/road-deep-trace/27103-1226.json`)。`readRoadFaces` に `lodTag` 引数を追加(既定は従来どおり lod1。複数ブロックも拾う)。
- **面奥4件の突合(補完・匿名、行に ID/座標なし)**:

| # | 輪郭頂点 | 輪郭面積m² | 道路面頂点 | 道路面面積m² | 穴 | 面の構造 | 縁までm |
|---|---|---|---|---|---|---|---|
| 1 | 11 | 23 | 15 | 3,245 | 0 | unknown | 5.3 |
| 2 | 4 | 11.5 | 11 | 1,921 | 0 | ground(県道) | 5.6 |
| 3 | 4 | 12.2 | 17 | 919 | 0 | ground | 5.3 |
| 4 | 5 | 24.7 | 65 | 16,325 | 0 | unknown | 8.9 |

  (構造区分: ground 2・unknown 2。道路面の穴は4件とも 0。)
  - 4件とも輪郭は 11〜25m² の小面積(中央値 23m²、頂点中央値 5)。道路面は 919〜16,325m² の大きな単一面で穴なし=**面の内側に小さな輪郭がまるごと入る**構図。平行移動感度は4件とも無し(縁まで 5.3〜8.9m)。
  - 出典属性(Overture 2026-11-18.0): 4件とも `status=candidate-hold-license`・`decisionReason=no-existing-overlap`・高さ `unknown`・`heightEstimated=false`。sourceDatasets は OpenStreetMap 2、Microsoft ML Buildings 1、zenodo(doi:10.5281/zenodo.8174931) 1。**独立証拠とは数えない**(同一 Overture 経由)。surveyDate は無し。
  - 同分類の既存2025: 8件(輪郭中央値 26.1m²・頂点4、道路面中央値 2,246m²・穴0)。**既存側にも同種の小さい輪郭が道路面内に入る例があり、補完固有の異常とは言えない**。ただし補完面奥4件(補完324中1.2%)と既存8件(18,055中0.04%)の率の差は残る。
- **解釈(原因は未確定・保留維持)**: ①平行移動・橋/高架・LOD3 では説明できない(LOD3 は未測定)。②小面積輪郭が大きな LOD1 道路面(車道+歩道+中央分離帯等を含む粗い面)の中に入る=道路面の過大(定義差)か、Overture 側の道路上の小構造物(売店・料金所・ポンプ室等)の可能性。どちらかを確定する根拠は**ない**。③4件とも根拠不足のため **保留のまま。昇格・削除・移動なし**。残り15件(面奥以外)は前回分類のまま未精査。
- テスト: `tests/trace-road-deep-cause.test.js`(3件、fixture)+既存 classify 4件 pass。上の件数は実データ(CI)の値。
- **検収表は不変(完了 0/24)**。前回の19件分類・今回の4件は同一19件の部分集合で**二重加算しない**。
- **未測定(合格にしない)**: 4件の元GML(Overture側)個別確認、LOD3 との比較(近傍に面なし)、他15件、ブラウザ上の見た目、河川中心線(別ゲート・ソースなし)、実GPU、wardgroups、保留、lock外、正式採用、福島以外。
- 再開点(429 なら待って同コマンドで再開): `pip install --user uv`→`mission79-run --ward fukushima --max-mb 700`→`build-ward-road-layer --ward fukushima --tran temp/mission79/fukushima-work/tran --ward-dir temp/mission79/fukushima-2025 --layers-out temp/layers-root/fukushima/layers`→`cp -al temp/mission79/fukushima-2025 temp/localroot/pc23/fukushima-a1`→`run-ward-chunks --ward-code 27103 --release 2026-11-18.0 --quarantine-self-intersections --max-total-mb 2000`→`trace-road-deep-cause --tran temp/mission79/fukushima-work/tran --overlay-dir temp/ward-run/ward-27103/overlay-merged --existing-jsonl temp/mission79/fukushima-work/fukushima.jsonl --out <新規>`。

## 2026-12-27 福島(27103) 道路重なり>50% 残15件(面縁13・交差2)の匿名精査(親 225766e、CI・実データ・ブラウザ不要の静的測定、補正なし)
開始時: 基点 225766e(`origin/claude/issue-77-20261226-2126` 先頭と一致)。他に進行中の issue-77 run なし(自 run のみ)。起動時チェックアウトは main 起点だったため 225766e に合わせ、新規ブランチ `claude/issue-77-20261227-0326`(既存ブランチへの push なし)。住吉は対象・対照外。面奥4件は再調査せず(前回分のまま保留)。本体HTML無変更・znorth-neg-v1/canonicalId/高さ/権利ゲート維持・publishable=false・採用0。CI(実GPUではない)。
- 再生成: mission79(福島)→道路層→`run-ward-chunks`(13/13・overlay 324棟、**429なし**、前回と同一母集団。一意新規325、区外重心1、分類なし除外164)。
- 拡張: `trace-road-deep-cause.mjs` に `--only all` / `--exclude <category>` と `lod3Compare`(カテゴリ別、LOD3範囲内のみ LOD1/LOD3 同一指標を比較、範囲外は unmeasured)を追加。集計 `docs/supplement/road-edge-trace/27103-1227.json`(行にID/座標なし)。
- **LOD3 比較: 測定不能**。15件すべて周囲20m以内に LOD3 面なし(`no-lod3-coverage-near`、LOD3 面775は福島の1タイルのみ)。比較できた件数 0/15。既存側55件も同じく 0。
- 補完15件(面縁13・交差2)の内訳(匿名): 輪郭頂点中央値4・面積中央値19.1m²、道路面中央値667m²、穴0(15件とも)、構造 ground 11・unknown 4。
  - 縁までの距離: <2m 6件、2〜5m 9件。4m以内の平行移動で5%以下に落ちる(縁に載った薄い重なり)9件、落ちない6件。LOD1 重なり率 ≥0.95 が9件、<0.95 が6件。
  - 既存2025の同分類55件(面縁45・交差7・橋/高架3): 縁<2m 21件(38%)、4m移動で感度あり40件(73%)、輪郭面積中央値10.4m²。補完は縁<2m 40%・感度あり60%で、**既存と同程度の分布**。補完固有の異常とは言えない。
- 解釈(原因は未確定): LOD1 道路面の縁付近・交差部では輪郭が面にかかる定義差が既存側にも同程度ある。個別の元GML/Overture 側確認は未実施で、根拠不足のため **15件とも保留維持。昇格・削除・移動なし**。
- 二重加算なし: 前回の19件(面奥4+本15件)の部分集合で、検収表は不変(**完了 0/24**)。
- 未実施(合格にしない): 同一シーンでの道路・水面・建物の見た目の少数標本検証(時間配分のため未実施)、LOD3 比較、河川中心線(別ゲート・ソースなし)、実GPU、wardgroups、保留、lock外、正式採用、福島以外。
- テスト: `tests/trace-road-deep-cause.test.js` 4件 pass(fixture、新規1件)。上の件数は実データ(CI)の値。
- 再開点(429 なら待って同コマンドで再開): `pip install --user uv`→`mission79-run --ward fukushima --max-mb 700`→`build-ward-road-layer --ward fukushima --tran temp/mission79/fukushima-work/tran --ward-dir temp/mission79/fukushima-2025 --layers-out temp/layers-root/fukushima/layers`→`cp -al temp/mission79/fukushima-2025 temp/localroot/pc23/fukushima-a1`→`run-ward-chunks --ward-code 27103 --release 2026-11-18.0 --quarantine-self-intersections --max-total-mb 2000`→`trace-road-deep-cause --tran ... --overlay-dir temp/ward-run/ward-27103/overlay-merged --existing-jsonl temp/mission79/fukushima-work/fukushima.jsonl --only all --exclude deep-inside-single-ground-face --out <新規>`。

## 2026-12-27 福島(27103) 道路重なり>50%保留19件の少数標本を本体同一シーンで検証(親 36bbf5c、CI・実データ・headless SwiftShader=実GPUではない・loopback・本体HTML、補正なし)
開始時: 基点 36bbf5c(`origin/claude/issue-77-20261227-0326` 先頭と一致)。稼働中の他 run は自 run のみで競合なし。新規ブランチ `claude/issue-77-20261227-0626`(既存ブランチへの push なし)。住吉は対象・対照外。本体HTML無変更・znorth-neg-v1/canonicalId/高さ/権利ゲート維持・publishable=false・採用0。LOD3近傍なし15件の再取得・再集計はしていない(保留維持)。
- 再生成(約9分、**429なし**): mission79→道路層7,970面→GSI水面67面→`run-ward-chunks`(13/13・overlay 324棟、前回と同一母集団)。本体は道路7,970面・水面67面を同時描画(`wardVec=ready`)。
- 新規 `tools/supplement/verify-road-overlap-scene.mjs`(集計のみ、`docs/supplement/road-overlap-scene/27103-1227-1.json`。行は序数・カテゴリ・縁距離のみ、ID/座標なし)。保留19件(面奥4・面縁13・交差2)から各カテゴリ2件(面奥2・面縁2・交差2=計6)、既存2025の同分類(63件)から6件を、内部代表点で真上(高度200m)と斜め45°から pick。
- **補完6件(高さ不明=輪郭のみ)**: 真上は投影6/6・canvas到達6/6・自己pick **6/6**・実マウスクリックで補完パネルの自己ID一致 **6/6**。斜め45°は自己pick **4/6**。不一致2件: 面奥(縁8.9m)1件=`existing-other`が最前面、面縁(縁1.1m)1件=道路面(other)が最前面で自己は drill 内に無い。後者は足元高さ0mで投影した探針が道路面(+1.4m)の下に入った可能性があり、**探針高さの影響か実際の遮蔽かは未区別**。
- **既存建物対照6件**(同分類・同条件): 真上の自己pick 3/6、クリックの canonicalId 一致 3/6、斜め 1/6 に留まる。不一致は `top=none/other` が多く、既存3Dタイルが読み込み前/間引き、または探針高さ(6m固定)と実高さの差の可能性が高い。**既存側の対照は探針の限界が大きく、補完との優劣比較には使えない**(補完の高さ0探針・既存6m探針は条件が揃っていない)。
- 水面: 道路・水面は同時描画されたが、drill 内の `other:` は道路/水面を区別していない(福島の候補は水面近傍に無いかは未測定)。**河川中心線は別ゲート・ソースなしで未測定**。
- JSエラー 0。404 は既知の未配置(stations/towns/parks/railways/sidecar/GSI外部タイル)のみ。
- **LOD3被覆内候補**(`count-lod3-coverage.mjs`、既存キャッシュのみ・取得なし、`27103-1227-lod3.json`): LOD3面775(1タイル)、周囲20m以内の補完候補 **0/324**(保留19件も 0)。LOD3 との比較は福島では成立しない(未測定のまま)。
- 解釈: 真上では補完6/6が自己選択でき座標差を示す所見はない。斜めの2件は遮蔽側の要因で、座標ずれの証拠ではない(探針条件の分離が残課題)。**19件は保留維持。昇格・削除・移動なし**。標本は19件中6件(32%)、全候補ではない。検収表・ゲートは不変(**完了 0/24**)。前回の19件分類と二重加算しない。
- **未実施(合格にしない)**: 残り13件、探針高さを揃えた再測定(補完は足元+2.2m、既存は実高さ)、既存3D読込完了待ち、河川中心線(別ゲート)、実GPU、wardgroups、保留、lock外、正式採用、福島以外。
- テスト: `tests/verify-road-overlap-scene-wiring.test.js`(3件)・`tests/count-lod3-coverage.test.js`(1件)・既存 trace/classify を含め pass(fixture)。上の数値は実データ・実Chrome(CI)の値。
- 再開点(429 なら停止し待って同コマンド): `pip install --user uv`→`mission79-run --ward fukushima --max-mb 700`→`build-ward-road-layer ...`→`measure-ward-water-alignment ...`→`cp -al temp/mission79/fukushima-2025 temp/localroot/pc23/fukushima-a1`→`run-ward-chunks --ward-code 27103 --release 2026-11-18.0 --quarantine-self-intersections --max-total-mb 2000`→`verify-road-overlap-scene --ward fukushima --tran temp/mission79/fukushima-work/tran --local-root temp/localroot --layers-root temp/layers-root --overlay-dir temp/ward-run/ward-27103/overlay-merged --existing-jsonl temp/mission79/fukushima-work/fukushima.jsonl --out <新規> --per-cat 2 --ex-n 6 --offset <N>`(offsetを増やして別標本)。

## 2026-12-27 福島(27103) 探針高さ・既存3D読込完了条件の改善と再測定(親 33b5b6e、CI・実データ・headless SwiftShader=実GPUではない・loopback・本体HTML、補正なし)
開始時: 基点 33b5b6e(`origin/claude/issue-77-20261227-0626` 先頭と一致)。他の issue-77 ブランチに新規更新なく競合なし。新規ブランチ push `claude/issue-77-20261227-1426`(既存ブランチへの push なし)。住吉は対象・対照外。本体HTML無変更・znorth-neg-v1/canonicalId/高さ/権利ゲート維持・publishable=false・採用0。LOD3近傍0/324は再取得せず。
- ハーネス改修(`verify-road-overlap-scene.mjs`、コミット 15a6357): ①探針高さ: 補完=描画輪郭の実高さ(高さ不明は輪郭+当たり判定fill=z0+2.2m で**立体化しない**、高さ既知は z0+h)。既存=`sampleHeight` の実測表面高、取れなければ 6m 固定(`fallback6` と明記)。②既存3D読込完了待ち(全 tileset の `tilesLoaded`、最大25秒)+補完 inflight=0。③初回(安定前)と安定後を分けて記録(`first` / `settle`)。④drill 種別を road / water / other に分離。
- 再生成(CI、**429なし**): mission79→道路層7,970面→GSI水面67面→`run-ward-chunks` 13/13・overlay 324棟(前回と同一母集団)。本体は道路7,970・水面67を同時描画。
- 再測定(保留19件=面奥4・面縁13・交差2 から各カテゴリ2件、既存同分類から6件。offset 0 と 1。**標本重複あり**: 補完は h0=6件・h1=5件で大半が同一候補、別標本は実質1件のみ):

| | 真上 自己pick/実クリック | 斜め45° 自己pick | 初回(安定前)自己pick(真上) |
|---|---|---|---|
| 補完 h0 (6) | 6/6・6/6 | 5/6 | 6/6 |
| 補完 h1 (5) | 5/5・5/5 | 4/5 | 5/5 |
| 既存対照 h0 (6) | 2/6・2/6 | 2/6 | 2/6 |
| 既存対照 h1 (6) | 2/6・2/6 | 4/6 | 2/6 |

- **前回との比較(同一条件ではない)**: 前回の補完斜め 4/6 のうち「面縁(縁1.1m)で道路面が最前面」の1件は、今回は探針を描画 fill 高(+2.2m)にしたところ**自己pickに改善**=足元0m探針の測定誤差だった可能性が高い(同一標本の厳密な再現は未確認)。
- **実遮蔽として残る1件**: 面奥カテゴリの補完(高さ不明)1件は斜めで `covered-by-existing-other`(自己は drill 内に存在、最前面は既存建物)。真上では自己pick・実クリックとも成功。座標ずれの証拠ではなく、斜視で隣接既存建物の屋根が手前に来る実遮蔽と整合(**既存建物の高さ・形状との突合は未実施**)。
- 道路: 補完の斜め drill に road が含まれる(道路面が自己より奥/同位置)が、最前面を奪ったのは今回 0件(`roadInDrill` と top を分離)。水面(`waterInDrill`)は補完側 0 件=水面近傍に標本なし。河川中心線は別ゲートで未測定。
- **既存対照は依然として弱い**: sampleHeight で実測高を取れたのは h0=2/6・h1=4/6 のみ(残りは 6m fallback)で、fallback 時は `none`/`road`/`poi` が最前面になり自己pickできない。既存3D tileset が tilesLoaded でも、`sampleHeight` が屋根を返さない(sampleHeightSupported/レンダ状態)ためと推定、**未確認**。補完との優劣比較には使わない。
- JSエラー 0。404 は既知の未配置のみ。原因不明の旧19件の分類・保留は変更なし(昇格・削除・移動なし)。**完了 0/24 不変**。検収表にはゲート外標本として追記。
- 未実施(合格にしない): 残13件の別標本(offset で標本が重なり新規は実質1件。標本抽出方式の見直しが必要)、既存の実高さ照合(sampleHeight 失敗原因)、河川中心線、実GPU、wardgroups、保留、lock外、正式採用、福島以外。
- 再開点(429 なら停止し待って同コマンド): 前節と同じ。標本を変えるには `--per-cat 4 --offset 2` など別の分割(pickEven は offset 差が小さいと重なる)。

## 位置診断の起動処理の可視化(PC「23区採用の後に何も出ない」対応)

- `autoDiagnoseAlignment`: 開始メッセージ(対象区数)、区ごとの開始/完了/所要時間、失敗を表示。福島(27103)・西(27106)を先頭に診断。住吉(27120)は `excluded`。
- 区ごとに `logs/ward24-alignment.partial.json`(匿名・原子的書込・`complete` フラグ付き)を更新。最終 `logs/ward24-alignment.json` の形式は互換(`totals.excluded`、`elapsedMs` を追加)。
- 診断結果に `timingMs.{loadBuildings,analyze}` を追加。合成データ(点4万・道路3千本)で計算部は約0.5秒(offsetScan 470ms)で、遅いのは実PCのタイル読込(loadBuildingPoints)側と推定。**実PCでの所要時間は未測定**。計算結果は変えていない。
- テスト(fixture): tests/diagnose-local-alignment.test.js 追加2件を含め pass。

## 2026-12-27 位置ズレ: 実機集計の「ずれ検出」が偽陽性になり得る判定を修正し、広域・ゾーン別の変換当てはめを追加(親 422e15b、CI・補正なし)
開始時: 基点 422e15b(`origin/claude/issue-77-20261227-1527` 先頭)。新規ブランチ `claude/issue-77-20261227-1559`。住吉は合否判定の対象外(下の実データ試験はツール健全性確認のみ)。本体HTML・タイル・レイヤー・座標系 znorth-neg-v1 は無変更。補正値は一切適用していない。
- **実機集計の読み直し**: 東住吉「道路6m内 36→31.1%、最良 dx=-40 dz=36(探索範囲 ±40 の端)」、平野 29.3→27.9、福島 35.5→34、西 35.2→32.9。いずれも (a) 最良位置が探索端、(b) 低下が1〜5ポイントで浅い。局所的な谷ではなく、**単調で緩い低下**(動かせば離れるだけ)と読める。旧判定 `zeroWithin10PctOfMin` はこの形でも `roadOffsetNone=false` にしてしまう。さらに halfW=6m は密集区の路地で飽和し(住吉旧タイル 5.5% に対し実機区は 30%超)、判別力が低い。**この数値(-40,36 等)を補正値には使えない**。
- 原因は未確定のまま。「ずれ無し」とも断定しない(谷が±40mの外にある縮尺/回転/大きな平行移動は旧走査では見えない)。
- 修正(`diagnose-local-alignment.mjs`): `offsetScan.bestOnEdge` を追加し、`verdict.roadOffsetNone` は最良が探索端なら `'inconclusive-edge'`(false にしない)。`diagnose-pc-wards` の集計 `roadOffsetDetected` は `=== false` のみ数える(偽陽性を除外)。
- 追加 `tools/supplement/fit-local-transform.mjs`(読取専用・匿名集計): 判別力の高い halfW=2.5m、既定 ±120m、**内部の局所的な谷だけを検出**(端・浅い谷は inconclusive)、1.5km ゾーン別に谷の位置を求めて**相似変換(平行移動 t・縮尺 ppm・回転 mrad)を最小二乗で当てはめ**、N03 区ポリゴン(独立基準)に対する内側率の補助指標も出力。ゾーンごとの谷位置が一定なら平行移動、原点から離れるほど増えれば縮尺、接線方向なら回転。出力は診断のみで補正に使わない。
- 実機への反映: `diagnose-pc-wards`(`diagnose-pc-wards.cmd`)の既定対象を **東住吉・平野(平野駅西=区境優先)・福島・西** に変更し、各区に `fit` を付与。住吉は除外のまま。ダブルクリック1回、出力は `%TEMP%\pc-wards-alignment.json`(絶対パス・ID・座標なし)。
- **実データ試験(CI、住吉旧タイル×OSM 9tile=ツール健全性のみ・判定対象外)**: 全体 aligned(ゼロ位置 2件 vs 格子平均 317件、谷の深さ 99%)、ゾーン8/8 aligned、旧指標(halfW6)ゼロ位置 5.5% に対し新指標 0.1%。**整合データでは (0,0) に鋭い谷が出る**ことを確認(判別力が高い)。`docs/supplement/fit-local-transform/sumiyoshi-tool-sanity-1227.json`。
- 合成試験(fixture、`tests/fit-local-transform.test.js` 6件): 整合→aligned、20m平行移動→内部の谷として検出、実機型の平坦応答(36→31%、端)→`inconclusive-edge`、縮尺誤差0.6%→ゾーン別検出と縮尺符号の復元、検出ゾーン不足→fitted=false。既存 diagnose 系を含む 20件 pass。ずれケースの既存テストは「true にならない(false か inconclusive-edge)」へ更新。
- **未達(成功扱いしない)**: 東住吉・平野・福島・西の**実機データでの再測定は未実施**(CI から PC 資産は読めない)。原点・縮尺・回転・二重適用の原因は、実機の `fit` 結果が出るまで未確定。CI の 2025 tran 同士・旧経路の合成往復は、先行ブランチの結果(ずれ無し)と変わらない。修正前後の誤差比較は、修正対象が確定していないため出せない。本体の描画側(Cesium)の変更はしていない。
- **実機での最短確認**: 最新ブランチを別 worktree に展開 → `tools\supplement\diagnose-pc-wards.cmd` をダブルクリック → 出力 JSON の各区 `fit.global.verdict` / `fit.zoneVerdictCounts` / `fit.similarityFit` を確認。`translation-detected` が複数ゾーンで同じ向きなら平行移動、`scalePpm`/`rotationMrad` が有意なら縮尺/回転の疑い。`inconclusive-*` ならずれの証拠なし(道路元データの定義差の可能性)。

## 2026-12-27 福島 本体描画 vs 元GML経緯度(少数点・中間保存。親 87c9eaa、CI・補正なし)
- 手順(約3分で再生成): `mission79-run --ward fukushima --max-mb 700`(22秒)→`build-ward-road-layer`(道路7,970面)→`cp -al`→`verify-render-vs-lonlat --bldg-n 6 --road-n 4 --budget-min 14`(overlay なし)。補完 overlay は `run-ward-chunks`(137秒・overlay324棟)まで再生成したが、描画測定には**未投入**。
- **既存建物6棟(元GML lod0FootPrint=正解、PROJ 非経由)**: 真上は6/6 `aligned`、最尤平行移動は 0.5〜2.5m(中央値 約1.5m)で向きは一定でない。斜視は N=2/6・S=4/6 が `shift-detected`(最大 7.2m、向きは棟・方位で不揃い)。点群は屋根・壁を含み、内側率 0.3〜0.9 と低め。
- 解釈: 真上の結果は座標系の系統的ずれ(一律平行移動)を示さない。斜視の `shift-detected` は、高さ方向の標本(屋根/壁の混在、`dHeight` -3.45m の棟あり=描画屋根が期待より低い)による見かけの可能性があるが**未検証**。原因は**未特定**で、修正は入れていない(一律移動も不可)。
- 道路・補完: 標本が予算(14分)内に到達せず**未測定**。真上/斜視の比較は建物のみ。区切替後再測定は実行中/未確認。JSエラー0、404 は既知の未配置のみ。実GPU未確認。完了 0/24 不変。
- 集計: `docs/supplement/render-vs-lonlat-fukushima-1227.json`(ID・座標なし)。
- 次の最小工程: 斜視の shift が高さ標本由来かを、足元(z=0 付近)の点のみに絞った再フィットで分離する。

## 2026-12-27 福島(27103) 補完・道路の描画実測と足元/屋根帯の分離(親 81dab27、CI・実データ・headless SwiftShader=実GPUではない・loopback・本体HTML、補正なし)
開始時: 基点 81dab27。住吉対象外。本体HTML無変更・znorth-neg-v1/canonicalId/権利ゲート維持・publishable=false・採用0。再生成は429なし(mission79→道路層7,970面→`run-ward-chunks` 13/13・overlay 324棟、前回と同一母集団)。GSI水面は今回未投入。
- ハーネス改修: `verify-render-vs-lonlat.mjs` に `splitBands`(足元帯 u<=z0+1m / 屋根帯 u>=屋根-1.2m、壁中間は除外)を追加し帯別にフィット。標本順を 建物→補完→道路 に変更(道路スキャンが重く補完が枯渇するため)。テスト `tests/verify-render-vs-lonlat.test.js` 追加1件(計7件 pass、fixture)。
- **既存建物6棟(元GML正解、真上/北斜/南斜=18視点)**: 全点フィットは前回と同傾向(真上6/6 aligned、斜め 北2/6・南4/6 shift-detected)。**屋根帯**は 14/18 視点で aligned(shift 0〜2.7m)、最大でも 2.69m で、南向き最大7.21m は屋根帯では再現せず。**足元帯**は 0.2〜8.4m の shift-detected が多いが、足元帯の点は u 中央値≈0(=地表)・元輪郭内率 0.0〜0.27・輪郭外距離 p50 2.0〜6.3m で、**建物周囲の地面画素**が主と読める。輪郭へ当てると外側点に引かれて見かけのシフトが出る。よって前回の南向き最大7.21mは、**全点フィットに混ざる地面点(u<=1m)によるアーチファクトが有力**で、建物本体(屋根)の水平ずれの証拠ではない。ただし壁基部だけを分離できておらず、**高さ由来か地表の水平差かの完全な切り分けは未了**(pick 対象ID での絞り込みが必要)。
- **補完6件(高さ不明=輪郭のみ、真上/南斜)**: 真上 6/6 aligned(全点 shift 1.1〜2.5m)。南斜は 3/6 shift-detected(全点 1.58〜7.83m)、2/6 aligned、1件 no-points。屋根帯(fill z0+2.2m、隣接既存建物の屋根も含み得る)は点数 0〜71 と少なく、内側率0で shift 2.7〜4.5m と出たが、**隣接既存建物・地面の混入を除けておらず補完の位置ずれとは断定できない**。補完の自己pick/クリックは過去の標本で成功済み。
- **道路(元 tran GML)**: 真上・南斜とも本体スキャンが「Internal error」(2標本×2視点、各約2分のスキャン)で**測定できなかった**。pickTranslucentDepth 有効+広い pickPosition 走査がソフトウェアGLで CDP の限界を超えた可能性(**未確認**)。道路の描画位置整合は今回も**未測定**(道路層7,970面の同時描画は `wardVec=ready` で確認のみ)。
- **鉄道レイヤー404**: 原因確認。`build-ward-road-layer.mjs` は railways/parks を `not-built`、waterways を `source-missing` とし `railways.json` を生成しない。本体は要求して 404 になり空扱い。**ファイル未生成によるもので座標不具合ではない**(PLATEAU 2025 大阪市 lock に鉄道なし、OSM 鉄道は PC 側 45I のみ)。範囲は再生成した全区。
- JSエラー 0。完了 0/24 不変。本体の不具合は実証されず、本体修正なし。
- 未実施(合格にしない): 道路の描画実測、pick 対象ID絞り込みによる純粋フィット、補完南斜ずれの原因確定、遮蔽・欠測の区別、実GPU、wardgroups、河川、保留、lock外、正式採用。
- 集計: `docs/supplement/render-vs-lonlat-fukushima-1227b-buildings.json`(建物6)、`render-vs-lonlat-fukushima-1227c-sup-road.json`(補完6・道路2)。ID・座標なし。
- 再開点: regen → `verify-render-vs-lonlat --bldg-n 6 --sup-n 6 --road-n 2 --views nadir,oblique-S --budget-min 20`。次は scan を drillPick で対象ID一致点のみに絞り、道路は pickTranslucentDepth を外し走査密度を下げる。

## 2026-12-27 福島(27103) 道路の描画実測(低密度・pickTranslucentDepth無効)(親 effb591、CI・実データ・headless SwiftShader=実GPUではない・loopback・本体HTML、補正なし)
開始時: 基点 effb591(`origin/claude/issue-77-20261227-2027` 先頭)。住吉対象外。本体HTML無変更・znorth-neg-v1/権利ゲート維持・publishable=false・採用0。再生成は429なし不要(道路のみのため Overture 未使用): mission79(40秒)→道路層7,970面→`cp -al`。
- ハーネス: `verify-render-vs-lonlat.mjs` に `--road-div`(走査格子の分割、既定11)、`--road-translucent 0|1`(既定1)、`--road-only 1` を追加。既定動作は不変。
- 実行: `--road-only 1 --road-n 4 --road-div 5 --road-translucent 0 --views nadir,oblique-S --budget-min 9`。**前回の「Internal error」は再発せず**、4標本×2視点=8視点すべてスキャン完了(各約22秒、JSエラー0)。原因は走査密度(11分割→約500点/標本)と pickTranslucentDepth 有効の組合せによる負荷の可能性が高い(**切り分け: 密度と translucent の片方ずつの再現は未実施**)。
- 結果(元 tran GML 経緯度が正解、4標本): 真上 aligned 1・few-points 3(shift 最大1.58m)、斜め南 shift-detected 1(1.12m)・few-points 3。
- **この結果は道路位置整合の合格根拠にならない**: ①few-points が6/8(有効点 15〜25 点)。②translucent 無効時、採れた点の高さ(u)中央値は 0〜0.02m で、道路面(約1.4m)ではなく**その下の地表の深度**を読んでいる。道路は半透明で深度に書かれないため、点が「道路ID」である保証がない(`pickPosition` の深度と、最前面ID(`pick`/`drillPick`)は別物)。③走査点の約75〜85%は標本の bbox/高さ窓外として除外。したがって shift 値は地表と輪郭の重なりを見ているに近く、道路描画の位置誤差とは言えない。
- 区切替後: 先頭建物 真上 aligned・斜め北 shift-detected、先頭道路 few-points(再測定は標本が少なく判定不能)。
- 404 は既知の未配置のみ(waterways/parks/railways/towns/stations/GSI blank/sidecar)。
- 未実施(合格にしない): 道路IDに紐づく点の抽出(translucent 有効で低密度、または drillPick で対象ID一致点のみ)、真上/南北斜視の比較、既存/補完の対象ID一致点、河川中心線、実GPU、wardgroups、保留、lock外、正式採用。完了 0/24 不変。
- 集計: `docs/supplement/render-vs-lonlat-fukushima-road-1227d.json`(ID・座標なし)。
- **切り分け(同条件・同密度 `--road-div 5`、`--road-translucent 1`)**: 4視点(2標本×真上/斜め南)すべて「Internal error」(スキャン1回あたり 約2分で失敗、予算7分で2標本のみ、JSエラー0)。translucent 無効(上)は同密度で8/8完了。よって**Internal error の直接要因は `pickTranslucentDepth=true`(headless SwiftShader 上)**で、走査密度は主因ではない(密度を下げても再現)。実GPUでの挙動は未確認。集計: `docs/supplement/render-vs-lonlat-fukushima-road-1227e-translucent.json`。
- 帰結: ソフトウェアGLでは「道路面そのものの深度」を translucent 深度で取る方式が使えない。次は走査点ごとに `scene.pick`/`drillPick`(translucent無効でも可)で最前面と背後のIDを取り、**対象ID一致の画素のみ**を集め、深度(pickPosition)は別途妥当性を確認する方式にする(未実装)。

## 2026-12-27 福島(27103) 対象ID最前面画素のみの画面空間比較(`--idmatch`)(親 aa51edc、CI・実データ・headless SwiftShader=実GPUではない・loopback・本体HTML、補正なし)
開始時: 基点 aa51edc(`origin/claude/issue-77-20261227-2126`)。住吉対象外。本体HTML無変更・znorth-neg-v1/権利ゲート維持・publishable=false・採用0。再生成は 429 なし(mission79 25秒→道路7,970面→`run-ward-chunks` 69秒)。
- ハーネス(`verify-render-vs-lonlat.mjs --idmatch 1 --px-step 8`): 画面格子ごとに `scene.pick` の**最前面が対象ID**の画素だけを集め(地面・他建物・道路は除外、`pickTranslucentDepth` 無効、`pickPosition` の地表深度は不使用)、元GML/tran経緯度を**同一カメラで投影した凸包**(足元と屋根の両高さ)と画面空間で比較。ハル内で最前面が対象外の画素は `drillPick` で「背後に対象あり=遮蔽(occluded)」「対象なし=欠測(absent)」に分類(上限60画素を標本化し比例換算)。画素→m は ENU 東向き10m の投影から。テスト 3件追加(`tests/verify-render-vs-lonlat.test.js` 計10件 pass、fixture)。
- 標本(各2、真上/北斜/南斜=3視点。標本数は少ない): 
  - **既存建物2棟(対象ID一致)**: 6/6 視点 `aligned`(最尤シフト 0〜0.5m、precision 0.91〜1.0=一致画素がハル外へはみ出さない)。斜視の recall 0.33〜0.68 は低いが、未一致の大半は drillPick で「背後に自己あり=他物体が手前(遮蔽)」(occ 10〜29/hull 31〜44)で、欠測(absent)は 0。→ 前回の斜視 shift-detected は、地面・壁基部の混入を除いた建物自身の画素では**再現しなかった**。
  - **補完2件(高さ不明=輪郭のみ)**: 真上 2/2 `aligned`(0.71m・0.71m)、北斜 1 aligned/1 `occluded`、南斜 1 `occluded`/1 `few-matched`。precision は 0.4〜0.87(補完は fill(z0+2.2m)と輪郭線が別画素で、ハルの凸包とずれる画素を含み得る。未解明)。遮蔽は隣接既存建物が手前に来るためで、座標ずれの証拠ではない。
  - **道路2件(`pickTranslucentDepth` 無効)**: 3視点×2件すべて `absent-or-missing`。ハル内(14〜21画素)の drillPick は**すべて `none`(道路も地面も何も返さない)**で、対象道路IDが取れなかった=**道路の描画位置は測定できていない**(合格ではない)。原因は未確定: 面(`PerInstanceColorAppearance` translucent Primitive)が視野付近のみ `vcull` で遅延マウントされ未マウント、または translucent の pick 不可、のどちらかと推定(**未検証**)。道路の1視点スキャンは62〜114秒と重い。
- 区別: 背後=occluded、欠測/未マウント=absent、画面外=offscreen、一致画素不足=few-matched。いずれも aligned にしない。
- **本体不具合は実証されていない**ため本体修正なし。一律移動・既存資産上書きなし。JSエラー 0、404 は既知の未配置のみ。区切替後(afterSwitch)の再測定は時間のため省略(summary 未生成、行のみ保存)。完了 0/24 不変。
- 未実施(合格にしない): 道路IDの取得(vcull 無効化=`?vcull=0` での再測定、または描画直前の実頂点との比較)、標本拡大、補完 precision 低下の原因、既存建物の斜視 occluded 内訳、河川、実GPU、wardgroups、保留、lock外、正式採用。
- 集計: `docs/supplement/render-vs-lonlat-fukushima-1227f-idmatch.json`(ID・座標なし)。
- 再開点: `pip install --user uv`→`mission79-run --ward fukushima --max-mb 700`→`build-ward-road-layer ...`→`cp -al ... temp/localroot/pc23/fukushima-a1`→`run-ward-chunks --ward-code 27103 ...`→`verify-render-vs-lonlat ... --idmatch 1 --px-step 8 --bldg-n 2 --sup-n 2 --road-n 2 --budget-min 17`。次は道路のみ `?vcull=0` 相当で再測定(未実装)。

## 2026-12-28 福島(27103) 道路2標本「未測定」の原因特定: 標本が描画層に無かった(親 b0bfe15、CI・実データ・headless SwiftShader=実GPUではない・loopback・本体HTML、補正なし)
開始時: 基点 b0bfe15(`origin/claude/issue-77-20261227-2317` 先頭)。リモートの新規稼働は確認時点でなし。住吉対象外。本体HTML無変更・znorth-neg-v1/権利ゲート維持・publishable=false・採用0。再生成: mission79(福島、約40秒)→道路層7,970面→`cp -al`。
- 新規 `tools/supplement/probe-road-mount.mjs`(読取専用・匿名集計): `Primitive.prototype.update` を包み、初回 update 時に道路レイヤー(layer=roads.json)のインスタンス id と **Cesium へ渡した頂点(ECEF)** を記録(GeometryInstance は非configurableで包めず prototype 方式)。標本は元 tran GML(PROJ 非経由)。①mount(インスタンス生成) ②所属 Primitive の ready/show/属性 ③真上250mの `scene.pick`/`drillPick`(地表深度 `pickPosition` は不使用) ④投入頂点と元 GML 経緯度の最近傍距離(両方向、順序非依存)を、`?vcull=0` と既定で同一標本・同一視点で比較。頂点整合(=入力頂点)と実描画(pick)は別判定。GPU 頂点バッファの読戻しではない(RTC/float32 精度は未検証)。
- **原因(実証)**: 旧ハーネスの道路標本は tran GML の先頭から選んでいたが、builder は区 bbox+150m の外(`droppedOutside` 6,024/14,030)や地下を描画層に入れない。今回の候補 588 件のうち **559 件(95%)が描画層(roads.json 7,970面)に存在しなかった**。層に無い標本は pick できず、前回の「道路 ID が取れない(absent-or-missing)」は**本体の描画不具合ではなく標本選択の欠陥**だった。`probe-road-mount` は標本を層内 id に限定。`verify-render-vs-lonlat` にも `--layers-root` 指定時の層内限定を追加(既定動作は不変)。
- **実測(層内の道路4標本、vcull=0 / 既定 の両方)**: mount 4/4、Primitive ready・show 4/4、`scene.pick` の最前面が対象ID **4/4**(drillPick にも対象あり)、頂点整合 **aligned 4/4**(投入頂点と元 GML の最近傍距離: p90/max 0.06〜0.07m、builder の 0.1m 丸め内)、道路ポリゴン高さ 1.1m。JSエラー 0、補正なし。
- vcull の差: `vcull=0` では読込直後に 7,970 インスタンスが一括生成。既定(vcull有効)は読込直後 0 で、視点移動後に近傍のみ生成され、**4標本とも通常条件で同一視点の真上から pick 成功**(視野外へ置いたときの遅延は未測定)。`__mission45k.snapshot()` は面レイヤー(45P residency)で `res.size` 未定義の TypeError(診断関数側の既存の欠陥、描画・pick には影響なし。本体は未修正、probe 側は try で回避)。
- 範囲の限定(合格にしない): 道路標本は4件(層内全体の0.05%)、真上のみ(斜視・遮蔽は未測定)、頂点整合は「Cesium 投入頂点」までで GPU 描画後の画素位置との比較ではない、西区対照・補完輪郭/fill の precision 診断は**未実施**、実GPU未確認。道路の画面空間 idmatch(凸包比較)は今回再実行していない。完了 0/24 不変(browserAllChunks・道路整合の全区測定・河川・保留・実GPU等が未達)。
- 集計: `docs/supplement/road-mount-probe/fukushima-1228.json`(ID・座標なし)。テスト: `tests/probe-road-mount.test.js`(3件)+既存 `verify-render-vs-lonlat`(10件) pass、fail 0(fixture)。
- 再開点: `mission79-run --ward fukushima --max-mb 700`→`build-ward-road-layer --layers-out temp/layers/fukushima`(`layers/` に配置)→`cp -al`→`probe-road-mount --ward fukushima --tran temp/mission79/fukushima-work/tran --local-root temp/localroot --layers-root temp/layers --out <新規> --road-n 4`。次: 層内標本で `verify-render-vs-lonlat --road-only 1 --idmatch 1`(斜視・画面空間)、西区対照、補完輪郭/fill precision。

## 2026-12-28 道路の画面空間 idmatch(層内標本・真上/北斜/南斜)福島・西(親 b20fe5f、CI・実データ・headless SwiftShader=実GPUではない・loopback・本体HTML、補正なし)
開始時: 基点 b20fe5f。リモートに新規の稼働ブランチなし。住吉対象外。本体HTML・コード無変更(測定のみ)。znorth-neg-v1/canonicalId/権利ゲート維持・publishable=false・採用0。ゲート外の実測で、検収表のゲート・0/24 は不変。
- 手順: `mission79-run --ward <w> --max-mb 700` → `build-ward-road-layer`(福島 7,970面・西 8,786面) → `cp -al` → `verify-render-vs-lonlat --road-only 1 --idmatch 1 --px-step 8 --road-translucent 0 --layers-root temp/layers`(標本は層内のみ。層内候補は福島 29/588)。判定は「最前面 `scene.pick` が対象道路ID の画素のみ」を、元 tran GML 経緯度(PROJ 非経由)を同一カメラで投影した凸包と画面空間で比較。入力頂点の整合だけでは合格にしていない。
- **福島(3標本×3視点=9視点)**: 全て `aligned`(`measured-id`)。最尤シフト 0〜0.71m、precision 0.89〜1.0、recall 0.84〜1.0。欠測(absent)は 0〜15 画素/視点(標本0の真上で15=一部が未マウント/地面の可能性、**未区別**)。前回の「道路 ID が取れない」は標本が描画層外だったためで、層内標本では解消。
- **西(2標本×3視点=6視点)**: 全て `aligned`。シフト 0〜0.5m、precision 0.8〜0.97、recall 0.94〜1.0、absent 0〜1。
- 区切替後(afterSwitch): 福島 4視点・西 4視点とも `aligned`(西の斜視 recall 0.51 は一致画素の取りこぼしで、ずれの証拠ではないが理由は**未確認**)。
- JSエラー 0。404 は既知の未配置のみ(stations/towns/favicon/sidecar/GSI blank/waterways・parks・railways)。
- 解釈と限界(合格にしない): 標本は福島3・西2(層内の 0.05% 未満)、画面空間は 8px 格子で分解能は約0.5m。遮蔽(occluded)は今回の道路標本では 0。道路面は半透明のため、画素→最前面IDの判定は translucent 無効の pick に依存(深度は不使用)。**道路位置の系統的ずれは検出されず、本体不具合は実証されていないため修正なし**。一律移動なし。実機(PC 2024タイル×45I)の症状は未再現。
- 未実施: 補完輪郭/fill の precision 診断(時間のため。前回の補完 precision 0.4〜0.87 の原因は未解明のまま)、遮蔽の内訳、標本拡大、河川、実GPU、wardgroups、保留、lock外、正式採用。完了 0/24 不変。
- 集計: `docs/supplement/road-idmatch/fuk-1228.json`・`nishi-1228.json`(ID・座標なし。`sampleSizes` の building は road-only のため未使用)。
- 再開点: 福島は上記 mission79→build-ward-road-layer→cp -al→`verify-render-vs-lonlat ... --road-only 1 --idmatch 1 --px-step 8 --road-n 3`(約15分)。西は `--road-n 2`(約8分)。次は補完 `--sup-n` で輪郭/fill の precision を内部代表点つきで診断。

## 2026-12-28 福島(27103) 補完輪郭/fill の precision 0.4〜0.87 の原因切分けと前回報告の訂正(親 ba1559d、CI・実データ・headless SwiftShader=実GPUではない・loopback・本体HTML、補正なし)
開始時: 基点 ba1559d(`claude/issue-77-20261228-0126`)。リモートに他の新規稼働ブランチは確認せず(0026 は旧)。住吉対象外。本体HTML・補完アダプタ無変更。znorth-neg-v1/canonicalId/高さ/権利ゲート維持・publishable=false・採用0。完了 0/24 不変。

### 前回報告の訂正(JSON `road-idmatch/*.json` の再集計)
- **福島 道路の遮蔽は 0 ではなかった**: 9視点中 3視点で occludedBy>0(row1 北斜1画素、row2 真上1画素・北斜2画素)。計4画素。欠測(absent)は計35画素(row1 真上15・北斜8・南斜9 が大半。`topAmongMissing` は none/roads.json/other)。前回の「遮蔽は道路標本では 0」は誤り。判定はいずれも aligned(最大シフト0.71m)で結論は変わらないが、遮蔽・欠測ありの視点を明記する。
- **西 afterSwitch の北斜 recall 0.51 は道路ではなく kind=building**: occludedBy=27、absent=0、`topAmongMissing`={bld:27}(他の建物が手前)。道路の欠測ではなく、建物が建物に隠れた結果。西の道路(afterSwitch 含む)の recall は 0.94〜1.0、遮蔽は道路6視点中1視点(1画素)。
- 道路実測は**ゲート外**として `ward24-acceptance.md` の「道路層/河川」列に追記(標本のみ・全道路/河川は未測定)。ゲート・0/24 は不変。`ward24-acceptance.mjs` 再生成で消える手追記(福島 道路重なり保留)は手で復元済み。

### 補完 precision 低下の切分け(`verify-render-vs-lonlat --idmatch`、福島 補完6標本=高さ不明の輪郭のみ・単一部品・穴なし)
ハーネスに補完専用の内訳を追加: 一致画素を**線(Polyline)/面(fill)**に分け、凸包/実ポリゴン(非凸)/他高さのリング別に内外を数え、外側距離(px)・格子と実ポリゴンの幾何(面積/周長/一致の重複なし件数)を出す。
- **線(Polyline)で一致した画素は全標本・全視点で 0**。一致はすべて当たり判定 fill(z0+2.2m)。→ 「線幅2px+pick許容」が原因という仮説は**否定**(線は最前面にならない)。
- **真上(6標本)**: precision 0.40〜0.92(0.4/0.54/0.68/0.75/0.75/0.92)。外側画素は全て実ポリゴンから **≤2.6px(=0.6m以内)**。特に最低の標本5(0.4)は 30画素中 18 が外側だが**全て ≤0.95px**(標本5は面積1216px²・4頂点の画面軸にほぼ平行な矩形で、8px格子の列が辺上に並ぶ)。→ **辺上に載る格子点の内外判定(<1px)**と pick の±1px許容が原因で、位置ずれではない。**凸包=実ポリゴン**の標本が多く(面積一致 5/6)、凸包と実ポリゴンの違いが効いたのは 標本2(凹形、面積973 vs 凸1206)のみ。
- **斜視(北斜)**: 実ポリゴン(fill高さ)の外側は最大 7.25px(≈1.7m)。標本3(大きい建物)は fill高さのリング内57/65、**z0のリング内50/65、どちらかの高さのリング内61/65**。→ 画素の一部が z0+2.2 の面より下の位置(z0側)にも載る。fill の見かけの高さ方向(縦)の揺れで、**水平シフトの証拠はない**(真上の外側は≤0.6m)。なぜ fill 高さのリングから縦にはみ出るか(pick 許容と透視、または描画面の実高さの差)は**未特定**。
- 遮蔽: 補完6標本のうち北斜・南斜で occluded 判定が 標本1/4/5/6 に出る(隣接既存建物が手前、drillPick で背後に自己あり)。欠測(absent)は 0〜4画素。
- **結論**: 実証された本体/アダプタの欠陥はなし(コード修正なし)。precision の低さは主に**計測の格子アーチファクト(辺上<1px)**。評価は precision 単独でなく「外側距離の最大 px」「線/面の別」で行う。許容を `outside ≤ 1.5px` などの形で入れるかは未実施(基準を緩めず記録のみ)。
- 範囲の限定: 6標本・福島のみ・西は未実施。「元ソース独立投影」は overlay の逆変換(独立度は低い)。生 Overture を権利確認済みローカルで独立投影する比較は未実施。高さ既知の補完(Overture由来15件)は標本に入らず、屋根/足元の区別は未測定。実GPU未確認。
- 集計: `docs/supplement/sup-precision/fuk-sup-1228.json`(3視点)・`fuk-sup2.json`(真上+幾何)・`fuk-sup3.json`(北斜+他高さリング)。ID・座標なし。
- 再開点: `pip install --user uv`→`mission79-run --ward fukushima --max-mb 700`→`build-ward-road-layer ... --layers-out temp/layers-root/fukushima/layers`→`cp -al ... temp/localroot/pc23/fukushima-a1`→`run-ward-chunks --ward-code 27103 --release 2026-11-18.0 --quarantine-self-intersections --max-total-mb 2000`→`verify-render-vs-lonlat --ward fukushima --bldg-dir temp/mission79/fukushima-work/bldg --jsonl temp/mission79/fukushima-work/fukushima.jsonl --tran ... --local-root temp/localroot --layers-root temp/layers-root --overlay-dir temp/ward-run/ward-27103/overlay-merged --idmatch 1 --px-step 8 --bldg-n 0 --road-n 0 --sup-n 6 [--views nadir]`(約10分)。次: 西で同手順、`--px-step 4` で格子アーチファクトの確認、高さ既知の補完標本。

## 2026-12-28 lock外14メッシュの未判定を証拠で分類(基点 bdb7934)
- 方法: 公式 PLATEAU 大阪市2025 原本ZIP(1,580,421,888 B)の**中央ディレクトリだけ**を HTTP Range で読み(全体DLなし、7,152エントリ)、bldg メッシュ索引を作成。lock(270)と照合。ledger-0502 の区別 ownOutsideLock(此花8/西淀川1/淀川1/東淀川1/旭1/住之江2=14)と N03 で区ポリゴンを再計算。
- **事実**: 原本ZIPの bldg メッシュは 270 で、lock と完全一致(lockEqualsZip=true)。lock外14メッシュは**取得設定漏れではなく、原本に存在しない**。追加で取得できる「別候補版」メッシュは無い(同一2025版内)。別年度は混ぜていない。
- 分類(`tools/supplement/classify-lock-gap.mjs`、集計 `docs/supplement/lock-gap/classification-1228.json`):
  - no-ward-area(区が細片、<2ha): 7(此花3・淀川1・東淀川1・旭1・住之江1)。除外はせず未判定のまま。
  - no-overture-evidence(区内にOverture建物0=水面/空白の可能性が高い。建物0の確定ではない): 6(此花4・西淀川1・住之江1)。
  - plateau-absent-overture-present(原本に無いが区内にOverture建物あり): 1(此花51357247、区内重心2棟)。PLATEAU欠落の疑い。既存と照合できる基準が無く「新規」とは確定不可。保留・publishable=false・overlayに入れない。
  - zip-has-mesh(設定漏れ): 0。
- 未実施: 14チャンクの既存照合/補完/重複検査(既存2025が無いため照合不能。実行しても意味のある判定にならない)、他年度版(2024等)の有無確認(CKAN検索が非JSONで失敗、未確認)、24区の差分取得の再開台帳更新、ブラウザ検証。完了 0/24 不変。
- テスト: tests/classify-lock-gap.test.js 4/4 pass(fixture+集計の匿名性)。

## 2026-12-28 旭(27117)・淀川(27123)の実再生成と24区 差分取得・再開台帳(基点 4b2102e、CI・実データ・無償公開データのみ)
開始時: 基点 4b2102e(`claude/issue-77-20261228-1147` 先頭)。#75 並行のため変更は `tools/supplement`・専用テスト・`docs/supplement` に限定。住吉は台帳のみ(再実行なし)。此花の PLATEAU 原本に無いメッシュ内の2棟は保留維持(新規・overlay 不採用)。14区画(lock外メッシュ)の分類は変更せず、未判定のまま個別に分離(1チャンクの未判定で他チャンクの処理は止まらない)。実R2・課金・有料API・公開・生データ送信・既存資産上書き・権限変更なし。publishable=false・採用0。
入力: PLATEAU 大阪市2025(source-lock・lock内のみ) / Overture `2026-11-18.0`(固定) / N03 2026-01-01。環境: GitHub Actions CI(実GPUではない)。ブラウザ検証は今回未実施。

### 実測(今回 CI で区単位に再取得→変換→照合→統合)
|  区 |  チャンク |  取得(メッシュ/MB) |  時間 |  区内一意 |  既存一致 |  保留 |  暫定新規(一意) |  overlay |  重複ID/区外重心 |  隔離(棟/タイル) |
|  旭 27117 |  15/16(未判定1=lock外) |  22 / 827.9 |  約107秒 |  23,534 |  20,872 |  2,054 |  608 |  606 |  12 / 2 |  0/0 |
|  淀川 27123 |  25/26(未判定1=lock外) |  32 / 1,113.0 |  161秒 |  30,632 |  24,029 |  5,789 |  814 |  814 |  15 / 0 |  48/20 |
- 失敗 0・予算skip 0・未実行 0・converter-skip停止 0(両区)。
- **旭は過去記録と同値**(一意 23,534 / 新規 608 / overlay 606)。同一入力・同一版で再現した(取得を最初からやり直しても結果が変わらない=差分取得・再開で結果が揺れない根拠の一つ)。
- **淀川は過去記録(2026-12-17)と一致しない**: 一意の暫定新規 467→**814**、保留 15,599→**5,789**、既存一致 14,575→**24,029**(一意 30,641→30,632)。入力(PLATEAU lock・Overture 2026-11-18.0・N03)は同一で、取得失敗も無い。差の原因は、2026-12-19 の判定ロジック版更新(c597990)より前の記録であることによる**と推定**(旭など再集計済みの区は一致するため)。ただし淀川だけを旧ロジックで再現する検証は未実施で、**推定であって実証ではない**。暫定新規が増えた側の変化なので、新規は昇格せず保留・publishable=false のまま。
- 重複検査(`analyze-chunk-overlay-vs-existing`、元GML由来の既存2025輪郭との同一座標系比較、集計のみ・昇格/削除なし):
  - 旭: 15チャンク分析。重心が既存輪郭内 0 / 重なり>50% 0 / >5% **1**(`partial-overlap-shape-approximation-hold`=保留) / 0超 65 / 隣接(1m未満)244。
  - 淀川: 25チャンク分析。重心が既存輪郭内 0 / >50% 0 / >5% 0 / 0超 51 / 隣接 281。
  - 候補数(旭4,034・淀川6,229)は、チャンク別overlay(区外・隣接チャンク重複を含む)の和で、区統合overlay(606・814)と比較しない。
- 未判定のまま分離: 旭1・淀川1(いずれも lock外=原本ZIPに無い。lock-gap 分類 `lock-gap/classification-1228.json` のとおり、取得設定漏れではない)。0棟とは扱わない。

### 見つけた不具合と修正
- `run-all-wards.mjs` の `--keep-cache` は `get('keep-cache')` で値を読んでいたため、末尾に置くと無効(常にキャッシュ削除)だった。`args.includes('--keep-cache')` に修正(重複検査に GML と既存輪郭が要るため判明)。回帰テストあり。

### 24区 差分取得・再開台帳(新規 `tools/supplement/build-resume-ledger.mjs`)
- `docs/supplement/regen-0228/ward24-resume-ledger.json|md`。区ごとに **measuredThisRun(今回CI実測)/ pastRecord(保存済み過去記録・再測定ではない)/ ciFilesNow(このジョブ内の作業ファイル。ジョブ終了後は消える=persistsAfterCi=false)** を別セクションで保持。lock被覆(区メッシュ/lock外)と再開状態・再開コマンドを併記。
- 再開状態(24区): complete-chunks 14 / partial-lock-gap 10 / needs-rerun 0。partial-lock-gap=残りは lock外のみで取得では解けない。
- **再集計推奨 18区**(判定ロジック版 2026-12-19 より前の記録、または日時なしで、今回の実測が無い): 27102,27107,27108,27109,27111,27113,27114,27115,27116,27118,27119,27120,27121,27122,27124,27126,27127,27128。淀川の 467→814 のように件数が変わり得るため、これらの過去数値は現行ロジックでの値とは限らない。
- 住吉(27120)は台帳のみ(再実行しない)。此花(27104)は PLATEAU 原本に無いメッシュ内の Overture 2棟を保留として台帳に明記。
- 差分取得: `run-ward-chunks` は実在GMLのみを取得済みとみなし、欠けは再取得する(`reconcileCacheMeshes`)。区ごとの再開コマンドは台帳の `resume.command`。作業ファイルはCI終了後に残らないため、次回は取得から再実行になる(台帳は件数のみを保存)。

### 未達(合格にしない)
- 旭・淀川の本体ブラウザ描画・クリック、道路・河川整合、実GPU、保留の解決、lock外メッシュ、他22区の今回再測定、正式採用。**24区の完了は 0/24 不変。**
- テスト: `tests/build-resume-ledger.test.js` 6件 pass(fixture)。数値は実データ(CI)。
- 次: 再集計推奨区を `node tools/supplement/run-all-wards.mjs --wards <code> --quarantine-self-intersections --max-total-mb 2000 --keep-cache` で順次(1区約2〜3分)、`ward24-acceptance.mjs` への新実測の反映。

## 2026-12-28 淀川 467→814 の原因検証・旭の重なり除外・台帳基準・再集計(基点 2893dc2、CI・実データ・無償公開データのみ、実GPUではない)
開始時: 基点 2893dc2(`claude/issue-77-20261228-1220` 先頭)。変更は `tools/supplement`・専用テスト・`docs/supplement` のみ(#75 並行)。住吉は台帳のみ(再実行なし)。ブラウザ検証は今回未実施。publishable=false・採用0・実R2/課金/公開/生データ送信/資産上書きなし。完了 0/24 不変。

### 1. 淀川(27123)暫定新規 467→814 の原因(同一固定入力で判定ロジックを前後比較)
- 方法: 同一ジョブ内の同一キャッシュGML(PLATEAU2025 lock内32メッシュ)・Overture 2026-11-18.0・N03 で、(B) 継ぎ目修正前の `plateau2025-jsonl-extract.js`(`b451439^`、rectInUnion に SEAM_EPS 無し)と (A) 現行(JUDGE_VERSION `seamfix-1e-4-v1`)を実行。(A)を2回実行して再現性も確認。
- **(B 旧ロジック)= 一意 30,641 / 一致 14,575 / 保留 15,599 / 新規 467** で、2026-12-17 の過去記録と**完全一致**(旧記録が旧ロジック版の結果だったことを再現で実証)。(A 現行)= 30,632 / 24,029 / 5,789 / **814**(2回とも同値)。
- 差の理由: 旧ロジックは隣接メッシュ継ぎ目の浮動小数ずれ(~1e-12m)の極薄セルを「未被覆」と誤判定し、継ぎ目をまたぐタイルを `no-existing-coverage` で保留にしていた(保留理由 `no-existing-coverage` 14,555→4,026)。解消後、約10,500件が一致または新規へ再判定: 一致 +9,454、新規 +347。
- 誤採用の検査(`tools/supplement/compare-judge-runs.mjs`、集計のみ): 旧に無く現行だけにある候補(チャンク別overlay・重複込み 1,757)について、同チャンクの既存2025輪郭との被覆を計測 → **重なり>50% 0 / >5% 0 / >0 21 / 重心が既存輪郭内 0**。旧にあって現行に無い候補は 0(現行は旧の上位集合)。→ 増加分は既存輪郭と重ならず、継ぎ目の誤保留が解消された結果と整合。**ただし**「重ならない=本当に欠損」ではない(分棟合棟・PLATEAU未収録の別理由は未判定)。全て publishable=false・採用0・保留は昇格せず。コード修正は不要(現行が正)。集計: `docs/supplement/judge-compare/27123-1228.json`・`27123-before-after-summary-1228.json`。
- 限界: 旧ロジックの再現は 淀川のみ。分類衝突は 旧1→現行7(保守側=保留に倒す)で、増加理由は未調査。

### 2. 旭(27117)の重なり>5% 1件: 除外されていなかった→修正
- 確認: 旭の重なり>5%の候補 1 件は `partial-overlap-shape-approximation-hold`(保留推奨)だったが、**統合overlay(606棟)に残っていた**(chunk候補 3,995 中 cov>5% 1 件が merged 内)。推奨のみで表示から外す処理が無かった。
- 修正: 新規 `tools/supplement/overlap-exclude.mjs`。統合前に、同チャンクの既存2025輪郭と >5% 重なる sourceId を暫定表示から除外(保留維持・昇格/削除なし)。`run-ward-chunks.mjs` に配線、集計に `heldByExistingOverlapGt5SourceIds`・`overlapCheckMissingExistingChunks` を追加。回帰テスト `tests/overlap-exclude.test.js`(2件)。
- 実測: 旭 overlay 606→**605**、除外 1、既存輪郭が無いチャンク 0。同型の除外は 淀川 0、西淀川 0、東淀川 1、都島 1、浪速 1、生野 0。

### 3. 現行ロジック・現行除外での再集計(CI、集計のみ。過去値は `wards/*.before-*.json` に退避済みの旧値と別)
|  区 |  チャンク |  過去記録(旧ロジック) 一意/一致/保留/新規 |  今回(現行) 一意/一致/保留/新規 |  overlay |  重複ID/区外 |
|  西淀川 27113 |  24/25(lock外1) |  22,776/16,040/6,029/707 |  22,776/19,991/1,676/**1,109** |  1,109 |  25/0 |
|  東淀川 27114 |  24/25(lock外1) |  32,362/20,076/11,547/739 |  32,362/28,362/2,957/**1,043** |  1,043 |  27/0 |
|  都島 27102 |  **14/14**(過去13/14) |  16,331/9,943/6,134/254 |  16,331/14,528/1,365/**438** |  436 |  10/1 |
|  浪速 27111 |  **10/10**(過去8/10) |  9,285/5,716/3,405/164 |  9,408/8,418/695/**295** |  294 |  1/0 |
|  生野 27116 |  **15/15**(過去14/15) |  40,739/12,318/27,974/447 |  40,746/20,333/19,680/**733** |  733 |  12/0 |
- 西淀川・東淀川は淀川と同型(`no-existing-coverage` が 4,965→419、9,989→801)。**過去値との差は旧ロジックの継ぎ目バグの残骸**で、固定入力の前後比較は淀川のみ。
- 都島・浪速・生野は lock内メッシュのみなのに過去記録で未判定が残っていた(継ぎ目バグの残骸)。**現行で全チャンク完了(未判定0)**。lock外が原因ではなかったことの実測。
- 西淀川・東淀川は `--keep-cache` 無しで再集計したため、事後の重複再検査は未実施(集計時の除外件数のみ)。新規の増加分の既存輪郭との重なり検査は 淀川のみ実施。
- 全て publishable=false・採用0・高さ不明のまま。保留は昇格していない。

### 4. 台帳の基準(`docs/supplement/regen-0228/ward24-resume-ledger-c.json|md`)
- **完了(complete-chunks)**: 全チャンクが done、未判定・converter-skip停止・失敗・予算skip・未実行が0。
- **部分(partial-lock-gap)**: 残りが未判定のみで、取得失敗・変換停止ではない。この「部分」を2種に分ける:
  - **A 恒久の不足(区の PLATEAU 2025 メッシュが lock/原本ZIPに無い)**: 此花(8)、西淀川(1)、東淀川(1)、旭(1)、淀川(1)、住之江(2)=**6区**。取得では解けず、別版・別年度は混ぜない。0棟とは扱わない。
  - **B 再集計で解ける疑い(lock外0なのに未判定が残る)**: 都島・浪速・生野・住吉=4区。今回、都島・浪速・生野は再集計で未判定0になった(上表)。**住吉は指示により再実行せず台帳のみ**(未判定1が継ぎ目バグの残骸かは未確認)。
- 今回の再集計後の台帳: 完了(complete-chunks)と部分の件数は台帳 md を参照(都島・浪速・生野が完了側へ移動し、台帳は 完了17 / 部分7(A 6区+住吉)に更新)。過去値(pastRecord)は判定ロジック版 2026-12-19 より前の記録なら `recountRecommended`。
- 未再集計で再集計推奨(旧ロジックの可能性): 台帳の recountRecommended 一覧。

### 未達
- 淀川以外の区の「旧ロジックを同一入力で再現する前後比較」、増加した新規の分棟合棟・PLATEAU欠落の判別、ブラウザ描画・クリック、道路河川整合、実GPU、正式採用、lock外メッシュ(A の6区)。住吉の再集計。
- 再開点: `node tools/supplement/run-all-wards.mjs --wards <code> --quarantine-self-intersections --max-total-mb 2000 --keep-cache --force`(1区約2〜3分)。前後比較は `compare-judge-runs.mjs --before <旧ロジックの ward-run> --after <現行の ward-run>`。

## 2026-12-28 再集計推奨12区を現行ロジックで実再生成(基点 313373f、CI・実データ・無償公開データのみ、実GPUではない)
開始時: 基点 313373f。変更は `tools/supplement/run-all-wards.mjs`・`tests/run-all-wards-anonymize.test.js`・`docs/supplement` のみ(#75 並行)。住吉(27120)は台帳のみ(再実行なし)。入力固定: PLATEAU 大阪市2025(source-lock・lock内のみ) / Overture `2026-11-18.0` / N03 2026-01-01。自己交差の隔離あり。publishable=false・採用0・高さ不明のまま・保留は昇格なし。実R2/課金/有料API/公開/生データ送信/資産上書き/権限変更なし。ブラウザ検証は今回未実施。完了 0/24 不変。

### 変更
- `run-all-wards.mjs`: 集計に `judgeVersion` を記録。`--recount-judge`(判定版が現行と異なる/記録なし、または重なり除外キー無しの旧記録を、完了済みでも再実行し旧値を `<区>.before-judge.json` へ退避)と `--force`(無条件再実行)を追加。区ごとに集計を保存するため、失敗した区から再開できる(完了済みはスキップ)。回帰テスト1件追加(4/4 pass、fixture)。
- 重なり>5% 除外(`overlap-exclude`)が通常の統合経路に効くことを確認: `run-ward-chunks.mjs` の区統合(チャンク分類の除外集合に `overlapHeld` を合流してから `mergeBuildings`)に配線済みで、今回の12区のうち9区で `heldByExistingOverlapGt5SourceIds` が実際に 1〜2 件を暫定表示から除外した(修正は不要)。overlay = 一意の新規 − 区外重心 − 除外(例: 天王寺 426−1−1=424、東成 502−1=501)。

### 実測(CI、全12区 チャンク完了=全て done、失敗0・未判定0・converter-skip停止0)
|  区 |  チャンク |  前(一意/一致/保留/新規) |  今回(一意/一致/保留/新規) |  overlay |  重複ID/区外 |  重なり>5%除外 |  跨ぎ保留除外 |  分類衝突 |
|---|---|---|---|---|---|---|---|---|
|  港 27107 |  16/16 |  14521/9468/4780/273 |  14521/13041/1049/431 |  431 |  16 / 0 |  0 |  0 |  1 |
|  大正 27108 |  20/20 |  15840/11993/3343/504 |  15840/14360/829/651 |  651 |  13 / 0 |  0 |  0 |  2 |
|  天王寺 27109 |  13/13 |  13278/5143/7918/217 |  13278/11733/1119/426 |  424 |  8 / 1 |  1 |  3 |  38 |
|  東成 27115 |  11/11 |  21844/12294/9128/422 |  21844/14869/6473/502 |  501 |  12 / 0 |  1 |  1 |  1 |
|  城東 27118 |  16/16 |  28120/15690/11844/586 |  28120/22977/4295/848 |  846 |  19 / 2 |  1 |  2 |  8 |
|  阿倍野 27119 |  14/14 |  24463/15160/8899/404 |  24463/17468/6533/462 |  461 |  16 / 0 |  2 |  2 |  19 |
|  東住吉 27121 |  20/20 |  — |  38427/20099/17527/801 |  799 |  17 / 2 |  0 |  0 |  74 |
|  西成 27122 |  14/14 |  27828/10463/16967/398 |  27828/16803/10279/746 |  746 |  20 / 0 |  0 |  0 |  1 |
|  鶴見 27124 |  17/17 |  23356/16906/5609/841 |  23356/19822/2584/950 |  946 |  16 / 2 |  2 |  4 |  11 |
|  平野 27126 |  25/25 |  47104/9671/36252/1181 |  47104/12257/33419/1428 |  1414 |  28 / 17 |  1 |  1 |  2 |
|  北 27127 |  20/20 |  18170/15038/2527/605 |  18166/16092/1391/683 |  682 |  15 / 0 |  1 |  2 |  7 |
|  中央 27128 |  19/19 |  18085/15513/2015/557 |  18085/16114/1358/613 |  612 |  11 / 0 |  2 |  4 |  24 |

- 「前」は各区の `.before-judge.json`/`.before-recount.json`(旧ロジックの過去記録)。東住吉は過去記録ファイルが無く、報告値(2026-12-16: 一意38,427/一致14,581/保留23,202/新規644)と比べると新規 644→801、一致 14,581→20,099、保留 23,202→17,527。
- 全区で「新規」が増え「保留」が減った(継ぎ目誤保留の解消と整合。淀川の固定入力前後比較と同型)。**ただし固定入力の前後比較をしたのは淀川のみ**で、今回の12区は旧ロジックの同一入力再現も、増加分の既存輪郭との重なり検査(`analyze-chunk-overlay-vs-existing`)も未実施。増加分を「本当の欠損」とは言えない(分棟合棟・PLATEAU未収録は未判定)。
- 北は一意が 18,170→18,166 と微減(4件)。原因は未調査。
- 重複ID・区外重心・重なり>5%除外・分類衝突は区統合の内訳。区外重心・重複ID・除外は暫定表示から外れ、保留・新規のどちらにも昇格していない。分類衝突は保守側(保留)に倒す。天王寺38・東住吉74・中央24・阿倍野19は衝突が多く、原因は未調査。
- 平野: overlay 1,414 / 一意新規 1,428。差14 = 区外重心13(前回までと同型)＋重なり除外1。区外分類のまま維持し採用しない。

### 未達(合格にしない)
- 12区の本体ブラウザ描画・クリック、道路河川整合、既存建物との重複計測(今回分)、実GPU、保留の解決、lock外メッシュ(A区分の6区)、正式採用。分類衝突の多い区の原因。
- 残る再集計推奨は住吉(台帳のみ)。台帳(`build-resume-ledger.mjs`)・検収表の再生成は今回未実施(次回)。
- 再開: `node tools/supplement/run-all-wards.mjs --wards <code,...> --quarantine-self-intersections --max-total-mb 2000 --recount-judge`(1区約2〜4分、集計は区ごとに保存)。

## 2026-12-28 東住吉・平野の旧/現行 固定入力比較と検収表の旧版証跡明記(基点 ff4b8c1、CI・実データ・無償公開データのみ、実GPUではない)
入力固定: PLATEAU 大阪市2025(lock内) / Overture `2026-11-18.0` / N03 2026-01-01。変更は `tools/supplement`・`tests`・`docs/supplement` のみ(共通 `verify-ward-same-scene` は未変更、#75 非干渉)。住吉は台帳のみ。ブラウザ検証は今回未実施(福島・西の道路画面空間ID照合/水面GSI WAの小バッチは未着手)。publishable=false・採用0・保留昇格なし。完了 0/24 不変。

### 1. 台帳・検収表の再生成(`docs/supplement/regen-1228b/ledger.*`, `acceptance.md`)
- 台帳: 完了(complete-chunks)17 / 部分(partial-lock-gap)7、再集計推奨は住吉のみ。
- 検収表: 測定時 overlay 棟数が現行集計と違う標本は「【旧版証跡】…現行候補のクリック合格には使えない」と明記(7区: 北605→682、中央557→612、港273→431、大正504→651、城東584→846、平野1168→1414、西成398→746)。旧版クリック証跡は現行候補には流用しない。回帰テスト追加(配線、15/15 pass)。

### 2. 旧/現行 固定入力比較(同一キャッシュ入力、`b451439^` の抽出器=旧 vs 現行)
|  区 |  旧ロジック 一意/一致/保留/新規 | 過去記録との一致 |  現行 一意/一致/保留/新規 |  overlay 旧→現行 |
|---|---|---|---|---|
|  東住吉 27121 |  38427/14581/23202/**644** |  過去報告値と**完全一致**(旧記録=旧ロジック版を再現) |  38427/20099/17527/**801** |  642→799 |
|  平野 27126 |  47104/9671/36252/**1181** |  過去記録と**完全一致** |  47104/12257/33419/**1428** |  1167→1414 |
- 平野の旧ロジック初回は Overture HTTP 429 で 0/25 停止(失敗として記録、回避せず待機後に再実行して 25/25)。
- **増加分の既存輪郭との重なり検査**(`compare-judge-runs.mjs`、現行のみに現れた暫定新規): 東住吉 +401 / 平野 +292。全て理由コード `no-overlap`。重なり>50% は 0、>5% は 0、>0 は 11(東住吉)/4(平野)、重なり0 は 390/288。重心が既存輪郭内 0、既存データ無し 0。旧のみに現れたものは 0(旧→現行で消えた新規なし)。
- 解釈: 増加は継ぎ目誤保留(`no-existing-coverage` 8,077→28 など)の解消と整合し、増加分に既存輪郭と重なるものは無かった。ただし**「本当の欠損」とは言えない**(分棟合棟・PLATEAU未収録・Overture側の位置差は未判定。重なり0=既存に無い位置、であって存在証明ではない)。全て高さ不明・publishable=false。
- **分類衝突は保留維持**: 東住吉 旧1→現行74、平野 旧1→現行2。衝突IDは保守側(保留)に倒す現行処理のまま、昇格なし。衝突が増えた原因は未調査。
- 集計: `regen-1228b/27121-{before,after}.json`、`27126-{before,after}.json`、`*-judge-compare.json`(ID・座標・形状なし)。

### 3. 北(27127)一意 18170→18166 の微減
- 旧記録(2026-12-16、判定版なし)と現行(2026-12-28、seamfix)で、一意数のみ-4(一致+1,054、保留-1,136、新規+78)。**原因は未特定**(同一入力での旧/現行再現は未実施。一意数は判定ロジックではなく候補の取得・区内判定側に依存するはずだが、検証していない)。

### 未達(合格にしない)
- 福島・西の道路画面空間ID照合の追加小バッチ(真上・斜視)、水面GSI WAの未測定範囲、北の微減原因、増加候補の分棟合棟・欠落判別、全区の本体描画・クリック再測定(旧版証跡は上記7区で現行に流用不可)、実GPU、河川、保留の解決、lock外(A区分6区)、正式採用。
- 再開: `node tools/supplement/run-all-wards.mjs --wards <code> --quarantine-self-intersections --max-total-mb 2000 --keep-cache --force`(1区約3分、Overture 429 時は待機して再試行)。

## 2026-12-28 平野(27126)現行 overlay 1,414棟の本体Chrome検査・第1バッチ(基点 6f91338、CI・実データ・無償公開データのみ、headless SwiftShader＝実GPUではない)
入力固定: PLATEAU 大阪市2025(lock内、26メッシュ) / Overture `2026-11-18.0` / N03 2026-01-01。自己交差の隔離あり。旧版クリック証跡は流用せず、現行ロジックで再生成した overlay に対してのみ検査。共通 `verify-ward-same-scene` は未変更(#75 非干渉)。住吉は台帳のみ。publishable=false・採用0・高さ不明・保留昇格なし。完了 0/24 不変。

### 再生成(現行候補の再現)
- `mission79-run --ward hirano --max-mb 1000`(既定700は inflated 837MB で停止するため引上げ。41秒)→道路層(19,822面、重心in道路 0.11%)→`cp -al`→`run-ward-chunks --ward-code 27126`(157秒、25/25完了)。
- 一意 47,104 / 一致 12,257 / 保留 33,419 / 新規 1,428 / **overlay 1,414**(区外重心13・重なり>5%除外1。重複ID28)。前回(12-28 現行集計)と**同値**で再現。

### 本体Chrome 第1バッチ(`run-click-batches --slice 25 --point interior --control --persist-probe --layers-root`、28分で打切り)
- 検査済みチャンク 3/25 を完全検査(51357405: 29/29、51357413: 37/37、51357414: 29/29)、51357415 は 25/50 で途中(25〜50区間は ETIMEDOUT、同一チャンクは繰り返さず次へ)。
- 標本 **120 / 1,414**(8.5%)。実クリック 120、**ID一致 120、パネル(補完建物表示) 120**。`scene.pick` で補完として取得できたのは 116、**pickMiss 4**(クリック自体は成功し ID 一致。遮蔽/pick 精度の分類は未実施)。notClicked 0、idMismatch 0。
- 未検査 1,294棟(21チャンク未実行+1チャンク残り)。**全候補の合格ではない**。タイムアウト1(51357415 の候補25〜50)はソフトウェアGL負荷と推定、機能不具合とは区別するが原因は未確認。
- 欠測・遮蔽の分類(`pickMiss` 4件の既存遮蔽/凹形状別)は今回未実施。集計 `docs/supplement/browser/27126-1228a.json`、`batches-27126-1228a/`(匿名集計のみ)。

### 未達・再開
- 平野の残り 22 チャンク、西成・港(余力分)は未実施。実GPU、河川、保留、lock外、正式採用も未達。
- 再開(完了チャンク/区間はスキップ): 再生成(`pip install --user uv`→`mission79-run --ward hirano --max-mb 1000`→`build-ward-road-layer --ward hirano --tran temp/mission79/hirano-work/tran --ward-dir temp/mission79/hirano-2025 --layers-out temp/layers-root/hirano/layers`→`cp -al temp/mission79/hirano-2025 temp/localroot/pc23/hirano-a1`→`run-ward-chunks --ward-code 27126 --release 2026-11-18.0 --quarantine-self-intersections --max-total-mb 2000`)→`run-click-batches` を同じ `--batch-dir` と新規 `--agg-out` で再実行(`--layers-root` 必須)。

## 2026-12-28 福島・西 道路の画面空間ID照合(標本拡大)＋GSI WA水面 真上/斜視小バッチ＋平野 検収表同期(基点 c375f91、CI・実データ・無償公開データのみ・headless SwiftShader＝実GPUではない・loopback・本体HTML、補正なし)
入力固定: PLATEAU 大阪市2025(lock内) / GSI optimal_bvmap-v1 z16 WA(水域面。河川中心線ではない) / N03。住吉は対象・対照外(台帳のみ)。本体HTML・共通 `verify-ward-same-scene`(#75)は未変更。znorth-neg-v1・canonicalId・高さ不明・publishable=false・採用0・保留昇格なし不変。完了 0/24 不変。

### 1. 平野(27126) 現行1,414棟の検収表同期(`a8c2616`)
- `ward24-acceptance.mjs` に、`docs/supplement/browser/<区>-<MMDD><a-z>.json`(population/perChunk/untestedCandidates付き)を読む経路を追加。区ごとに辞書順最新1件のみ採用(同一 batch-dir 再開の累計を足し合わせて重複計上しないため)。
- 平野の表示: 【現行overlay 1,414棟・標本のみ】全チャンク検査済み3/25・**検査120・ID一致120・パネル120・pickMiss4**(クリックは成功、scene.pick で補完を取れず。分類未実施)・idMismatch0・notClicked0・**未検査1,294棟**。旧版証跡(測定時overlay 1,168棟、ID一致68/70)は別ラベルのまま残し、現行候補の合格には使わない。ゲート・完了判定は不変。回帰テスト `tests/ward24-acceptance-current-batch.test.js`(1件)。
- 平野のタイムアウト区間(51357415 の候補25〜50 等)の小分割再開は**今回未実施**(福島・西の測定に時間を使った)。

### 2. 道路の画面空間ID照合(層内標本を拡大。`road-idmatch/fuk-1228b.json`・`nishi-1228b.json`)
再生成(mission79 福島/西 各約1分)→道路層(福島7,970面・西8,786面、重心in道路 0.34%/0.55%=前回と同値)→GSI水面(67/77面)→`verify-render-vs-lonlat --road-only 1 --idmatch 1 --px-step 8 --road-translucent 0`(各約25分、並列2本)。判定は「最前面 pick が対象道路ID の画素」と、元 tran GML 経緯度を同一カメラで投影した凸包の画面空間比較(PROJ 非経由)。
- **福島**: 道路6標本×3視点(真上/北斜/南斜)=18視点。aligned **16**、`few-matched` **2**(標本2の北斜・南斜: 凸包内一致画素が10〜11と少なく判定不能。precision 0.91、recall 0.91〜1.0、最尤シフト 0〜0.71m で**ずれの兆候はない**が、画素数不足のため aligned とは言わない)。最大シフト 0.71m、precision 最小 0.79、recall 最小 0.91。欠測(absent)合計10画素、遮蔽(occluded)0。
- **西**: 道路5標本×3視点=15視点、**全 aligned**。最大シフト 0.71m、precision 最小 0.77、recall 最小 0.85。欠測6画素、遮蔽 6(`bld`=建物が道路を覆う)。
- 区切替後(afterSwitch): 両区とも道路・建物とも aligned(西の北斜の建物 recall 0.51 は 27画素が他建物に遮蔽されたため=ずれではない)。JSエラー0。
- 前回(福島3・西2標本)から福島 +3・西 +3 標本。それでも層内の 0.1% 未満の標本で、**道路位置を全域で証明したものではない**。8px格子(約0.5m分解能)。**平行移動・回転を示す差なし。本体の不具合は実証されず修正なし・一律移動なし**。PC 2024タイル×45I は未再現。
- 旧集計(`fuk-1228.json`/`nishi-1228.json`)は残置。検収表の道路欄は辞書順で新しい `*-1228b` を参照する。

### 3. GSI WA 水面×建物の真上/斜視小バッチ(`water-scene/27103-1228b.json`・`27106-1228b.json`。水面層は本体の既存区別レイヤー経路 `waterways.json` kind:area)
標本=重心が水面内の建物 + 水面縁50m以内(重心は水面外)。足元(h=0)と最寄り水面縁を投影し、画面距離/(px/m)と実距離の差、屋根pickのID一致を記録。
|  区 |  標本(水面内/50m以内) |  真上 pick / ID一致 |  真上 足元−水面縁差 p50 / 最大 |  斜め45° ID一致 |  斜め45° 差 p50 / 最大(高さ視差含む参考) |
|---|---|---|---|---|---|
|  福島 |  20(10/10。水面内の全数10) |  19 / **19**(inWater 10/10, near50 9/9。1件は pick 自体が他物) |  0 / 0.07m |  17/20 |  −1.14m / 16.86m |
|  西 |  14(4/10。水面内の全数4) |  14 / **14** |  0 / 0.09m |  13/14 |  −1.04m / 15.96m |
- 不一致の分類: 斜め45°の ID不一致は全て `roof-occlusion-by-taller-neighbor`(自建物は drillPick に含まれ、高さ+5.4〜29.9m の隣接建物の屋根が手前。高さ視差)=福島2・西1。福島の `covered-by-non-building-layer` 1件(真上・斜め各1。**同一標本と推定、未確認**)は、自建物は drillPick にあるが最前面が建物以外。これまでの診断で最前面の非建物は施設POIマーカーだったが、今回の標本ではPOI/水面の別は**未区別**。
- 水面の位置: 真上の足元−水面縁差は最大0.09m以内=画面投影上、水面層と建物の相対位置は一致。**GSI WA 自体の位置精度は未検証**(水域面で中心線ではない。河川整合ゲートは未測定維持)。斜視の差は高さ視差・縦縮みを含む参考値で位置ずれの判定には使わない。
- 標本は福島20(水面内は全数10)・西14(水面内は全数4)。near50 は福島632・西1,033棟中の10件ずつで、近傍全体の網羅ではない。

### 4. 西の水面ID不一致1件(以前の 真上 9/10)の診断(`water-scene/27106-lowconf-1228b.json`)
- 前回と同条件(10標本)で**同一値を再現**(決定的): nadir 9/10。不一致は near50 の1件のみ(水面内ではない)。
- 自建物は 9.4m²・直径4.4m・高さ3m(4頂点)。pick は 271.4m 離れた別建物(面積5,807m²・最大径524m・高さ8.9m)を返した。再pick5回は5/5が自建物(`repick.self=5`)、drillPick では自建物が2番目(index1/長さ2)。
- 分類は `hit-outside-picked-footprint`: ray命中点(自建物上, 高さ0)は picked 建物の輪郭から137m外。カバレッジ走査(576点)で picked ID が輪郭外8m超で当たる点は0=picked ID の描画メッシュが輪郭を大きく越えて広がっている証拠は得られなかった。
- 結論(**原因は未確定**): 位置ずれの証拠なし(自建物の ray 命中は自輪郭内)。初回pickだけ最前面が他IDになる現象で、再pickでは解消する。巨大な picked 輪郭(524m)の描画/ID対応の疑いはあるが**実証していないため修正せず**(一律移動・補正なし)。水面とは無関係(標本は水面外・drillPick に水面なし)。
- 次の最小実験: picked 側の巨大建物の輪郭(凹形状/複合形状)と頂点数を匿名集計で確認し、タイル内のID↔メッシュ対応(feature id の振り先)を検証する。

### 未達(合格にしない)
- 道路の全域・全標本での画面空間照合、福島の `few-matched` 2視点の再測定(より大きい標本点または近接視点)、斜視の遮蔽内訳の拡大、河川中心線(ソースなし・未測定)、GSI WA 自体の位置精度、実GPU、wardgroups、補完×水面の独立測定、平野の残り22チャンクとタイムアウト区間、保留、lock外、正式採用。
- 再開(福島):`pip install --user uv`→`mission79-run --ward fukushima --max-mb 700`→`build-ward-road-layer --ward fukushima --tran temp/mission79/fukushima-work/tran --ward-dir temp/mission79/fukushima-2025 --layers-out temp/layers/fukushima/layers`→`measure-ward-water-alignment --ward fukushima --ward-dir temp/mission79/fukushima-2025 --layers-out temp/layers/fukushima/layers`→`cp -al temp/mission79/fukushima-2025 temp/localroot/pc23/fukushima-a1`→`verify-render-vs-lonlat --ward fukushima --bldg-dir temp/mission79/fukushima-work/bldg --jsonl temp/mission79/fukushima-work/fukushima.jsonl --tran temp/mission79/fukushima-work/tran --local-root temp/localroot --layers-root temp/layers --road-only 1 --idmatch 1 --px-step 8 --road-translucent 0 --road-n 6 --budget-min 24 --out <新規>`、水面は `measure-water-building-scene --ward fukushima --local-root temp/localroot --layers-root temp/layers --ward-dir temp/mission79/fukushima-2025 --n-in 14 --n-near 10 --out <新規>`。西は ward 名を nishi に(road-n 5、lowconf は `diagnose-lowconf-pick --jsonl temp/mission79/nishi-work/nishi.jsonl`)。

## 2026-12-28 平野(27126)現行1,414棟の本体Chrome検査 第2バッチ(基点 64d8647、CI・実データ・無償公開データのみ、headless SwiftShader＝実GPUではない)
入力固定: PLATEAU 大阪市2025(lock内、26メッシュ) / Overture `2026-11-18.0` / N03。自己交差の隔離あり。共通 `verify-ward-same-scene` は未変更(#75 非干渉)。publishable=false・採用0・高さ不明・保留昇格なし。完了 0/24 不変。

### 版・範囲の照合(前回120件を流用してよいかの確認)
- 現行ロジックで overlay を再生成(`mission79-run --max-mb 1000`→道路層→`run-ward-chunks`、159秒)。**overlay 1,414棟・一意新規1,428で前回と同値**。チャンクごとの候補数も前回バッチと一致(51357405=29、51357413=37、51357414=29、51357415=50)。母数・チャンク割当が同一のため、前回の完了チャンク区間(51357405/13/14 と 51357415 の0〜25)を現行版として引き継いだ。旧版(overlay 1,168棟)の証跡は流用していない。

### 実装(`tools/lib/range-split.js`・`tools/supplement/run-click-batches.mjs`)
- 未カバー区間の穴埋め再開(従来は先頭からの連続区間のみ)、`--batch-timeout-min`、失敗(ETIMEDOUT等)区間の**自動二分割**(最小幅`--min-split`既定3。成功した部分結果は保持、最小幅で失敗した区間は `failedRanges` に記録し次へ、同一チャンクで2区間失敗したら打切り)。回帰テスト `tests/range-split.test.js`(+既存 click-batches 系、15/15 pass)。

### 本体Chrome 第2バッチ(`--slice 10 --point interior --control --persist-probe --layers-root`、22分枠)
- 累計(第1バッチ120を含む、重複計上なし): 標本 **197 / 1,414**(13.9%)、実クリック197、**ID一致197、パネル197**、`scene.pick` で補完取得 190 → **pickMiss 7**(クリックは成功しID一致。pick と ID一致・パネルは別集計。遮蔽/凹形状の分類は今回未実施)、notClicked 0、idMismatch 0。**未検査 1,217棟**。
- チャンク別: 完全検査 5/25(51357405: 29、51357413: 37、51357414: 29、**51357415: 50(前回タイムアウト区間25〜50を10件ずつで完了、ETIMEDOUTなし)**、51357416: 22)。51357423 は 30/43 で途中。
- 失敗: 51357423 の候補30〜40が ETIMEDOUT(6分、ソフトウェアGL負荷と推定、機能不具合とは断定しない)。自動二分割 1回(結果の子区間は予算切れ前の分のみ)。最小幅失敗(failedRanges)は 0。
- 集計: `docs/supplement/browser/27126-1228b.json`、`batches-27126-1228b/`(匿名のみ)。検収表は同ファイル(辞書順最新)を採用=標本のみ・未検査併記。

### 未達(合格にしない)
- 平野の未検査 1,217棟(20チャンク+51357423 の残り)、既存の pickMiss(前回4+今回3=計7)の原因分類、実GPU、河川、保留、lock外、正式採用。標本の成功を全候補の合格とはしない。
- 再開: 同じ `--batch-dir`(`batches-27126-1228b` をコピー)と新規 `--agg-out` で `run-click-batches ... --slice 10 --batch-timeout-min 6` を再実行(完了区間はスキップ、失敗区間は再び未カバーとして再試行)。

## 2026-12-28 福島 道路few-matched 2視点の再測定 + 西の巨大建物ID誤取得の診断(基点 2fb7929、CI・実データ・無償公開データのみ・headless SwiftShader＝実GPUではない・loopback・本体HTML、補正なし)
開始時に他の実装稼働を確認: `claude/issue-77-*` の最新は 2fb7929(1823)のみで競合なし。#75共通ツール・本体HTMLは未変更。住吉は対象外。znorth-neg-v1・canonicalId・高さ不明・publishable=false・採用0・保留昇格なし不変。完了 0/24 不変。

### 1. 福島 道路標本2(以前 北斜・南斜が few-matched)の再測定(`road-idmatch/fuk-1228c.json`・`fuk-1228d.json`(真上px4のエラー記録)・`fuk-1228e.json`)
- 追加: `verify-render-vs-lonlat.mjs --road-keep <idx,..>`(同じ --road-n で選んだ標本のうち指定indexのみ)。再生成した同一入力(福島道路7,970面・重心in道路0.34%、前回と同値)。
- **px-step 4**: 北斜 aligned(凸包内一致 41/43画素・recall 0.95・precision 0.91・最大シフト0m)、南斜 aligned(41/43・0.95・0.93・0m)。以前は凸包内一致10〜11画素で few-matched だったが、解像度を上げ判定に必要な画素数を確保できた。
- 真上は px-step 4 で走査が120秒上限に達し `Internal error`(2回再現、記録は1228c/d。負荷か機能不具合か未分類)。**px-step 6** で aligned(27/27・recall 1.0・precision 0.96・シフト0m)。解像度が視点で異なる(4/4/6)ため同一解像度の比較ではない。
- 結論: 標本2は3視点とも aligned、平行移動・回転を示す差なし。標本は福島道路の1面で全域の証明ではない。本体の不具合は実証されず、修正なし・一律移動なし。区切替後(afterSwitch)は今回中断のため未取得(前回値を維持)。

### 2. 西 水面近傍の巨大建物ID誤取得(`water-scene/27106-lowconf-1228c.json`・`27106-largefp-1228c.json`)
- 再現: 前回と同条件で同一値(真上 pick10・ID一致8、不一致2は共に near50)。1件目: 自建物(9.4m²)でなく最大径524m・面積5,807m²の建物がpickされ、ray命中点は picked 輪郭の137m外、再pick5回は5/5が自建物、coverageProbe(576点)で picked ID が輪郭外8m超で当たる点は0(最大0.4m)。2件目: 高さ48.2m・最大径42mの近傍建物(命中点は輪郭の1.7m外)。
- 新規 `analyze-large-footprint-tiles.mjs`(匿名集計): 西jsonl 42,060棟中、最大径>200mは13棟。うち**区内tilesetに載るのは4棟、9棟は区外**(描画対象外)。頂点数>20が9、凹度(面積/凸包)<0.5が5・≥0.5が8、全て高さ値あり。ids/ の同一IDが複数 g_* に載るのはLOD階層の仕様(重複不具合ではない)。
- 結論(**原因は未確定**): 描画メッシュが輪郭より広がる証拠なし(最大0.4m)、位置ずれの証拠なし。初回pickのみ最前面が他IDで再pickは自建物、が決定的に再現するだけ。区内の巨大4棟とpick建物の直接照合、タイルID↔feature対応は未実施。**修正なし**。次の最小実験: 区内の巨大4棟のタイル内feature id割当と、初回pick時のタイルロード/LOD切替状態の記録。

### 3. 平野 51357423 の残り13棟
**未実施**(時間を福島・西に使った)。検収表は変更なし: 現行 197/1,414・ID一致197・pickMiss7・未検査1,217(重複計上なし)。再開手順は前節の再開欄のとおり。

### 未達(合格にしない)
福島道路の全域・afterSwitch、実GPU、河川中心線、GSI WA位置精度、西の巨大建物ID対応の確定、平野残り、保留、lock外、正式採用。テスト `tests/analyze-large-footprint-tiles.test.js` 1件 pass(fixture)。上の数値は実データ(CI)。

## 2026-12-29 西 巨大4棟の feature ID 割当(基点 a518169、CI・実データ・無償公開データのみ・補正なし)
開始時に Actions/リモートを確認: `claude/issue-77-*` の最新は a518169(20261228-2326)で競合・重複なし。#75共通ツール・本体HTMLは未変更、住吉は台帳のみ。完了 0/24 不変、publishable=false・採用0。
### 1. 区内巨大4棟の feature ID 割当(`water-scene/27106-featureids-1229.json`、新規 `analyze-large-feature-ids.mjs`)
- 西を mission79 で再生成し、tiles/ と lod/ の全34 GLB を読んだ。`EXT_mesh_features(_FEATURE_ID_0)` の宣言件数と propertyTable 件数の不一致 0、非整数の feature ID 0、範囲外 0。
- 最大径>200m は jsonl 13棟中、区内 tileset に載るのは 4棟(前回と同じ)。4棟とも tiles/ と lod/ の両方に feature として存在し、頂点に割り当てられた水平外接径は元輪郭の最大径の 1.00〜1.41 倍(外接矩形の対角は最大径の最大√2倍まで膨らむため、輪郭より広がる証拠にならない)。
- 外接径>200m の feature 10件のうち、巨大リスト外が2件。最大径141〜200mの建物が25棟あり外接矩形の対角で超えたものと推定(**未確認**)。
- 結論: タイルの feature ID 割当(ID↔頂点)に不整合は検出されず、**修正なし**。初回pick誤IDの原因は静的割当では説明できない。

### 2. 西の初回pick誤IDの再現と初回のタイルロード状態(`water-scene/27106-lowconf-1229.json`、`diagnose-lowconf-pick.mjs` に初回pick時の tilesLoaded/処理中タイル数と試行履歴を追加)
- 再現(同条件・真上): 10標本 pick10・ID一致9、不一致1(near50、前回と同じ型)。不一致1件の**初回pick時点で tileset は tilesLoaded=false・処理中タイル13**(`tries[0]`)。その後の再pick5回は5/5が自建物(ray命中の標高0m、picked輪郭の137m外、coverageProbe の輪郭外ヒット最大0.4m)。JSエラー0。
- 解釈(**確定ではない**): 初回の誤IDは、タイル処理中(LOD切替/読込完了前)の pick で、feature ID 割当(上記1)の不整合ではない可能性が高い。ただし診断は不一致時のみ履歴を保存しており、**一致した9標本の初回時 tilesLoaded は未記録**で、「ロード中だと必ず誤る」「ロード済みなら誤らない」は未検証。1標本の観測。
- 修正なし(本体の不具合は実証されず、根拠のない移動なし)。ハーネス側の次の実験: 全標本で tilesLoaded と pickedId を記録し、ロード完了待ちの有無で不一致率を比べる。
### 3. 検収表の同期
- `ward24-acceptance.mjs`: 道路idmatchの主集計を「視点数が最大のファイル」にし、他ファイルは再測定として別記(従来は最後のファイルが主集計を上書きし、表が古い/失われる不具合)。error視点は合格に数えない。福島の再測定(few-matched標本2: px-step4/6 で3視点aligned、真上px4はエラー)を反映。**標本のみで道路全域の証明ではない**。「再測定(別ファイルN件)」は前回までの別標本を含む合算。
### 未実施・未達
- 福島 afterSwitch、平野 51357423 残り13棟(197/1,414 から再開)は未実施(時間を西の照合に使った)。実GPU、河川中心線、保留、lock外、正式採用も未達。完了 0/24 不変。

## 2026-12-29 西 水面近傍10標本: ロード完了待ちなし/ありの比較(基点 a67782d、CI・実データ・無償公開データ・headless SwiftShader＝実GPUではない・loopback・本体HTML、補正なし)
開始時確認: `claude/issue-77-*` 最新は a67782d(20261229-0126b)。競合する実行は確認せず。#75共通ツール・本体HTMLは未変更、住吉は台帳のみ。完了 0/24 不変、publishable=false・採用0。
- 再生成(前回と同値): 西 道路8,786面、GSI WA水面77面。標本は決定的選定の同一10棟、真上(nadir)、固定データ。
- 追加: `diagnose-lowconf-pick.mjs --wait none|settle`。none=lookAt後300msで1回だけpick。settle=全tilesetが tilesLoaded かつ pending=0 かつ processing=0 を連続2回確認(最大60秒)後に500msでpick。全標本の初回pick時のロード状態とID一致を匿名で `perSample` に記録(生ID・座標なし)。集計 `docs/supplement/water-scene/27106-wait-compare-1229.json`。
- 結果(各3回、10標本):
  - settle: **30/30 が初回pickで自建物ID一致**、settleタイムアウト0、欠測0、settle時間の中央値 2.1〜2.6秒、JSエラー0。
  - none: 3回の初回pick自建物 7/10・7/10・0/10(計14/30)。1・2回目は「他ID」2件+「pick無し」1件、3回目は10件すべて「pick無し」(タイルが処理中=pending/processing>0 または カメラ反映前)。
  - noneの「他ID」計4件(2件×2回)の初回pick時は **tilesLoaded=true・pending=0・processing=0** だった。つまり「ロード中だから誤る」だけでは説明できない。待機300msでは足りず、settle(連続2回安定+500ms)では全件自建物だった。
- 解釈(**確定ではない**): 待機なしの誤IDは、カメラ移動直後(LOD/描画反映前)の一過性で、安定後は誤IDにならなかった(settle 30/30)。ただし none の待機は旧手順(2.5秒)より大幅に短く、別要因(描画フレーム反映の遅れ)とタイル状態の寄与は分離できていない。安定後に誤IDが残る例は今回0件。
- 修正なし(根拠のない移動・透過選択なし、本体HTML無変更)。canonicalId・高さ・河川・権利ゲート不変。
- 未実施・未達: 福島afterSwitch、平野残り13棟(時間を西の比較に使った)、フレーム待ちとタイル状態の分離実験、実GPU、全標本以外(標本10のみ)、保留、lock外、正式採用。
- 再現: `mission79-run --ward nishi --max-mb 700`→道路層→`measure-ward-water-alignment`→`cp -al temp/mission79/nishi-2025 temp/localroot/pc23/nishi-a1`→`diagnose-lowconf-pick.mjs ... --views nadir --wait none|settle`(各3回)。テスト `tests/diagnose-lowconf-wait-wiring.test.js`(fixture)。

## 2026-12-29 西 同一10標本: フレーム反映待ちとタイル安定待ちの分離対照(基点 c9ef914、CI・実データ・無償公開データ・headless SwiftShader＝実GPUではない・loopback・本体HTML・真上・補正なし)
開始時確認: 基点 c9ef914 はリモートに実在(`claude/issue-77-20261229-1326`)。競合する実行・他の監視指示は確認せず。#75共通ツール・本体HTMLは未変更、住吉は台帳のみ。完了 0/24 不変、publishable=false・採用0。
- 検収表同期: `ward24-acceptance.mjs` が `water-scene/<code>-wait-compare*.json` を読み、既存の **none 14/30・settle 30/30(標本のみ・ゲート外)** を道路/河川欄に表示(全域合格ではない)。
- 追加: `diagnose-lowconf-pick.mjs --wait frames --frames N`(lookAt後に postRender をN回待つ。タイル状態は待たない)/`--wait fixed --fixed-ms M`(固定時間のみ)。全標本の初回pick時の postRender 経過数・投影点のcanvas中心からのずれ(カメラ反映の指標)・tilesLoaded/pending/processing を匿名記録。集計 `aggregate-wait-modes.mjs`→`water-scene/27106-wait-modes-1229b.json`(生ID・座標なし)。
- 同一10標本・同一視点(真上)・各条件3回(計30初回pick/条件)、JSエラー0・settleタイムアウト0:

| 条件 | 初回pickで自建物 | 他ID | pick無し | 初回時 tilesLoaded=false の標本(3回計) |
|---|---|---|---|---|
| none(300ms、フレーム<3) | 20/30 | 6 | 4 | 11 |
| frames 3(postRender 3回) | 26/30 | 3 | 1 | 9 |
| fixed 2.5秒 | 27/30 | 3 | 0 | 9 |
| frames 30 | **30/30** | 0 | 0 | 0 |
| settle(tilesLoaded・pending=0・processing=0 を連続2回) | **30/30** | 0 | 0 | 0 |

- カメラ反映: 全条件・全標本で、投影点は canvas 中心から±2px以内(`firstCamOffCenter`=0)。**カメラ行列の反映遅れでは説明できない**。none はフレーム<3が全標本(postRender 前に pick)。
- 解釈(**確定ではない**): 初回pickの誤ID/無しは、frames 3 と fixed 2.5秒でも各回「タイルが未ロード(tilesLoaded=false/pending>0)の標本」にだけ現れた(誤りは未ロード9標本中の3、ロード済み標本では0)。フレーム数を増やしてタイルが安定した frames 30 と settle はともに30/30。前回の none 4件が tilesLoaded=true だった点は、none ではフレーム<3(描画反映前)という別要因が重なる、と整合する(両要因の完全な分離ではない: frames 30 は結果的にタイル安定も含む)。
- 判断: 本体の不具合は実証されず、**修正なし**(根拠なき移動・透過選択なし)。タイル安定前の pick は誤IDになりうる、という挙動の記録。canonicalId・高さ・河川・権利ゲート不変。
- 限界: 標本10・1区・真上のみ、実GPU未測定。初回pickを frames のみ/タイルのみで厳密に分離する条件(タイル安定済みでフレーム<3、など)は未実施。
- 未実施: 福島afterSwitch、平野残り13棟(時間を西の対照に使った)。実GPU、河川中心線、保留、lock外、正式採用は未達。
- 再現: `mission79-run --ward nishi --max-mb 700`→`build-ward-road-layer`→`measure-ward-water-alignment`→`cp -al temp/mission79/nishi-2025 temp/localroot/pc23/nishi-a1`→`diagnose-lowconf-pick.mjs ... --views nadir --wait none|frames --frames N|fixed --fixed-ms M|settle`(各3回)→`aggregate-wait-modes.mjs`。テスト `tests/diagnose-lowconf-wait-wiring.test.js`、`tests/aggregate-wait-modes.test.js`(fixture)。

## 2026-12-29 福島 区切替前後(afterSwitch)の同一標本・同一視点・初回pick(基点 ed7eb6c、CI・実データ・無償公開データのみ・headless SwiftShader＝実GPUではない・loopback・本体HTML・真上・補正なし)
開始時確認: `claude/issue-77-*` の最新は ed7eb6c(20261229-1626b)。競合する実行・他の監視指示は確認せず。#75共通ツール・本体HTMLは未変更、住吉は対象外。完了 0/24 不変、publishable=false・採用0。
### 1. 検収表の同期(西)
- 実読の指摘どおり、コミット済み `ward24-acceptance.md` には西の「none 14/30・settle 30/30」が**無かった**(ツールは対応済みだが表が未再生成だった)。再生成して反映。さらに `wait-modes` 証跡(最新5条件: none 20/30・frames(3) 26/30・frames(30) 30/30・fixed(2500ms) 27/30・settle 30/30)を別キー `waitModes` として表に追加(`wait-compare` と混ぜず二重計上しない)。いずれも標本10・各3回・ゲート外で全域合格ではない。
- テスト `tests/acceptance-wait-sync.test.js`(コミット済み表が再生成されていることを検査)。
### 2. 福島 afterSwitch(`water-scene/27103-switch-compare-1229.json`、新規 `aggregate-switch-compare.mjs`、`diagnose-lowconf-pick.mjs --switch 1`)
- 福島を再生成(道路7,970面・重心in道路0.34%=前回と同値、GSI WA水面67面)。同一10標本(n-in 6・n-near 4)、真上、同一固定データ。選択解除→再選択後に同じ標本・視点・待機方式で再測定。各待機2回(計20初回pick)、JSエラー0・エラー0。

| 待機 | 区切替前 初回pickで自建物 | 他ID | pick無し | 初回時タイル未ロード標本 | 区切替後 初回pickで自建物 | 他ID | pick無し | 未ロード標本 |
|---|---|---|---|---|---|---|---|---|
| none(300ms) | 15/20 | 2 | 3 | 11 | 17/20 | 0 | 3 | 5 |
| settle(連続2回安定) | **20/20** | 0 | 0 | 0 | **20/20** | 0 | 0 | 0 |

- 解釈(**確定ではない**): settle は切替前後とも20/20。none の切替前後差(15→17)は、切替後は同一セッションでタイルが既に温まっていた(未ロード標本 11→5)ことと整合し、**切替自体が改善・悪化させた証拠ではない**。切替後 `buildingReadyMs` は約0.5秒で、状態が実際に一度リセットされたか(キャッシュ/状態保持)は**未確認**。
- 今回の afterSwitch では道路・水面の位置整合、補完の描画・クリックは**再測定していない**(前回値の維持: 福島 afterSwitch 道路・建物 aligned は過去記録のまま)。
- 修正なし(本体不具合は実証されず、根拠のない移動・透過選択なし)。canonicalId・高さ・河川・権利ゲート不変。
### 未達
福島afterSwitchでの道路/水面/補完の再測定、ロード完了のリセット有無の確認、実GPU、河川中心線、平野残り13棟、保留、lock外、正式採用。標本のみで全域合格ではない。完了 0/24 不変。
- 再現: `mission79-run --ward fukushima --max-mb 700`→`build-ward-road-layer ... --layers-out temp/layers/fukushima/layers`→`measure-ward-water-alignment`→`cp -al temp/mission79/fukushima-2025 temp/localroot/pc23/fukushima-a1`→`diagnose-lowconf-pick --ward fukushima --jsonl temp/mission79/fukushima-work/fukushima.jsonl --n-in 6 --n-near 4 --views nadir --wait none|settle --switch 1 --coverage-probe 0`(各2回)→`aggregate-switch-compare`。テスト `tests/aggregate-switch-compare.test.js`・`tests/diagnose-lowconf-wait-wiring.test.js`(fixture)。

## 2026-12-29 福島 区切替前後の道路・水面 同一シーン位置整合(基点 cfc4450、CI・実データ・無償公開データのみ・headless SwiftShader＝実GPUではない・loopback・本体HTML・真上/斜45°・補正なし)
開始時確認: リモートの `claude/issue-77-*` の最新は cfc4450(20261229-1726)。競合する実行・他の監視指示は確認せず。#75共通ツール・本体HTMLは未変更、住吉は対象外。完了 0/24 不変、publishable=false・採用0。
### 追加
- `measure-water-building-scene.mjs` / `measure-road-building-projection.mjs` に `--switch 1`(区選択を解除→再選択後、同一標本・同一視点で再測定、解除中/再選択後の状態を記録)。テスト `tests/switch-compare-wiring.test.js`(配線のみ・fixture)。
### 実測(福島再生成: 道路7,970面・重心in道路0.34%=前回同値、GSI WA水面67面。集計は `water-scene/27103-switch-water-1229b.json`・`27103-switch-road-1229b.json`)
| 項目 | 区切替前 | 区切替後 |
|---|---|---|
| 水面: 標本(水面内8+縁50m以内4)の pick / ID一致 | 12/12 / 12/12 | 12/12 / 12/12 |
| 水面: 足元-水面縁の画面距離-実距離 p50 / p90abs / max(m、真上) | 0 / 0.06 / 0.07 | 0 / 0.06 / 0.07 |
| 道路: 標本6 真上 pick / ID一致 | 6/6 / 6/6 | 6/6 / 6/6 |
| 道路: pickErrH p50 / 足元-道路差 p50・p90(m、真上) | 0 / -0.18・0.32 | 同値 |
| 道路: 斜45° pick / ID一致 | 6/6 / 5/6 | 6/6 / 5/6 |
| 道路: 斜45° pickErrH p90 / 足元-道路差 p90(m) | 33.3 / 2.9 | 同値 |
- 切替前後で数値は完全一致。JSエラー0。ずれ・平行移動・回転を示す差なし。斜45°の ID一致5/6と pickErrH p90=33m は高さ視差(屋根pick位置と代表点の水平差)による見え方で、原因の個別分類は**未実施**(真上では6/6・0m)。
- **ロード状態のリセット有無**: 区解除中は `buildingState/wardVec = none/none`(状態は実際にリセットされる)。再選択後の ready は建物約0.5秒・道路水面層約0.004秒で、**タイル/層データはキャッシュが効いている**(再取得ではない)。状態リセットとキャッシュは別物として観測: 前者あり、後者あり。
### 既存/補完クリックの初回と安定後(既存証跡の再利用、再測定なし)
- 既存建物 初回pick 自建物: none 切替前15/20→切替後17/20、settle 20/20→20/20(前節 `27103-switch-compare-1229.json`)。切替自体が改善・悪化させた証拠ではなく、切替後はタイルが温まっていた(未ロード標本 11→5)ことと整合。
- **福島の補完クリックは切替前後とも今回未測定**(補完overlayは福島で10/13チャンク・lock外3は未判定。同一シーンでの再生成に時間が足りず省略)。
### 未達
福島 補完の切替前後クリック、斜45°の ID不一致の原因分類、福島の全域、実GPU、河川中心線、平野残り13棟、保留、lock外、正式採用。標本のみで全域合格ではない。canonicalId・高さ・河川・権利ゲート不変、修正なし(不具合は実証されず、根拠なき移動・透過選択なし)。
- 再現: `mission79-run --ward fukushima --max-mb 700`→`build-ward-road-layer --ward fukushima --tran temp/mission79/fukushima-work/tran --ward-dir temp/mission79/fukushima-2025 --layers-out temp/layers/fukushima/layers`→`measure-ward-water-alignment`→`cp -al temp/mission79/fukushima-2025 temp/localroot/pc23/fukushima-a1`→`measure-water-building-scene --local-root temp/localroot --layers-root temp/layers --ward-dir ... --n-in 8 --n-near 4 --views nadir --switch 1`・`measure-road-building-projection ... --n 6 --switch 1`。

## 2026-12-30 福島 補完overlay324棟の区切替前後クリック(基点 4fa414d、CI・実データ・無償公開データのみ・headless SwiftShader＝実GPUではない・loopback・本体HTML・補正なし)
開始時確認: `claude/issue-77-20261229-2026`(4fa414d)を基点に再作成(起動時のブランチは main 起点で tools/supplement が無かったため)。稼働中は自分の run のみ・他の監視指示は確認せず。#75共通ツール・本体HTML・住吉は未変更。完了 0/24 不変、publishable=false・採用0。
### 1. 検収表の同期(`934b8b9`)
- `ward24-acceptance.mjs` が `water-scene/<code>-switch-{compare,road,water}-*.json`(各最新1件)を別キー `switchEvidence` で読み、福島の区切替前後(道路 nadir 6/6・ID6、斜45° 6/6・ID5、水面 12/12・ID12、既存初回pick none 前15/20→後17/20・settle 20/20→20/20、解除中状態 none/none)を「標本のみ・ゲート外・全域合格ではない」として表示。`wait-compare/wait-modes` と混ぜない。テスト `tests/acceptance-wait-sync.test.js`。
### 2. 補完overlay324棟の復元と切替前後クリック
- 復元(既存手順): mission79(福島 51秒)→道路層7,970面(重心in道路0.34%、前回同値)→GSI水面→`cp -al`→`run-ward-chunks --ward-code 27103 --release 2026-11-18.0 --quarantine-self-intersections`(83秒)→overlay **324棟**(overlaySourceIds 324、区外重心のみ1、前回固定版と同一母集団)。既存の 319/324 証跡(`browser/27103-allcandidates-cumulative-*`)は変更せず、本節は別集計。
- `verify-ward-same-scene.mjs --switch 1 --switch-n N` を追加(切替前=同一実行の標本ループの行、切替後=選択解除→再選択後に同一標本・同一視点・同一待機で再測定。ID/座標は出さない)。
- **現行実測 `browser/27103-switch-supplement-1230b.json`(標本12・内部代表点・全候補ではない)**:

| 項目 | 切替前 | 切替後 |
|---|---|---|
| 投影 / canvas到達 | 12 / 12 | 12 / 12 |
| 初回pick 自己 | 12/12 | 12/12 |
| 安定後pick 自己 | 12/12 | 12/12 |
| 実クリック → ID(canonicalId相当 supp:ID)一致 | 12/12 | 12/12 |
| パネル「補完建物」 | 12/12 | 12/12 |
| 既存建物への誤発火(selectedCanonicalId) | 0 | 0 |

- 補完 layer 状態: 解除中 `buildingState/wardVec = none/none` だが補完 layer は `ready` のまま(loadedTiles 10 維持)。再選択後 ready は建物約0.5秒・補完 layer 約0.001秒=**補完タイルはキャッシュ保持**(再取得ではない)。同一シーンの既存建物クリック 5/5(補完への誤発火0)、JSエラー0。
### 3. 無効化した実測(失敗記録は保持)
- 最初の2回(`1230a`、および同一条件の再実行)で切替後 ID一致 **1/12**(realMisfire 5・クリック無反応6)となった。**原因はハーネス不具合で本体不具合ではない**: 切替後フェーズだけキャンバス座標でクリックしており、キャンバスが画面上端から52px下にあったためクリック位置が−52px(handlerのpick位置とprobe位置の差を実測)ずれ、道路面/既存/無しに当たった。pick は自己12/12(安定待機後も)だったため、タイル未安定ではない。
- 修正: 切替後フェーズの座標を window 座標(rc.left/top込み)に変更し回帰テスト `tests/same-scene-switch-wiring.test.js` を追加。`1230a` は `invalidated:true`・理由付きで残し、検収表は無効化済みを採用しない。
- 注意: 切替前フェーズ(既存の標本ループ)は従来から window 座標で正しく動作していた(12/12)。
### 4. 検収表
- 福島行に「補完クリック(標本12のみ) ID一致 前12/12→後12/12」を追加(ゲート外)。ゲート・完了は不変で **完了 0/24**。
### 未達
斜45°不一致(5/6)の遮蔽/視差の対照診断(時間の都合で未実施)、福島の全候補クリック(既存 319/324 は別集計)、判定不能3チャンク(lock外)、河川中心線(未測定維持)、canonicalId独立突合・高さ突合、実GPU、保留、正式採用。標本のみで全域合格ではない。canonicalId・高さ・権利ゲート不変、根拠なき移動・透過選択なし。
- 再現: `mission79-run --ward fukushima --max-mb 700`→`build-ward-road-layer --ward fukushima --tran temp/mission79/fukushima-work/tran --ward-dir temp/mission79/fukushima-2025 --layers-out temp/layers-root/fukushima/layers`→`measure-ward-water-alignment ... --layers-out temp/layers-root/fukushima/layers`→`cp -al temp/mission79/fukushima-2025 temp/localroot/pc23/fukushima-a1`→`run-ward-chunks --ward-code 27103 --release 2026-11-18.0 --quarantine-self-intersections --max-total-mb 2000`→`verify-ward-same-scene --ward fukushima --local-root temp/localroot --layers-root temp/layers-root --overlay-dir temp/ward-run/ward-27103/overlay-merged --out <新規> --samples 12 --existing-clicks 5 --point interior --switch 1 --switch-n 12`(約6分)。

## 2026-12-30 福島 斜45°道路ID不一致1標本の切り分け(基点 1dd45fe、CI・実データ・無償公開データのみ・headless SwiftShader＝実GPUではない・loopback・本体HTML・補正なし)
開始時確認: リモートの `claude/issue-77-*` 最新は 1dd45fe(20261230-0126)。それより新しい競合ブランチ・他指示なし。#75・本体HTML・住吉は未変更。完了 0/24 不変、publishable=false・採用0。検収表の福島切替 12/12→12/12、旧319/324、西304/310 は変更なし(検収表を再生成しても差分なし)。
### 再現(福島再生成: 既存3D 13,412棟、道路7,970面。標本6・道路30m以内h>=8m・等間隔、決定的)
- 真上: pick 6/6・ID 6/6・pickErrH 0m。斜45°: pick 6/6・**ID 5/6**。不一致は毎回同一の1標本(h=9.3m、区切替前後とも同一: `water-scene/27103-switch-road-1230a.json`)。計3回再現。
### 原因分類(遮蔽。位置ずれではない)
- 不一致標本: 屋根点の drillPick は 4件で自己は rank1(最前面は別の既存建物)。足元点でも自己は rank1、足元pick位置と代表点の水平差は 0.55m。
- 最前面の別建物は attrs で特定(出力は相対量のみ): 高さ 41.8m、代表点は南へ49.7m・東へ3.9m。屋根pick高さ(h+pickErrV=9.3+32.46=41.76m)と、その別建物の屋根高 41.8m の差 **0.04m**(`heightConsistencyM`)。pickErrH 33.3m は「視線が45°で屋根点から南へ戻って高さ41.8mに達する水平距離(32.5m)」と一致。
- 解釈: 斜45°の視線が手前の高層(約42m)の屋根に先に当たった遮蔽。自己建物の位置は足元で0.55m以内で一致しており、位置ずれ・平行移動・回転を示す証拠なし。**原因確定は上記の幾何整合に基づく(重心近似を含む。footprint 厳密判定ではない)。**他5標本は最前面が自己。
- 局所修正なし(本体は正しく最前面を選んでいる)。根拠なき移動・透過選択は行っていない。
### 追加(測定ハーネス/ツール)
- `measure-road-building-projection.mjs`: 不一致時に別建物の相対量(h・dx・dz・`heightConsistencyM`)と pickErrV を記録(ID・絶対座標は出さない)。
- `classify-oblique-occlusion.mjs`: attrs のみで視線上の高い建物を数えるブラウザ非依存の目安。**重心近似のため判別力は低い**(ext=17〜25m では一致標本も多数フラグされる)。独立座標の対照としては限定的で、主証拠は上の屋根高さ整合。テスト `tests/oblique-occlusion-classify.test.js`(fixture)。
### 河川中心線(無償公式データの利用可否のみ確認。取得・掲載なし)
- 国土地理院 基盤地図情報FAQ: 水涯線は提供項目。**河川中心線は当該ページに記載なし(提供の有無・被覆は未確認)**。出典・商用可否の明示もなく、「各データのメタデータ・測量成果の複製使用手続き」を要確認。国土数値情報 W05 は 2009年・非商用(前回記録)。中心線と水面は別物で混同していない。独立照合の小標本は**未実施**(データ未取得)。
### 未達
斜45°の遮蔽が他区でも主因かの横展開、福島の全域、河川中心線の独立照合、実GPU、保留、lock外、正式採用。標本のみで全域合格ではない。canonicalId・高さ・河川・権利ゲート不変。
- 再現: `mission79-run --ward fukushima --max-mb 700`→`build-ward-road-layer ...`→`cp -al ... temp/localroot/pc23/fukushima-a1`→`measure-road-building-projection --ward fukushima --local-root temp/localroot --layers-root temp/layers-root --ward-dir temp/mission79/fukushima-2025 --out <新規> --n 6 --switch 1`。

## 2026-12-30 西 水面近傍の初回pick ID不一致(1/10)の原因分類(基点 3250bfd、CI・実データ・無償公開データのみ・headless SwiftShader＝実GPUではない・loopback・本体HTML・真上・補正なし)
開始時確認: 指定HEAD 3250bfd はリモート `claude/issue-77-20261230-0626` に実在(起動時ブランチは main 起点のため合わせ直し)。#75共通ツール・本体HTML・住吉は未変更。福島の斜45°遮蔽診断(`3250bfd`)は変更なし。完了 0/24 不変、publishable=false・採用0。
- 再生成(前回と同値): 西 道路8,786面(重心in道路0.55%)、GSI WA水面77面、既存3D 12,603棟。水面(面)と河川中心線は別ゲートのまま(河川中心線は未測定、水面のみ扱う)。
- 追加(`measure-water-building-scene.mjs`): `--wait settle`(全tilesetが tilesLoaded・pending=0・processing=0 を連続2回確認、最大60秒)/`--topmost 1`(屋根点の drillPick 各要素の種別[building/other+primitive型]、足元点pick、同点の再pick3回)/`--jsonl`(元GML由来フットプリントによる独立の水面形状対照: 頂点の水面内数、最寄り水涯線までの最短頂点距離)。出力はID・座標なしの集計のみ。テスト `tests/water-scene-topmost-wiring.test.js`(fixture・配線のみ)。
- 実測(西、水面内4+水面縁50m以内10=14標本。`water-scene/27106-topmost-{settle,legacy}-1230.json`): settle・従来待機(2.5秒×最大6)とも **pick 14/14・ID一致 14/14**・JSエラー0。足元pickは自建物14/14、自建物は drillPick の最前面(ownRank=0)14/14、同点再pick 42/42が自建物。drillPick に含まれる建物以外は primitive型 `yr`(水面層)のみで、**最前面になった標本は0**(水面は建物の背後)。独立対照: 水面内4標本は重心が水面内(頂点全数が水面内は1、他は一部)、最寄り水涯線までの最短頂点距離 0.86m〜。
- 旧不一致の再現(`diagnose-lowconf-pick.mjs`、near50 10標本の同条件、`27106-lowconf-1230-{none,settle}.json`): **none(待機300ms) 10標本中 初回pick自建物6/10(他ID2・pick無し2)、settle 10/10**。不一致は水面(`yr`)に隠されたものではなく、タイル安定前の初回pickでの一過性(前回1229の none 20/30→settle 30/30 と整合)。
- 結論(**標本のみ・確定は限定的**): 西の水面近傍で見えた初回pick不一致は、(1)最前面primitiveが水面層である標本は無く、(2)位置ずれ(足元・水涯線距離)の証拠も無く、(3)待機を安定まで取れば消える、というロード待機起因の一過性として分類。タイル待機とカメラ反映の完全分離は未実施。**本体は修正なし**(根拠なき移動・透過選択なし)。ただし「1/10」自体は今回の測定ツール(2.5秒以上待機)では再現せず、旧ツールの none 待機でのみ再現(6/10)。
- 未実施: 福島/西の補完候補の canonicalId・高さの独立元データ突合(時間の都合)、実GPU、河川中心線、全域、保留、lock外、正式採用。標本のみで全域合格ではない。
- 再現: `mission79-run --ward nishi --max-mb 700`→`build-ward-road-layer --ward nishi --tran temp/mission79/nishi-work/tran --ward-dir temp/mission79/nishi-2025 --layers-out temp/layers-root/nishi/layers`→`measure-ward-water-alignment ... --layers-out temp/layers-root/nishi/layers`→`cp -al temp/mission79/nishi-2025 temp/localroot/pc23/nishi-a1`→`measure-water-building-scene --ward nishi --local-root temp/localroot --layers-root temp/layers-root --ward-dir temp/mission79/nishi-2025 --jsonl temp/mission79/nishi-work/nishi.jsonl --n-in 14 --n-near 10 --views nadir --wait settle|legacy --topmost 1 --out <新規>`、`diagnose-lowconf-pick ... --wait none|settle`。

## 2026-12-30 福島・西 補完候補の canonicalId/高さ 突合(基点 052899b、CI・実データ・無償公開データのみ・実GPUではない、補正なし)
開始時確認: `claude/issue-77-20261230-0926`(052899b)に合わせ直し(起動時ブランチは main 起点)。競合ブランチ・他指示は確認していない。#75・本体HTML・住吉は未変更。完了 0/24 不変、publishable=false・採用0。
- 追加: `tools/supplement/crosscheck-candidates.mjs`(overlay の canonicalId=`supp:overture-buildings:<uuid>`・高さ・面積・重心を、チャンクの生 overture.geojson と突合。匿名集計のみ)、`tests/crosscheck-candidates.test.js`(2件 pass、fixture)。
- **独立性の限界**: 生Overtureは overlay と同一上流(同一release 2026-11-18.0)。ID・高さ・形状の「変換経路の健全性」のみ検証でき、**高さの独立した別出典は無い**(PLATEAU 2025 は候補が未収録=定義上突合先なし)。`independentHeight: unavailable`。sourceDatasets は OSM/Microsoft ML/Zenodo 由来が混在し、これらは Overture 内で重複する出典で独立証拠ではない。
- 実測(標本のみ、各区 sourceId昇順の等間隔、`docs/supplement/crosscheck/<code>-1230.json`):

| 区 | 突合した overlay 棟数 | 標本 | 生Overture発見 | ID一致 | 接頭辞OK | 高さ(両方unknown) | 面積相対誤差max | 重心差max |
|---|---|---|---|---|---|---|---|---|
| 福島27103 | 3(**部分**: 再生成が429で中断、完了チャンク12/13のうち統合overlayは3チャンク時点のまま) | 3 | 3 | 3 | 3 | 3 | 0.08% | 1.28m |
| 西27106 | 35(**部分**: 完了チャンク 1/10) | 10 | 10 | 10 | 10 | 10 | 0.17% | 1.88m |

- 不一致は0(標本内)。ただし **福島は標本3(目標10に未達)、西は完了1/10チャンクのみ**で、区全体の代表性は無い。高さは全標本で overlay・生Overture とも欠測(`h=null`、`heightSource:unknown`)で、高さの突合は「欠測の一致」の確認にとどまり高さ値の検証はできていない。重心差は頂点平均の定義差を含む(座標ずれの証拠ではない)。
- Overture の HTTP 429 が断続し(5回待機でも停止するチャンクあり)、福島・西の並行実行が悪化させた可能性がある(以後は逐次)。429 は尊重し回避していない。統合overlayは中断のため最終状態ではない。
- 検収表同期: **未実施**(西水面近傍 settle 14/14 の標本列追加は時間切れ)。西の settle 14/14 は標本のみ・河川中心線は未測定のまま(`water-scene/27106-topmost-*-1230.json`)。
- 未達: 福島の標本10到達、西の全チャンク、検収表同期、高さの独立出典、河川中心線、実GPU、保留、lock外、正式採用。標本のみで全域合格ではない。
- 再現: `pip install --user uv`→`run-ward-chunks --ward-code 27103|27106 --release 2026-11-18.0 --quarantine-self-intersections`(逐次・429時は再実行)→`crosscheck-candidates --ward-code <c> --work-dir temp/ward-run/ward-<c> --n 10 --out <新規.json>`

## 2026-12-31 検収表への標本同期と福島 canonicalId/高さ突合の10標本化(基点 351a4bb、CI・実データ・無償公開データ・headless＝実GPUではない、補正なし)
開始時確認: リモート最新 `claude/issue-77-20261230-2323b`(351a4bb)に合わせ直し(起動時ブランチは main 起点)。より新しい競合 `claude/issue-77-*` なし。#75・本体HTML・住吉は未変更。完了 0/24 不変、publishable=false・採用0。
- 検収表(ward24-acceptance)へ同期(ゲート外の標本列。旧全域集計・旧突合ファイル `27103-1230.json`/`27106-1230.json` は保持): 西 水面近傍 settle 待機 pick 14/14・ID一致14/14(河川中心線は未測定)、福島/西 canonicalId・高さ突合。突合は同一上流(Overture同一release)のため独立高さは未取得、both-unknown の一致は高さ検証に数えない。テスト `tests/ward24-acceptance.test.js` 15/15 pass(fixture)。
- 福島(27103): 固定版(PLATEAU2025 lock内・Overture 2026-11-18.0)で逐次再実行(キャッシュ空のため全取得 702MB、約99秒、HTTP 429 なし、失敗0)。13/13チャンク完了、一意12,186・一致11,095・保留766・暫定新規325・統合overlay **324棟**(前回報告値と完全一致、区外重心1・ID重複7・未分類除外164)。overlay の高さ unknown は 320/324(4棟は Overture 由来の高さ値あり=確定値ではない)。
- 突合(`docs/supplement/crosscheck/27103-1231.json`、統合overlay完全版・標本10・sourceId昇順等間隔): 生Overture発見10/10・ID一致10/10・接頭辞OK10・面積相対誤差max 0.18%・重心差max 2.49m(頂点平均の定義差を含む)・不一致0・高さは全標本 both-unknown(**高さ値の検証は未実施**)。前回の部分overlay 3標本は 10標本へ拡張。標本は324棟の3.1%で全候補ではない。
- 西は余力対象外のため未実行(同時取得もしていない)。河川中心線は未測定のまま。
- 未達: 西の全チャンク統合overlay、高さの独立出典、河川中心線、実GPU、保留、lock外(福島は今回の逐次実行では not-judgeable 0 と報告されたが、過去の run-all-wards では lock外3チャンクとされていた。判定条件の差は**未調査**で、lock外解消とは扱わない)、正式採用。
- 再現: `pip install --user uv`→`run-ward-chunks --ward-code 27103 --release 2026-11-18.0 --quarantine-self-intersections`→`crosscheck-candidates --ward-code 27103 --work-dir temp/ward-run/ward-27103 --n 10 --out <新規.json>`

## 2026-12-31 福島「判定不能0 vs lock外3」の原因と西区の再現(基点 8134326、CI・実データ・補正なし。集計のみ)
- 継承先: リモート最新は `claude/issue-77-20261231-0226`(8134326)のみ。競合・後続なし。#75・本体HTML・住吉は未変更。完了 0/24・publishable=false・採用0 不変。
- **福島(27103)の差は同一入力で再現・特定**: 同じ取得物(lock内20メッシュ・全チャンクの実GML全数取得済み)で、`rectInUnion` の継ぎ目許容 SEAM_EPS だけを 0(旧) / 1e-4m(現行)に変えて比較(`docs/supplement/wards/27103.seam-judge-comparison.json`)。
  - 旧(0): 10/13完了・判定不能3(52350326/336/346。**取得は完了**=lock外ではない)、全チャンクで判定可能タイル比 0.33〜0.71。一意12,186のうち一致9,662・保留2,243(うち no-existing-coverage 1,583)・暫定新規281。
  - 現行(1e-4m): 13/13完了・判定不能0、判定可能比は1チャンク(52350328: 27/30)を除き1.0。一致11,095・保留766・暫定新規325(overlay 324)。
  - 原因: 隣接メッシュ共有辺の浮動小数誤差(~1e-12m)による極薄の隙間セルを「未被覆」と誤判定。**以前の「lock外3」は不正確な表記で、福島の区メッシュは lock 内**(検収表の「全域(lock内)」と整合)。
- **影響件数**: 旧→現行で暫定新規 +44(overlay +43)。保留が1,477減り一致が1,433増えた。旧は未判定に倒れて過小で、**入力欠損を新規に数えた事例ではない**。ただし 52350328 は 3タイル未判定が残り、その内の候補(inWard 8)は no-existing-coverage で保留のまま(新規に数えない)。
- 修正: チャンクごとに「取得完了(`fetchComplete`/`gmlFiles`)」と「判定可能タイル(`judge`: evalTiles/judgeableTiles/比/partial)」を別記録(`judgeSummary`)。回帰テスト `tests/ward-judge-version.test.js`: 継ぎ目 1e-6m の隙間は被覆、1m の実欠落や片側のみは未被覆のまま。関連34件 pass(fixture)。
- 検収表の部分表記: 福島の「lock外3」は取り下げ。部分判定は「52350328 の判定可能 27/30」のみ(検収表の既存列は全域(lock内)のまま、完了ゲートは変更なし)。
- **西(27106)**: 固定版(Overture 2026-11-18.0・lock内24メッシュ 953.94MB)を逐次再実行(約72秒、HTTP 429 なし、失敗0)。10/10完了・判定不能0。一意11,912・一致10,481・保留1,121(no-existing-coverage 453)・暫定新規310・統合overlay 310(ID重複9・区外0)。既存集計と**完全一致(再現)**。判定可能比は 52350328=0.9、52350329=0.7(その未判定タイルは保留、新規に数えない)。記録 `docs/supplement/wards/27106.judge-record-1231.json`。
- 未達: 高さは不明のまま(確認済み高さは0)、独立高さ出典・河川中心線・実GPU・保留解決・本体での西 overlay 再検査・正式採用は未達。西の「残りチャンク」は既に10/10が完了していた(新規取得すべき残りは無い)。

## 2027-01-01 福島 保留766中「位置ずれ疑い」164件の再現と偏差の匿名集計(基点 2d37d92、CI・実データ・補正なし。集計のみ)
- 固定入力(PLATEAU2025 lock内・Overture 2026-11-18.0・N03)で `run-ward-chunks --ward-code 27103 --quarantine-self-intersections` を再実行(キャッシュ空・逐次・HTTP 429なし)。一意12,186・一致11,095・保留766・暫定新規325・overlay 324と前回値に一致。`possible-offset-of-existing` は一意164で前回値と一致。
- 新規 `tools/supplement/analyze-offset-suspects.mjs`(出力 `docs/supplement/offset-suspects/27103.json`。ID・座標・形状なし)。
- **対照(確実な一致: 単一相手・面積比≥0.8・IoU≥0.7)7,752対**の重心差(既存−Overture): 東 mean +0.03m / sd 0.28、北 mean +0.05m / sd 0.27、距離 p50 0.24m・p90 0.54m。系統的な平行移動は無し。
- **疑い164件**: 東 mean +0.54 / sd 7.27、北 mean +0.35 / sd 7.12、距離 p50 9.0m・p90 13.2m。方向集中度 R=0.02(0=無方向)。対照と同方向の一律ずれではなく、**方向がばらけた「隣接する別建物」型**。最近傍の境界距離 p50 0.59m、面積比 p50 0.73。
- 区別: 重心合わせ後IoU≥0.6の同形状 77 / 非同形状 87。**同形状の77件も方向はばらけ(R=0.08、mean 東-0.53・北-0.18)、一律移動では説明できない**。一対多(1つの既存に複数疑い) 13。**疑いの最近傍の既存が別候補で既に一致済み: 125/164**(=既存は別のOvertureと対応済みで、疑い側は隣の別棟/分棟の可能性が高い。ただし確定ではない)。
- 地域偏り: 500m格子で疑い≥5件のセル14。セル平均は±5m内で符号が混在(対照セルは別途 `regionalCells`)。
- **変換**: 疑い164件でOverture生GeoJSONを `toWorld`(znorth-neg-v1)で再投影した輪郭と出力fpの頂点差 最大0.007m。変換バグは検出されず、修正は入れていない。
- **補完候補324(区内)**と既存50,592輪郭: 重なり>0 が5、>5% が1、>50% が0、境界1m未満 121、3m未満で同形状(重心合わせIoU≥0.6) 0。二重表示は概ね無いが、**重なり>5%の1棟は未精査の要保留候補**(昇格・削除せず)。1m未満の121は共有壁・隣接で、分棟合棟は未判定。
- 限界/未測定: 区境近傍の層別、道路との重なり(tran層を今回生成せず)、高さ(全候補不明)、実GPU、本体表示。保留766は1件も昇格していない。**疑い164件は「位置ずれ」と確定できず、かつ「新規」へも昇格しない**。採用0・publishable=false。
- 再現: `pip install --user uv` → `run-ward-chunks --ward-code 27103 --release 2026-11-18.0 --quarantine-self-intersections` → `analyze-offset-suspects --work-root temp/ward-run/ward-27103 --ward-code 27103 --out <新規.json>`

## 2027-01-01 福島 補完候補324の道路重なり・重なり>5%1棟の精査(基点 709a82b、CI・実データ・無償公開データ・補正なし。集計のみ)
- 継承: リモート `claude/issue-77-20270101-0736`(709a82b)に合わせ直し(起動時ブランチは main 起点)。#75ブランチ・shared-city・本体HTML・住吉は未変更。完了 0/24・publishable=false・採用0 不変。
- 再生成(固定版 PLATEAU2025 lock内・Overture 2026-11-18.0・N03、HTTP 429なし): 既存3D 13,412棟、tran道路面 **7,970面**(前回値と一致、重心in道路0.34%)。補完 13/13チャンク完了、統合overlay **324棟**(前回値と一致)。
- 新規 `tools/supplement/analyze-candidates-vs-roads.mjs`(テスト `tests/candidates-vs-roads.test.js` 3件 pass・fixture)。候補と既存対照群(区内既存2025 13,412棟)に**同一定義**の指標を適用。出力 `docs/supplement/candidates-vs-roads/27103-0101.json`(ID・座標・形状なし)。
### 道路(同一原点・軸 znorth-neg-v1)
| 指標 | 補完候補324 | 既存対照13,412 |
|---|---|---|
| 重心が道路面内 | 20 (6.17%) | 53 (0.40%) |
| 輪郭内道路面率 平均 | 6.44% | 0.39% |
| 道路面率>5% / >50% | 35 / 19 | 65 / 51 |
- 区境50m以内: 候補7(道路内0)・既存347。50〜150m: 候補43(道路内4)・既存1,044。区境近傍に偏りは見えない(候補の道路内は主に区境150m超)。
- **平行移動の有無**: 道路面を±24m(4m刻み)動かした走査で、候補・既存対照とも道路内率の最小は **(0,0)**(候補 6.17%→最大29.6%、既存 0.42%→最大27.3%)。**一律の平行移動を示す証拠なし。補正は入れていない。**
- 候補の道路内率が既存より高い点は、位置ずれでは説明されない(最小が(0,0))。道路内(>50%)19棟は小さく(面積p50 19m²、全候補p50 41m²)、出典は OSM 9・Zenodo 6・Microsoft ML 4 と3系統に分布。原因候補(高架・橋脚・道路上構造物、道路面の被覆差、Overture側の誤検出)は**未判別**。高さ不明のため3D表示は輪郭のみ。**確証がないため、この19棟を含め候補は採用保留のまま(削除も昇格もしていない)。**
### 重なり>5%の1棟(既存2025 GML輪郭との重なり)
- 候補324のうち 既存と面積重なり>0: 11、>5%: **1**、>50%: 0(前回値と一致)。候補同士の重なり 0。
- 1棟の相対量: 候補面積の7.8%が既存輪郭内(既存側の1.1%)、IoU 1%、候補面積21.6m²・既存158.5m²(既存の高さ40m)、境界最短 0.19m、重心距離 8.4m、道路重なり0%。最近傍の他候補まで39.8m、自己交差隔離bboxまで652m、他チャンクでの分類は `new` のみ。
- 根拠: **既存は別のOverture候補と一致済み**(既存高層に小さな別棟が接する形)で、二重表示(IoU高)ではなく部分接触(分棟・別棟・形状近似差)の型。自己交差隔離・道路・隣接候補は原因ではない。ただし別棟か形状差かは輪郭のみでは**確定できない**。→ **採用保留(確証なし)**。昇格も削除もしていない。
- 検収: 重複ゲートは従来どおり >5% が1件あるため NG のまま。
### 未達/限界
- 河川中心線(未測定維持)、高さ(全候補不明)、道路内19棟の原因判別(航空写真・高架情報等の独立資料が無い)、本体ブラウザでの再描画(今回未実施)、判定可能率(`judge`)の再集計、実GPU、保留、正式採用。標本ではなく福島の統合overlay全324棟の計算だが、全域合格ではない。
- 再現: `pip install --user uv`→`mission79-run --ward fukushima --max-mb 700`→`build-ward-road-layer --ward fukushima --tran temp/mission79/fukushima-work/tran --ward-dir temp/mission79/fukushima-2025 --layers-out temp/layers-root/fukushima/layers`→`run-ward-chunks --ward-code 27103 --release 2026-11-18.0 --quarantine-self-intersections --max-total-mb 2000`→`analyze-candidates-vs-roads --work-root temp/ward-run/ward-27103 --ward-code 27103 --layers-dir temp/layers-root/fukushima/layers --existing-jsonl temp/mission79/fukushima-work/fukushima.jsonl --quarantine temp/mission79/fukushima-work/fukushima.quarantine.json --out <新規.json>`
