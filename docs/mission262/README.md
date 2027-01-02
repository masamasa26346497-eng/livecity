# Mission 262: ローカル補完候補 × 実BIN オフライン照合

実行(ChatGPTローカル、依存なし Node18+、外部通信なし):
```
node tools/shared-city/osaka24-candidates-check.mjs --bin osaka24.bin --candidates /LiveCity/Osaka24-Candidates.json --out report.json
# 任意: --ids-out ids.jsonl (id/区/分類/高さ区分のみ)  --with-geometry (輪郭を含む。ローカルprivate専用)
```
必要ファイル: `tools/shared-city/osaka24-candidates-check.mjs`, `osaka24-reconcile.mjs`, `osaka24-fast-pack.mjs`, `data/processed/osaka-city/boundaries/ward-classification-polygons.json`。
出力(既定は集計+SHA256のみ): 区別/出典別/版別/データセット別/高さ出典別/license別/status別、候補→BIN分類(duplicate / overlap-ambiguous / near / novel / micro)、区境10m以内の数、id集合ハッシュ。
未検証: 道路・水域・2025公式との照合(入力未対応)、実描画。BINは回転矩形のため duplicate は保守的。license=unknown / status=hold は書き換えない。

## 表示(public/osaka24-local-overlay.js)
高さ区分: measured / estimated / unverified / unknown(輪郭のみ)。今回 `heightSource==='unknown'` は h があっても unknown(押出さず輪郭のみ)に変更(未知高さを実測風に見せない)。`?supp=1` のローカルファイル選択のみ。Git/Siteへ転送しない。

## 権利(確認条件・承認待ち)
- Overture buildings は ODbL。派生DBの提供・集成DBの区別(§4.4-4.6)と出典表示(attribution)が必要。内部利用のみなら提供義務は限定的だが、公開・配布前に所有者判断が必要。
- 混在ソース(OSM/Zenodo/Microsoft)の各ライセンスは release 単位で要確認。license=unknown は書き換えない。正式採用は権利・品質ゲート後。
- GSI基本測量成果の加工は申請要の場合あり。申請・公開・配布は無承認で実行しない。
