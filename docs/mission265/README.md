# Mission 265: 国土地理院ベクトルタイル由来の独立建物輪郭(24区・高さなし)

## 権利確認(2027-01-02, CIから実取得して確認した範囲)
- `maps.gsi.go.jp/development/vt_expt.html`: ベクトルタイルは「国土地理院コンテンツ利用規約に従って利用できる(実験提供で基本測量成果ではない)」。
- `maps.gsi.go.jp/help/termsofuse.html`: 地理院タイルには「第三者が権利を有するもの」「個別法令による制約があるもの」が含まれ得ると明記(詳細は「地理院タイルのご利用について」)。
- デジタル庁 公共データ利用規約 1.0(PDL1.0): 出典記載、加工の明示、第三者権利は利用者責任、CC BY 4.0互換。
- **未確認**: `www.gsi.go.jp/kikakuchousei/kikakuchousei40182.html`(CIから接続不可 000)、「地理院タイルのご利用について」本文、experimental_bvmap の building レイヤー固有の例外。読めた範囲では building レイヤー固有の例外・第三者権利の記載は見つからなかったが、**不存在の確認ではない**。
- 対応: 出典表示と加工明記(manifest.source.attribution・画面注記)を付け、`ownerOnly:true / publishable:false` のまま。公開・main採用はオーナー判断。基盤地図情報DL(403)の別ルートは使っていない。

## 処理(`tools/shared-city/gsi-supplement-build.mjs`)
z16 2,016タイル(失敗0) → building面の外周 → バッファ重複は重心所有タイルのみ採用+重心/面積キーで重複除去 → 区判定 → PLATEAU 2024(616,111)+2025(LOD1概形616,160、2024未収録ID53のみ追加)への被覆率(格子サンプル)で分類。
- 被覆≥50%: 除外(PLATEAU既存) / 10–50%: 保留(partial) / <10%: 15㎡未満=除外(micro)、水域内=除外、細長(面積/周長²<0.02)=保留、タイルバッファ端で切れた=保留(clipped)、残り=**採用(accepted)**。
- 結果(全24区): GSI面 573,045(重複除去後) / PLATEAU被覆 557,760 / partial保留 1,491 / micro除外 3,492 / 水域 2 / 細長保留 205 / clipped保留 122 / **採用 9,973棟(合計 約115万㎡)**。区別・北区277・中央区449・代表座標は `report.json`。
- M264(621,914/候補11,036)との差: M264 はバッファ重複が残っていた。今回は重心所有で除去し、2025概形・水域・細長・端切れを追加で除外/保留。
- 旧Overture 16,073候補とは合算していない(別系統・未使用)。

## 出力(コミット済み・派生データのみ、約1.8MB)
- `public/gsi-bvmap/manifest.json`, `{wardCode}.json`(24シャード)。各シャードに SHA256・サイズ・件数。座標 znorth-neg-v1(本体PROJと同一)、**高さなし(輪郭のみ、推定しない)**。
- 再現: `node tools/shared-city/citygml-mesh-batch.mjs --out temp/jl --max-mb 400` → `npm i draco3d`(scratch) → `node tools/shared-city/official25-batch.mjs --out temp/o25 --draco <node_modules>` → `node tools/shared-city/gsi-supplement-build.mjs --jsonl-dir temp/jl --o25-dir temp/o25 --out public/gsi-bvmap`。
- GSI生タイル(約100MB)・PLATEAU JSONLはコミットしていない。

## 本体統合(`public/mission265-gsi-outline.js`)
同一Viewerで既定自動ロード(手動選択不要)。`./gsi-bvmap/` が無ければ何もしない。`?gsi=0` で無効。黄色の薄い面(高さ2.2m)として、公式3D・BINの下に置換せず追加表示(公式建物・BINは消さない)。診断: `LC265.api.state()`。

## 限界
- accepted は「PLATEAUに無い地理院の建物輪郭」であり、実在・欠損の確定ではない(年次差、仮設・付属建物、ftCode差は未検査)。採用=表示対象であって正式採用ではない。
- 被覆判定は格子近似。2025は概形(approx)。実GPU・実ブラウザでの描画/位置/FPSは未検証。
- 高さ: 無償・条件明確なDSM/点群は未取得のため3D化していない。建物輪郭追加と3D完成は別集計(3D完成 0)。
