# Mission 261 — 独立ソース(OSM)による実在欠損候補の抽出(私的比較・採用保留)

## 結論(実測)
- **OSM 実データの取得は未完了**。CI から Overpass (overpass-api.de / kumi / private.coffee) が 504 または 60s タイムアウトで応答せず、北区・中央区の照合結果は **0 件・未実施**。
- PLATEAU 2024 CityGML は北区・中央区を含む 83 メッシュ(251,384 棟)を再取得済み(temp、非コミット)。
- 2024/2025 共通 ID の形状・高さ差統計、2025 のみ 53 ID の採用は未実施/保留(G空間情報センター 503)。

## 権利の整理(確認できた範囲)
- GSI 基盤地図情報・地理院Vector: `maps.gsi.go.jp/help/use.html` は CI から本文を取得できず(JS ページ)、`gsi.go.jp/LAW/2930-index.html` は接続不可。**条件は未確認**。依頼文のとおり、基本測量成果の加工・公開は承認(申請)が必要な場合がある前提で、**取得・採用・サイト反映は保留**(申請送信なし)。
- OSM: ODbL。帰属「© OpenStreetMap contributors」必須、派生データベースの公開は Share-Alike。PLATEAU(PDL1.0)との混合配布の可否は未確定のため、**私的比較のみ・公開/採用保留**。
- Overture: 建物は複数ソース混在(OSM/Microsoft/Google 等)で個別ライセンス追跡が必要。未取得。

## 追加物
- `tools/shared-city/osm-gap-probe.mjs`: PLATEAU JSONL 輪郭の格子索引に対し、OSM 建物 way のサンプル点被覆率で covered(≥50%)/partial/uncovered に分類。uncovered は micro(<15㎡)/structure(付属構造タグ)/candidate に分け、candidate は `publishable:false, adopted:false`、高さは OSM `height` タグ明示分のみ(推定しない)。タイル単位キャッシュで再開可能。
- 限界: OSM multipolygon relation 未評価。candidate は欠損確定ではない(新築・OSM 誤り・2025 更新を含む)。

## 実行
```
node tools/shared-city/citygml-mesh-batch.mjs --out temp/jl --meshes <mesh,...>
node tools/shared-city/osm-gap-probe.mjs --jsonl-dir temp/jl --bbox 34.655,135.47,34.745,135.545 --out report.json --cand-out cand.jsonl
```
Overpass が復旧していれば再開可能(`temp/osm-tiles` にタイルキャッシュ)。

## ビューア修正
- 配信 BIN の出典表示を「PLATEAU 2025」→「PLATEAU 2024 CityGML」に訂正(Mission260 の body SHA 一致が根拠)。BIN 自体は無変更。
- 「3D建物が見えるのは0区…未配信」を「この配信(ext-3dtiles)で詳細3Dを持つのは N 区」に改め、遠景BIN・公式LOD1 は別表示であると明記(登録数≠描画数)。
