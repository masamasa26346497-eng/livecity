# Mission 260: BINの年度確定と、2025公式LOD1との全24区ID差分

## 1. 実BINは2024 CityGML由来(レコード本体が完全一致)
- 2024公式CityGML(270メッシュ, Mission259のバッチを再実行)→`osaka24-fast-pack`で再生成した BIN の **body SHA256 = `b094c16b709a2b6a3dd18cf18b89b298a54fa88d143c6ea34137c55aba5b6a17`**。
  実配信BIN(ChatGPT側で計測)のbody SHAと**完全一致**(615,231棟, 12B×615231)。全体SHAが違うのはヘッダ(`generatedAt`等)のみ。
- 結論: 実BINの建物レコードは **2024年度 CityGML 由来**。ヘッダの `source: "PLATEAU 2025 …"` は誤表示(当時パッカーに固定文字列)。
  訂正: `osaka24-fast-pack.mjs` の既定文言を年度非依存にし、`--vintage 2024` で明示可能にした。**既存BINは書き換えない**(再配信時に付与)。
- Mission259の「中央区18,652」は区判定の自己集計差。本実行の再生成BINは北19,602/中央18,655で実BINと一致。
- 再生成BINの fingerprint: `fingerprint-2024-regenerated.json`(形状なし)。ローカルで実BINと比較:
  `node tools/shared-city/osaka24-fingerprint.mjs --bin osaka24.bin --out fp-real.json` →
  `node tools/shared-city/osaka24-fingerprint.mjs --compare fp-real.json docs/mission260/fingerprint-2024-regenerated.json`
  (`verdict: identical-body` または tile単位の差分。exact=量子化値, coarse=1m/π16丸め。BIN本体は送らない)

## 2. 2025公式LOD1 b3dm から建物別概形を抽出(実測)
- `tools/shared-city/b3dm-footprints.mjs`: b3dm(Draco)を `draco3d`(repo依存に追加せず `--draco` で外部指定)で復号、`_BATCHID`でPOSITIONを建物別に分け、`CESIUM_RTC`中心+y-up→z-up(x,-z,y)でECEF→測地→osaka24原点のローカルmへ。
  建物IDは batch table `gml_id`(=2024 CityGMLのidと同形式`bldg_<uuid>`)。概形は**下端頂点の凸包(approx)**、高さは頂点範囲(`h`)で、`bldg:measuredHeight`と一致を確認(例 4.64 vs 4.6)。座標は北区でlat≈34.717に収まる。
- `official25-batch.mjs`: 24区を区別・再開可能に処理(checkpointは`official25-checkpoint.json`)。**24/24区・1,140タイル全取得・失敗0**。

## 3. 2025 LOD1 vs 2024 CityGML ID差分(全24区, `ward-diff.json`)
- 2025 LOD1 の建物 616,160 棟 / うち2024に同IDあり 616,107 / **2025のみ 53**(淀川区51・西区1・生野区1。`only-diff-ids.json`にIDのみ)。
- 2024にあり2025に無い: 4(区境外overfetch含む可能性)。
- 北区19,601 / 中央区18,655 は2025でも2024とID完全一致(北はBIN比-1=区判定差)。
- **含意: 2025公式LOD1は、2024由来BINに対して新規建物をほぼ追加しない(53棟)。** 「堂島など欠けて見える建物」はPLATEAU 2024/2025の双方に存在しないか、表示側の問題であり、同年度公式の追加では埋まらない。
  2025のみ53棟は概形approx・高さ有りで抽出可能だが、個別利用条件が未確認(G空間情報センター停止)のため**採用保留**(私的検証のみ、形状はコミットしていない)。

## 4. 残件・計画
- 2024/2025未収録の実在建物は、別年度PLATEAU・国土地理院(基盤地図情報の建築物輪郭)等との照合が必要。利用条件確認後に`osaka24-reconcile`で輪郭照合(未実施)。
- reconcileの閾値校正: 同一由来でも回転矩形は重なり<50%になりやすい(Mission259: matched56%/partial44%)。partialは欠損扱いしない。欠損判定は missing(近接BINなし)のみを対象にする。
- 権利: 個別条件未確認のため採用は保留。補完候補16,073は未転送・未採用。
