# 24区の補完をオフライン入力で一括生成 (`run-city-offline.mjs`)

Issue #77。STAC(429)を避け、事前に取得済みの2入力から全市の補完 overlay を出します。**非公開・publishable=false・自動採用なし**。

## 入力
- `--zip` : PLATEAU 2025 公式ZIP（`data/reports/mission79/source-lock.json` に対応する `27100_osaka-shi_city_2025_citygml_1_op.zip`）
- `--candidates` : Overture buildings `2026-11-18.0` の GeoJSON Feature 改行区切り（WGS84。id/geometry/sources/height 等。全市bbox。RS文字付きも可）
- `--out` : 出力先（`temp/` 等。git追跡dir配下は拒否）

## 実行
```
node tools/supplement/run-city-offline.mjs --zip temp/osaka.zip --candidates temp/osaka.geojsonseq --out temp/city24
# 任意: --release 2026-11-18.0  --wards 27118,27127  --max-chunks N  --no-quarantine  --prepare-only(展開と索引だけ)
```
必要: Node 18+、`unzip` CLI、本repoの `tools config data/reports/mission79 data/processed/osaka-city/boundaries`。Linux/macOS/WSL（PATH差替えに sh を使用）。追加npmパッケージ・ネットワーク・秘密は不要。

## 処理
1. 24区を N03 公式境界で3次メッシュ単位のチャンクに分割し、必要な **lock内 bldg メッシュだけ** ZIPから1回ずつ `<out>/cache-bldg` へ展開（サイズ一致なら再開スキップ。ZIPと lock の不整合は中断）。
2. 候補を1パスで 0.01° セルの索引へ（不正行/形状なし/範囲外を分けて計数）。メモリは一定。
3. 既存 `run-ward-chunks.mjs` を区ごとに実行。`uvx overturemaps` をオフライン代替（`city-offline-uvx-shim.mjs`）に差し替えるだけで、**判定・元GML再照合・保留/既存一致/新規の分離・区ポリゴン重心判定・ID重複排除・自己交差隔離は既存のまま**。全市共通原点・`znorth-neg-v1` も既存変換。
4. 区別 `overlay-merged` を `city-overlay.mjs` の `mergeCity` で **1つの manifest + tile 群**（`<out>/overlay-city`）へ統合し `verifyCityOverlay` を実行。

## 出力
- `<out>/city-summary.json`（匿名集計: 区別チャンク done/未判定/停止/失敗、一意候補、overlay件数、verify）。形状・IDは含まない。
- `<out>/overlay-city/`（非公開形状。Git/公開へ置かない）。`node tools/supplement/city-overlay.mjs verify --dir <out>/overlay-city` / `serve` で #75 の本体へ接続可。
- 再開: 同じコマンドを再実行（`ward-run/ward-<code>/state.json`、索引マーカー、展開サイズで判定。失敗は再試行せず停止し次区へ）。

## 既知の限界
- 各チャンクで隣接メッシュGMLの変換を既存コンバータが再実行する（メッシュ単位の変換キャッシュは未実装。既存ファイル無変更のため）。全区で時間が長い場合は `--wards` で分割。
- lock外メッシュに接するチャンクは「未判定」（0棟とは扱わない）。保留は昇格しない。
- 実データでの全市実行は未検証（テストは合成サンプルのみ）。
