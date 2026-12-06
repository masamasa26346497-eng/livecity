# Live City 共通都市基盤 Phase 1 — 設計・基点・分解(Issue #75)

状態: **Draft / 技術実証**。実GPU計測・R2/CDN 実体は未実施。`main` / 既存PR / 既存ブランチは無変更。

## 1. 基点SHAと稼働状況(2026-12-06 時点・`gh`/`git ls-remote` 実測)
| 対象 | 実HEAD | 状態 |
|---|---|---|
| **本作業の基点(最新の正常な基点)** | `1a535a643bbd02687846b155e94a87b971b8ebf7` (PR #74 head, Mission240A) | PR #74 open/MERGEABLE、Vercel 成功(2026-12-03)。base は #68 ブランチ |
| PR #68 / `claude/issue-67-20261114-1354` | `869b3d0f1bb4550d5559f18371865a93d145b0ed` | open。Mission213/218 合格版(第6/7段階・LOD0)。**変更せず** |
| PR #66 / `claude/issue-65-20261114-0017` | `05d20e1df4a4f5cb4d8223cb1a6eedd201044880` | open、**本日 02:28Z も更新あり=進行中**。欠損補完。**変更せず・競合回避のため別ファイルで隔離** |
| `main` | `233846f2e1a72452fd0e5796cae595393e298870` | 3D Tiles/37D HTML を含まない(別系譜・merge base なし)。基点に不適 |
| `supplement-sumiyoshi-compare` workflow (main) | 2 回連続 failure(02:22Z, 02:39Z) | 本Issueの範囲外。未調査・未変更 |
注意: `main` と #68/#74 は履歴が独立(no merge base)。`claude/issue-75-...` は #74 先頭から切り直した(ローカルreset→専用ブランチへ初回push。既存ブランチへのpushなし)。

## 2. 「何が端末で繰り返されているか」の分解(コード読み)
既に**事前生成済み**: 3D Tiles GLB(`mission37b-3dtiles/osaka-sumiyoshi-9tile`: 詳細9+粗2、計10.4MB)、ids/attrs sidecar、37C レイヤー(道路/河川/鉄道/公園/ラベル)、24区の LOD0(#68)。
端末で毎回やっていること(37D `mission37d-sumiyoshi-mvp.html`):
| 段階 | 現状 | 共通化の余地 |
|---|---|---|
| 取得 | Vercel 既定ヘッダ(`max-age=0, must-revalidate`)の静的JSON/GLB。warm でも条件付き再検証の往復 | **内容ハッシュURL+immutable**で再検証0回 |
| 展開/解析 | JSON(道路 255KB 等)を毎回 `JSON.parse`、GLB は Cesium が毎回 parse | 配信側 gzip/br(JSON)。GLB parse は端末依存で残る |
| 座標変換 | local-meters→経緯度→ECEF を毎回(道路ポリライン等)。タイル transform は tileset.json に既に焼込み | 遠景は事前生成 SVG(座標変換不要)。manifest に合成済み modelMatrix を保持 |
| 描画/GPU upload | 起動時に粗LOD+詳細を SSE に応じ upload。常時描画ループ | 遠景は SVG(GPU不使用)、選択範囲のみ upload、非選択は destroy |
| ラベル | 駅名/町名を Cesium Label/Entity で毎回生成 | 本Phaseでは未変更(次段階) |
**重複開発回避**: LOD0 生成(`tools/cloud/city-lod0.mjs`)・区グループ(`mission219b-ward-groups.js`)・building 補完(#66)は触らず、manifest で「参照」するだけ。

## 3. 設計
### 3.1 共通版 manifest(`public/shared-city-pilot/manifest.json`, schema `livecity-shared-city-manifest/1`)
- `version`、`area`、`coordinate`(convention `znorth-neg-v1`, 投影 clat/clon/mpd, bboxLocal, tileSizeM)、`canonicalId`(policy: **不変**, sidecar)、`source`、`rights`(公開 **未承認** を明記)、`lodPolicy`、`totals`。
- `assets[]`: `kind`(glb-coarse/glb-detail/ids/layer/attrs)、`src`(既存パス)、`url`(`a/<kind>/<sha256先頭16>.<ext>`)、`sha256`、`bytes`、`gzipBytes`、`lod`、`parent`、`regionRad`、`geometricError`、`modelMatrix`(親×子transform 合成済み)、`tile{tx,tz}`、`buildings`。
- 生成: `node tools/shared-city/build-manifest.mjs`(決定的。`--check` で鮮度検査)。GLB は**複製しない**(既存を内容ハッシュURLで別名配信)。
### 3.2 配信アダプタ(`tools/shared-city/serve.mjs`)
- ローカル静的HTTP: `/shared-city-pilot/a/...` を manifest で実ファイルへ解決、`Cache-Control: immutable 1y`、ETag/304、gzip/br(JSON/SVG。GLB は `--glb-gzip` で opt-in)、CORS `*`(ローカルのみ)。manifest は `max-age=60, must-revalidate`。
- **R2/CDN は設定案のみ**(`R2_CDN_PLAN.md`)。同じ契約(ハッシュキー・Cache-Control・manifest だけ短命)で再現できる。
### 3.3 遠景→詳細(`public/shared-city-pilot/index.html`)
1. 事前生成 `overview.svg`(66KB, 道路/河川/鉄道/公園 + 9クリック領域)を即表示 — **GPU・WebGL不要**。
2. Cesium を並行ロード。区画クリック(または自動)で、その範囲の詳細 GLB のみ `fetch`(AbortController・世代トークンで旧要求キャンセル)→ Blob URL → `Model.fromGltfAsync`(manifest の modelMatrix)。
3. 失敗時: ①ハッシュURL失敗→既存パスに fallback、②manifest 失敗→従来 tileset 方式にフォールバック、③再試行ボタン。
4. メモリ: LRU(既定6タイル)超過分を `destroy()`、Blob URL は revoke。
5. 遠景方式比較(`?mode=shared` = SVG、`?mode=shared-coarse` = 粗LOD GLB 2.2MB)。**採用: SVG**(理由は RESULTS.md の実測)。自由回転・クリックは詳細3Dで従来同等(Cesium の標準カメラ + `scene.pick`)。
## 4. 非目標/制約
GPU映像ストリーミング・R2アカウント/鍵/アップロード・Secrets/Workflow変更・実データの Vercel/artifact 公開は**行わない**。実データは既に repo 内にある利用権確認済み既存資産のみ(再取得なし)。`vercel.json` の buildCommand は `temp/cloud-preview/static` を出力するため、`public/shared-city-pilot/` は **Vercel preview には載らない**(=未承認公開が起きない)。
