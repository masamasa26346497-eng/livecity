# 24区 再取得台帳 と 非公開R2互換 版別保存(Issue #75 第8段階)

基点: #77 `aa73ceb`(#75 `4ed30dc` を含む)。実R2への通信・転送・認証情報・外部公開は一切なし(本ビルドに S3 クライアントは無い)。

## 1. 台帳(`tools/shared-city/ward-ledger.mjs` → `results/vault/ward24-ledger.json`)
出所を区別: `lock`(固定記録) / `computed`(lock+N03 から計算) / `reported`(過去 run の集計 JSON。**生成物は repo に無い=履歴であってファイル所在ではない**。2025 再生成の 615,234 等はこの履歴) / `measured`(repo 内実ファイル) / `missing`(未取得)。
- 取得元(lock): PLATEAU 大阪市2025 CityGML v5 ZIP(1,580,421,888B, ETag `3d62…a6b89909`, CKAN metadata_modified 2026-04-09)、ライセンス PLATEAU サイトポリシー(商用可・出典表記)、境界 N03 2026-01-01、Overture **2026-11-18.0 固定**(ODbL 系・利用条件未確定=publishable=false)。
- 新しい公式版の確認(`--check-upstream`、HEAD/GET のみ。2026-12-28 実行): PLATEAU ZIP の ETag・CKAN は **lock と同一(更新なし)**。Overture は **2026-12-16.0 が存在(新版あり)**。自動では混在させない(`autoMix:false`)。採用は別承認で全区を同一版に揃えて再実行する。
- 24区の可用性: 補完 run の集計は 24/24 区に存在(報告値)。うち判定不能チャンクを持つ区 10(此花 8 ほか)。lock にメッシュ欠け(= PLATEAU 2025 が覆っていない)が有る区 11。**repo 内に 3D Tiles が有るのは 5 区(限定取得)で、17 区は repo 内に無い**。道路・鉄道・河川の区別層は repo 内に無い(取得可能性のみ。PLATEAU tran は lock に有る)。
- 「不足6区」: 依頼文の 6 区を特定できる記録は repo に無かった。上記の実測区分(判定不能 10 区 / lock 欠け 11 区 / 3D Tiles 無し 17 区)を台帳に記録した。6 区の定義を教えてほしい(または PC 側棚卸し `inventory-local.mjs` の結果)。
- 3 層を区別: raw(PLATEAU GML。repo 外)/ processed(overlay。temp のみ)/ delivery(24区版 3D Tiles は PC 側。CI 未到達)。

## 2. 版別・差分保存(`tools/shared-city/city-vault.mjs`)
- キー: `<ns>/objects/<sha256先頭2>/<sha256>`(内容アドレス=版をまたぐ重複排除)、`<ns>/versions/<v>.json`(版 manifest。**書かれて初めて確定**)、`<ns>/journal/<v>.json`(再開用)、`<ns>/current.json`+`history.json`(可変ポインタ)。ns は `osaka-<区>/raw|processed|delivery`。
- push: 全ファイルをハッシュ→既存オブジェクトを head+再ハッシュで確認(一致は再利用、破損は再アップロード)→不足分だけ put→**全オブジェクトを再取得して検証後に**版 manifest を確定。ポインタは動かさない。同一内容の再実行は no-op、確定済みの版は不変(別内容は拒否)。
- activate/rollback: 検証 OK の版にのみ切替。切戻しは旧版が完全なときのみ。
- restore: 検証しながら一時ディレクトリへ書き、全件 OK で rename。破損/欠落なら復元先を作らない。
- 拒否: `.env`/`.git`/鍵/symlink/不正パス/不正 ns。manifest は path+sha256+bytes のみ(座標・ID・生データを含まない)。
- 書込ゲート: `LIVECITY_VAULT_APPROVED=yes` かつ設定名 `R2_ACCOUNT_ID, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY` が揃っても、本ビルドは **blocked**(S3 クライアント未実装。別承認・別 PR で追加)。値は読み出さない・出力しない。
- 実行: `node tools/shared-city/city-vault.mjs plan|push|verify|restore|activate|rollback --store <ローカル模擬dir> --ns <ns> --version <v> --src <dir> --dest <dir>`

## 3. 福島区の実証(実データ・無償CI・ローカル模擬ストレージ)結果は RESULTS.md 第19段階
## 4. 容量・リクエスト見積
- 実測: 福島 1 チャンク(52350349)の raw = 6 GML・175.8MB(展開後)、overlay = 2 ファイル 2.6KB。push 1 回= put 9(7+2 オブジェクト+manifest 等)。
- lock 実測(計算): bldg 270 メッシュ・展開後 8.45GB(圧縮 372MB)。**これが 24区 raw の上限**(区別合計 23.6GB は隣接区の重複計上)。
- 推計(仮定): raw 8.45GB を 1 版保持=約 8.5GB。processed(overlay)は福島実測から区あたり数KB〜MB 級。delivery(3D Tiles)は ward24 の実測(5 区 35.2MB)から外挿(推定)。Class A(put)≒オブジェクト数+3/版、差分 push は変更ファイル数のみ。実 R2 の単価・無料枠は契約前に再確認(未接続のため課金実績は無い)。
