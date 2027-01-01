# 大阪市24区 全域プレビュー（単独HTML）

`public/osaka24-official-preview.html` — 1ファイルで開ける。実データはリポジトリに含めない。

- **データ**: PLATEAU 大阪市 **2025年度 建築物モデル LOD1**（3D Tiles）。24区すべての公式配信URL（PLATEAU配信サービスのデータカタログ `api.plateauview.mlit.go.jp/datacatalog/plateau-datasets` で取得した `assets.cms.plateau.reearth.io` の tileset.json）を **ブラウザから直接ストリーム**。鍵不要・CORS許可(`access-control-allow-origin: *`)を確認済み。私有データの送信なし（GETのみ）。
- **Cesium**: 1.121.1 固定（jsDelivr CDN）。Ion不要（トークン空、ベースレイヤー無し）。
- **表示**: 初期画角=24区全域（斜め上空）。SSE LODで遠景は粗い・拡大で詳細。区を切り替えずカメラ移動で隣区へ。左パネルの区ボタンは移動のみ。「全域に戻る」。建物クリックで属性（ID/区/高さ/階数/出典）。
- **明示事項**: 本体 `mission37g-osaka-24ward-mvp.html` ではない独立プレビュー。LOD1・テクスチャなし色分け表示（高さ別）。補完候補・町名・駅は**含まない**（道路・河川は地理院 淡色地図を個別ON/OFFで重ねる）。別年度データは使っていない（2025のみ）。位置補正なし。未読込の区は左パネルに「未読込」と表示。
- **権利**: 出典表示あり（画面右上）。PLATEAUサイトポリシーに従う。補完の正式採用とは無関係。

## 起動
```
node tools/shared-city/osaka24-preview-check.mjs --serve-only --port 8765
# → http://127.0.0.1:8765/osaka24-official-preview.html をChromeで開く（127.0.0.1限定）
```
または `public/osaka24-official-preview.html` を直接開く（file://でも動作するはず。未検証）。

## 検証（headless Chromium + SwiftShader、実GPU未検証）
`results/osaka24/check7.json`（`check1〜6` は修正過程の記録）:
- JSエラー 0、タイル失敗 0、未読込区 0。
- 初回の実建物表示: 約2.6〜2.8秒（tileLoad基準、CDN/ネットワーク依存）。
- 24区すべてで、その区へ移動して実建物が選択される（>200棟）ことを確認: **24/24**（件数は各区の一部タイル分）。
- 広域→拡大→隣区移動→全域復帰: 全域復帰で約15万棟が選択された。
- 建物の実マウスクリック→属性パネル（出典付き）: 成功。
- 全域初期画角の全24区が同時に埋まるまでは、SwiftShaderでは数分（描画律速）。実GPUでの所要は未測定。

## 発見した不具合と対処
- SSE=32 では全域高度でルートタイルが要求されず何も表示されなかった → SSE=8（全域から粗いルートを取得）。
- requestRenderMode で読込後に再描画されず停止 → 読込中は250msごとに再描画要求。

## 未検証
実GPU、Windows実機、file://直開き、本体HTML(wardgroups)への組込み、LOD2/テクスチャ、補完の重ね表示、道路/河川の同時表示、PLATEAU配信URLの恒久性（カタログのURLはデータ更新で変わり得る）。

## 第32段階: 本体 `?osaka24=1` と単独版の改善（基点 63e191c）
- `public/osaka24-core.js`（共通コア）を単独版（`build-osaka24-standalone.mjs` でインライン化）と本体が共用。
- **本体**: `mission37g-osaka-24ward-mvp.html?osaka24=1`（ツールバー「全市24区」→「元の表示へ」）。本体の既存建物 tileset は非表示にして重複描画なし。既定(flag なし)・wardgroups・補完の経路は不変。
- **単独版**: 状態表示を「建物が実際に選択された区数(numberOfFeaturesSelected>0) / 読込中 / 失敗」に変更（旧「表示済」は allTilesLoaded 依存で誤表示）。UI は折りたたみ式。区あたりキャッシュ 24MB(+24MB)。
- **file:// 不具合の原因**: Cesium 1.121 は module worker。Chrome は file:// の blob module worker を拒否するため、単独版のみ classic worker 系の Cesium 1.108.0 に固定（セキュリティ無効化なし）。本体は従来の 1.121.1（http 配信前提）。
- **5区が0棟のままの原因**: 各区ルートの画面誤差(7〜9.7)が SSE 閾値(10)未満で、ルート自体が一度も要求されない。区ごとに閾値をルート誤差の80%へ下げて解消。
- 起動: `node tools/shared-city/osaka24-check2.mjs` は計測用。本体は `public/` を http 配信して `?osaka24=1`。
