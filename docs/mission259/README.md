# Mission 259: 公式CityGML原本の取得→既存変換→24区入力の生成

## 取得元の確認(実測)
- G空間情報センター(CKAN `package_show` / dataset ページ)は **サービス一時停止**(API HTTP 503、dataset は 302→お知らせ)。2025 CityGML ZIP の URL/容量はここから取得できない。
- PLATEAU VIEW カタログ `https://api.plateauview.mlit.go.jp/datacatalog/plateau-datasets`(HTTP 200)の大阪市(27100)建築物は2025年度 **3D Tiles のみ**(LOD1 24区/LOD2 19/LOD3 4)。CityGML 2025 の URL は載っていない。推測URLは404(実測)。
- 取得できた実CityGML: 既存probe(`data/reports/mission36k-citygml-zip-probe.json`)の **2024年度** `27100_osaka-shi_city_2024_citygml_1_op.zip`(1,523,942,100B, Range対応)。**2025原本ではない**。建築物GML 270メッシュ(圧縮361MB/展開8.4GB)。

## 実行結果(既存ツール再利用、合成なし)
- `tools/shared-city/citygml-mesh-batch.mjs`(新規・再開可能)が ZIP を HTTP Range でメッシュ単位取得し、既存 `mission36k-convert-citygml-runtime.mjs` で JSONL 化。
- 270/270 メッシュ成功、**616,111 棟**、所要約3分、全メッシュで duplicateIds 0。メッシュ別の GML/JSONL の SHA256・件数は `checkpoint.json`。
- 区別の取得/変換実績(全24区の棟数)は `selfcheck-per-ward.json`(N03区境で分類)。区境外の881棟は隣接市へのoverfetchで欠損ではない。

## 重要な発見(要確認)
2024 JSONL を既存 `osaka24-fast-pack` で詰めると **615,231棟・7,389,159B・24区** で、回収済み実BINと棟数・サイズが完全一致。北区 19,602 も一致、中央区は 18,652(実BIN側は 18,655、差3)。実BINの元が2024 CityGML由来の可能性が高い。ただし SHA は `867ca470…`(再生成物)≠実BIN `0c7c8b54…`(ヘッダ差の可能性。未確認)。「実BINは2025由来」という前提は要再確認。
- 自己整合チェックの matched は約56%、partial 約44%。**回転矩形近似は重なり50%未満になる棟が多いだけで欠損ではない**(同一データ由来なのに partial になるため)。Mission258の閾値は実BIN照合前に見直しが必要。

## 再現手順
```
node tools/shared-city/citygml-mesh-batch.mjs --out temp/jl --max-mb 400   # 約3分、再開可
cat temp/jl/*.jsonl > temp/all.jsonl
node tools/shared-city/osaka24-reconcile.mjs --bin <実osaka24.bin> --official-dir temp/all.jsonl --out report.json
```
JSONL(約245MB)は git/artifact にしていない(workflow 追加権限なし)。実BIN・候補16,073は CI に送っていない。

## 未実施
- 2025 CityGML の取得(CKAN停止中)。復旧後に `package_show` で resource URL を得て probe を差し替える。
- 実BINとの照合(CI に無い)。権利確認済み別年度/基盤地図の輪郭照合。
