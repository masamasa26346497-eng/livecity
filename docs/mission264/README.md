# Mission 264: 国土地理院ベクトルタイル(独立系統)×PLATEAU 2024 照合

- 取得元: `https://cyberjapandata.gsi.go.jp/xyz/experimental_bvmap/16/{x}/{y}.pbf` の `building` レイヤ(面)。
  国土地理院コンテンツ利用規約に従う実験提供(基本測量成果ではないと vt_expt.html に明記)。地理院地図Vector(optimal_bvmap)は z16 に building レイヤが無かった。
- 取得: 2,016 タイル(約101MB)、失敗0。`temp/` のキャッシュのみ。**形状は commit しない**。レポートは集計のみ。
- 照合: PLATEAU 2024 CityGML 616,111棟(Mission259の再生成)との面内サンプル被覆。matched≥50%、partial 10–50%、uncovered<10%。
- 結果(24区計): GSI 621,914 / PLATEAU被覆 605,147 / partial 1,530 / 未被覆 15,237(うち<15㎡ 4,201、候補 11,036)。北区 候補319、中央区 候補514。
- 区別は `gsi-vt-report.json`。**候補は欠損確定ではない**(年次差、仮設・付属建物、タイル端の分割、地理院側の線面混在)。高さ属性なし=輪郭のみ。採用0。
- 再現: `node tools/shared-city/citygml-mesh-batch.mjs --out temp/jl --max-mb 400 && node tools/shared-city/gsi-vt-probe.mjs --jsonl-dir temp/jl --out report.json`
- 未達成/別ルート: 基盤地図情報DL(service.gsi.go.jp/kiban/app)はCIから403(登録要)。G空間情報センターは503/302。3次元電子国土基本図ページはCIから接続不可(000)。
  大阪市の高さデータ/点群/DSMの提供状況は未確認。DEMだけから高さは推定しない。
- 権利: 基盤地図情報系の派生DB化・公開は承認要否が未確認。採用・公開は保留。
