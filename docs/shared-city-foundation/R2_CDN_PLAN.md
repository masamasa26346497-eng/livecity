# 将来の R2/CDN 構成案と 24区展開計画(**設計のみ**。アカウント作成・契約・鍵発行・実アップロードは未実施/禁止)

単価・無料枠は **執筆時点の公開情報に基づく想定値で未再確認**。契約前に必ず公式料金ページで再確認すること(要オーナー判断)。

## 1. 容量実測(住吉区パイロット、`manifest.json` より)
| 種別 | 点数 | 原寸 | gzip |
|---|---|---|---|
| 詳細GLB(9) | 9 | 8.25 MB | 2.75 MB |
| 粗GLB(2) | 2 | 2.19 MB | 0.73 MB |
| ids/attrs/layers | 25 | 1.69 MB | 0.68 MB |
| overview.svg | 1 | 0.07 MB | (gzip 未測定) |
| 合計 | 37 | ≈12.2 MB | ≈4.2 MB |
24区外挿(**推定**): 住吉区 PLATEAU 建物 10,546棟 → 大阪24区 LOD1 約 61.5 万棟(#68 実測値)で約58倍 → GLB 系 原寸 ≈ 0.6–0.7 GB、実ビルド出力(#68, LOD2/補完含む)は約 1.0 GB。R2 無料枠(10 GB 保存)に収まる見込み。

## 2. 構成案
- バケット `livecity-shared/<area>/<version>/a/<kind>/<sha256-16>.<ext>` + ルート `manifest.json`(唯一の短命キー)。ファイル名=内容ハッシュなので **immutable, max-age=1y**。manifest のみ `max-age=60`。
- 配信: Cloudflare 経由のカスタムドメイン(R2 の公開 bucket 直 URL ではなく CDN キャッシュ有効)。GLB は meshopt/gzip を事前圧縮して `Content-Encoding` 付きで保存(住吉で gzip 3.0倍)。
- アップロード: 将来 CI(別Issue・別承認)で manifest の `assets[]` を**差分のみ** PUT。同一hashは再送しない。

## 3. 費用試算(想定単価: 保存 $0.015/GB・月、Class A $4.50/百万、Class B $0.36/百万、egress 無料、無料枠 10GB/100万A/1000万B。**要再確認**)
- 保存: 1.0 GB × 版数(旧版保持 3版) = 3 GB → 無料枠内(0円)。
- Class A(PUT): 24区で約 数千オブジェクト/版 → 無料枠 100万/月に対し <1%。
- Class B(GET): 1セッションが cold で概ね 20–40 GET(住吉実測: 初期 約23 req)。月 1 万セッション ≈ 40 万 GET → 無料枠 1000万の4%。cache hit(CDN)が高いほど R2 への GET は減る。
- 帯域: egress 無料(R2)。ただし CDN/カスタムドメイン/Workers を使う場合の別課金は要確認。**現時点の見込み=0円。確定ではない。**
- Vercel: Hobby は非商用のみ。商用化(広告・有料)する場合は Pro 等が必要で、**静的アセットを R2 に逃がして Vercel 帯域を減らす**のが目的の一つ。商用条件は公式規約で要確認(オーナー判断)。

## 4. CORS / 認証 / 版管理 / rollback
- CORS: 許可オリジンを本番・preview ドメインに限定、メソッド GET/HEAD、`Access-Control-Max-Age` 長め。ローカル検証アダプタは `*`(公開しない前提)。
- 認証: 公開ゲート未承認データは**署名付きURL/Cloudflare Access**で限定(権利ゲート確認後)。公開可否は manifest の `rights` を CI で検査して fail closed。
- 版更新: 新 `version` 下に全アセットをアップロード→検証(sha256/件数/座標回帰)→最後に ルート manifest のポインタだけ切替。
- rollback: manifest ポインタを旧版へ戻すだけ(旧版アセットは immutable で残す)。Vercel 側は `?manifest=<version>` で任意版を pin 可能にする案。
- ライフサイクル: 旧版は N 版+30日保持後に削除(R2 lifecycle)。

## 5. 24区展開計画(**本適用は住吉区の実測・レビュー後に別Issueで判断**)
1. 住吉区の実GPU A/B(下記 RESULTS の未検証項目)とレビュー。
2. `build-manifest.mjs` を `--area` 化し、#68 の `ext-3dtiles/<区>/` を入力に(LOD0 `_city-lod0` と区グループ #74 を参照)。生成は #68 の既存 `build-cloud-preview` 出力から**読むだけ**(再取得なし)。
3. 区ごと manifest + 都市ルート manifest(区グループ=#74 の6地域と対応)。遠景 SVG は区ごと+全体。
4. 欠損補完(#66)のレイヤーが確定したら `kind: supplement` を追加(現状は接続契約テストのみ)。
5. R2 アップロードは別Issue・別承認(課金/鍵/権利ゲート)で。
