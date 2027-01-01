
## 全市overlay 単一JSON export（Issue #77 / #75 連携・非公開）

`node tools/supplement/export-city-overlay-json.mjs --dir <overlay-city> --out <新規.json>`

- 入力: `manifest.json` + `tile_*.json`（run-city-offline の `overlay-city`）。`verifyCityOverlay`（schema=`livecity-supplement-layer-v1` / layer=`supplement` / `znorth-neg-v1` / tileSize>0 / `publishable=false` / 件数・ID重複0）を通らなければ書かない。
- 出力: `{ schema:'livecity-supplement-export-v1', publishable:false, manifest, tiles:{ 'tile_<tx>_<tz>.json': {tx,tz,tileSize,layer:'supplement',count,buildings[]} }, verify }`。`manifest`/`tiles` は本体の `window.__lcLocalPrivateSupplement` と同形。
- 自動採用なし。既存出力の上書き禁止。出力先は git 追跡配下不可。形状を含むため temp 配下のみ、commit/公開しない。
- #75 は `manifest.tiles[].file` をキーに `tiles[file]` を引く（tx/tz はタイル原点=tx*tileSize）。座標は局所 (x=東, z=南) `znorth-neg-v1`、`b.h==null` は高さ不明。

## run-ward-chunks / run-city-offline 追加オプション
- `--preconverted-dir <dir>`: `<GML名>.jsonl` + `<GML名>.report.json`（+`.quarantine.json`）を連結（ID重複排除・converted行数照合・skipped合算）。不足は停止（黙って旧動作へ戻さない）。未指定なら従来どおり変換器を実行。
- `--slim-done`: チャンクdone後、その work 配下の `existing-2025.jsonl` と `gml/` のみ削除（>5%重なり判定を `overlap-held.json` に保存してから）。overlay/compare/classes は残す。
- `run-city-offline --merge-only`（zip/candidates不要）/ `--merge-all`: 既存の全24区 `overlay-merged` を再統合（無い区は含めない）。
