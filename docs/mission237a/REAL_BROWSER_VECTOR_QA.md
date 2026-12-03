# Mission 237A: 実機診断(2026-12-02T13:48Z)の精査とベクタ診断の修正

## ユーザー実機診断の事実(Chrome157, `wardgroups=1`)
- 4区(北/中央=detail, 西/浪速=coarse) 54,724棟 mounted、failed=0、LOD2 ready(10,698棟)。`hints=[]` → 236A の誤ヒント修正は確認済み。
- `errors37g` は `towns-24.json 未接続` のみ。施設 404 は消えた。
- 未計測: 初描画ms・FPS・位置整合。

## 判定できないこと
- **施設配信の成否**: camera h=10220m > `FAC_WARD_MAX_CAM_H=9000`(HTML 2754行)。`updateFacilitiesNear` は高度超過で即 return するため、区ロード自体が走っていない。404 が無いのは配信成功の証明ではない。
- **24区の道路/河川/公園が描画されているか**: 診断の `server.*` からは判定不能(下記)。

## 根本原因の整理(コード監査。新規ビルドなし)
- `server.layers.off=true` は `build-cloud-preview.mjs:364` が静的 diag.json 生成用の一時 serve に `--no-auto-layers` を付けたため。意味は「ローカル MapLayers 自動検出の停止」であり、クラウド成果物の配信状態ではない。
- `server.data.roads/rivers` の「内蔵サンプルのみ」文言は `LAY`(ローカル検出)が null なら、index.json の `layersWards` が存在しても出ていた(誤解を招く)。
- 実描画の決定要因: `ext-3dtiles/index.json.layersWards`(HTML 1061行で `vecWards` に取り込み) → `mountWardVec` が `ext-3dtiles/<ward>/layers/layers-report.json` を probe(1505行付近) → `stats.vec45i`。
- 生成側: `vercel.json` は `--all-wards` → `SINGLE=true`(build 42行)。道路(`ROADS` 既定ON)・水域(`WATER` 既定ON)は区ごとに生成され、成功時のみ `layersWards` に登録(175行)、`layersReport` に記録。
- この環境にはビルド成果物(`ext-3dtiles/`)が無いため、実際に layersWards が入っているかは **NOT_TESTED**。ベクタ欠落が真実だと示す証拠は現時点でなく、修正すべきバグも未発見(架空の修正はしていない)。

## 修正内容
- `tools/lod2/vector-diag.cjs`(新規): `layersWards` を根拠に roads/rivers を判定。`layers.off` の意味を `scope/note` で明示。`indexLayersWards` 件数を出力。
- `lod2-preview-serve.cjs`: 上記を `dataStatus()` / `layersSummary()` に接続。
- `lod2-diagnose.js`: `out.vector`(段階判定: index-empty / error / not-mounted / zero-geometry / mounted)と `out.facilities`(高度ゲートの注記)を追加。
- テスト: `tests/mission237a-vector-diag.test.cjs`(4件, Node 実行時)。

## 町名・駅運営会社(read-only 監査)
- `public/mission145-data/` には `stations-24.json` のみ。`towns-24.json` は無い。駅の `operatorData.connected=false`。
- どちらも新規データ取得(e-Stat 町丁目境界 / OSM 路線)が必要 → **ユーザー承認待ち**。創作データは入れていない。

## 次にユーザーが1回だけ行う操作
1. 新 Preview で都心を選び、**高度 9km 未満**までズームインして Network で `map-data/osaka-city/facilities/ward-manifest.json` → `wards/<区>.json` が 200 か確認。
2. Console で `copy(JSON.stringify({v:(await __lc152.diagnose()).vector,f:(await __lc152.diagnose()).facilities,i:__lcWG.snapshot().stats.vec45i}))` を貼る。`vector.stage` で原因が段階特定される。
