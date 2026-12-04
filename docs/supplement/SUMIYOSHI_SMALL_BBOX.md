# 住吉小範囲 bbox（Mission 241C）

## 導出根拠（実ファイルから。捏造なし）
- 入力: `public/map-data/osaka-city/buildings/osaka-sumiyoshi/manifest.json`（tileSize 500、tiles 52件）。
- 選定: 周囲 3×3 タイルがすべて manifest に存在し、棟数が多いタイルを選んだ。該当は tile (tx=-6, tz=-1)（1449棟）。
  周囲 (-7..-5, -2..0) は全て存在（371/807/999/1329/1483/1054/874/834）。
- タイル範囲（world m）: x∈[-3000,-2500], z∈[-500,0]。この内側の 400m×400m を採用: x∈[-2950,-2550], z∈[-450,-50]。
- 投影（PR#74 の PROJ と同式）: clat 34.604208 / clon 135.525020 / mpd 111320、lon=clon+x/(cos(clat)·mpd)、lat=clat−z/mpd。
  cos(clat)≈0.82309 を**手計算**した（誤差は数 m 程度で、周囲タイルが存在するため結果に影響しない見込み）。
- 結果 bbox（MINLON,MINLAT,MAXLON,MAXLAT）: `135.4928,34.6047,135.4972,34.6083`
- 注意: この計算は node で検算していない。投影式の検算は `tests/supplement-cesium-adapter.test.js` の投影テストを参照（未実行）。

## 実行状況（このrun）
- `node -e`（manifest集計）: 権限拒否（1回）。以後反復せず、grep で manifest を読んで代替した。
- `uvx overturemaps download ...`: 権限拒否（1回）。反復・迂回なし。
- よって **候補は未取得、2025 footprint も未取得。照合数・新規・保留・重複はすべて未計測**（0件ではない）。

## owner が実行する最小手順（ローカルPC。公開Gitには入れない）
```bash
uvx overturemaps download --bbox=135.4928,34.6047,135.4972,34.6083 -f geojson --type=building -o ../private/ov-sumiyoshi.geojson
node tools/supplement/build-supplement-layer.js \
  --existing-dir public/map-data/osaka-city/buildings/osaka-sumiyoshi \
  --candidates ../private/ov-sumiyoshi.geojson --candidates-format geojson \
  --source overture --source-version <release> --acquired-at <ISO> \
  --out-dir ../private/supplement-out-sumiyoshi
```
- `--license-verified true --attribution ...` は ODbL 条件（https://docs.overturemaps.org/attribution/）確認後のみ付ける。未付与なら `publishable:false` で、レイヤーは読まない（fail closed）。
- 比較相手は main 配信の住吉 LOD1 タイル（**配信データとの比較**。元 PLATEAU 2025 との比較ではない）。2025 形状の監査は `tools/lib/plateau2025-source-adapter.js` に footprint GeoJSON を渡す必要がある。
- 出力 `counts`（新規/一致/保留）と `hold.json` の reason 別件数を共有してください。

## 検証用 workflow
登録済み `supplement-offline-test.yml` は旧2ファイルのみ対象。`proposed-ci/supplement-offline-test.yml.proposed` の 5 ファイル版へ差し替えて dispatch が必要（owner 操作・未実施）。
