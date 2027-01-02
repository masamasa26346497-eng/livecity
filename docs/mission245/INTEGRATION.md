# Mission 245: 高速表示・建物補完を従来 Cesium 本体へ統合（opt-in）

統合先は `public/mission37g-osaka-24ward-mvp.html` の単一 Viewer のみ。独立 Viewer / HTML 置換なし。既定URLの挙動は不変（フラグ無しでは何も読み込まない）。

| フラグ | 内容 | 再利用元 |
|---|---|---|
| `?sharedcity=1` | 遠景の簡略3D（`osaka24.bin`・回転矩形近似）を本体 Viewer に重ねる。`?sharedbin=<url>` で場所変更、`?atlas=1` で遠景のみ Canvas atlas（比較用） | #75 第41/42段階 `osaka24-fast.js`(f5882d0) |
| `?supp=1` | 補完候補 `livecity-supplement-export-v1`（publishable=false）の端末内ローカル確認。FileReader のみ・送信/保存なし | #77 `osaka24-local-overlay.js` |

- 接続は `public/mission245-shared-city.js`。`osaka24-fast.js` には `suppress` フックと `refresh/roofPrims` 公開のみ追加（他は無改変）。
- **二重描画回避**: 本体が選択区の公式3D(`allSets`)を表示中は遠景を隠し、全体に戻すと再表示（未選択区の遠景は出ない＝現行 wardgroups と同じ）。
- **座標**: bin の原点/縮尺/規約が本体 `PROJ` と一致しなければ拒否（一律オフセット補正なし）。補完は `znorth-neg-v1` 以外・件数不一致・publishable≠false・重複/不正過多を拒否。
- **bin が無い/壊れている/原点不一致**: 何も追加せず「遠景の簡略3Dは未接続」を表示。本体は従来どおり。
- 実データ（osaka24.bin / 補完export）はリポジトリに無い。`tools/shared-city/osaka24-fast-pack.mjs --input <全市JSONL> --out <bin>` で生成（PLATEAU が必要・未実行）。

## 検収手順（実データ保有側・ローカル）
1. bin を `public/osaka24.bin`（git 管理外）に置く、または `?sharedbin=` で指定。
2. `…mission37g-osaka-24ward-mvp.html?nobuiltin=1&ext45=1&wardgroups=1&wgdebug=1&perf=1&sharedcity=1` を開く。`__lc245.state.shared` が `ready` で、`count` が想定棟数か確認。
3. 近景/遠景を往復し、`__osaka24fast.isDetail()` と表示が追随するか、区を選んだとき遠景が消え全体に戻すと戻るか確認。
4. 補完: `&supp=1` を付け、左上の「補完候補を開く」で export JSON を選択。実測/推定/未確認/不明が色分けされ件数が出る。既存建物との重複は #77 の screen-city-overlay で事前検査済みのものだけを渡す。
5. 比較: 各条件で `copy(JSON.stringify(await __lcPerfProbe.run()))`（フラグ無し / `sharedcity=1` / `fast=1` / 両方）。

## 検証状況
- 合成fixture（空GLB・合成3000棟bin・合成補完6棟）で headless Chromium/SwiftShader の実ブラウザ E2E（`tools/cloud/e2e-shared-city.mjs`）: 既定/遠景/未接続3種/補完/両方ON、近景↔遠景4往復 等。実建物の描画証拠ではない。
- SwiftShader の fps は 1〜2 で実GPUの値ではなく、A/B の優劣判定に使えない。
- NOT_TESTED: 実データ、実GPU、遠景クリック(pick)の実イベント、実24区での位置整合（制御点照合は原点一致の検査のみ）、第41(f32/lazy)との組合せ、区境・道路河川との重なり。

## Mission 246: 実データ接続CLIと区単位LOD代替
- **区単位LOD代替**（`?sharedcity=1`）: 公式3D tileset が `tilesLoaded` になった区の棟だけを遠景から除き（該当1kmタイルを作り直し・数タイルずつ譲る）、他区の遠景は残す。以前は1区でも選ぶと遠景全体が消えていた。未ready の区は遠景を残すので白抜けを抑える。位置補正なし。`?atlas=1` は従来の全体抑止のまま。診断: `__lc245.state.shared.hiddenWards`、`__osaka24fast.state.{hiddenWards,rebuilds}`。
- **実データ接続CLI**: `node tools/shared-city/osaka24-connect.mjs [--input all.jsonl] [--supp export.json] [--serve]`。既存JSONLを探索→`public/osaka24.bin`生成(再開可能)→検査(24区・原点一致・非合成)→補完export検査(未検査/不正は採用0)→本体URL表示。入力が無ければ必須ファイルと所在候補を出して終了(合成で代用しない・取得/再変換しない)。bin は `.gitignore` 済み。
- 未実施: 実データでの実行(このCIに全市JSONLが無い)、第41段階(f32/lazy)の取り込み、実GPU比較。

## Mission 247: 端末内ファイル選択（実データをアップロードせず本体で読む）
- `?sharedcity=1&sharedlocal=1`：`osaka24.bin` を URL fetch せず（404 なし）、左上の「osaka24.bin を選ぶ」から端末内ファイル選択（FileReader/ArrayBuffer のみ。送信・保存・外部URLなし）。
- 検証: magic/サイズ、原点(34.604208/135.52502/111320)と `znorth-neg-v1`、`synthetic=false`、24区すべて、区別件数合計=ヘッダ件数、タイル有り。不合格は拒否して従来表示のまま。`&allowsynth=1` は試験専用。解除・再選択可。
- 補完：`&supp=1` を併用し「補完候補を開く」で `Osaka24-Candidates.json` を選択（未採用・publishable=false・ライセンス未確認の表示）。
- 実データ・実GPUでの検収は所有者側で実施（本CIでは未実施）。

## Mission 248（建物が欠ける問題: LOD消失の修正）
- 原因候補(コード上): (1) `osaka24-fast.js` は `detail`(高度<5500m)で全遠景Primitiveを隠していた。統合経路には独立ローダー(`o.core`)が無いため、公式3D未選択/ロード中/失敗でも白抜けになり得た。(2) 区単位抑止が `some(tilesLoaded)` で、区全体の被覆の証明なしに区の遠景を隠していた。実機の発生区・高度は未確認で、原因確定ではない。
- 修正: 統合経路(`o.core`無し)は近景でも遠景を隠さない(`HIDE_IN_DETAIL`)。区単位の抑止は既定OFF。`?o24hide=ward` で opt-in(全 entry が tilesLoaded の区のみ。二重描画/z-fight のリスクあり)。
- 診断: `copy(JSON.stringify(__lc245.diagnose()))` — bin の状態/件数、描画(prim数・可視数・高度)、区ごとの公式tileset読込状況、補完(未採用・LOD非連動)。
- 補完候補(16,073件)はLODに連動して隠れない(`osaka24-local-overlay.js`は高度判定なし)。未採用・ライセンス未確認のまま。
- 未検証: 実データ(615,231棟)・実GPU。建物IDでの精密置換は未実装(長期課題)。

## Mission 249（北区27127・中央区27128 の欠落診断）
- `copy(JSON.stringify(__lc245.diagnose().a249))` で、カメラ(lon/lat/高度/pitch)、URLフラグ(lod2/lod2ov/wardgroups/sharedcity/sharedlocal/supp/o24hide)、区別のbin既知件数(ヘッダ値。描画棟数とは別)、遠景で隠れているか、公式tilesetのloaded を取得できる。
- 候補16,073件の区分・元GML coverage・#77台帳との照合は未実施(元輪郭・台帳がCIに無い)。推測で棟を消す/採用することはしない。欠落座標(診断のカメラ位置)から絞り込み、許諾済み実データの差分補完は #77 へ引継ぎ提案。
- 実データ・実GPUでの欠落解消は未確認。

## Mission 250: 遠景binの同一オリジン自動読込(手動ファイル選択なし)

- 既定URL(特別クエリなし)で `./osaka24.bin`(同一オリジン静的資産)を自動取得し、厳格検査(magic/サイズ・原点・znorth-neg-v1・synthetic拒否・24区に棟あり)を通った場合のみ遠景に反映。`?sharedcity=0` で無効。ファイル選択UIは `sharedlocal=1`・補完は `supp=1` の明示時のみ(通常画面に手動パネルは出ない)。
- 配信に bin が無い場合(404)は state=`absent` とし成功表示・偽データは作らない(`__lc245.state.shared` / `diagnose()` で確認)。
- ビルド(`build-cloud-preview.mjs`)は成果物に `osaka24.bin` があれば検査し、不合格なら失敗(fail-closed)。
- 取得手順(再現可能): `node tools/shared-city/osaka24-fetch.mjs --url <URL|ローカルパス> --sha256 <台帳のハッシュ>` → `public/osaka24.bin`。HTML(認証ページ)・ハッシュ不一致・検査不合格は保存しない。
- **現状の阻害**: 回収先 `livecity-osaka24.lushquince512.chatgpt.site/osaka24.bin` はこのCIから HTTP 401(Sign in required)で取得不可。認証は回避していない。ハッシュ(期待 `0c7c8b54…a513d`)照合・同梱は未実施。
- 同梱するには `.gitignore` の `public/osaka24.bin` を外して commit が必要(PLATEAU 由来の出典・利用条件確認は所有者)。
- タイル単位の置換(建物ID/被覆の証明)は未実装。既定は248どおり遠景を隠さない。補完16,073棟は未採用・publishable=false のまま(自動読込しない)。

## Mission 253（詳細3D接続の整理と診断）
- 詳細3Dの接続先: 同一オリジン `ext-3dtiles/index.json`（`build-cloud-preview.mjs` が生成、HTMLが読込）。コード内に PLATEAU 公式公開URLは無く、推測URL・代用品は作らない。private release は認証迂回しない。
- 二重描画抑止: bin にIDが無いため、区単位/tilesLoaded/高度のみでは隠さない（既定 248 のまま）。欠損回避を優先。
- `__lc245.diagnose().a249.wards[]`: 区ごとに `bin`（ヘッダ件数）/`detail`（公式 entries・loaded）/`candidatesAdopted`(常に0)/`binDisplayed`/`verdict` を別表示。`candidates` は読込件数のみ。
- 未実施: 実ブラウザE2E（実bin・実GPU）、FPS実測、候補の権利確認と差分照合（#77側の元GML coverage が必要）。16,073候補は転送・採用しない。

## Mission 256: 公式 PLATEAU LOD1 の接続 (public/mission256-official-lod1.js)
- 24区の tileset.json を CI から読取り検証(2027-01-02): 全24区 HTTP200 / asset.version 1.0 / root.boundingVolume あり / 子4 / `access-control-allow-origin: *`。子タイルの個別取得・実描画・座標整合は未検証。
- 出典: 国土交通省 Project PLATEAU(大阪市 2025 LOD1)。PDL1.0系の出典・加工表示が必要。geospatial.jp 個別条件は未確認(未検証)。
- ext-3dtiles/index.json に区があれば無効(既存詳細を優先)。無ければ高度7km未満で、tileset.json を同時2件で順次取得し、カメラに近い区だけ show。BIN は消さない。`?official=0` で無効、`?official=1` で強制。
- 診断: `__lc245.diagnose().a249.official256` / `LC256.state()`。二重描画の区単位抑止は `?o24hide=ward` のみ(既存 opt-in)。
- 既存 Site への反映ファイル: public/mission256-official-lod1.js(新規), public/mission37g-osaka-24ward-mvp.html, public/mission245-shared-city.js。
