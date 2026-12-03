# Mission 238A 建物写真索引 404 の修正

## 元の事象
ユーザー実機診断(2026-12-02 13:50:58 UTC)で `photo-index: map-data/osaka-city/derived/building-photo-index.json → HTTP 404` が 6 回。

## 根本原因(コード上の確認)
- `build-cloud-preview.mjs` の `EXCLUDE_TOP` が `map-data` を丸ごと除外しており、写真索引 3 ファイルが成果物に載っていなかった(施設と同じ配信漏れ)。
- `loadPhotoIndex()` は失敗のたびに `photoIdxPromise=null` に戻すため、建物クリックごとに 404 を再発行していた。
- 実 Vercel 上の HTTP 状態は認証のため未確認。上は構成からの判断。

## 修正
- `tools/cloud/facilities-pack.mjs` に `copyPhotoIndex`: `derived/` の `building-photo-index.json` / `photo-dates.json` / `photo-review.json` の 3 ファイルだけを許可リストでコピー。ファイル欠落、容量範囲外(索引 12MB・他 1MB 超)、JSON 不正、構造不正(records / byCanonicalId / policy / sources、dates、holds / adds)はビルド失敗(fail-closed)。内容は加工せず、ライセンス・撮影日・hold・個人宅除外の既存ガードは変更なし。
- `findForbidden`: 上記 3 ファイルのみ許可。`google-places-*-mapping.json` など derived の他ファイル、`*.local.json`、他の map-data は拒否のまま(236A のような後段検査での失敗を防ぐため、実データで guard 通過をテスト)。
- `loadPhotoIndex`: 失敗後 20 秒は再取得せず同じエラーを返し、その後に再試行。同時要求は既存の Promise を共有。エラーは隠さず、UI の「写真索引を取得できませんでした」と再試行ボタンも従来どおり。日付・レビュー JSON は任意のまま。

## 配信対象
3 ファイル、約 6.4MB(実データ: 索引 6,149,180B + dates 223,598B + review 9,325B)。

## テスト
- 新規 `tests/mission238a-photo-index.test.cjs` 4 件 PASS(コピー対象と guard、fail-closed、404 の実 fetch 1 回・時間後の復旧と hold/日付の読み込み、build 配線)。
- 同時に実行: 236a/236b/209/237a/45v/219b/38f と写真系(35z/36a/36f/37f/37i)。結果は PR コメントに記載。
- NOT_TESTED: ビルド全体(PLATEAU 必須・未実行)、実認証 Preview の HTTP 200、実画面での写真表示。

## 未解決
町名(towns-24.json)、駅運営会社、24 区ベクタの実描画確認、速度/位置整合は未着手・未測定。

## ユーザーの最小確認
新 SHA が Ready になったら、建物を数棟クリックし、Network で `building-photo-index.json` が 200 であることと、`errors37g` に `photo-index` が無いことを確認してください。
