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

## 追補(第20段階): S3 互換クライアントと不足6区の層別台帳

### S3 互換クライアント(実 R2 には接続しない)
- `tools/shared-city/s3-client.mjs`: 依存なし(`node:crypto` + `fetch`)の SigV4 / path-style クライアント。`put/get/head/list(ページング)/getTagged/putIf`。5xx と通信失敗は最大2回再試行。
  - 追加 npm 依存なし(CLAUDE.md の「依存は osm-pbf-parser のみ」を維持。AWS SDK は入れていない)。
  - 既定で **endpoint は loopback のみ**。外部ホスト(既定の `https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com` を含む)は `LIVECITY_VAULT_ALLOW_REMOTE=yes` が無い限りコンストラクタが拒否。本ジョブでは設定していない。
  - 資格情報は非列挙プロパティで保持し、JSON・ログ・エラーに出ない。
- `tools/shared-city/mock-s3-server.mjs`: **テスト専用**のローカル S3 互換サーバー(127.0.0.1・ダミー資格情報)。SigV4 と payload hash を検証し(不一致は 403/400)、`If-Match`/`If-None-Match`(412)、LIST v2 ページング、障害注入を持つ。
- `city-vault.mjs`: 全 API を async 化。`resolveBackend` は 承認(`LIVECITY_VAULT_APPROVED=yes`)+設定名4つ(`R2_ACCOUNT_ID` `R2_BUCKET` `R2_ACCESS_KEY_ID` `R2_SECRET_ACCESS_KEY`)が揃い、かつ endpoint(`R2_ENDPOINT`)が loopback のときだけ `ready-loopback`。それ以外は backend=null(dry-run のみ)または blocked。`plan` は backend 無しでも通信なしで動く。
- **並行更新**: `history.json` → `current.json` の順に条件付き書込(CAS)。同時 activate/rollback は先に history を取った1者だけが成功し、他は `CONFLICT` で何も書かずに中止(履歴は二重に積まれない)。

### 試験(すべてローカル。`node --test tests/shared-city-vault-s3.test.cjs tests/shared-city-vault.test.cjs`)
保存→verify→activate→別dir復元の全件一致 / 二重実行 no-op / 署名不一致 403 / LIST ページング・500 再試行 / put 失敗注入→版未確定・ポインタ不変→resume / サーバー側のサイズ不変破損を deep verify が検出・restore と activate を拒否・push で修復 / 並行 activate の CONFLICT / 書込ゲート(外部 endpoint 拒否・鍵値非出力)。

### 不足6区(定義: #77 `aa73ceb` の `docs/supplement/ward24-acceptance.md` で「部分(lock外あり)」)
此花(27104)・西淀川(27113)・淀川(27123)・東淀川(27114)・旭(27117)・住之江(27125)。台帳(`results/vault/ledger-0502.json`)で表と一致(`matchesOwnerDefinition: true`)。区ごとに `layers` を持つ。

| 区 | 建物 PLATEAU2025: 区と交差するメッシュ / lock外 | 補完(Overture): 判定不能チャンク | 道路(PLATEAU tran): lock内メッシュ / 検収表の層 |
|---|---|---|---|
| 此花 | 43 / 8 | 8(lock外と一致) | 36/43 / 生成済(ローカル・repo に生成物なし) |
| 西淀川 | 25 / 1 | 1(一致) | 25/25 / 未生成 |
| 淀川 | 26 / 1 | 1(一致) | 26/26 / 未生成 |
| 東淀川 | 25 / 1 | 1(一致) | 25/25 / 未生成 |
| 旭 | 16 / 1 | 1(一致) | 16/16 / 未生成 |
| 住之江 | 42 / 2 | 2(一致) | 41/42 / 未生成 |

- 読み取り: 6区の補完「判定不能」チャンク数は、lock 外メッシュ数と**全て一致**(原因は lock 外の建物メッシュ)。
- 道路: 西淀川・淀川・東淀川・旭は tran メッシュが全て lock 内なので、**取得可能だが未生成**。此花(7メッシュ)と住之江(1メッシュ)は tran も lock 外を含み、層自体が部分的。
- 鉄道・河川: 全24区で repo 内に区別の層なし(missing)。
- **注意(指標の差)**: 旧台帳の `lockGapMeshes`(11区)は、隣接区へ張り出す建物に必要な追加メッシュまで含む別指標。不足6区の判定には使わず `requiredOutsideLock` として併記。
- 数値の出所: メッシュ数は lock×N03 からの computed、チャンク・道路層は検収表/集計の reported。実ファイルの有無は測っていない。

### 未達
- 実 R2 への書込は未実施・禁止(endpoint ガードあり)。実 R2 固有の挙動(If-Match の対応状況、課金)は未検証。モックは S3 仕様の一部のみ。
- Windows 実機・実 GPU は未検証。24区全体の再取得は未実施。
