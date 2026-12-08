# 第5段階: 大阪24区展開準備(ローカル設計・棚卸し・最小実証。**実配信・実R2・外部送信なし**)

基点 SHA: `d33f83f`(claude/issue-75-20261208-0642)。本番HTML・既存PR/ブランチ・既存成果は変更しない。実GPU未検証のため住吉区最終合格・正式24区展開は**保留**。

## 1. 24区データ棚卸し(`node tools/shared-city/ward24.mjs inventory`、生データ `results/ward24/inventory.json`)
出所の区別: **測定**=repo 内実ファイルを今回測った値 / **報告**=既存 report(`data/reports/building-ward-classification.json`、N03 点内判定、PLATEAU LOD1 計 584,490 棟)の記載(原データは repo 外で今回未検証) / **未取得**=repo に無い(推定もしない)。
| 区 | 区コード | 名前空間 | 全区棟数(報告) | タイル化済み棟数(測定) | 充足 | 容量MB(測定) | 状態 | 所在 |
|---|---|---|---|---|---|---|---|---|
| 北区 | 27127 | `osaka-kita` | 15,779 | 2,698 | 17% | 3.7 | tiles-partial | public/mission37h-3dtiles/kita-sample |
| 都島区 | 27102 | `osaka-miyakojima` | 13,199 | 0 | - | 0.0 | not-acquired | - |
| 福島区 | 27103 | `osaka-fukushima` | 11,159 | 0 | - | 0.0 | not-acquired | - |
| 此花区 | 27104 | `osaka-konohana` | 13,437 | 0 | - | 0.0 | not-acquired | - |
| 中央区 | 27128 | `osaka-chuo` | 18,279 | 5,629 | 31% | 7.1 | tiles-partial | public/mission37h-3dtiles/chuo-sample |
| 西区 | 27106 | `osaka-nishi` | 12,098 | 3,893 | 32% | 5.3 | tiles-partial | public/mission37h-3dtiles/nishi-sample |
| 港区 | 27107 | `osaka-minato` | 15,489 | 0 | - | 0.0 | not-acquired | - |
| 大正区 | 27108 | `osaka-taisho` | 17,363 | 0 | - | 0.0 | not-acquired | - |
| 天王寺区 | 27109 | `osaka-tennoji` | 14,244 | 6,593 | 46% | 8.1 | tiles-partial | public/mission37h-3dtiles/tennoji-sample |
| 浪速区 | 27111 | `osaka-naniwa` | 10,133 | 0 | - | 0.0 | not-acquired | - |
| 西淀川区 | 27113 | `osaka-nishiyodogawa` | 23,242 | 0 | - | 0.0 | not-acquired | - |
| 淀川区 | 27123 | `osaka-yodogawa` | 34,289 | 0 | - | 0.0 | not-acquired | - |
| 東淀川区 | 27114 | `osaka-higashiyodogawa` | 34,685 | 0 | - | 0.0 | not-acquired | - |
| 東成区 | 27115 | `osaka-higashinari` | 21,976 | 0 | - | 0.0 | not-acquired | - |
| 生野区 | 27116 | `osaka-ikuno` | 46,212 | 0 | - | 0.0 | not-acquired | - |
| 旭区 | 27117 | `osaka-asahi` | 22,424 | 0 | - | 0.0 | not-acquired | - |
| 城東区 | 27118 | `osaka-joto` | 32,447 | 0 | - | 0.0 | not-acquired | - |
| 鶴見区 | 27124 | `osaka-tsurumi` | 22,068 | 0 | - | 0.0 | not-acquired | - |
| 阿倍野区 | 27119 | `osaka-abeno` | 26,924 | 0 | - | 0.0 | not-acquired | - |
| 住之江区 | 27125 | `osaka-suminoe` | 21,608 | 0 | - | 0.0 | not-acquired | - |
| 住吉区 | 27120 | `osaka-sumiyoshi` | 34,930 | 10,546 | 30% | 11.1 | tiles-partial | public/mission37b-3dtiles/osaka-sumiyoshi-9tile |
| 東住吉区 | 27121 | `osaka-higashisumiyoshi` | 38,489 | 0 | - | 0.0 | json-poc-only | public/__test__/ward-poc/buildings/osaka-higashisumiyoshi (JSON PoC 38266棟) |
| 平野区 | 27126 | `osaka-hirano` | 44,434 | 0 | - | 0.0 | json-poc-only | public/__test__/ward-poc/buildings/osaka-hirano (JSON PoC 43843棟) |
| 西成区 | 27122 | `osaka-nishinari` | 29,204 | 0 | - | 0.0 | not-acquired | - |

- 合計: 全区棟数(報告) 574,112(区分類済み。圏外 10,378 を除く)/ タイル化済み(測定) 29,359 棟 = **約 5.1%**、5区(北・中央・西・天王寺・住吉)のみ、計 35.2MB(ids/lod 込み)。いずれも**区全体ではなくメッシュ単位の限定取得**(`source.json` に明記)。
- 住吉区は 10,546 棟(9 タイル)で全体 34,930 棟の約 30%。東住吉・平野は JSON PoC(`public/__test__/ward-poc`)のみで 3D Tiles 化されていない。残り **17区は repo に変換済み・元データとも無い(未取得)**。naniwa の `mission38e-3dtiles` は tileset.json が無く対象外。
- 座標系: 全タイルとも znorth-neg-v1・都市共通原点(clat 34.604208 / clon 135.52502、`config/areas/osaka-city.json` と一致)。LOD: LOD1 建物 + `lod/` 集約。LOD2(mission79/80 系)は本 repo に成果物が**無く**確認できない。欠損補完(#66)・区グループ高速化(#74)の成果物は本 repo の読み取り範囲では未確認(`public/mission219b-ward-groups.js` は存在するが内容は未精査)。**読み取り範囲で確認できた限りでは再変換・別実装はしていない**。
- ライセンス: PLATEAU(国土交通省)の出典表記が必要。公開は `public/mission40j-3dtiles/published.json`(wards 空 = 未承認)で**全区未承認**。
- 元データ入手手順(未取得17区): Mission36K で PLATEAU 27100 ZIP(約 1.3GB)から Range 取得できると確認済み(`data/reports/mission36k-building-ward-manifest.json`)。取得・変換はローカルPC/承認済み経路(`tools/fetch-plateau.js` 系)で別途。**本ジョブはネットワーク無しのため未実施**。

## 2. 24区対応 manifest / R2 レイアウト設計
- **名前空間**: `<datasetId>`(`osaka-<ward>`、registry の `datasetId`)=既存 pilot の area `osaka-sumiyoshi` と一致(後方互換)。オブジェクトキーは `<ns>/<version>/a/<kind>/<sha256-16>.<ext>`、版 manifest `<ns>/versions/<v>.json`、**可変ポインタは区ごとの `<ns>/current.json` のみ**。区ごとに版・切替・rollback が独立(1区の失敗が他区に波及しない)。
- **都市ルート index**(`livecity-shared-city-index/1`、`ward24.buildCityIndex`): 区 id/code/namespace/pointerKey/version/bboxLocal/棟数/bytes のみ。小さく、これだけが「どの区を読むか」の入口(短命キャッシュ)。
- **座標/位置ずれ**: 全区が同一の都市共通原点・znorth-neg-v1(区ごとに原点を変えない)。manifest は tilesBboxLocal を region から計算し、タイル名の名目 500m 格子と照合(`tileGridConsistent`)。ずれた区は取込を拒否。
- **建物ID衝突**: canonicalId=`bldg_<uuid>` 不変(区をまたいでグローバル一意)。`crossWardChecks` が区間重複を検出(ward-building 検証 report は 584,490 棟で重複 0 と報告)。区境界の建物は重心の点内判定でちょうど1区に属す=**区隣接でもタイルは二重配置されない**。ただし境界付近の region は隣区と接し得るので bbox 重複を検査し、重複は pick 時の隣区 Model を `pickScene`(region-OBB カリング)に委ねる。
- **区選択→必要区**: `wardsForView(index, view, margin)` が視点 bbox と区 bbox の交差で必要区を決定。区内のタイル選択は既存の動的選択(`select.js`)をそのまま使う(互換維持)。
- **区横断**: `planWardCache(loaded, needed, maxWards)` が追加取得と LRU 解放を返す(区単位の destroy→既存のタイル単位 LRU/取消しに接続)。
- **遠景→詳細**: 都市全体は区ごと overview.svg の合成(または将来の都市 LOD0)で GPU 不要の遠景→区選択で区 manifest を取得→詳細。住吉 pilot の概要→詳細(RESULTS 参照)と同一契約。**24区全体の遠景 SVG は未作成**。
- **rollback**: 区ごとの `history.json`/ポインタ。旧版 asset は immutable のため残す限り即時復旧(検証済み、下記)。
- **互換**: 既存 `buildManifest`/`r2-layout` の出力は不変(`build-manifest --check` 最新、既存45テスト pass)。`layersDir`/`overview` を任意化しただけ。住吉 manifest は 37 asset・バイト同一。

## 3. ローカル dry-run(`node tools/shared-city/ward24.mjs dryrun --out /tmp/w24`、`results/ward24/dryrun.json`)
実データ(repo 内既存タイル)で **住吉区 + 西区**: 住吉 37 obj/12.2MB、西 53 obj/5.33MB(建物 3,893 棟、限定取得)を区別名前空間へ stage→verify(37/37、53/53)→switch。西区で版更新(ward-pilot-2)→switch→rollback(ポインタ ward-pilot-1 に復帰)。公開ゲートは両区 blocked(localOnly 印、`allowUnapprovedLocal` 明示時のみ)。
境界・整合回帰: タイル 24 枚すべて名目格子と整合(座標ズレ 0)、canonicalId 20,802 件(ユニーク 14,439。差は同一区内 LOD sidecar の再掲)で**区間衝突 0**、区 bbox 重複 0。区横断キャッシュ: 住吉視点→西区視点で toLoad=[西], evict=[住吉](上限1)。
**限界**: 西区は区全体の約 32%(限定取得)。代表区 1 つの小規模実証であり、24区全体・隣接区境界(住吉と西は離れている)の実データ回帰は未実施。隣接区ペア(例 住吉-東住吉)の境界検証は東住吉の 3D Tiles が無いため**未達**。

## 4. 自動更新の設計(設計+純関数のみ。スケジュール・外部接続なし)
状態機械 `ward24.nextUpdateState`: `detected → diffed → built → verified → approved → switched → rolled-back`(`approve` 前の `switch` は不正遷移として拒否)。
1. **入力版検出**: 区ごとの入力 sha(PLATEAU メッシュ/N03 境界/OSM の版)を記録。
2. **差分**: `diffInputs(prev, cur)` で再生成が必要な区(追加/変更)だけを返し、未変更区は再変換しない(同一内容は同一ハッシュ=再アップロード 0)。
3. **生成**: 既存パイプラインを呼ぶだけ(再実装しない)。新版は新 `version` 下に全 asset。
4. **検証**: `verify`(存在・sha256・件数・未登録混入)+ 座標格子/ID 衝突/bbox 回帰 + 既存テスト。失敗は `detected` に戻り**ポインタ不変**。
5. **承認**: 人間(オーナー)承認が必須。権利ゲート(`rights.publish`)も fail closed。
6. **ポインタ切替**: 区単位の `current.json` のみ原子的に。7. **rollback**: 直前版へ。
実スケジュール(Actions cron 等)・外部取得は別 Issue・別承認(課金/権限)。

## 5. 未達・次の具体的タスク
- 実GPU 未検証 → 住吉区最終合格・正式24区展開は保留(`WINDOWS_GPU.md` 維持)。worker 配信は必要な経路が未発生=未検証のまま。
- 次: ①Windows 実GPU 計測 → 住吉合格判定。②ローカルPCで東住吉・平野を 3D Tiles 化(既存 JSON PoC から。隣接区境界の実データ回帰が可能になる)。③残り17区の PLATEAU 取得は別 Issue・別承認(1.3GB ZIP、ネットワーク要)。④24区 overview 合成と区 index の preview 統合。⑤R2/CDN 設計承認(別承認)。
