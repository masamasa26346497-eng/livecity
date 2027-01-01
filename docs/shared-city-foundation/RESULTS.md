# RESULTS(Issue #75 Phase 1)— smoke(各方式 cold1 / warm1)

基点: PR #76 HEAD `041dab2`。変更は `tools/shared-city/ab-bench.mjs` のみ(`--frames`、`--timeout-ms` 追加、終了時 SIGKILL)。
**これは smoke(n=1)であり統計的結論ではない。cold/warm 各5回の本計測は次回。** 配信サーバー安全化・R2 は未着手(別回)。

## 環境(headless SwiftShader。実GPU は未計測・未確認)
Chromium 158 headless + SwiftShader / AMD EPYC 9V74 4vCPU(GitHub Actions runner)/ viewport 1000x700 / Cesium 1.121.1(`npm pack` 公開パッケージ、両方式共通、appBytes 除外)/ localhost loopback(帯域・RTT 無制限)。
**FPS・frame time はソフトウェアGLの値で実GPUの値ではない。** 目標30FPSは本環境では判定不能(全方式 3〜8 FPS)。

## 経緯・失敗ログ
- 1回目: `--runs 1`、orbit 180フレームで実行 → 1フレーム約0.2〜1s のため legacy warm まで終えた時点で 240s timeout(exit 124)。原因は SwiftShader の遅さで、ハーネス不具合ではない。
- 対処(最小修正): `--frames 40`(orbit フレーム数)、`--timeout-ms`(全体ハードタイムアウトで chromium を SIGKILL)。2回目で全6セル完走。生ログ: `results/smoke-headless.stderr.log`、JSON: `results/smoke-headless.json`、スクショ: `results/smoke-headless-*.png`。

## 再現
```
cd /tmp/cesium-x && npm pack cesium@1.121.1 && tar xzf cesium-1.121.1.tgz
node tools/shared-city/ab-bench.mjs --cesium /tmp/cesium-x/package/Build/Cesium --runs 1 --frames 40 --timeout-ms 600000 --out docs/shared-city-foundation/results/smoke-headless.json
```
実GPU(Windows・headed推奨): 同コマンドに `--gpu --chrome "<chrome.exe>"` を付与。

## 結果(中央値=n1の値。同一リーフ8枚に固定。leafSetEqual: shared/shared-coarse とも true)
| 方式/状態 | 概要SVG表示 ms | 最初の建物 ms | 詳細安定 ms | app転送 bytes | app要求 | frame p50/p95 ms | pick中央 ms (hit) | heap MB |
|---|---|---|---|---|---|---|---|---|
| legacy cold | - | 2321 | 2746 | 10,452,627 | 15 | 210/999 | 7.1 (11) | 13.6 |
| legacy warm | - | 1962 | 2212 | 3,527 | 14 | 131/1067 | 6.8 (11) | 13.5 |
| shared cold | 34 | 571 | 2062 | 7,153,310 | 21 | 205/441 | 14.6 (8) | 12.1 |
| shared warm | 49 | 470 | 1907 | 143 | 20 | 207/419 | 14.5 (8) | 13.7 |
| shared-coarse cold | 27 | 1972 | 2466 | 9,345,985 | 25 | 337/675 | 29.6 (15) | 12.8 |
| shared-coarse warm | 51 | 2670 | 3241 | 143 | 24 | 342/635 | 32.8 (15) | 13.4 |

SVG概要の表示(約30〜50ms)は実3Dではなく別指標。実3Dの比較は「最初の建物」「詳細安定」。

## 読み取り(n=1 のため暫定)
- 初期転送量: shared cold は legacy cold 比 約 -32%(7.15MB vs 10.45MB)。warm は 143B(immutable)対 3.5KB。
- 詳細安定: shared 2.06s vs legacy 2.75s(cold)。目標 1〜3s の範囲内だがリーフ8枚ロードが支配的。
- 「最初の建物」shared 0.57s は legacy 2.3s より速いが、shared が先に低詳細(LOD)を出す段階表示の効果であり、legacy と等価な最終画質ではない点に注意(詳細安定で比較)。
- shared-coarse は legacy より遅く悪化(first 1.97s、p95 増)。現状では採用根拠なし。
- pick hit 数が方式で異なる(11/8/15)のは、段階表示時の描画内容差の可能性。pick の同等性は要追加検証(未解明)。
- frame time p95 は shared が低いが SwiftShader 値で、n=1 の揺らぎと区別できない。

## 未検証・次回
- cold/warm 各5回以上の本計測(試行ごと JSON 逐次保存への分割を含む)
- 実GPU(Windows)計測 — 未実施
- serve.mjs 安全化(path.relative/realpath、decodeURIComponent 例外→400、事前圧縮キャッシュ、fileURLToPath)と回帰テスト
- pick hit 数差の原因確認

## 追記: ab-bench の逐次保存・再開・集計(再現性基盤。計測値の結論ではない)
- 基点 SHA: e7f4278(PR #76 head 041dab2 の子孫)。PR #76 のブランチへは本ジョブから push できない(push はジョブ専用ブランチのみ許可)ため、反映は別途必要。
- 追加: `tools/shared-city/bench-lib.mjs`(試行ファイル名・tmp→rename の逐次保存・再開判定・集計)、`ab-aggregate.mjs`(ブラウザ不要の集計)、`ab-bench.mjs` に `--trials-dir --resume --trial-timeout-ms --sha --only`。各試行 JSON に `trial`/`mode`/`cold`/`targetSha`/`gpuClass`/`savedAt`、timeout・例外は `timedOut`/`errors` 付きで記録(失敗も保存)。
- smoke(n=1, frames=10, headless SwiftShader, legacy+shared): `results/trials-smoke/`、`results/smoke2-headless.json`、`smoke2-headless.stderr.log`。warm 試行を削除して `--resume` し、既存3件が skip・欠けた1件のみ再実行されることを確認。**n=1 のため性能の結論には使わない**(値は試行間でも大きくぶれる: shared cold first 571ms→1805ms)。実GPU は未計測。
- 次ジョブ(各5回、分割実行):
  ```
  S=$(git rev-parse HEAD); D=docs/shared-city-foundation/results/trials-n5
  for m in legacy shared shared-coarse; do for c in cold warm; do
    node tools/shared-city/ab-bench.mjs --cesium /tmp/cesium-x/package/Build/Cesium --runs 5 --frames 40 --trial-timeout-ms 120000 --timeout-ms 900000 --modes $m --only $m/$c --trials-dir $D --resume --sha $S
  done; done
  node tools/shared-city/ab-aggregate.mjs --dir $D --sha $S --out $D/agg.json
  ```
  (`--modes` 単独だと legacy の基準リーフ取得が走るが `leaves.json` を再利用。中断しても同コマンドで続きから再開。)

## 本計測: legacy cold vs shared cold 各5回 (job 1328)
- 対象SHA(コード): `d8426f257b202a4f2141e844b54abd6608c6bffb`。基点ブランチ `claude/issue-75-20261206-1222`。
- 環境: GitHub Actions runner / headless Chromium + **SwiftShader(ソフトウェアGL)**。**実GPUは未検証**。FPS/frame time は実GPU値ではない。localhost配信(帯域/RTT無制限)。frames=40、viewport 1000x700、同一リーフ8枚、Cesium 1.121.1 共通。
- 順序: 試行1は legacy→shared、以降は奇数=legacy先 / 偶数=shared先 で交互(各試行は新規ブラウザプロファイル=cold)。差: 試行間でrunner負荷が変動しうる(下記ばらつき)。
- 生データ: `results/trials-n5-cold/trial-{legacy,shared}-cold-0{1..5}.json`、集計 `agg.json`。失敗(timeout/error) 0/10。
- shared-coarse と warm は本タスク範囲外(次タスク)。

| 指標 (cold, n=5) | legacy 中央値 [範囲] | shared 中央値 [範囲] |
|---|---|---|
| 最初の建物 ms | 1825 [1796–2330] | 656 [648–951] |
| 詳細安定 ms | 2656 [2548–2820] | 1877 [1851–2411] |
| app 転送 bytes | 10,452,627 (全回同一) | 7,153,310 (全回同一, 約-32%) |
| app requests | 15 | 21 (うち network 12 / legacy 14) |
| frame p50 ms | 163 | 213 |
| frame p95 ms | 1270 [767–1354] | 516 [460–600] |
| FPS 中央値 | 6.1 | 4.7 |
| JS long tasks (回/ms) | 6 / 1098 | 5 / 942 |
| pick hits | 11 (全回同一) | 8 (全回同一) |
| pick 応答 ms | 7.1 | 20.4 |
| heap MB (load/操作後) | 13.6 / 16.0 | 12.1 / 13.3 |

- 遠景SVGの表示(shared のみ): 中央値 56ms。実3Dとは別指標。
- リーフ同等性: shared が読み込んだ8枚は legacy 基準 (`leaves.json`) と一致。legacy 試行JSONの `loaded` は記録されない設計のため基準リストで比較。
- 所見: 詳細安定は shared が約29%短縮(範囲は重複なし、ただし shared の最悪2411 は legacy の最良2548 に近い)、転送量約32%減、p95 frame 約59%減。一方 **frame p50 と FPS は shared が悪い**(213 vs 163ms、4.7 vs 6.1)、pick応答も遅い(20 vs 7ms)。SwiftShader起因の可能性があるが未確認。30FPS目標は本環境では判定不能で未達。
- **未解決**: pick hits が legacy 11 / shared 8 で全回再現。クリック同等性は未確認(次タスク: 同一ピクセル・同一建物IDでの比較)。
- n=5・単一環境。統計的結論ではなく傾向。

再開/追試コマンド(同一コマンドで続きから):
```
S=d8426f257b202a4f2141e844b54abd6608c6bffb; D=docs/shared-city-foundation/results/trials-n5-cold
for k in 1 2 3 4 5; do for m in legacy shared; do
  node tools/shared-city/ab-bench.mjs --cesium /tmp/cesium-x/package/Build/Cesium --runs $k --frames 40 --trial-timeout-ms 120000 --timeout-ms 380000 --modes $m --only $m/cold --trials-dir $D --resume --sha $S
done; done
node tools/shared-city/ab-aggregate.mjs --dir $D --sha $S --out $D/agg.json
```

## クリック同等性の診断と修正(job 1445、基点 03a60fc、headless SwiftShader / 実GPU未検証)

### 症状
cold n=5 で pick hits が legacy 11 / shared 8 と全回再現。

### 切り分け(`tools/shared-city/pick-diag.mjs`、生ログ `results/pickdiag/diag1..7.json` と png)
同一 viewport(1000x700)、同一 fixed 視点、詳細安定後、同一画面格子 7x5=35 点で `scene.pick` の対象を記録。
| 検証項目 | 結果 |
|---|---|
| カメラ(位置/向き/up/fov) | legacy と shared で完全一致(diag6) |
| タイルの配置行列(modelMatrix) | 完全一致(diag5) |
| タイル境界球 | 半径差 <0.05m、中心差 3〜10m(legacy=region 由来、shared=ジオメトリ由来の定義差) |
| 同一画素の canonicalId | **18 点で両方ヒットしたが一致 0 件**(diag2) |
| スクリーンショット | 同カメラなのに建物配置が明確に異なる(shared は水平に回転して見える) |
| 画像取得の副次発見 | legacy では空の `#ov`(SVG遠景用)が canvas を覆い、スクショが真っ黒だった(計測ハーネスのアーティファクト。pick 自体には無影響) |

### 原因(確定)
`Cesium3DTileset` は GLB コンテンツの既定が `modelForwardAxis = X` だが、`Cesium.Model.fromGltfAsync` の既定は `forwardAxis = Z`。
shared は Model で GLB を置くため、**従来方式に対し水平方向に 90° ずれた向きで描画されていた**(座標整合の不具合。単なる計測誤差ではない)。
→ 画面上の同じ画素に別の建物が来るため、pick の hit 数と canonicalId が一致しなかった。

### 修正(最小)
`public/shared-city-pilot/index.html`: `Model.fromGltfAsync(... forwardAxis: Cesium.Axis.X)`。従来方式の `#ov` は非表示。診断用 `pickDetail` / `bounds` / `visibleContents` を `__scApi` に追加(計測挙動は不変)。

### 修正後の再検証(diag7)
- 35 格子点: legacy 25 hit / shared 25 hit、両方ヒット 25 点で **canonicalId 一致 25/25**、hit の食い違い 0。
- ab-bench 同一リーフ・frames=40・各1回(`results/trials-axisfix-n1/`、n=1 は参考値):
  | | 最初の建物 | 詳細安定 | app 転送 | frame p50 | frame p95 | pick hits/cid | pick 応答 |
  |---|---|---|---|---|---|---|---|
  | legacy cold | 2223ms | 2993ms | 10.45MB | 316ms | 398ms | 11 / 11 | 9.3ms |
  | shared cold | 986ms | 2342ms | 7.15MB | 278ms | 562ms | 11 / 11 | 19ms |
  pick hits は両方式 11 で一致。

### 前回 n=5 結果への影響
- 転送量・requests・最初の建物・詳細安定は、ロードしたバイト列が同じため有効(描画向きに依存しない)。
- **frame time / FPS / pick 応答 / pick hits は shared が回転した別の画角を描画していたため、比較としては無効**。次回 n=5 で取り直す(今回の n=1 では shared の p50 は legacy 以下、p95 は大きい。runner 変動が大きく結論は不可)。
- 残る pick 応答差(19 vs 9ms)と frame 差は、Model 個別 8 個 vs tileset 統合の描画/pick 経路の差が候補(未検証、記録のみ)。
- legacy の「実ロードリーフ」は `visibleContents`(tileVisible 履歴)で記録。例: diag1 では `lod/g_-1_-1.glb` + 6 leaf(基準 8 枚のうち t_-4_-1/t_-5_-1 は LOD 親で代替表示された時刻あり)。基準リストだけでの同等判定は不可で、リーフ集合は実ロード/可視で判定する必要がある(未解決: 8 枚中 2 枚が legacy で leaf として可視にならない場合がある)。

### 再現
```
cd /tmp/cesium-x && npm pack cesium@1.121.1 && tar xzf cesium-1.121.1.tgz   # 未用意なら
node tools/shared-city/pick-diag.mjs --cesium /tmp/cesium-x/package/Build/Cesium --out docs/shared-city-foundation/results/pickdiag/diagN.json
```

## 軸修正後の公平な cold A/B 各5回(job 1510、基点 8eca099、headless SwiftShader / **実GPU未検証**)

### 比較条件の設計(2 種を混同しない)
| 比較 | 定義 | 今回 |
|---|---|---|
| **forced-same-leaves(描画経路比較)** | shared に legacy の「詳細安定後に実際に描画されているリーフ」を強制(`--sel-mode forced`、既定) | **n=5 実施** |
| realistic-auto(実運用相当) | shared が自身の選択方針(`tileInCircle`)でリーフを選ぶ(`--sel-mode auto`)。リーフ集合は legacy と異なり得る | 実装のみ(ラベル `realistic-auto`)。**未計測** |

**発見した不公平(修正済み)**: 前回までの基準リーフ8枚は legacy の `tileVisible` **累積履歴**(読込中に一瞬可視になった葉を含む)で、詳細安定後に実際に描画されるのは **6 枚**(`t_-4_-2,-4_-3,-5_-2,-5_-3,-6_-2,-6_-3`)。`t_-4_-1`/`t_-5_-1` は描画されていない。
→ 基準を `selected()`(安定後の `_selectedTiles`)に変更。旧 8 枚基準で shared を動かすと 8 枚描画で NOT-FAIR になることを smoke で確認。LOD 親(`g_*`)は legacy 最終状態で描画されていない(lodParents=[])。

### 公平性ゲート(各試行に `selected`/`pickGrid`/`tileRequests` を記録し `fairnessReport` で判定)
- 実描画リーフ集合: legacy 5/5・shared 5/5 が基準と一致、LOD 親条件も一致
- 35 点格子(7x5, 固定視点, orbit 前): 両方 hit 125 点 (25x5) 中 **canonicalId 一致 125/125**、hit 食い違い 0
- 判定: **fair**(`results/trials-fair-n5/agg.json` の `fairness`)

### 結果(cold, n=5, 中央値 [範囲]、失敗 0/10、交互順序: 奇数回 legacy 先/偶数回 shared 先)
| 指標 | legacy | shared |
|---|---|---|
| 最初の建物 ms | 1928 [1845–2132] | 660 [634–694] |
| 詳細安定 ms | 2620 [2476–2650] | 1900 [1813–2073] |
| app 転送 | 10.45MB | 5.77MB(約 -45%) |
| app requests | 15 | 17 |
| frame p50 ms | 245 [242–250] | 218 [214–230] |
| frame p95 ms | 569 [492–625] | 479 [449–553] |
| FPS(中央値) | 4.1 | 4.6 |
| long tasks 回数 | 6 [5–6] | 5 [5–6] |
| pick hits(15点格子) | 11 | 11 |
| pick 応答(hit 1回, ms) | 7.3 [7.0–7.4] | 20.2 [20.0–20.7] |
| heap 操作後 MB | 14.2 | 16.1 [12.9–16.3] |

- **転送量差の内訳**: legacy は描画しない `t_-4_-1`/`t_-5_-1`/`t_-6_-1` と LOD 2 枚(`g_-1_-1`,`g_-2_-1`)も取得(計 11 リクエスト対象)。shared は描画する 6 枚のみ。同一描画結果に対し legacy が余分に取る分が転送差の大半(従来方式の実コストだが「同一バイト比較」ではない)。
- 最初の建物は段階表示により shared が早い。最終画質の比較は「詳細安定」。
- 詳細安定は範囲が重ならず shared が約 27% 短縮。frame p50 は shared が約 11% 短く、p95 も短い。ただし SwiftShader(3〜5 FPS)の値で**実GPUの操作品質は判定不能**。30FPS 目標は未判定(本環境では未達)。
- 軸修正前の frame/pick/FPS が悪化に見えた件は、旧回転不整合(shared が別画角を描画)の影響。**旧 n=5(03a60fc)の frame/FPS/pick は判断に使わない**。
- **未解決**: pick 応答は shared が約 2.8 倍遅い(20ms vs 7ms)。Model 個別 6 個 vs tileset 統合の pick 経路差が候補だが未検証。35点格子全点(miss 含む)の平均では 32ms vs 36ms と差が小さい。
- 遠景 SVG は別指標(実3Dと混同しない)。n=5・単一環境・localhost(帯域/RTT 無制限)。統計的結論ではなく傾向。

### 成果物・再現
- `results/trials-fair-smoke/`(n=1 smoke 2 件)、`results/trials-fair-n5/`(試行 JSON 10、`agg.json`、`leaves.json`、`run.stderr.log`)
```
S=8eca099...(実行時の対象SHA); D=docs/shared-city-foundation/results/trials-fair-n5
for k in 1 2 3 4 5; do if [ $((k%2)) = 1 ]; then O="legacy shared"; else O="shared legacy"; fi; for m in $O; do
  node tools/shared-city/ab-bench.mjs --cesium /tmp/cesium-x/package/Build/Cesium --runs $k --frames 40 --trial-timeout-ms 120000 --timeout-ms 300000 --modes $m --only $m/cold --trials-dir $D --resume --sha $S
done; done
node tools/shared-city/ab-aggregate.mjs --dir $D --sha $S --out $D/agg.json
```
(`--sha` は試行 JSON の targetSha(8eca099)と一致させる。実運用相当比較は `--sel-mode auto` を別 `--trials-dir` で。)

### テスト
`node --test tests/shared-city-foundation.test.cjs` → 22/22 pass(既存17+公平性5)。`html-regression.test.js` は標準候補パスに `public/osaka_3d_buildings.html` が無く自動 skip(0 pass/0 fail)。

## realistic-auto cold A/B n=5(対象コード SHA 3bba1b9、親 3bba1b9、SwiftShader、実GPU未検証)
**判定: NOT-FAIR(同等品質の高速化とは言えない)。** forced-same-leaves(固定6リーフ)とは別集計。
- 条件: `--sel-mode auto`、frames=40、viewport 1000x700、交互順(奇数回 legacy 先)、失敗 0/10。保存先 `results/trials-auto-n5/`(試行JSON10件・agg.json・stderr.log)、smoke は `results/trials-auto-smoke/`。
- **原因**: shared の自動選択(視点中心から半径 R_SEL=200m)は実描画 1 リーフ(`t_-5_-2`)のみ。legacy は 6 リーフ(`t_-4_-2,-4_-3,-5_-2,-5_-3,-6_-2,-6_-3`)。LOD親はどちらも描画なし(一致)。全5回で再現。つまり描画範囲(建物数)が約 1/6 で、品質同等ではない。
- 35点格子 pick: 両方 hit 125点中 canonicalId 125/125 一致、hit 食い違い 0(格子が中央付近に集中し、1リーフ内で足りるため。範囲差は検出できない点に注意)。pick hits は両方 11。

| 指標(cold, n=5 中央値) | legacy | shared(auto) |
|---|---|---|
| 最初の建物 ms | 1799 | 579 |
| 詳細安定 ms | 2358 | 1717 |
| app 転送 | 10.45MB | 0.85MB |
| requests | 15 | 7 |
| frame p50 / p95 ms | 238 / 577 | 141 / 304 |
| FPS | 4.2 | 7.1 |
| pick 応答 ms | 6.7 | 6.7 |
| heap load / 操作後 MB | 13.8 / 14.3 | 11.6 / 12.2 |

- 上表の差は主に「描く範囲が 1/6」に由来する。性能改善の根拠にしない。同等範囲の比較は forced-same-leaves(3bba1b9 の結果)を参照。
- 画質(スクリーンショット比較)は今回未実施。範囲不一致のため。
- **未検証**: 移動後のタイル更新・取消し・破棄(orbit は heading のみで選択集合が変わらず、移動中の可視リーフ記録もハーネス未対応。視点移動を伴う検証用の計測追加が必要)。実GPU未検証。HTML回帰(tests/html-regression.test.js)は 0 test(本体HTMLが標準パスになく skip)→ 未検証扱い。
- テスト: tests/shared-city-foundation.test.cjs 22/22 pass。
- 次回案: shared の auto 選択半径を legacy の可視範囲に合わせる(または legacy 同等の選択方針にする)修正→再計測。`ab-bench --sel-mode auto --rsel` 相当を追加して範囲同等を確認。
- 再開コマンド: `S=3bba1b9993259937ca1078203569339ea2bfba2c; D=docs/shared-city-foundation/results/trials-auto-n5; for k in 1 2 3 4 5; do for m in legacy shared; do node tools/shared-city/ab-bench.mjs --cesium /tmp/cesium-x/package/Build/Cesium --runs $k --frames 40 --trial-timeout-ms 120000 --timeout-ms 190000 --modes $m --only $m/cold --sel-mode auto --trials-dir $D --resume --sha $S; done; done`

---
## 2026-12-07 動的選択(視錐台+親LOD SSE)と realistic-auto 再計測(ブランチ claude/issue-75-20261207-0035)
親 SHA / 計測対象コード: `ed6743b`(変更コード `613ccc5`)。環境: headless Chromium + **SwiftShader**(実 GPU 未検証)、localhost 配信。HTML 回帰テスト(`tests/html-regression.test.js`)は本体 HTML が標準パスに無く **15 件すべて skip = 未検証**。

### 原因と修正
shared の自動選択は固定半径 `R_SEL=200m`(視点中心基準・方位無視)で、5 回とも 1 リーフ(legacy は 6)だった。固定半径の拡大ではなく、legacy(3D Tiles REPLACE)と同じ判断軸で選ぶ `public/shared-city-pilot/select.js` に置換:
1. 視錐台 4 平面 × タイル AABB(manifest の tile 格子 + regionRad 高さ)で可視判定(余白 margin 付き=保守側)。
2. 可視タイルのうち、親 LOD の SSE = `40 * viewH / (2*dist*tan(fovy/2))` が 16 超なら leaf、以下なら親 LOD(`lod/g_*.glb`)で代替。親が無ければ leaf(欠落させない)。dist は AABB 最短距離(近く見積もり=詳細側へ倒す)。
3. 過剰取得は `maxTiles`(9) と、先読みを視点移動時のみに限定して抑える。
4. 視点追従: `camera.changed/moveEnd`(120ms debounce)で再計画。タイル単位 AbortController(不要になった要求だけ取消し)、到着時に不要なら結果破棄(destroy)、LRU(MAX_LIVE=12、可視/先読み集合は解放しない)、leaf 未到着の間は読込済み親 LOD を残して空白を防ぐ。固定半径は `rsel=` 指定時のみ(比較用に残置)。
5. `sel=`(forced)は従来どおり(固定6リーフ比較 `3bba1b9` の再現用)。

### 複数視点 smoke(`tools/shared-city/select-smoke.mjs`、legacy と shared を同一視点で比較。生データ `results/select-smoke/smoke3.json`/`smoke4.json`)
| 視点 | legacy leaf | shared leaf | 150 点格子 pick(画面端含む)hit 差 / canonicalId 不一致 |
|---|---|---|---|
| center(既定) | 6 | 6(集合一致) | 0 / 0(111 点 hit) |
| rot90(heading 90°) | 6 | 6(一致) | 0 / 0 |
| pan-east | 3 | 3(一致) | 0 / 0 |
| pan-nw | 1 | 1(一致) | 0 / 0 |
| zoom-out(range 1600) | 9 | 9(一致) | 0 / 0 |
| zoom-in(range 200) | 2 | 1(**legacy が `t_-4_-2` を 1 枚多く選択**) | 0 / 0(98 点) |
| outside | 0 | 0 | 0 / 0 |
| back-center | 6 | 6(一致) | 0 / 0 |
- 親 LOD(`g_*`)は全視点で legacy・shared とも描画されず一致。過剰取得(shared が legacy より多い leaf)は 0。
- **未解決**: zoom-in で legacy が選ぶ `t_-4_-2` を shared が選ばない。この AABB の 2 頂点がカメラ背面で、画面内かの判定は不確定。ただし 98 点の pick は完全一致で、既知の欠落は検出されていない。leaf 集合の厳密一致は 7/8 視点(smoke の verdict は `FAIL(leaf-set)`、`coverageVerdict` は `PASS(pick coverage 150pt)`)。
- 移動中の空白: shared の show 中モデル数は、再計画の debounce(約 120〜300ms)と未ロード分の間、遷移先より少ない(例: rot90 で 4→6)。legacy は選択数のみで描画数ではないため直接比較できない。ちらつき(show のトグル)は未計測。

### churn(取消し/破棄/LRU。maxlive=4・先読み無し・キャッシュ無効・3Mbps/120ms に絞り、遠い視点を 220ms 間隔で 12 回移動。`results/select-smoke/churn-throttled.json`)
- aborted 9 / evicted 2 / errors 0。最終 show 集合 = 最終計画(6 枚)、live ≤ maxlive+計画数。**取消しと LRU 解放は実際に通った**。
- discarded(読込完了後に不要と判明して破棄)は 0 回で、**この経路は未通過**(localhost では到着前に abort されるため)。非絞り込みの run(`smoke4.json`)では evicted 14 / aborted 0。

### realistic-auto cold n=5(`results/trials-dyn-n5/`、品質ゲート通過後の計測)
- ゲート: 公平性 `fair`。実描画リーフ legacy 5/5・shared 5/5 が基準 6 枚と一致、LOD 親条件一致、35 点格子 125/125 canonicalId 一致、hit 食い違い 0。
- 条件: `--sel-mode auto`、frames=40、交互順(奇数回 legacy 先)、失敗 0/10、対象 SHA `613ccc5`。**固定6リーフ比較(`3bba1b9`)とは別集計**。
- 注意: legacy は試行1の前に基準取得用の probe を 1 回走らせている(試行外)。runner の負荷は前回計測より高く、FPS が全体に低い(前回 4〜7 → 今回 3)。前回計測との絶対値比較は不可。

| 指標(cold, n=5, 中央値 [範囲]) | legacy | shared(動的選択) |
|---|---|---|
| 最初の建物 ms | 2267 [2125–2446] | 970 [908–1083] |
| 詳細安定 ms | 2956 [2437–3194] | 2343 [2204–2567] |
| app 転送 | 10.45MB | 5.78MB(約 -45%) |
| requests | 16 | 18 |
| frame p50 ms | 318 [316–320] | 298 [291–302] |
| frame p95 ms | 618 [599–649] | 599 [567–864] |
| FPS | 3.1 | 3.4 |
| pick 応答 ms(hit 1回) | 9.2 | 17.4 |
| pick hits | 11 | 11 |
| heap MB(load / 操作後) | 13.4 / 17.4 | 12.3 / 19.6 |
| long tasks | 5(1264ms) | 5(1430ms) |
- 転送量差の理由は `3bba1b9` と同じ(legacy は描画しない `t_-4_-1`,`t_-5_-1`,`t_-6_-1` と LOD も取得)。同一バイト比較ではない。
- 詳細安定は約 21% 短縮だが範囲が一部重なる(shared 最悪 2567 < legacy 最悪 3194 だが legacy 最良 2437 < shared 最悪)。frame p95 は範囲が重なり、**差は有意と言えない**。heap(操作後)と pick 応答は shared が劣る。
- 計測後の orbit(heading を 90° 回転)中に shared は動的追従で残り 3 タイルを読み込む(loaded 9 件)。この追加分は転送量(安定+800ms 時点で取得)に含まれない。先読み/追従による追加取得は上記の動的選択の意図した挙動。
- **30FPS 目標は SwiftShader では判定不能で未達扱い**。実 GPU は未計測。n=5・単一環境の傾向であり統計的結論ではない。

### 再現
```
cd /tmp/cesium-x && npm pack cesium@1.121.1 && tar xzf cesium-1.121.1.tgz
node tools/shared-city/select-smoke.mjs --cesium /tmp/cesium-x/package/Build/Cesium --out docs/shared-city-foundation/results/select-smoke/smokeN.json   # 約 6〜8 分(--churn-only で churn のみ)
S=613ccc5e2203f64e6c49f8b671f0ee75ced0a5ce; D=docs/shared-city-foundation/results/trials-dyn-n5
for k in 1 2 3 4 5; do for m in legacy shared; do node tools/shared-city/ab-bench.mjs --cesium /tmp/cesium-x/package/Build/Cesium --runs $k --frames 40 --trial-timeout-ms 120000 --timeout-ms 190000 --modes $m --only $m/cold --sel-mode auto --trials-dir $D --resume --sha $S; done; done
node tools/shared-city/ab-aggregate.mjs --dir $D --sha $S --out $D/agg.json
```

## 2026-12-07 zoom-in `t_-4_-2` 差の原因究明と修正(ブランチ claude/issue-75-20261207-0448、親 d86e36e、コード修正コミット 3030216、headless SwiftShader / **実GPU未検証**)

**原因(確定)**: shared の動的選択が使うタイル AABB が「名目 500m 格子」(tx*500..+500)だった。建物は重心でタイルへ割り当てられるため、実範囲(tileset の region = `regionRad`)は格子を数十 m はみ出す。`t_-4_-2` は x=-2038.45..-1486.28(名目 -2000..-1500。西へ 38m)。`zoomin-diag`(`results/zoomin-diag/d2.json`)で Cesium の TileOrientedBoundingBox 角を局所座標へ変換すると x=-2038 で、regionRad 変換値と一致。
- zoom-in(range200, pitch-45, fovy 44.0°, 1000x700)での右平面に対する最内頂点の符号付距離: 名目 AABB **-28.1m(外側=棄却)**、実範囲 AABB **+7.1m(内側=選択)**。Cesium 自身の `visibilityPlaneMask` も交差(30)で選択。
- 結論: legacy の「保守的過剰選択」ではなく、shared が画面右端の実建物(西へはみ出す分)を落とし得る欠陥だった。判定の緩和ではなくデータ側(AABB の実範囲化)の修正。名目格子との和を取り、regionRad が無ければ名目格子に戻す(欠落側へ倒れない)。range250 でも名目 -3.1m→実範囲 +32m。
- 前回「画面内か不確定」だった `onScreen` の rectOverlap=false は、名目格子の角で判定していたための誤差(実範囲では内側)。

**修正後 8 視点 smoke(`results/select-smoke/smoke5.json`)**: verdict **PASS**(8/8 視点で leaf 集合が legacy と一致)、coverageVerdict PASS。過剰取得・LOD 不一致 0。pick は同一格子 15x10=150 点/視点で hit 食い違い 0・canonicalId 不一致 0(両方 hit の合計 604 点: 111/117/58/31/78/98/0/111。outside は両方 0 hit)。
- 移動直後 3 秒間の最小表示数(空白の目安): center6 / rot90 6 / pan-east 3 / pan-nw 1 / zoom-out 9 / zoom-in 2 / outside 0(範囲外なので正)。pan-nw は最終 1 枚、zoom-in は最終 2 枚(いずれも最終枚数以上で空白なし)。**ちらつき(描画フレーム単位)は未計測**。
- churn(3Mbps、maxlive=4): aborted 10 / evicted 2 / errors 0、最終表示=最終計画で一致。**到着後 discard 経路(discarded)は 0 で未通過のまま**。決定論的な遅延/競合テストと、pan/zoom の連続移動経路のちらつき計測、pick 応答差(9.2/17.4ms)の切り分けは **今回未着手**(時間・スコープ上、品質修正を優先)。

**テスト**: `tests/shared-city-foundation.test.cjs` 28/28 pass(既存 27 + 新規 1: AABB が regionRad 由来で名目格子を包含、西端 -2038.45、zoom-in で t_-4_-2 を選ぶ)。`npm test` 全体は 104 fail あるが **変更前 d86e36e でも同一(2383 tests/1852 pass/104 fail/427 skip)**で、本変更と無関係。html-regression は本体 HTML が標準パスに無く skip=未検証。

**再現**:
```
cd /tmp/cesium-x && npm pack cesium@1.121.1 && tar xzf cesium-1.121.1.tgz
node tools/shared-city/zoomin-diag.mjs --cesium /tmp/cesium-x/package/Build/Cesium --out docs/shared-city-foundation/results/zoomin-diag/dN.json
node tools/shared-city/select-smoke.mjs --cesium /tmp/cesium-x/package/Build/Cesium --out docs/shared-city-foundation/results/select-smoke/smokeN.json   # 約 7 分
```
**注意**: 動的選択の修正により、前回 realistic-auto n=5(d86e36e)の shared は zoom-in 以外の既定視点では選択集合が変わらない(6 枚一致)ため数値は有効だが、再計測はしていない。

---
## 連続 pan/zoom の描画品質・競合安全性(基点 abbf1e0 → 親 abbf1e0、コード d879308)
環境: headless Chromium + SwiftShader(**実GPU未検証**)、localhost。n=1 の参考値(統計的結論ではない)。

### ハーネス
`tools/shared-city/pan-path.mjs`。時間基準の経路(東パン→ズームイン→北西パン+回転30°→ズームアウト、各3秒+末尾4秒)を連続移動し、毎フレーム
画面 15x10 格子の地面交点ごとに「可視計画が要求する内容が show 中か」を判定(`SharedSelect.coverageState`): ok / degraded(親LODで代替) / blank(空白)。枚数ではなく可視範囲(格子点)で評価。

### 修正前(abbf1e0 相当、path-thr*-1.json)
| 条件 | blank時間 | 最長blank連続 | degraded | leaf後退 | frame p50/p95 ms |
|---|---|---|---|---|---|
| 制限なし | 198ms(2f) | 198ms | 0 | 1 | 174 / 415 |
| 3Mbps | 4003ms(19f) | 3785ms | 0 | 3 | 161 / 420 |
### 修正後(path-thr*-2.json)
| 条件 | blank時間 | 最長blank連続 | degraded | leaf後退 | frame p50/p95 ms |
|---|---|---|---|---|---|
| 制限なし | 185ms(4f) | 119ms | 0 | 3 | 173 / 417 |
| 3Mbps | 3794ms(14f) | 3794ms | 0 | 0 | 166 / 306 |
- 修正: (1)移動時のみ取得ゲート(同時2本、画面中心に近い順。初期表示は従来どおり無制限) (2)LOD期待で未ロードの間はロード済み子leafを保持。
- 結果: **3Mbps の blank は改善していない**(約3.8秒)。原因は帯域律速: 最後のズームアウトで初めて可視になる北側3タイル(各0.7〜1.1MB)は、親LOD(0.7〜1.5MB)も未ロードのため
  代替表示が無く、最初のleaf到着まで空白。LOD先読みは転送量を増やす(約2.2MB)ため採用していない(トレードオフ、要判断)。blank は到着後に解消する(末尾で 24→4 点)。
- 制限なしは blank 約0.2秒で実質影響小。frame p50/p95 の差は SwiftShader+n=1 のばらつきの範囲で、改善/悪化の根拠にしない。leaf後退の増減(1→3, 3→0)も n=1 のため有意でない。
- legacy(3D Tiles) の同一経路比較は**未実施**(本ハーネスは shared 専用)。

### 到着後 discard の決定論的 fixture(`--only discard`、discard2.json、判定 PASS)
`window.__scApi.setDelay` で取得完了後/モデル生成後に遅延を注入(通常は未設定)。maxlive=0・pre=0 で:
- A 取得完了後に不要→破棄: lateDropped=1、live/primitives に残らない
- B 遅延要求→取消し→同一タイルを再要求: 旧要求は破棄(lateDropped=2)、live に A が1個のみ、primitives 増分=live 増分、最終表示=最終計画
- C モデル生成後に不要→destroy: lateDropped=3、primitives 増加なし
- 発見: 従来の `discarded` カウンタ(ensure 内)は**到達不能**だった(取消しと curKeep 更新が同時のため loadModel 内の stale 判定が先に働く)。到着後の破棄は `lateDropped` として計数し、counters().discarded に合算。
### 回帰(修正後コードで8視点 smoke、select-smoke/smoke6.json)
- 8/8 視点 PASS、pick 150点格子の hit 食い違い 0・canonicalId 不一致 0、両方hit 計 604/604 一致。churn(3Mbps)は aborted 11・evicted 2・errors 0、最終表示=最終計画。
### テスト
- `node --test tests/shared-city-foundation.test.cjs`: 33/33 pass(既存28+新規5)。
- `npm test` 全体: 2383 tests / 1852 pass / **104 fail / 427 skip で abbf1e0 と完全に同数、失敗IDの差分なし**(diff 空)。shared-city テストは npm test 対象外。html-regression は本体HTML不在で skip(未検証)。
### 再現
```
node tools/shared-city/pan-path.mjs --cesium /tmp/cesium-x/package/Build/Cesium --only path --throttle 3 --out <json>   # throttle 0=制限なし
node tools/shared-city/pan-path.mjs --cesium ... --only discard --out <json>
```
### 未達・次回
pick応答差(9.2/17.4ms)の診断は未着手(別タスク)。3Mbps の blank 低減(LOD先行取得の費用対効果判断)、legacy 同一経路比較、最新修正後の cold/warm 各5回、serve.mjs 安全化、Windows 実GPU、R2/CDN。

## 動的 LOD 先読み pf=off vs pf=dyn(n=3、コード 0526457、2026-12-07)
条件: pan-path 同一経路、headless SwiftShader(実GPU未検証)、localhost、交互順(奇数回 off 先/偶数回 dyn 先)、通常(thr0)と 3Mbps(thr3)。全 12 試行完走・失敗 0。生 JSON は `results/pf-n3/`(`agg.json` に集計)。n=3 は傾向のみ。

| 条件 | blank 総時間 ms (3回) | 最長連続 ms | blank 面積時間 ms | frame p50 / p95 ms | path 転送 | 先読み issued / used |
|---|---|---|---|---|---|---|
| 3Mbps off | 4020, 3808, 4052 (中央 4020) | 4004, 3808, 4018 | 368, 478, 378 | 174 / 416 | 2.49MB | 0 / 0 |
| 3Mbps dyn | 2812, 2281, 2785 (中央 2785) | 2679, 2260, 2659 | 70, 249, 72 | 163 / 322 | 2.49MB(同一) | 1.38MB, 1.11MB, 1.38MB / 全て使用 |
| 通常 off | 153, 124, 14 | 118, 107, 14 | 3, 21, 0 | 173 / 351 | 2.49MB | 0 / 0 |
| 通常 dyn | 13, 44, 150 | 13, 29, 111 | 0, 1, 2 | 181 / 365 | **4.00MB(+1.51MB)** | 1.51MB / 使用 0, 1.51MB, 0 |

- 全試行で最終表示 = 最終計画(matches true)、errors 0、lateDropped 0、degraded 0。初期表示(firstBuilding/detailStable)は off と dyn で差なし(通常: 約 0.6s/約 2.0s vs 0.6s/1.8s。3Mbps は boot 自体が帯域律速で約 15s/22s、両者同等)。
- **n=1 の「追加通信 0」は部分的にしか再現しない**: 3Mbps では先読み分が後で必要になるため総転送は同一(追加 0)。通常条件では先読みが 3 回中 2 回未使用(投機取得)で +1.51MB。どちらも全親一律の約 2.2MB 未満。
- 部分取消し(cancelled)は 0。

### 暫定目標の判定: **未達 → 正式採用保留**
- 3Mbps blank 半減以上: 中央値 4020→2785 ms = **約 -31%**(最良 -43%)。**未達**。面積時間は約 -80% と大きく改善。
- 初期表示・品質維持: 達成(差なし、最終一致)。
- 追加通信 2.2MB 未満: 達成(最大 +1.51MB、3Mbps は 0)。
- 原因(推定): 最終ズームアウトで初見の北側 3 タイルは親 LOD 先読みが間に合う分(1〜2 枚、予算 1.6MB/同時 1 本)に限られ、残りは帯域律速。
- 最小追加改善案(今回は未実装): 予算/同時数を実測帯域比例で増やす、予測 horizon の延長、通常条件で未使用となる投機取得の抑制(低速時のみ先読み)。
- 8 視点 smoke(604/604 ID 一致)の再確認結果は下記/HANDOFF を参照。npm test の 104 fail 差分、HTML 回帰 skip(本体 HTML 無し=未検証)は後述。

再開/再現: `tools/shared-city/pf-compare.sh /tmp/cesium-x/package/Build/Cesium docs/shared-city-foundation/results/pf-n3 <sha> 3`(既存 JSON はスキップ)。

### 回帰確認(コード 0526457、既定 pf=dyn)
- 8 視点 smoke `results/select-smoke/smoke7.json`: verdict PASS / coverage PASS / churn PASS。pick 150点格子の hit 食い違い 0・canonicalId 不一致 0、両方 hit 合計 604/604(111/117/58/31/78/98/0/111)。
- `tests/shared-city-foundation.test.cjs`: 37/37 pass(競合 fixture 含む)。
- `npm test` 全体: 2383 tests / 1852 pass / 104 fail / 427 skip で基点 7858502 と同数(失敗 ID 差分は未取得だが件数は同一)。html-regression は本体 HTML 無しで skip=未検証。

## 配信安全化後のブラウザ回帰 + pick 応答差の診断(親 c557d55、2026-12-08)
環境: headless Chromium + SwiftShader、localhost。**実GPU未検証**。n は少数で傾向のみ。

### ① serve.mjs ブラウザ回帰(`tools/shared-city/serve-regress.mjs`、`results/serve-regress/regress{1,2}.json`)
- 安全化済み serve.mjs で legacy/shared 両モードを起動し、全 HTTP 応答・loadingFailed・console・pageerror を記録。
- **発見1(実バグ、修正)**: shared の遠景 SVG(`/shared-city-pilot/a/overview/<hash>.svg`)が **404**(regress1)。原因は urlMap のキーが `/shared-city-pilot/a/overview/…` で、他アセットの `/a/…` 形式と不一致のため lookup が外れていたこと。キーを `/a/overview/…` に統一 → 200 `image/svg+xml`(regress2)。
- **発見2(修正)**: `.png/.jpg/.webp/.ico/.wasm/.xml/.woff` 等が `application/octet-stream` で配信されていた → MIME 表を拡充。
- **圧縮キャッシュ**: 総量上限 64MB の LRU(最古から破棄)を追加(以前は無制限)。
- 修正後: shared は non2xx 0・failed 0・console 0・pageerror 0(detailStable まで到達)。legacy は `/favicon.ico` 404 のみ(public/ に favicon が無いため。配信側の問題ではない)。
- HTTP 直叩き: GLB 200(immutable, ETag, Accept-Ranges)、HEAD は Content-Length/ETag 一致・本文0、Range 206 `bytes 0-99/…`、不正 Range 416、If-None-Match 304、gzip(Vary: Accept-Encoding)、Range+圧縮は 200 全体(Accept-Ranges を出さない=整合)、`..`/%2e%2e/.env/.git/.map/package.json は 403、不正 `%` は 400、POST は 405。Cesium.js/Workers/css は 200・正しい MIME。
- 未確認: Cesium の web worker 経由の fetch は今回の経路では発生せず(workerRequests=0)、worker 内取得の検証は未実施。配信対象の明示許可・root 境界は弱めていない。

### ② 再検証(pick 高速化前の c557d55 挙動 = smoke8、pickcull 追加後 = smoke9)
- `results/select-smoke/smoke8.json`(既定 pf=off): 8/8 視点 PASS、pick 150点格子で hit 食い違い 0・canonicalId 不一致 0、両方 hit 604/604、churn PASS(aborted 2・evicted 2・errors 0、最終=最終計画)。
- 到着後 discard の決定論 fixture(`results/pan-path/discard-8cdc.json`): A/B/C すべて PASS(lateDropped 3)。
- pf 既定は off のまま(先読み改善は保留)。

### ③ pick 応答差(9.2 対 17.4ms)の切り分け(`pick-latency.mjs`、`pick-{structure,perpoint,bounds}.js`、`results/pick-latency/`)
同一カメラ・viewport・詳細安定後・固定 35 点・方式を交互起動。
- **hit と miss でコストは同じ**(legacy 9.8/9.3、shared 19.9/19.4ms)。画素の hit/miss や canonicalId 解決ではない。
- **primitive を全て非表示にすると約 0.5ms** → コストはほぼ全て pick パスで「描画される Model 数」に由来。
- 構成は同一: 6 Model・総頂点 205,585・runtime primitive 各 1・allowPicking true・scene 設定も同一。境界球(半径 368〜375m・中心)も legacy/shared で完全一致。
- **画素ごとの単独表示測定(perpoint1.json)**: pick コストは「その画素の pick 光線が通る Model の数 × 約 17ms」で加算的(1 個≈17〜21ms、2 個≈35、4 個≈75)。legacy は 35 点中 24〜25 点で 1 個、shared は 29 点で 2〜4 個。
- **原因(推定、実測と整合)**: Cesium の pick パスは境界球が光線と交差する描画物を全て描画する。球(半径≈370m)は 500m 格子より大きく隣接タイルとも交差する。legacy の 3D Tiles はタイル単位の region 由来 OBB で絞るため 1 個で済み、shared の個別 Model は球で判定されるため 2〜4 個描画していた。GPU 同期の方式差・個別 Model の hit 解決の差ではない。
- **改善(品質不変)**: `pickScene()`: pick 光線と leaf の region-OBB(+15m 余裕)が交差しない Model だけを pick 中のみ非表示にし、finally で必ず復元。`?pickcull=0` で無効化(A/B 用)。描画・選択・LOD・転送には触れない。
- **効果(同一条件、n=2 ラウンド、reps=1、SwiftShader)**: shared hit 中央値 pickcull=off 36.6/35.4ms → on 17.6/18.3ms(約 -50%)。同一セッションの legacy は 20〜28ms(ランナー負荷で今回は全体に遅い。前回の絶対値 9.2/17.4 とは比較できない)。**pickcull=on の shared は legacy と同等以下**。
- 正しさ: smoke9(pickcull 既定 on)の結果は下記。
- **smoke9(pickcull 既定 on、`results/select-smoke/smoke9-pickcull.json`)**: verdict PASS / coverage PASS / churn PASS。両方 hit **604/604 で canonicalId 一致、hit 食い違い 0**。pickcull が結果を変えないことを確認。
- テスト: `tests/shared-city-foundation.test.cjs` 42/42 pass(既存 40 + 新規 2: serve 回帰、pickScene)。`npm test` 全体 2383 tests / 1852 pass / 104 fail / 427 skip で基点と**件数は同一**(失敗 ID の個別 diff は未取得)。html-regression は本体 HTML 不在で skip=**未検証**。
- 未達/限界: pick 応答は SwiftShader の値で実GPU 未検証。n=2 ラウンドの参考値で、cold/warm 各5回での再測定は後続。追加境界視点(range 250/220)の pick 格子は未実施。ブラウザ側の実クリック(Live City 本体)は pilot に click handler が無いため API 経由のみ。
- 再現: `node tools/shared-city/serve-regress.mjs --cesium <dir> --out <json>` / `node tools/shared-city/pick-latency.mjs --cesium <dir> --out <json> --rounds 3 --reps 1 --qs "&pickcull=0|1"` / `--measure-file tools/shared-city/pick-{structure,perpoint,bounds}.js`。

## 2026-12-08 最終性能計測 realistic-auto cold/warm 各5回(計測対象SHA `8c46a33`、ブランチ claude/issue-75-20261208-0549、headless SwiftShader / **実GPU未検証**)
保存先: `results/trials-final-n5/`(試行JSON 20件、`agg.json`、`agg-cold.json`、`leaves.json`)。条件: `--sel-mode auto`、pf=off(既定)、pickcull 既定on、安全化 serve.mjs、frames=40、viewport 1000x700、交互順(試行ごとに legacy→shared)、失敗 0/20。
- 公平性ゲート: **fair**。実描画リーフ legacy 5/5・shared 5/5 が基準6枚と一致、LOD親条件一致、35点格子 125/125 canonicalId 一致・hit食い違い0(cold/warm 合計の集計。`agg.json`)。
- warm の定義: 同一 Chrome プロファイル・HTTP キャッシュ保持で同URLを再アクセス(事前に1回 cold で温める)。キャッシュ状態は下表。
- 比較条件の区別: 本計測は `8c46a33`(pickcull あり・pf=off)。直近の公平計測 `d86e36e`(cold n=5: 詳細安定 -21%〜、転送 -45%)とは対象コードが異なる(動的選択の AABB 修正・pickcull・pf=off 追加後)。旧 `e7f4278` と向き不整合期(〜`03a60fc`)の frame/pick は採用しない。

| 指標(中央値 [範囲]) | legacy cold | shared cold | legacy warm | shared warm |
|---|---|---|---|---|
| 最初の建物 ms | 2393 [2121–2536] | 1352 [1185–1404] | 2177 [2026–2436] | 831 [706–1002] |
| 詳細安定 ms | 3342 [2924–3448] | 2801 [2625–2882] | 2803 [2333–3015] | 2368 [2271–2561] |
| app 転送 | 10.47MB | 5.80MB(-45%) | 3.5KB | 0B |
| app requests(うちネットワーク) | 16(15) | 18(11) | 15(12) | 17(0) |
| frame p50 ms | 304 [302–304] | 280 [275–285] | 298 | 278 |
| frame p95 ms | 606 [592–749] | 563 [488–680] | 605 [577–624] | 537 [535–562] |
| FPS | 3.3 | 3.6 | 3.4 | 3.6 |
| pick 応答 ms(hit) | 8.7 | 8.7 | 8.5 | 8.8 |
| pick hits | 11 | 11 | 11 | 11 |
| heap MB(操作後) | 17.5 [14.5–18.1] | 20.1 [14.8–20.3] | 17.5 | 19.2 |
| long tasks | 6(1333ms) | 4(1763ms) | 4(1467ms) | 4(1732ms) |
| 遠景SVG 表示 ms | — | 62 | — | 47 |

- **キャッシュ**: shared warm は全 17 リクエストがキャッシュ(immutable、ネットワーク 0・転送 0B)。legacy warm は 15 リクエスト中 12 がネットワーク往復(304 等で計 3.5KB)で、キャッシュ可否が方式の違い(内容ハッシュ URL+immutable vs 従来の再検証)。localhost のため RTT は無視できる点に注意(実網では差が拡大し得る)。
- 転送量差は legacy が描画しないリーフ/LODも取得することを含む(同一バイト比較ではない)。
- **pick 応答は shared が legacy と同等(8.7 対 8.7ms)**: pickcull で、前回 17.4 対 9.2ms の差が解消(SwiftShader)。pick ID は 125/125 一致。
- 詳細安定: cold で約 16% 短縮(範囲は重ならない: shared 最悪 2882 < legacy 最良 2924 だが差は小)、warm で約 15%。初建物は段階表示により cold -43%/warm -62%(最終画質比較には詳細安定を使う)。
- frame p95 は shared が低い傾向だが範囲が一部重なる(cold)。FPS は 3〜4 で全方式同等、**30FPS 目標は SwiftShader では判定不能=未達扱い**。heap は shared が操作後で約 +2MB。
- 前回 `d86e36e` 比で絶対値が違う(runner 負荷変動。今回 legacy cold 詳細安定 3342 vs 2956)。絶対値の横比較は不可。n=5・単一環境の傾向で統計的結論ではない。
- 未実施(要望②): pointer/click イベント経由の pilot 検証(**pilot に click handler は無い**=API 経由のみ。本番HTMLは変更していない)、range250/220 の pick 格子、worker 資産配信の検証(前回 worker 取得 0 件)。時間配分上 cold/warm 完結を優先し後続へ。
- Windows 実GPU 手順と住吉区合格チェックリスト: `WINDOWS_GPU.md`(実GPUなしで最終合格としない)。

### 再現
```
S=8c46a33f4b7dcf123c06196d41acde5f9f3e3929; D=docs/shared-city-foundation/results/trials-final-n5; C=/tmp/cesium-x/package/Build/Cesium
for k in 1 2 3 4 5; do for m in legacy shared; do for c in cold warm; do node tools/shared-city/ab-bench.mjs --cesium $C --runs $k --frames 40 --trial-timeout-ms 120000 --timeout-ms 380000 --modes $m --only $m/$c --sel-mode auto --trials-dir $D --resume --sha $S; done; done; done
node tools/shared-city/ab-aggregate.mjs --dir $D --sha $S --out $D/agg.json
```


---
## Issue #75 第3段階の残検証 + 第4段階(R2/CDN)ローカル準備 + Windows GPU 手順(基点 fcbc979)
環境: headless Chromium + **SwiftShader(実GPU未検証)**、localhost。**以下は新実装(pilot クリック接続/ r2-layout/ gpu-check)の検証であり、前回の cold/warm n=5(`trials-final-n5`, 20/20 fair)の速度結果とは別物。保存済みのその結果は変更していない。**

### ① pilot の実 pointer/click(`click-test.mjs`、結果 `results/click-test/click3.json`)
- pilot に最小の建物クリックを追加(`public/shared-city-pilot/index.html` のみ。本番HTMLは未変更)。pointerdown/up → 移動>5px または 600ms 超は誤クリックとして無視(時間は `e.timeStamp`=入力時刻。SwiftShader では main thread が詰まるため `performance.now()` だと誤判定した=click1/click2 の失敗ログとして保存) → `pickScene` → canonicalId → attrs(高さ/用途)を HUD 表示。
- 実イベントは CDP `Input.dispatchMouseEvent`(API の `pick()` 直叩きとは別。API は期待画素の取得にのみ使用)。
| 検証 | 結果 |
|---|---|
| 実クリックで canonicalId/高さ/用途表示、API pick と一致 | PASS |
| ドラッグ(回転)後は誤クリックにならない | PASS |
| miss(建物の無い視点)で表示クリア | PASS |
| 異なる建物を 5 連打 → 最後の建物だけが表示(古い attrs 結果は破棄、stale 計数) | PASS |
| 視点を外へ移動→戻す(タイル破棄/再取得)後、同じ画素で同じ建物 | PASS(errors 0) |
| 境界 range250 / range220 の 150 点格子 pick(legacy と比較) | PASS: 108/108、103/103 で canonicalId 一致、hit 食い違い 0 |
| Cesium worker 配信 | **未検証**(この経路では worker 取得が 0 件。実際に必要になる処理が無かった) |
- 失敗ログ: click1(first click がドラッグ扱い=timeStamp 問題)、click2(miss テストが建物に当たる設計ミス)。いずれもハーネス/ pilot 側の修正で解消し click3 で allPass。

### 回帰(同一環境)
- 8 視点 smoke(`results/select-smoke/smoke10.json`): **PASS**。150 点格子で hit 食い違い 0・canonicalId 不一致 0、両方 hit **604/604 一致**。churn PASS(aborted 8, evicted 2, errors 0)。pf=off 既定のまま。
- 決定論 discard fixture: 今回はコード変更なしのため再実行していない(前回 PASS を引用。未再取得)。
- `tests/shared-city-foundation.test.cjs`: 基点 42 → **45 件**(新規 3 件: pilot クリック配線、r2-layout ライフサイクル、gpu-check/WINDOWS_GPU)全 pass。
- `npm test` 全体: 2383 tests / 1852 pass / **104 fail** / 427 skip。基点 fcbc979 を worktree で同条件実行し**失敗 ID 一覧も完全一致**(差分 0。`results/r2-local/npm-test-fail-ids.txt`)。shared-city テストは `npm test` に含まれないため件数は不変。
- `html-regression`: 本体 HTML が標準パスに無く 15 件 skip=**未検証**。

### ② R2/CDN ローカル準備(`tools/shared-city/r2-layout.mjs`、`R2_CDN_PLAN.md` §6)
- dry-run `plan`(`results/r2-local/plan.json`): 37 オブジェクト/12.2MB、公開ゲート **blocked**(`rights.publish` 未承認)、rejected 0。`stage` は既定で拒否(exit 1)。`--allow-unapproved-local` でのみローカル staging(localOnly 印)。
- `results/r2-local/lifecycle-local.log`: stage→verify(37/37 一致)→switch が通ることをローカルで確認。テストで 改ざん/未登録ファイル混入/欠落 の版へは switch 不可(ポインタ不変)、rollback、unsafe 版名拒否、allowlist 外 kind の除外を検証。
- 24区推定は**推定**(scale 58 等の仮定を明記)。実R2/CDN の cache hit・課金は未計測。外部接続・認証情報・アップロードは一切なし。

### ③ Windows 実GPU 手順(`WINDOWS_GPU.md` 更新、`gpu-check.mjs` 新規)
- GPU renderer 確認ツール: SwiftShader 等は `valid:false`/exit 1(CI で自己検証済み `results/gpu-check-swiftshader-selftest.json`)。`select-smoke`/`click-test` に `--gpu` を追加(Windows 上での実動作は未検証)。
- **実GPU計測は未実施。住吉区の最終合格は保留。**

### 再現コマンド
```
cd /tmp/cesium-x && npm pack cesium@1.121.1 && tar xzf cesium-1.121.1.tgz
node tools/shared-city/click-test.mjs --cesium /tmp/cesium-x/package/Build/Cesium --out <json>      # 約 5-8 分
node tools/shared-city/select-smoke.mjs --cesium /tmp/cesium-x/package/Build/Cesium --out <json>    # 約 7 分
node tools/shared-city/r2-layout.mjs plan
node --test tests/shared-city-foundation.test.cjs
```

## 第5段階: 24区展開準備(ブランチ claude/issue-75-20261208-1027、親 d33f83f。ローカル・読み取り専用の棚卸し+最小 dry-run)
- 詳細は `WARD24.md`。棚卸し `results/ward24/inventory.json`、dry-run `results/ward24/dryrun.json`。
- 棚卸し(測定/報告/未取得を区別): 24区 registry、タイル化済みは 5 区のみ(住吉 10,546・西 3,893・北 2,698・中央 5,629・天王寺 6,593 棟=計 29,359、全区報告値 574,112 の約 5.1%、いずれも限定取得)。東住吉/平野は JSON PoC のみ、17 区は**未取得**。
- dry-run(住吉+西、実データ): stage→verify(37/37, 53/53)→switch、西区 版更新→rollback 成功、区間 canonicalId 衝突 0、タイル 24 枚の格子整合 0 ずれ、区 bbox 重複 0。公開ゲートは blocked(localOnly)。実R2/外部送信なし。
- テスト: `tests/shared-city-foundation.test.cjs` 45 → **50 件**全 pass(新規 5)。既存 `build-manifest --check` 最新。実GPU未検証、ブラウザ計測は今回なし。
- 再現: `node tools/shared-city/ward24.mjs inventory --json <f>` / `node tools/shared-city/ward24.mjs dryrun --out /tmp/w24 --json <f>` / `node --test tests/shared-city-foundation.test.cjs`

## 2026-12-08 既存本体との合流: アダプタ dry-run(基点 `314917d`、ネットワーク・ブラウザなし)
- 実データ(住吉 37B+37C、西 37H sample)を `adaptExt45Ward` → `r2-layout` stage/verify/switch(ローカルのみ): 住吉 38/38、西 56/56 一致。公開ゲートは両区 blocked。生 JSON: `results/integration/adapter-dryrun.json`。
- 位置ずれゲート: 住吉 pass。北=+z 反転、lon/lat 混入、800m 原点ずれ、別規約は fail(`tests/shared-city-ext45-adapter.test.cjs`)。西は道路無しで未検証(null)。
- テスト: 50 + 9 = 59/59 pass。基点+PR#66 補完41ファイル合成(scratch worktree)で補完テスト59/59 pass。
- 再現: `node --test tests/shared-city-foundation.test.cjs tests/shared-city-ext45-adapter.test.cjs`
- 速度・FPS は今回未計測(実GPU未検証)。


## 第7段階: 本体HTML `?shared=1&wardgroups=1` の実Chrome smoke（2026-12-13 / 基点 f07cf52 = #77 最新。61d536a の子孫のため stacked 不要）
- 新規ハーネス `tools/shared-city/main-e2e.mjs`（serve-main.mjs + CDP。legacy=`?ext45=1&wardgroups=1` と shared=`&shared=1` を交互に各1回）。headless SwiftShader・n=1。**実GPU未検証**。
- 結果(`results/main-e2e/smoke2.json`, `smoke3.json`): JSエラー0、WebGL可。wardgroups UI は両方式とも起動。`?shared=1` は alias 94件を読込、hit 3 / miss 1(index.json 等) / passthrough 88。取得バイト列は legacy と同一(sha256 は serve-main が記録)。
- **阻害1(データ欠落・両方式共通)**: 住吉グループ(`south`)は `ext-3dtiles/sumiyoshi/source.json` が 404 のため `meta failed`。リポジトリの `public/mission37b-3dtiles/osaka-sumiyoshi-9tile/` に source.json が無い(西区 sample には有る)。ダミー作成で成功扱いにはしていない。PC上の変換済み24区側には存在するはずだが CI からは未確認。
- **阻害2(未解明)**: 西区グループ(`core`)は state=done だが、visibleTiles=0 で tileset/GLB の要求が発生せず(取得は meta JSON 6件のみ)、建物pick・クリックは 0/0。区選択後に詳細マウントされない原因(カメラ範囲/ext45 index の verified=false 扱い等)は未調査。よって **住吉/西の建物クリック・区切替キャッシュ・道路河川座標の本体上実測は未達**。速度比較も行っていない(同条件で建物が出ていないため)。
- **補完(?supplement=1)の実データ試験は未実施**: 785棟 overlay は run-ward-chunks(PLATEAU 2025 GML + Overture, 数百MB のダウンロード)で生成する必要があり、本ジョブでは取得実行が自動承認チェックに拒否されたため実行していない。fixture での成功扱いもしていない。
- 次の最小工程: (1) 住吉 source.json の所在確認(PC の `LiveCity-3DTiles-Out-24` 側)と alias 追加、(2) core で詳細マウントされない原因の診断(`stats.wg`/`allTick` ログ、ext45 index の `verified`)、(3) 補完overlay はユーザー承認の上 CI(既存 workflow) で生成して `__lcLocalPrivateSupplement` 経由で併用検証。
- 再現: `node tools/shared-city/main-e2e.mjs --out <新規json> --runs 1`

## Issue #75 第12段階: real7 の scanError 解消と実建物+実補完の同一画面クリック(real8/real9)

基点 `8743dd6`。環境: headless Chromium + SwiftShader(**実GPU未検証**)・localhost・n=1。座標・形状・候補IDは保存していない(件数と成否のみ)。

### real7 `scanError:"Internal error"` の原因
- 原因: 走査(約1,200点の `scene.pick` を1回の `Runtime.evaluate` で実行)が SwiftShader では数十〜100秒かかり、CDP が Internal error を返していた(長大な単一 evaluate)。診断フックの干渉ではない。
- 対策: 走査を行単位(約28回)の短い evaluate に分割。診断フックはクリック時のみ install→uninstall。evaluate 失敗は message/stack を `evalErrors` に記録(real8/9 では 0 件)。
- real7 で全地点 scanError だった走査は real8/real9 で scanError=0。

### 実クリック 0/3 の原因(real6 から継続していた問題)
- 走査点が本体のグループ選択パネル(`BUTTON.wg-item`, `SPAN.wg-sub` など、canvas 前面の UI)に覆われていた。実クリックは canvas に届かず pick ログも空(real8: `pk=[]`, `elementFromPoint` が UI要素)。本体のハンドラの不具合ではなく**ハーネスの点選び**の問題。
- 修正: `document.elementFromPoint` が canvas の点だけを走査対象にする(各地点 208 点が UI に覆われていた)。

### 結果(real9, `?ext45=1&wardgroups=1&supplement=1`、shared=0)
- 補完 overlay 契約: schema=livecity-supplement-layer-v1、tileSize=200、publishable=false、manifest 785棟/208タイル、実読込 785、全タイル layer=supplement。
  - 再生成: `run-ward-chunks.mjs --release 2026-11-18.0 --include-regression`(無償。`--include-regression` が無いと 704棟/191タイル、チャンク1つ未実行)。14完了/1判定不能/失敗0。
- 実PLATEAU既存建物の実マウスクリック→canonical ID + 詳細パネル一致: **9/9**(S#2,S#3,S#4 各3)。
- 補完の実マウスクリック→ID/パネル一致: **2/4**(S#3,S#4 成功。S#1 は既存タイル未表示、S#2 は投影点で既存建物が前面 pick されたため補完を選べず=失敗として計上)。
- **同一地点・同一 scene・同一セッションで既存と補完の双方クリック成功: S#3, S#4 の2地点**(simultaneous=true、既存3/3+補完1/1)。
- S#1: 既存タイル visibleTiles=0(45s×2 待機でも未表示、cold-start。real7 では表示できていた=不安定、原因未調査)。
- JS errors 0、network 404 0、overlay 404 0、evalErrors 0。補完 ON/OFF・ズーム/ドラッグの回帰は未実施。shared=1 は未測定。
- 町名データ(towns-24.json)未接続の警告は従来どおり。
- 保存: `results/real-e2e/real8-wg.json`(UI被覆の診断)、`real9-wg.json`(修正後)。ローカル非公開プレビュー(`local-preview.mjs --check-only`)は785/208で preflight OK。

再実行: `node tools/supplement/run-ward-chunks.mjs --release 2026-11-18.0 --work-root temp/ward-run/sumiyoshi --include-regression` → `node tools/shared-city/integrate-real-e2e.mjs --overlay-dir temp/ward-run/sumiyoshi/overlay-merged --wardgroups 1 --sites 4 --out <新規json>`(約6分)。

## Issue #75 S#1 cold-start 再検証（real10 / real11、headless SwiftShader、実GPU未検証）

基点 `ac2122f`（wgdebug 診断付き）。コード変更なし、結果のみ。overlay は `run-ward-chunks.mjs --release 2026-11-18.0 --include-regression` で private temp（git 追跡外）に再生成:
785棟 / 208タイル、schema=livecity-supplement-layer-v1、tileSize=200、全タイル layer=supplement、publishable=false、14完了+判定不能1、失敗0、追加課金なし。

`?ext45=1&wardgroups=1&supplement=1`（shared=0）, 4地点（`real10-wg.json`）:

| 項目 | 結果 |
|---|---|
| S#1 既存タイル | **visibleTiles=3 / visibleBuildings=4257、3.9秒で表示**（cold-start 未表示は再現せず） |
| 既存建物 実クリック→ID/パネル一致 | **12/12**（4地点×3） |
| 補完 実クリック→ID/パネル一致 | 3/4（S#1,S#3,S#4 成功、S#2 失敗） |
| 同一sceneで既存+補完 同時描画 | 3/4 地点（S#1,S#3,S#4） |
| S#1 同一地点で既存・補完の双方クリック成功 | **成功**（既存3/3、補完1/1） |
| 契約 | manifest 785 / loaded 785 / 208タイル 一致 |
| JS errors / evalErrors | 0 / 0 |

S#1 単独の再実行（`real11-wg-s1.json`）: タイル表示 6.3秒、既存 3/3、補完 1/1、同時描画 yes。

### 所見
- S#1 の「既存タイル 90 秒未表示」は real9 の1回のみで、今回は 2/2 回再現せず（n=2）。原因は断定できず、間欠的な cold-start（タイル要求・解析の遅延が候補）。wgdebug 診断は未表示時に記録する仕組みで、今回は未表示が発生しなかったため原因データなし。
- S#3/S#4 の `diagNoTiles` は tilesMs=0（即時可視）を「未表示」と誤判定するハーネスの閾値の癖で、実際の未表示ではない（`>0` 判定を要修正）。
- S#2 の補完クリック失敗は、補完の投影点で既存建物が前面に pick される遮蔽（supPickedAsSupplement=false）。未修正。S#3/S#4 の既成功は維持。
- 未検証: 補完 ON/OFF/ON、ズーム/ドラッグ回帰、shared=1、実GPU、local-preview の起動実測。`npm test` 全体と html-regression も未再実行。

---

## 第15段階(2026-12-14): S#2 補完クリックの原因判定、local-preview 実起動、補完 ON→OFF→ON

基点 `877e98e`、ブランチ `claude/issue-75-20261214-1118`。環境: headless Chromium + SwiftShader、127.0.0.1、n=1。**実GPU未検証。** 実785棟/208タイルは private temp(git 追跡外)に `--include-regression` で再生成(14完了/判定不能1/失敗0・追加課金なし)。座標・形状・候補ID・位置画像は保存していない。`publishable=false`。

### S#2 の原因判定(real14-wg.json)
- 旧ハーネスは候補の**中心1点(高さh/2)**だけを pick していた。S#2 は その点で既存建物が前面だったが、足跡9点×4高さ×最大5カメラ変種を探索すると、**S#2 は default 視点のまま補完が最前面になる点が見つかり、実クリックで ID・パネル一致**した。→ **原因は「実遮蔽」ではなく「点選び」**。既存建物の削除・移動・補完座標の変更は行っていない。
- ハーネス修正: 非遮蔽点探索(`supProbe` に variant別の self/他補完/既存/空/UI被覆/画面外の件数を記録)、`diagNoTiles` は `tilesMs==null` のときだけ記録(tilesMs=0 は即時表示で未表示ではない)。
- real12/real13 は、pick の `id.id` が候補ID(=クリックで解決される ID)と別表現なのに比較していたハーネスのバグで 0/4。記録として残す(結果としては採用しない)。補完の idMatch は「クリックで解決された補完ID == パネル表示ID」、`targetExact` は「それが狙った候補と一致」。

### real14 結果(`?ext45=1&wardgroups=1&supplement=1`、shared=0、4地点)
| 項目 | 結果 |
|---|---|
| 契約 | manifest 785 / loaded 785 / 208タイル / schema・tileSize200・layer=supplement 一致 / publishable=false |
| 補完の実マウスクリック→ID・パネル一致 | **4/4**(targetExact 4/4。S#1 のみ top 変種で成功、他は default) |
| 既存建物の実クリック→ID・パネル一致 | **9/9**(S#2,3,4 各3)。**S#1 は 0**(下記) |
| 同一 scene・同一地点で双方クリック成功 | **3/4**(S#2,S#3,S#4) |
| JS errors | 0 |
- **S#1 cold-start は今回 再発**(tilesMs=null、再試行も不可、既存 visibleTiles=0)。real10/11 では再現しなかったため間欠的。**wgdebug 診断を初めて取得**: `wg.state=done`、allowed 4区、`loaded=[27120]` のみ(tilesets=1, mounts=1, drops=0, deferredMoving=0, lastError=null)、`allMode.ticks=10`、`lastPlan={"27120":"coarse"}`。すなわち S#1 の地点で計画が詳細区を含まず、再計画も進まない。
- 原因候補(未確認): (a) `allTick` が粗LOD mount の await で進まず `allBusy` のまま後続 tick が `allDirty` に畳まれる(head-of-line)、(b) 計画時点のカメラが lookAt 前の旧視点で、lookAt が `moveEnd` を発火せず再計画されない(harness の lookAt はユーザー操作と経路が違う)。`allBusy`/`allDirty` は closure 内で現状は診断に出ない。次回は `stats.allMode` に busy/dirty を足して cold n>=5 で確認する。**修正は未実施**(再現手段が確定していないため)。

### local-preview 実起動(`tools/shared-city/preview-smoke.mjs`、preview-smoke1/2.json)
`local-preview.mjs` を子プロセスで実際に起動(`--port 8791`)し、実Chrome(CDP の実マウス/ホイール)で操作。check-only ではない。
| 項目 | 結果 |
|---|---|
| preflight OK / HTML 200 / 待受 | OK / 200 / **127.0.0.1 のみ**(`ss` で確認) |
| 住吉グループ選択→既存建物表示 | 表示(visibleTiles 4、visibleBuildings 約3900、初建物 約5秒) |
| 実建物クリック→ID・パネル一致 | OK |
| 補完クリック→ID・パネル一致(狙った候補) | OK |
| ドラッグ(実マウス)でカメラ移動 / ホイールズーム | 両方 移動確認、描画継続(visibleTiles 4) |
| 補完 OFF(`__lcSup.disable()`) | state=off、補完は pick できない(`no-supplement-point`) |
| OFF 中の実建物クリック | OK(既存建物は維持) |
| 補完 ON 再(`enable()`) | state=ready、実建物クリック OK、補完クリック OK(狙った候補一致) |
| JS errors | 0(`stateErrors` は従来の towns-24 未接続警告 1件) |
- 注意: 本体に補完 ON/OFF の **UI トグルはない**ため、OFF/ON は `__lcSup` API 呼び出し(UI操作ではない)。
- 未検証: 実GPU、shared=1 併用、S#1 cold-start n>=5、区切替、町名・道路/河川の本体上回帰、`npm test` 全体、html-regression(標準パスに本体HTMLなく skip の可能性)。

### 再現
```
node tools/supplement/run-ward-chunks.mjs --release 2026-11-18.0 --work-root temp/ward-run/sumiyoshi --include-regression
node tools/shared-city/integrate-real-e2e.mjs --overlay-dir temp/ward-run/sumiyoshi/overlay-merged --wardgroups 1 --sites 4 --out <新規json>
node tools/shared-city/preview-smoke.mjs --overlay-dir temp/ward-run/sumiyoshi/overlay-merged --out <新規json>
```

## 第16段階: S#1 cold-start(既存建物が起動時に出ない)の原因特定と修正 (Issue #75)

- 環境: headless Chromium + SwiftShader、127.0.0.1、実GPU未検証。実データは private temp 再生成(`--include-regression`、785棟/208タイル、schema `livecity-supplement-layer-v1`、tileSize 200、publishable=false、追加課金なし)。座標・形状・候補IDは未保存。基点 `685fbd8`。
- **原因(tlog 根拠 `results/real-e2e/s1-cold/pre2.json`)**: グループ選択直後の fit 飛行は低速フレームで遅れて進行する。最初の tick は飛行前の高空カメラ(h=30225)で計画し区0件/粗LODのみ → `wgEvaluate` が『done(未配信/粗LODで完了)』と確定。harness はこの done を合図に `lookAt`(h=225)するが、進行中の fit 飛行が後から上書きし(高度 30225→36771)、詳細区が計画に入らない。`allBusy=false/allDirty=false`(tick 再入・予約漏れではない)。
- **本体にも起きる点**: 飛行はユーザー操作で cancel される/終了時 moveEnd で再計画されるため、通常ユーザーで建物が永久に出ないわけではない。ただし飛行完了前に『読み込み完了/未配信』と表示される状態遷移の誤りは本体にある(修正対象)。harness の lookAt 上書きは検証側の症状。
- **修正**: `wgFly` が飛行の complete/cancel コールバックで終了を検知し、終了まで(上限 20 秒)`wgEvaluate` は done を確定せず loading を維持(時間延長・無限再試行ではない)。`fitWard` に onEnd 引数を追加。harness に `--cancel-flight`(既定1。下記計測は0=本体修正単独)。
- **before(修正前 pre1-3)**: 2/3 成功・1/3 失敗(pre2: visibleBuildings=0)。
- **fixv1(`!sets.length` のみ抑止、moveEnd で解除。不十分)**: `fixv1-1..3.json` は 1/3 成功・2/3 失敗(done が粗LOD mount 済みで確定、moveEnd が飛行前に発火)。採用せず記録のみ。
- **after(fixv2、harness cancelFlight なし、fresh browser cold)**: **5/5 成功**(`fixv2-1..5.json`)。全回 visibleTiles=3・visibleBuildings=4257、tilesMs 3720–4518ms、既存実クリック 3/3(ID・パネル一致)×5、補完クリック 1/1(idMatch・targetExact)×5、同一scene同時 5/5、allBusy/allDirty=false、JS errors 0。wg done までの時間 2.5–10.1s。
- **S#1〜4 回帰(`real15-wg.json`、1回)**: 既存実クリック 12/12、補完実クリック 4/4(targetExact 4/4)、同時描画 3/4(S#2 は従来どおり非同時、クリックは成功)、契約 785/208 一致、JS errors 0。
- テスト: `tests/shared-main-flag.test.cjs` + `tests/shared-city-foundation.test.cjs` = 60/60 pass。
- 未検証: `shared=1`、補完ON/OFF/ON の再回帰、実GPU、`npm test` 全体の 104 fail 差分、html-regression(15 skip)。n=5 は SwiftShader の単一環境の傾向。
- 再現: `node tools/supplement/run-ward-chunks.mjs --release 2026-11-18.0 --work-root temp/ward-run/sumiyoshi --include-regression` → `node tools/shared-city/integrate-real-e2e.mjs --overlay-dir temp/ward-run/sumiyoshi/overlay-merged --wardgroups 1 --sites 4 --pick 0 --cancel-flight 0 --out <新規json>`

## 第18段階: Windows起動導線の可視化(Issue #75、基点 5d6c611)
- 症状: ダブルクリックで窓が即閉じる(Windows実機、原因は未特定)。根拠のない断定はせず、可能性(ZIP内実行/二重フォルダ/LF改行/パス中の括弧・空白/Node例外のstderr非捕捉/stdin閉鎖時の黙った終了)を全て潰す構成に変更。
- cmd: CRLF・ASCII・ラベル/goto無し・括弧ブロック内にパス展開無し。全stderrを logs\\launcher.log、Node側出力を logs\\start-private-last.log(redact済み)、失敗時 LAST-ERROR.txt を表示+メモ帳。SHOW-LOG.cmd 追加。
- Node: readline close で黙って終了しない、子プロセス出力の捕捉、旧フォルダの取得済みデータ検出とコピー移行、uvx は生成時のみ必須。
- テスト: shared-city-foundation + shared-main-flag 66/66 pass(新規3件)。**Windows実機は未検証**。

## 第19段階: 24区台帳 + 非公開R2互換 版別保存(基点 #77 aa73ceb / ブランチ claude/issue-75-20261228-0440)
環境: GitHub Actions(無償)。実R2/外部公開なし。実GPU無関係(今回ブラウザは SwiftShader の読込確認のみ)。
- 福島区(27103)チャンク 52350349 を無償公開データ(PLATEAU 2025 + Overture 2026-11-18.0 固定)で再取得→生成: done、overlay 2棟/1タイル、publishable=false。結果 `results/vault/fukushima-demo.json`。
- ローカル模擬ストレージ: raw 7 オブジェクト 175.8MB + overlay 2 を push→activate。二重実行 = put 0(noop)。版2(1 追加・1 変更)は plan で put 2 / 再利用 1。
- 失敗注入(put 途中で例外): 版 manifest 未確定・journal 残・ポインタ旧版・旧版 verify OK → 再実行で resumed=true・確定。切替→切戻し→再切替→切戻しOK。
- 別ディレクトリ復元: overlay/raw とも全ファイル sha256 一致。復元 raw を新 work-root に置いて run-ward-chunks を再実行 → PLATEAU は全 6 メッシュ「skip(resume)」で**再ダウンロード 0**、再生成 overlay のタイル内容は同一(manifest は acquiredAt のみ差)。
- 破損試験(サイズ不変のバイト反転): shallow verify は見逃す(OK)/deep verify は検出/restore 拒否(復元先は作られない)/activate 拒否/plan(deep) が検出/push が自己修復(put 1)。
- 復元 overlay を**既存本体 HTML**で読込(verify-real-overlay-preview, headless SwiftShader): built 2・projected 2・picked 2・実クリック→パネル 2/2・JS errors 0(`results/vault/fukushima-restored-browser.json`、集計のみ)。
- テスト: tests/shared-city-vault.test.cjs 6/6 pass。既存 shared 系 75 件中 74 pass / 1 fail = start-private のソース文字列検査(`listen(port, '127.0.0.1'` 正規表現が `listen(p, host` に不一致)。#77 側の変更由来で本ジョブの変更範囲外・未修正。npm test 全体・html-regression は未再実行。
- 台帳: `results/vault/ward24-ledger.json`。upstream 確認: PLATEAU/CKAN 更新なし、Overture 2026-12-16.0 が新版(未採用・混在させない)。
- 未達: 24区全体の再取得(約 8.45GB。区ごとに別ジョブで分割要)、実R2 書込(S3 クライアント未実装・承認前)、「不足6区」の特定、道路/鉄道/河川の区別台帳、福島以外の区の実証。

## 第20段階(2026-12-28): S3 互換クライアント・並行更新・不足6区の層別台帳
- 基点 `400c80f`(#75)。ブランチ `claude/issue-75-20261228-0502`。実R2接続・実認証情報・課金・公開なし。
- 試験: `tests/shared-city-vault-s3.test.cjs` 7 件(S3 保存/復元/ページング・再試行/中断再開/破損/並行更新/書込ゲート/台帳の不足6区)+ `tests/shared-city-vault.test.cjs` 6 件、shared 系全体 79/79 pass(前回 fail だった start-private の loopback 検査は、実装の `host = '127.0.0.1'` 既定に合わせて期待値を修正)。
- 台帳: `results/vault/ledger-0502.json`(層別)。不足6区は検収表と一致。詳細は `VAULT_AND_LEDGER.md` 追補。
- 福島デモ(`vault-demo.mjs`)は async 化後も同一シナリオで動作(合成 fixture で再確認。福島実データの再生成は今回していない)。
- 未検証: 実R2、`npm test` 全体(104 既存 fail の差分)、html-regression(skip)、実GPU。

## 第21段階: vault レビュー指摘2点の修正(ローカル模擬S3・ダミー認証のみ)
- 親 c88629f。(1) push の版確定を条件付き新規作成(If-None-Match:*)に変更。同一ns/版名への並行確定は、同内容=冪等 no-op(raceResolved)、異内容=CONFLICT で先着を保持。修正前は後着が無条件上書き(テストが "Missing expected rejection" で再現)。
- (2) activate/rollback は current.json 1 つだけを単一CASで更新し、履歴は current.history に内包。history.json は新規に書かず、旧形式は読取互換。PUT 失敗注入で現行・履歴とも不変、再試行で成功、同時 rollback/activate は1者のみ成功。
- shared 系 90/90 pass(新規2件含む)。福島1チャンクの再生成・本体表示は今回未実施(約175MBの公開データ再取得が必要。未確認)。実R2・実認証情報は不使用。

## 第22段階(2026-12-28): 福島区の実データを S3Backend(SigV4)経由で通し検証
基点 `8092b9e`。実R2接続・実認証情報・課金・公開なし。ローカルFSバックエンドは**使用していない**(`tools/shared-city/vault-s3-demo.mjs`、`mock-s3-server.mjs` 127.0.0.1・ダミー資格情報、`resolveBackend` が `ready-loopback`)。
- 実データ: 福島区チャンク 52350349 を PLATEAU 2025 + Overture 2026-11-18.0(固定)から無償CIで再取得→生成(12秒、overlay 2棟/1タイル、publishable=false、raw 7ファイル 175.8MB)。
- plan(backend なし)はサーバー接続 0。raw push: put 7 + 版manifest等で サーバー PUT 9。overlay push: put 2(サーバー PUT 4)。
- 重複実行: クライアント put 0 / サーバー PUT 0。同内容の別版名: オブジェクト put 0・reused 7、サーバー PUT 2(manifest のみ)。
- 別ディレクトリへ復元: overlay 2/2・raw 7/7 全件 sha256・サイズ一致。復元時サーバー GET 11、PUT 0。
- 破損(サーバー上でサイズ不変の改ざん): deep verify 検出、restore 拒否(復元先未作成)、再 push で自己修復(put 1)→ verify OK。
- サーバー合計: PUT 20 / GET 83 / HEAD 40 / LIST 0、403・412 は 0、再試行 0、保存 19 オブジェクト 175.8MB。
- 復元 overlay を既存本体 HTML で読込(Chrome, SwiftShader): built 2・projected 2・picked 2・実クリック→パネル 2/2・JS errors 0(`results/vault/fukushima-s3-restored-browser.json`)。集計のみ(座標・ID・画像なし)。
- 結果 JSON: `results/vault/fukushima-s3-demo.json`。テスト vault 系 pass(今回テスト変更なし)。
- 未達/限界: 模擬サーバーでの検証であり実R2固有挙動は未検証。福島以外の区、24区全体は未実施。実GPU未検証。

## 第23段階: 西区・平野区・東住吉区の模擬S3保存→復元→本体表示(Issue #75, 親 bdb7934)
実R2・実認証・課金・公開なし。127.0.0.1の模擬S3+ダミー資格情報、S3Backend(SigV4)経由。固定版: PLATEAU2025 lock + Overture 2026-11-18.0。集計のみ(座標/ID/画像なし)。
| 地域 | チャンク | overlay棟 | raw/overlay復元一致 | 二重実行PUT | 破損検出→修復 | 本体 built/pick/click | JSエラー |
|---|---|---|---|---|---|---|---|
| 西区 | 52350339 (※1) | 3 | 7/7, 2/2 | 0 | ○/○ | 3/3/3 | 0 |
| 平野区 | 51357413 | 37 | 5/5, 5/5 | 0 | ○/○ | 45(※2)/37/37 | 0 |
| 東住吉区 | 51357413 | 9 | 8/8, 3/3 | 0 | ○/○ | 9/9/9 | 0 |
| 平野区 | 51357423 | 43 | 7/7, 16/16 | 0 | ○/○ | 135(※2)/43/43 | 0 |
| 東住吉区 | 51357423 | 46 | 10/10, 17/17 | 0 | ○/○ | 135(※2)/46/46 | 0 |
- ※1 西区は初回 blocked-converter-skip(自己交差1件)。既存オプション --quarantine-self-intersections で完了。
- ※2 built は既存建物を含む本体側の数。pick/click は補完候補のみ。
- 区境(平野|東住吉、同一チャンク): ID重複0、重心1m以内0(`results/vault/hirano-border-check.json`)。区内重心のみ採用する設計のため0は期待通りで、境界の欠測は未測定。
- 保存完了と位置検証は別: 本検証は「保存・復元の完全性」と「復元overlayが本体で表示・クリックできること」であり、位置ずれの有無(道路・既存建物との一致)は検証していない。
- 未検証: 平野駅西側の正確な座標が不明で、選んだチャンク(評価範囲 lat34.600–34.608)に報告地点が含まれるか未確認(駅はより北の51357433付近の可能性)。西区の既存3D Tiles+補完の同時表示、実GPU、実R2挙動。
- 再現: `node tools/supplement/run-ward-chunks.mjs --release 2026-11-18.0 --ward-code 27126 --chunks 51357423 --work-root temp/ward-run/hirano2 --include-regression --quarantine-self-intersections` → `vault-s3-demo.mjs --ns osaka-hirano ...` → `verify-real-overlay-preview.mjs`

## 第24段階(2026-12-28): JR平野駅(大和路線)西側〜東住吉区境の対象メッシュ再算出と模擬S3通し検証(Issue #75, 親 aad72fe)
- 条件: 固定版(PLATEAU 2025 lock + Overture 2026-11-18.0)を無償CIで再取得。保存は S3Backend(SigV4)→127.0.0.1の模擬S3(ダミー資格情報)。表示は headless Chromium + SwiftShader(実GPU未検証)。実R2・課金・公開なし。座標/ID/形状/画像は保存せず集計のみ。
- 前回(第23段階)の範囲(lat34.600–34.608)はJR平野駅より約3km南で、対象外だった(合格に使わない)。
- 駅座標(OSM公開データ, WGS84): JR平野(大和路線) 34.6309,135.5517 → 3次メッシュ 51357454。MapFan概算(34.631,135.551)との差 約68m。地下鉄谷町線平野駅(34.6213,135.5486, 51357443)は別。
- 線路沿いメッシュ: 平野区側 51357453/51357454、東住吉区側 51357462/51357463。平野区/東住吉区の境は線路上で経度135.5447付近。(`results/vault/hirano-rail-meshes.json`, `tools/shared-city/hirano-rail-meshes.mjs`)
- 取得: 平野区 {51357453,51357454,51357463} 補完143棟/48タイル、東住吉区 {51357453,51357462,51357463} 補完194棟/53タイル。失敗0、publishable=false。初回は uvx 未導入で失敗→uv導入後に再実行(resume)。
- 模擬S3: 平野 復元 overlay 49/49・raw 12/12 一致、東住吉 overlay 54/54・raw 16/16 一致。二重実行のサーバーPUT 0。サイズ不変の破損をdeep verifyが検出・restore拒否・再pushで修復(両区)。
- 本体表示(復元overlay, `?supplement` 相当の verify-real-overlay-preview): 平野 pick 143/143・クリック→パネル **142/143(1件失敗, ok:false)**、東住吉 pick 194/194・パネル **193/194(1件失敗, ok:false)**。JSエラー0。失敗各1件の原因は未調査(隠さず記録)。
- 位置(`hirano-station-position-check.json`): 補完候補を線路中心線(OSM, znorth-neg-v1補正なし)と照合 → 線路上0、3m以内0、10m以内 平野1/東住吉0、50m以内 10/23。座標変換と線路の整合に矛盾は検出されず。区境: canonicalId重複0、重心1m以内の近接0。
- **未測定(合格としない)**: 平野区・東住吉区の既存PLATEAU 3D Tilesと道路層がrepo/CIに無いため、既存+補完+道路の同時描画、真上/斜視の位置整合、区切替時の既存建物との重複は未測定。報告された位置ずれは今回再現も否定もできていない。区境での欠測、鉄道層の本体描画、実GPUも未検証。
- 次: PC側の生成済み24区(既存3D Tiles・道路)を ext45-adapter で取り込むか、tran GML から道路層を生成し、同条件で check-overlay-alignment を実行。クリック失敗各1件の原因調査。
- 再現: `node tools/shared-city/hirano-rail-meshes.mjs --osm <overpass.json> --out <新規json>` / `node tools/supplement/run-ward-chunks.mjs --release 2026-11-18.0 --ward-code 27126 --chunks 51357453,51357454,51357463 --work-root temp/ward-run/hirano-stn --include-regression --quarantine-self-intersections` (東住吉は --ward-code 27121 --chunks 51357453,51357462,51357463) / `node tools/shared-city/vault-s3-demo.mjs --work <work> --restore-root <新規> --ns <ns> --out <新規>` / `node tools/shared-city/hirano-position-check.mjs ...`

## 第25段階(2026-12-28): 平野駅西側〜東住吉区境 既存3D+道路+補完の同一scene実測(Issue #75, 親 5fdc729)
- 条件: PLATEAU2025(固定lock)の bldg/tran を `mission79-run --meshes`(平野 51357453/54、東住吉 51357462/63)で無償CIから再生成 → `build-ward-road-layer`(道路面。平野2126/東住吉2123) → 補完は `run-ward-chunks --chunks 同メッシュ --quarantine-self-intersections --include-regression`(Overture 2026-11-18.0固定)→ 本体HTML `verify-ward-same-scene`(既存3D=local-wards経由+道路層+補完overlayメモリ配信)。headless SwiftShader(実GPU未検証)、loopback、座標・ID・形状・画像は保存せず集計のみ。実R2・課金・公開なし。生成物はgit追跡外 temp/。
- 既存3D: 平野5,778棟、東住吉6,308棟(attrs実測)。補完: 平野139棟/45タイル、東住吉146棟/40タイル(publishable=false)。
- 同一sceneクリック(各区80標本, `*-same-scene.json`): 既存 5/5・5/5(パネルID一致)、補完 平野 click80/idMatch78、東住吉 click80/idMatch79。JSエラー0。道路層は両区 ready で描画(2126/2123面)。補完ON→OFF→ON: 復元(pick/primitive 復元)。
- **クリック不一致3件(平野2・東住吉1)＋一過性1件(東住吉)**: 3件は高さ不明(輪郭のみ・+2.2m持上げ)の補完で、最前面pickが「既存建物でも補完でもない物体」(道路面など区レイヤー)。うち2件は重心が道路面内、1件は道路面外(未特定)。補完が道路面の下になるため、補完の不具合(クリック処理)ではなく**道路面との重なり**が原因と推定(未確定)。東住吉の1件は再pickで自己ヒットする一過性(settle待ちの揺れ)。いずれも成功に置換せず、補完は補正・削除していない。ok:false(idMatch<clicked)のまま。
- 位置(nadir, `*-align.json`, 補正なし): 描画後ワールド位置−属性代表点 平野 dx p50 +1.06m / dz p50 +0.29m(n=74)、東住吉 dx p50 −0.49 / dz p50 −0.95(n=53)。p10〜p90は±数m〜−14m(屋根/壁の可視点と重心の定義差)。**系統的な平行移動は検出されず**。補完の fill 位置 dx/dz 最大0(n=12)。
- 道路との整合: 建物代表点のうち道路面内は平野0.22%・東住吉0.19%(道路と建物の位置ずれ再発の兆候なし)。
- 区境(`border-dup-check.json`): 既存同士の区間canonicalId重複0・重心1m未満の組0。補完の既存建物との重心1m以内0・3m以内0(重複疑いなし。ただし重心近接のみで形状重なりは未評価)。区境での**欠測**は各区の分類が区内のみのため測定不能。
- **未測定**: 斜視(傾き)での視差・位置検証、鉄道層の本体描画(鉄道は参照のみ。本体で `railways` は 404=未配信)、区切替(wardgroups)操作での再読込、実GPU、全補完のクリック(標本のみ)、337件全数の再クリック。
- 再現: `node tools/mission79-run.mjs --ward hirano --meshes 51357453,51357454 --max-mb 1200`(東住吉は higashisumiyoshi/51357462,51357463)→ `build-ward-road-layer.mjs --ward <id> --tran temp/mission79/<id>-work/tran --ward-dir temp/mission79/<id>-2025 --layers-out temp/layers-root/<id>/layers` → `cp -al temp/mission79/<id>-2025 temp/localroot/pc23/<id>-a1` → `run-ward-chunks.mjs --ward-code 27126|27121 --release 2026-11-18.0 --chunks <meshes> --quarantine-self-intersections --include-regression` → `verify-ward-same-scene.mjs --ward <id> --local-root temp/localroot --layers-root temp/layers-root --overlay-dir temp/ward-run/ward-<code>/overlay-merged --chunk-state .../state.json --per-chunk 40 --point interior [--ward-dir temp/mission79/<id>-2025] --out <新規json>`。

## 第26段階(2026-12-28): 平野駅西側4メッシュの遮蔽切り分け(Issue #75, 親 8ded9d4) — **部分完了・道路OFF対照は無効**
- 条件: 第25段階と同一の4メッシュ(平野 51357453/54、東住吉 51357462/63)を無償CIで再生成。**使用データ版**: PLATEAU 2025(lock固定、bldg/tran) + Overture 2026-11-18.0(固定、`--include-regression --quarantine-self-intersections`)、補完は publishable=false。#77統合時もこの版の組を揃えること。headless SwiftShader(実GPU未検証)、loopback、座標/ID/形状/画像は保存せず集計のみ。
- 追加: `verify-ward-same-scene.mjs` に `--road-toggle`/`--oblique-all`/`--probe-every`(補完の実ポリゴン内点で真上と斜視45°をpick、失敗行は全数・他は4件に1件)。補完や建物の補正・移動・透過選択はしていない。
- 同一scene(各80標本, 道路 平野2126/東住吉2123面描画, JSエラー0): クリック→ID一致 平野 78/80、東住吉 79/80(第25段階と同数。失敗は計3件)。
- 失敗3件(いずれも高さ不明・実ポリゴン内点): 真上の最前面は補完でも既存建物でもない別primitive(クラス名は難読化: xr/r0)。うち2件は内点が道路面内(平野1・東住吉1)、1件は道路面外(平野)。
- **斜視(45°)**: 3件中2件(平野1・東住吉1)は斜視では補完自身が最前面に来て選択可能(obliqueSelf)。平野の1件は斜視でも別primitiveが最前面で選べない。標本全体(各20点)の自己pick: 真上 平野18/20・東住吉19/20、斜視 平野16/20・東住吉16/20(斜視の非自己は既存建物2〜3と別primitive各1〜2)。
- **無効な対照(隠さず記録)**: 「道路/面」ボタンON/OFF対照は `buttonFound=false` で**実際には切替されておらず**、道路OFF側の数値はON側と同一。したがって「最前面が道路面か」は**未確定**(第25段階の推定のまま)。クリック不具合の局所修正は、原因が確定していないため**実施していない**。
- 未実施: wardgroups区切替の実測(今回は走らせていない)、鉄道層、実GPU、全数クリック。
- 次の一手: ボタン探索の修正、または pick された primitive を直接 `show=false` にして再pickする対照へ変更し、道路面かどうかを確定。確定後に、見えているのに選べない場合のみ局所修正。
- 結果: `results/hirano-same-scene/{hirano,higashisumiyoshi}-probe26.json`。

## 第27段階(再測定・平野のみ): 道路ON/OFF対照が有効になった結果(1228)

- 基点 `3e5761c`。固定版: PLATEAU 2025(lock)・Overture 2026-11-18.0、`--include-regression --quarantine-self-intersections`、補完は `publishable=false`。無償CI・headless SwiftShader・loopback(実GPU未検証)。座標・ID・形状・画像は保存せず集計のみ。結果: `results/hirano-same-scene/hirano-probe27.json`。
- 対象: 平野 51357453/54。補完80標本、クリック80、ID一致78/80、JSエラー0(前回と同数)。
- **道路対照は有効化**: 「道路/面」ボタン検出あり(`?perf=1`)。OFF 40/40・ON 40/40 回で有効、OFFで最大31 primitive が show=false(可視 8823→8792)。
- 失敗2件(高さ不明・実ポリゴン内点・ともに真上pickで自分以外が最前面):
  - 真上の最前面はクラス `xr` の primitive で、**識別済み道路primitiveではない**(isRoad=false)。道路OFFにしても最前面は変わらず(補完は選べない)。つまり真上の遮蔽物は道路面ではなく未特定。前回の「道路面との重なり」推定は**支持されなかった**。
  - 斜視45°: 1件は最前面が道路primitive(isRoad=true)で、道路OFFにすると補完が選択できた(=この1件の斜視遮蔽は道路面)。もう1件は斜視で補完が選べた。
- **復元検証は未確定**: `restoreMismatch=31` はON側の比較基準がOFF状態のスナップショットなので、ハーネスの比較基準の不備(ON後にOFF前と一致するかは見ていない)。復元が成功したとは言えない。要修正。
- **修正は入れていない**: 真上で見えているのに選べない原因(xr の正体)を未特定のため。透過選択・建物移動はしていない。
- **未実施(時間切れ)**: 東住吉の1件の道路対照、xr primitive の正体特定、復元比較の修正、wardgroups区切替、実GPU。
- 再現: 第26段階のコマンドに `--control --road-toggle --oblique-all --probe-every 4` を付ける(`--layers-root temp/layers-root`、`temp/localroot/pc23/hirano-a1` は `cp -al temp/mission79/hirano-2025` で作成)。

## 第28段階(2026-12-31): 福島区27103 非公開パイロット(アーカイブ/模擬S3/R2用workflow案)
**親**: #77 `2d37d92` + #75 `c6b0b23`(マージ)。main `56955fb` は `-s ours` で系譜結合のみ(main のファイルは取り込まず、#77/#75 既存ブランチへは push していない)。CI・無償公開データのみ・実R2非接続・公開なし。

- **再生成(固定版)**: PLATEAU 2025(lock)の既存3D = 13,412棟・GLB31・tileset 参照欠落0/逸脱0(`fukushima-pilot.mjs build`)。Overture 2026-11-18.0 補完: 13/13チャンク完了・判定不能0・一意12,186・一致11,095・**保留766**(内訳 possible-offset 164 / ambiguous-boundary 445 / partial-overlap 109 / borderline 21 / too-small 27)・暫定新規325・**overlay 324棟**(区外重心1・ID重複7・未分類除外164)。#77 の報告値(324/766/13)と一致。`publishable=false`・採用0・高さ未確定(source 由来のみ)。
- **再現性**: フル再取得の独立2回で contentDigest 一致(生成時刻を含む source.json / overlay manifest.json を除外)。アーカイブ全体のsha256は生成時刻のため一致しない。
- **アーカイブ**: `fukushima-27103-pilot.tar.gz` 約7.13MB(非圧縮 約20.8MB、185ファイル: 既存3D 20.4MB / 補完 0.29MB)。raw GML(約703MB)・候補原データ・hold は含まない。manifest に出典・版・各ファイルsha256・`publishable:false`。上限256MiB以内(workflow は 24MiB で運用)。
- **模擬S3往復**(S3Backend/SigV4→127.0.0.1、ダミー認証): 条件付きPUT1回+GET1回でバイト一致、2回目PUTは412で拒否(上書き不可)、安全な自前展開(通常ファイルのみ・パス逸脱拒否)後に manifest 185/185 sha256一致、サイズ不変の破損は検出。`results/fukushima-pilot/roundtrip-mock-s3.json`。
- **本体での表示(headless SwiftShader、実GPU未検証、道路層なし)**: 復元したアーカイブ(`browser-attempt2.json`)から既存3D+補完を同一シーンに。既存建物クリック **5/5**(ID・パネル一致)、補完クリック **18/18** ID一致(うち最前面が補完 17/18。標本のみ)、JS errors 0、補完 OFF→ON で pick が復元。道路層・町名・駅は配信対象外のため 404/no-layers(既存の仕様)。
  - attempt1(`browser-attempt1.json`)は失敗記録: build-report.json がアーカイブに無く本体が既存3Dを採用せず(localWards adopted=0)、補完のみ。アーカイブに build-report.json を追加して解消。
- **workflow案** `docs/ops/livecity-r2-fukushima.yml.txt`(オーナー設置用、未実行): dispatch のみ・main限定・既定dry-run。build ジョブ(contents:read、固定SHA checkout、secrets なし、2回生成の再現性ゲート)→ upload ジョブ(permissions {}、artifact は固定名の単一通常ファイルのみ、展開・コード実行なし、サイズ/sha256検証、4 Secrets は専用stepのみ、固定R2 endpoint/bucket、PUT1回+GET1回cmp、再試行/削除/一覧/上書きなし)。オフライン試験 `tests/r2-fukushima-workflow.test.cjs` 8/8(試験が `&&` 連鎖の set -e すり抜けを検出し修正済み)。
- **未検証/未達**: 実Actions上でのworkflow実行、実R2・R2固有の If-None-Match 挙動、AWS CLI版差、実GPU、道路層/鉄道/河川を含む同時表示、補完全数クリック(標本18)、区境(福島の隣接区データなし)、既存3Dと補完の形状重なり。`npm test` 全体は未再実行。
- 再現: `node tools/mission79-run.mjs --ward fukushima --max-mb 1200` → `node tools/supplement/run-ward-chunks.mjs --ward-code 27103 --release 2026-11-18.0 --work-root temp/ward-run/fukushima27103 --quarantine-self-intersections --include-regression` → `node tools/shared-city/fukushima-pilot.mjs build ...` / `roundtrip ...`(または `bash tools/shared-city/fukushima-pilot-ci.sh <新規dir> <40桁SHA>`)。

## 第29段階(2026-12-31): 福島pilot workflow を単一ジョブ+隔離Docker生成へ(artifact/cache 廃止)
**親**: #75 `f17235d`(claude/issue-75-20261231-1329)。repo は public のため、実データを artifact/cache/ログに残さない構成に変更。実R2・Secrets 非接続。
- workflow `docs/ops/livecity-r2-fukushima.yml.txt`: 1ジョブ。固定SHAを checkout→`git archive` の tar のみ生成→隔離Dockerで生成(認証情報/GITHUB_*/.git/docker.sock なし、in:ro と空out:rw のみ、read-only・cap-drop ALL・非root・メモリ/pids/時間制限、メタデータ endpoint 遮断、ログ破棄)→ホストは展開・実行せず通常ファイル2つ/ハードリンク・symlink拒否/24MiB上限/sha256のみ検査→R2 secrets は最後の専用stepのみ(mode=upload時だけ通信)。
- 生成スクリプトに前実測(既存13,412棟・GLB31・補完324棟・13/13チャンク・tileset参照欠落0)との照合を追加。不一致=exit4、再現不能=exit3 で出力なし(送信不可)。
- **実データでの隔離生成(模擬ではなく実Docker・実公開データ)**: 本サンドボックスで workflow の各 step を実際に実行。コンテナ exit 0、212秒、アーカイブ 7,127,405 B(前回 7,127,351 B。差は生成時刻を含むファイルのみ)、出力は通常ファイル2つ。`results/fukushima-pilot/isolated-docker-run.json`。
- **実行で見つかった不具合**: 168.63.129.16 を全遮断するとコンテナの DNS が不通(apt が停止)。DNS は許可し WireServer(tcp 80/32526)のみ遮断へ修正して通過。
- オフライン試験 `tests/r2-fukushima-workflow.test.cjs` 9/9(単一ジョブ・artifact/cache不使用・secretsは最終stepのみ・隔離フラグ・終了コード→fail closed・ハードリンク拒否 等。stub のみ=模擬)。
- 未検証: 実Actions上の実行(iptables/DOCKER-USER の効果、Docker pull)、node:22-bookworm の digest 固定、実R2、AWS CLI版差。

## 第30段階(2027-01-01): R2保存済み福島アーカイブの読取専用ビュー経路(復元→厳格検証→原子的有効化→127.0.0.1本体表示)
**親**: #75 `1cd9ebd`(claude/issue-75-20261231-1356)。実R2・Secrets には一切接続していない(Claude 自身)。main `6312005` の upload 成功(run 53106534584、7,127,369 B、GET バイト一致、生成PIN `161abb96…`)は報告値として参照のみ。
- **実装** `tools/shared-city/fukushima-view.mjs`(第28段階の `fukushima-pilot.mjs`・`city-vault`/`S3Backend`・`serve-main`・`local-wards` を再利用):
  - `parseArchive`(メモリ上・ディスク未書込): gzip 解凍上限(128MiB)・圧縮率上限(40倍)・ファイル 64MiB/エントリ 1000 上限、tar ヘッダ checksum、通常ファイルのみ(symlink/hardlink/dir 拒否)、パス許可リスト(`manifest.json`/`existing3d/`/`supplement/`、`..`・絶対・`\`・重複拒否)、終端/切断検査。
  - `verifyAssets`: manifest の schema/区27103/private・publishable=false・採用0、生成PIN固定、manifest とファイル集合の完全一致(未登録/欠落拒否)、**全ファイル sha256・サイズ**、contentDigest 再計算、既存 **13,412**・GLB **31**・補完 **324**・チャンク **13/13**・補完の版 **2026-11-18.0**、build-report、tileset の全 content.uri 存在/逸脱なし/未参照GLBなし、overlay 契約(schema/tileSize200/publishable=false)と全タイルの建物合計=324。
  - `activate`: 検証完了後のみ。staging へ書込→**ディスク上で sha256 再検証**→新規名(`fukushima-27103-<sha12>`)へ `rename`(既存は上書きしない)→`ACTIVE.json` を tmp+rename。失敗時は staging ごと消し、ACTIVE・既存版は不変。git追跡配下は拒否。
  - `startView`/`view`: 127.0.0.1 限定・読取専用(本体HTML+`/ext-3dtiles/`+`/__lc_data/` のみ)。ブラウザへ秘密・R2 URL は渡らない。起動時に VERIFIED.json と本体の local-wards 採用(1区)を再確認。
  - `serve-main.mjs` に任意の `cesiumDir`(未指定時は従来どおり): `--network none` では本体が CDN(jsdelivr)から読む Cesium が取得できず地図が起動しないため、同一版 cesium@1.121.1 のローカルコピーを `/__cesium/` で配信するよう**応答だけ**書換え(本体HTMLファイルは無変更)。
- **実データでの通し(模擬S3、実フォーマット)** `results/fukushima-view/view-demo.json`・`view-browser.json`: 第28段階と同じ手順で生成した実アーカイブ(7,127,357 B、185ファイル)を S3Backend(SigV4)→127.0.0.1 模擬S3(ダミー認証)へ置き、**workflow と同じ取得条件**(対象prefixのみ LIST・厳密キー形式・HEADサイズ一致・GET1回・sha12検査)→activate(185/185 sha256一致)→2回目の有効化は拒否→staging残0→ビュー(127.0.0.1のみ、本体HTML 200、tileset/source 200、traversal 404、POST 405、HTMLに R2/秘密の痕跡なし)。本体(headless SwiftShader): 既存クリック **5/5**(ID・パネル一致)、補完 **18/18** 標本(投影18・最前面が補完18・ID一致18・パネル表示18)、補完 OFF→pick不可→ON で復元、JS errors 0。外部地図タイル(gsi)等の 404 は無ネットワークによる非本質(集計に記録)。座標・ID・形状・画像は保存していない。
- **隔離コンテナ(秘密なし・`--network none`・read-only・cap-drop ALL・非root)で同じ復元→表示・クリック**: 実データで実施。1回目(`isolated-container-agg-v1-browser-not-loaded.json`)は復元・検証は通ったが**地図が起動せず**(既存0/投影0): 原因は Cesium の CDN 読込(無ネットワーク)。`cesiumDir` 追加後の2回目(`isolated-container-agg-v2.json`、対象コード `724c94c`)は **ok=true**: 復元 185/185・13,412棟・GLB31・補完324/92タイル・publishable=false、ビュー loopback のみ・採用1区、既存クリック 5/5、補完 18/18(ID・パネル一致)、toggle 復元、JS errors 0。約10分。**実GPU未検証(SwiftShader)**。
- **workflow案** `docs/ops/livecity-r2-fukushima-view.yml.txt`(オーナー設置用、未実行、PINNED_SHA=`724c94c…`): dispatch のみ・入力なし・repo/main限定・`permissions: {}`+job `contents: read`・checkout は固定SHA+persist-credentials:false。**Secrets は専用fetch stepのみ**: 固定公式R2 endpoint/bucket `livecity-osaka`/region auto、対象prefix `_pilot/osaka-fukushima-27103/53106534584-1-` のみ LIST(max-keys 2・再試行なし)→ちょうど1件かつ厳密キー形式かつ1B〜24MiB のときだけ GET 1回→サイズ一致・SHA256先頭12桁==キー、でなければ停止。以降は Secrets なしの step: メタデータ endpoint 遮断→viewer image(chromium+cesium を image 作成時に取得)→`--network none` コンテナで復元・表示試験(ログ破棄)→ホストは展開・実行せず jq で許可フィールドの匿名集計のみ表示。artifact/cache/summary なし。
- **オフライン試験**: `tests/fukushima-view.test.cjs` 8/8(合成fixture: 正常/不正パス・リンク・重複・許可外・切断・解凍上限・展開爆弾/manifest・ハッシュ・PIN・件数・GLB・参照逸脱・権利/改ざん・未登録・欠落で何も残らない/既存版不変/git追跡配下拒否/キー形式/cesiumDir)、`tests/r2-fukushima-view-workflow.test.cjs` 6/6(stub `aws`・ダミー資格情報: 成功は LIST1回+GET1回・固定endpoint、0件/2件/形式違反/サイズ違反/別run は GET せず停止、GET失敗・サイズ不一致・SHA12不一致・Secrets欠落・形式不正、漏洩なし、ホスト表示の許可フィールド)。これらは**模擬**で、上の実データ通しとは区別する。
- **未検証/未達**: 実Actions上の実行(iptables/DOCKER-USER、Docker pull、chromium/`npm pack` の取得)、実R2(`list-objects-v2 --max-keys` の互換・If-None-Match 等)、AWS CLI版差、実R2に保存された**実物**(run 53106534584 のアーカイブ)の検証(Claude は未アクセス。同一手順の生成物で代替)、実GPU、道路層/鉄道/河川・町名・駅を含む同時表示(アーカイブ非収録)、補完全数クリック(標本18)、image の digest 固定。`npm test` 全体は未再実行。生成PIN は実R2保存物と同じ `161abb96…` を manifest で要求するため、別PINで作ったアーカイブは拒否される(意図どおり)。
- 再現: `node tools/shared-city/fukushima-view-demo.mjs --archive <tar.gz> --active-root temp/x --out <新規json> --browser-out <新規json>` / `node tools/shared-city/fukushima-view.mjs restore --archive <tar.gz> --active-root temp/active` → `LC_CESIUM_DIR=<Cesium Build/Cesium> node tools/shared-city/fukushima-view.mjs view --active-root temp/active`(http://127.0.0.1:8791/mission37g-osaka-24ward-mvp.html?ext45=1&wardgroups=1&supplement=1)。

## 第31段階: 大阪市24区 全域プレビュー（公式PLATEAU 2025 直接ストリーム）
詳細は `OSAKA24_PREVIEW.md`。成果: `public/osaka24-official-preview.html`、`tools/shared-city/osaka24-preview-check.mjs`、`results/osaka24/check1〜7.json`（7が採用）。
24/24区で実建物の選択を確認、JSエラー0、クリック→属性成功。headless SwiftShaderのみ・実GPU未検証。LOD1・補完/道路/河川なしの独立プレビュー。

## 第32段階: 大阪市24区 本体 ?osaka24=1 + 単独版（headless SwiftShader、実GPU未検証、n=1、集計のみ）
- 結果: `results/osaka24/c4-file.json`（単独版 file://）, `c4-main.json`（本体 ?osaka24=1, http loopback）。`c2-*`/`c3-*` は修正過程の記録。
- 単独版 file://（Cesium 1.108.0）: 各tilesetの numberOfFeaturesSelected>0 の区数 **24/24**（約85秒で到達、90秒待機）、初建物2.7秒、失敗タイル0、JSエラー0、実マウスクリック→属性パネル成功、拡大時10区・復帰後24区(135,624棟選択)。
- 本体 ?osaka24=1: 150秒時点 **22/24**（未到達: 平野27126・中央27128）、API準備9.5秒、初建物13.9秒、失敗0、JSエラー0、クリック→パネル成功、復帰後21区。本体は自前の読込と競合して遅い。24/24 は未達（150秒制限内）。
- 修正前（参考）: 単独版 file:// は 0/24（module worker拒否）→1.108で19/24（5区はルート未要求）→SSE調整で24/24。
- 未検証: 実GPU、Windows実機、本体での24/24到達時間、本体の他モードとの併用(wardgroups/補完と ?osaka24 の同時指定)、メモリ(heap 1.0〜2.0GB はSwiftShader+全区の値)、PLATEAU配信URLの恒久性。`html-regression` は本体HTML標準パス不在で15件skip(未検証)。`mission209-37g-html-syntax`+`shared-main-flag` 11/11 pass。

## 第33段階: 本体単一HTML `?osaka24=1` を最短経路化（親 20a7c39）
- `mission37g-osaka-24ward-mvp.html`: viewer 準備直後に `OSAKA24` なら `Osaka24.mount` のみ実行して return（通常初期化・旧定期処理・旧 index/静的JSON 取得を通らない。旧 left/right パネルは非表示）。`?osaka24` を外せば従来経路。
- `osaka24-core.js`: 説明文の「道路・河川は含まず」を修正（地理院淡色地図を個別ON/OFF）。`homeOblique` を 34.63/-72° → 34.56/-68°/32000m に変更。旧画角は 1280x800 で住吉区が常に視錐台外（23/24止まり）。実測 s1/s2=23/24、s3=24/24。
- 検証 `tools/shared-city/osaka24-single-check.mjs`（静的ルートは単一HTMLのみ。headless SwiftShader、実GPU未検証、n=1）: `results/osaka24-single/s3.json`
  - 起動: 24/24 区同時選択 66.9s（API 準備 1.4s）。全域復帰: 24/24 を 3.0s。
  - 旧データ要求 0（favicon 自動要求は除外して別記）、JSエラー 0、中央区の拡大→実クリック→属性 OK、地理院背景 ON/OFF/ON OK、旧パネル非表示 OK。
  - s1/s2 は 23/24（住吉が視野外）の失敗記録。補完は保留・公開禁止。CDN の Cesium 1.121.1 を参照（ネットワーク必須）。

## 第34段階: 全市モード(?osaka24=1)への非公開ローカル補完の接続（基点 c6cd58d）
- **実装**: `mission37g-osaka-24ward-mvp.html` の osaka24 分岐。loopback の確認用サーバが `window.__lcLocalPrivateSupplement` を注入したとき**だけ**、補完アダプタを接続（旧 `?supplement`/旧初期化は通らない）。注入が無い場合（公開・通常）は何も接続せず、core の補完チェックは無効のまま。自動採用・外部送信なし。補完色はマゼンタ(全市モード限定で COLORS を上書き)。core: ON/OFF、クリックで「補完候補・未採用」・高さ根拠表示、注記「保留: 道路干渉・重複検査は未了」。旧UI(検索・モード・旧統計・旧全域に戻る・レイヤー)は全市時だけ非表示。単一HTML `public/livecity-osaka24-single.html` 再生成。
- **検証ハーネス**: `tools/shared-city/osaka24-supp-check.mjs`。**合成fixture(架空6棟・publishable=false)の経路確認であり、福島の実データの実測ではない。**
- **結果**（headless SwiftShader・実GPU未検証・n=1、`results/osaka24-supp/`）:
  - s1(旧regex): 24/24、復帰24/24、補完接続・補完クリック・公式クリック・ON/OFF/ON・道路切替・JS0 すべて成功。旧要求判定は正規表現が本体HTML自体に一致する誤りで5件(誤判定)。
  - s2(修正regex): 初回表示は120秒窓で23/24(未達。s1は24/24・123秒で、約120秒前後のばらつき)、復帰 24/24(3秒)。補完・公式クリック・ON/OFF・道路・JS0 は成功。ただし判定式の文法ミス(コメントが代入文を飲み込んだ)で oldRequests が未記録。ツールは修正済みだが**再実行はしていない**。静的取得は本体のscript群のみ(/map-data・/ext-3dtiles は無し)。
  - **位置**: 真上では地表点と高さ30m点の画面差 ≈0px、斜視45°・500mで ≈31.8px(視差)。補完(地表高さ)と公式LOD1の重なりを実データで測ったものではない。**地理院淡色地図と公式3D建物の位置一致は今回未検証**。
- **未実施**: 福島アーカイブでの実データ補完表示(復元手順の再実行に約10分必要なため)、道路干渉・重複の検査、全市で旧要求0の再確認(単一HTML再検証)、実GPU。

## 第35段階(2027-01-01): 全市モード ?osaka24=1 の実測（基点 12ff16b、本体HTML変更なし）
### ① 配信済み単一HTML再確認（`results/osaka24-real/single-s35.json`、headless SwiftShader・実GPU未検証・n=1）
- 静的ルートは `livecity-osaka24-single.html` のみ。**福島データ再生成(ネットワーク/CPU高負荷)と並行実行**のため時間は参考値。
- 起動: 24/24区 **127.4s**（第33段階 66.9s より遅い。並行負荷の影響が考えられるが未切り分け）、API準備 2.4s。全域復帰 24/24 **3.0s**。旧データ要求 **0**、JSエラー **0**、道路(地理院)ON/OFF/ON OK、旧パネル非表示 OK、拡大→実クリック→属性 OK。ok=true。
### ② 福島**実データ**(非公開・未採用)を全市モード ?osaka24=1 へ接続（`results/osaka24-real/real-supp-a.json`、ツール `tools/shared-city/osaka24-real-supp-check.mjs`、n=1、headless SwiftShader・実GPU未検証）
- 入力: 固定lock(PLATEAU 2025)+Overture 2026-11-18.0 を CI 一時領域(`temp/`、git追跡外)へ再生成(mission79-run → run-ward-chunks `--quarantine-self-intersections --include-regression`、429なし、約5分)。overlay は manifest schema `livecity-supplement-layer-v1`・tileSize 200・**324棟**・`publishable=false`。メモリ上のみで 127.0.0.1 配信(既存 `serve-main`、本体HTML無変更)。座標・ID・形状・画像は保存していない。
- 接続: supplement state=enabled、overlay404=0、旧データ要求0、JSエラー0、旧UI非表示。
- **同時表示・位置(標本12候補、経度順の等間隔)**: 真上(高度450m): 候補点(地表+3m)を pick すると **12/12 が補完**(公式が前面 0)。斜視45°(高度500m): 補完が最前面 6/12、公式建物が前面 6/12、±6px 内で補完を pick 可 8/12。斜視で公式が前面に来る点は視線方向の手前建物による遮蔽と考えられるが、**重なり(二重表示)か遮蔽かは今回区別していない**。
- **実マウスクリック**: 補完 6/6 で選択成功(全件「未採用」「保留」表示あり)。公式建物 3/3 で属性表示成功。
- **ON/OFF/ON**: 同一視点の補完 pick 標本 127 → OFF 0 → ON 127(復元)。
- **未検証/限界**: 標本12/324(全数ではない)。`settle` は tileset.tilesLoaded を見るが最短2秒で打切るため、公式LOD1の読込完了を厳密に保証していない(真上で公式前面0の解釈に影響)。全市モードには道路層が無く、道路との位置整合は本体上で未測定(下記③は #77 の集計を参照)。区境・他区との重複、地理院淡色地図との位置一致、実GPU、24区同時読込との併用時の性能は未検証。一律補正は行っていない。
### ③ 重複・道路干渉の区別（#77 `83d088e` の集計を参照のみ。本ブランチでは再計算していない）
- 参照値(#77、同一lock・福島324棟): 重心が道路面内 **20**(6.17%、既存対照0.40%)、道路面率>5% **35**、>50% **19**。既存輪郭との重なり>5% **1棟**、重心が既存と近接(1m以内)する疑い重複は #77 では別指標「位置ずれ疑い164」等で扱う。
- **区別**: (a) 重複・道路干渉に「該当」= 道路内19/35、重なり>5% 1棟 → **すべて未採用・保留**(削除も昇格もしない)。(b) **安全確認未了** = 残りの候補も高さ全件不明・道路内の原因(高架/被覆差/誤検出)未判別・区境/河川未測定のため、「問題なし」ではなく**未確認**。(c) 位置の一律補正は #77 の±24m走査で最小が(0,0)のため不要・禁止を維持。
- 本段階でも 採用0 / publishable=false。全市モードでの道路干渉の目視・自動判定は道路層接続後の別作業。
- 再現: `node tools/mission79-run.mjs --ward fukushima --max-mb 1200` → `node tools/supplement/run-ward-chunks.mjs --ward-code 27103 --release 2026-11-18.0 --work-root temp/ward-run/fukushima27103 --quarantine-self-intersections --include-regression` → `node tools/shared-city/osaka24-real-supp-check.mjs --overlay-dir temp/ward-run/fukushima27103/overlay-merged --out <新規json> --samples 12`

## 第36段階(2027-01-01): 全市 ?osaka24=1 の高速化試行(親 42e4ffe、headless SwiftShader・実GPU未検証、n=1、集計のみ)
ハーネス `osaka24-single-check.mjs`(単一HTMLのみ配信)。結果 `results/osaka24-speed/{base,par24,fast60}.json`。
| 条件 | 24/24区到達 | 全域復帰 | JS/旧要求 |
|---|---|---|---|
| base(現行) | 141.0s | 3.0s | 0/0 |
| 同一ホスト並列 6→24 + ルート並列 24 | 136.8s | 3.0s | 0/0 |
| 読込中の描画間隔 250→60ms | 142.9s | 3.0s | 0/0 |
- 観測: 24区は約6秒/区でほぼ線形に増加(区数:時間の推移は各json timeline)。ネットワーク並列・描画頻度を上げても変化せず、**律速は要求並列や描画間隔ではない**(SwiftShaderのCPU描画/タイル処理が有力だが未切り分け)。差は誤差(n=1)。
- 判断: 改善が測れないため **両変更とも戻した**(`osaka24-core.js`・単一HTMLは 42e4ffe と同一)。目標(24区15秒以内)は**未達**。本環境の141秒は以前の68〜130秒より遅く、runner負荷の影響も考えられる。
- 未実施: 各区への粗タイル優先(ルートSSEの見直し)・転送量/階層分析・13万件水準の同条件比較・メモリ計測・補完ファイルのブラウザ内読込(既定OFF)・実GPU。次は実GPUで同ハーネスを測り、律速が描画かネットワークかを切り分けること。

## 第38段階 (2027-01-01) ?osaka24=1[&fast=1] に補完候補JSONのローカル選択を追加
- 基点 `87e02ef`(第37段階 fast)。#77 `538f61a` の出力契約(`livecity-supplement-export-v1`: manifest + tiles、publishable=false、znorth-neg-v1、schema `livecity-supplement-layer-v1`)を受理。
- 新規 `public/osaka24-local-overlay.js`(本体HTMLが動的読込、単一HTMLへインライン化)。「補完候補を開く」→ 単一JSONをローカル選択。FileReaderのみ。fetch/保存API/送信なし(テストで静的確認)。解除で破棄。
- 高さ区分で色分け(実測=マゼンタ/推定=紫/未確認=ミント/不明=白の輪郭面)。推定・未確認は実測でない旨をパネルに明記。区分ごとの表示/非表示、件数、「候補へ移動」、クリックで ID・高さ・根拠を表示。
- 2万棟は区分ごと400棟/Primitive(asynchronous)、1フレーム8ms上限で分割生成。上限: 160MB / 40,000棟 / 1棟400頂点 / 座標±60km。不正(schema・publishable・軸・件数・座標)は何も追加せず既存地図を保つ。
- 検証(合成JSON 20,000棟・架空座標、headless SwiftShader、実GPU未検証、n=1): fast=1(合成bin併用) と通常の全24区の両方で **全項目pass**。不正7種拒否、4区分すべて実クリックでID・パネル一致、表示切替、全域復帰・拡大(詳細切替)後も保持、解除、送信0、JSエラー0。解析〜生成完了 fast 約0.6s / 通常 約3.8s(SwiftShader)。`results/osaka24-local-overlay/`。
- 未検証: 実データ(#77の実785棟等)での表示、実GPU、操作中フレームの体系的計測、先行fast担当ブランチの後続修正(最後に取り込む)。
- 再現: `node tools/shared-city/osaka24-fast-pack.mjs --out /tmp/syn.bin --synthetic 3000` → `node tools/shared-city/osaka24-local-overlay-check.mjs --cesium <Cesium Build> --bin /tmp/syn.bin --out <新規json> [--fast 0]`

## 第39段階 (2027-01-01) #77 screened export 契約との互換E2E・40,000棟分割・検収表（合成データのみ）
- **先行fast確認**: `claude/issue-75-20270101-1555` 実HEAD=`6342683`(第38段階)。より新しい #75 ブランチなし、稼働中の別runなし → 停止せず統合。本ブランチ `claude/issue-75-20270101-1624` = `6342683` + #77 `e2bb4b1`(競合なし)。既存ブランチへpushなし。
- **互換の作り**: #77 の実コード(`mergeCity`→`verifyCityOverlay`→`exportCityOverlayJson`)で合成の全市overlay(6区相当・架空座標・区境重複1組を混入→mergeCityが除外)を作り、`osaka24-local-overlay.js` の `validate` と実ブラウザで受理。#77実出力と同じ **fp のみ・高さ不明(全件 unknown 区分=輪郭のみ)** 形式、および高さ区分混在の2形式。`publishable=false`/`znorth-neg-v1`/schema 不一致・件数不一致は拒否(テスト)。
- **単一HTML**: `build-main-osaka24-single.mjs` による再生成は今回**未実施**(本体HTML/osaka24-local-overlay.js は 6342683 から無変更のため)。
- **40,000棟超**: 1ファイルは `validate` が「上限」で拒否(45,000棟合成でテスト)。新規 `osaka24-overlay-split.mjs` がタイル単位(決定的、建物を切らない)で ≤max(既定30,000)のpartへ分割。全partが受理、id重複0、合計=元件数、座標無変更(テスト)。単一タイルが上限超なら分割不能で失敗。#77 ledger報告値の overlay 合計は17,302棟で、現状は1ファイルに収まる。
- **実ブラウザ**(headless SwiftShader・**実GPU未検証**・合成2万棟・`?osaka24=1&fast=1`・合成bin併用、集計のみ、`results/osaka24-screened-e2e/`):
  | 入力 | ok | 受理/描画 | 実クリック→パネル | 同一画面で補完+既存pick | 操作中frame p50/p95/max |
  |---|---|---|---|---|---|
  | #77形式(fp のみ) | pass* | 20,000/20,000 | unknown 1/1 | overlay 1144 / 既存 2954 | 83/517/550 ms (約6.7fps) |
  | 高さ混在 run2 | pass | 20,000/20,000、区分4種 | 4/4、推定表示あり | 1221 / 2880 | 100/550/600 ms (約5.5fps) |
  | 高さ混在 run1 | **fail** | 同左 | 3/4(unverified が「他」をpick) | — | 100/583/600 ms |
  *判定式の `estimatedLabeled` が推定区分なしの入力で偽になる不備を、JSON取得後に修正(区分なしは対象外)。再実行はしていないため、当該runのJSON上の `ok` は false のまま(他の全項目 true)。
  - run1 の失敗は再実行(run2)で消えたが**原因は未特定**(クリック時に標本点が別の描画物に覆われた可能性。fast層/詳細切替のタイミングと推測)。flaky として残す。
  - 件数一致(UI合計=2万)・非表示/再表示・全域復帰/拡大後の保持・解除(prims/localStorage復元)・送信0・JS0 は pass。詳細切替(fast→detail)後もクリック成功。
  - **frame time p95 は 517〜583ms = 30FPS目標(≈33ms)に遠く未達**。SwiftShader(CPU描画)かつ全24区読込中の値で、実GPUでの判定は不可。補完の有無/件数による差は本段階では切り分けていない。
- **位置整合**: 合成は本体と同一の投影式で置いた架空座標で、**実データの位置整合は未検証**(区境・道路・既存建物との重なり・地理院地図も未測定)。一律補正は行っていない。
- **24区検収表**: `OSAKA24_ACCEPTANCE.md`(#77 ledger報告値を転記、本体表示/クリック/位置/frameは全区「未検証」、合否は全区「未合格」)。実データ合格とは扱わない。
- **未検証/未達**: 実データ(#77の実overlay)、実GPU、単一HTML再生成、通常モード(非fast)での同検証、分割partの実ブラウザ読込(validateのみ)、操作frameの補完有無での比較。
- 再現: `node tools/shared-city/osaka24-synth-city-overlay.mjs --out-dir temp/c --n 20000 --heights none --export temp/e.json` → `node tools/shared-city/osaka24-fast-pack.mjs --out temp/syn.bin --synthetic 3000` → `node tools/shared-city/osaka24-local-overlay-check.mjs --cesium <Cesium 1.121.1 Build/Cesium> --bin temp/syn.bin --doc temp/e.json --out <新規json>`。テスト: `node --test tests/osaka24-screened-export-compat.test.cjs tests/osaka24-local-overlay.test.cjs`。

## 第40段階 (2027-01-01) 描画性能ボトルネックの実測と遠景LOD（基点 c759bcb、headless SwiftShader・**実GPU未検証**・合成データのみ・集計のみ）
- 先行確認: 基点 `c759bcb` は `claude/issue-75-20270101-1624` の実HEAD。並行する別の #75 fast ブランチなし → 重複せず実施。既存ブランチへ push なし。
- 新規ツール: `tools/shared-city/osaka24-perf-ab.mjs`(A/B計測)・`osaka24-perf-summary.mjs`(要約)。結果 `results/osaka24-perf/`。
  同一ブラウザ・同一カメラ経路(全域 `homeOblique` → 近景 高度700m・pitch -60°)・viewport 1280x800・各phase 6秒。cold=新規ブラウザ、warm=同一ブラウザで再読込。各 n=3。
  frame=rAF間隔 p50/p95、**実測FPS=frames/elapsed(p95から換算しない)**、long task、描画コマンド数(postRender の commandList 長)、primitive数、heap、ネット量、クリック誤選択。fast層の構築完了を待ってから測る(構築中の long task を描画コストと混同しない)。
- **① fast 単独 vs fast+overlay 20,000棟**(bin=合成3,000棟、中央値[範囲]):
  | phase | fast単独 cold fps / p50 / p95 | +overlay 20,000 cold fps / p50 / p95 | 差 |
  |---|---|---|---|
  | 全域(overlay前) | 7.8 / 117 / 167 ms | 8.0 / 117 / 167 ms | 同一(対照) |
  | 生成中 | — | 3.2 / 250 / 250 ms、long task 2回/142ms | 生成完了まで約0.6〜0.7秒 |
  | 全域(生成後) | 7.8 / 117 / 167 ms | 6.7 / 150 / 167 ms | p50 +33ms(+28%)、描画コマンド 284→336(+52) |
  | 近景(安定後) | 3.5 / 300 / 317〜583 ms | 3.0 / 350 / 367〜633 ms | p50 +50ms(+17%)、コマンド 24→76 |
  warm も同傾向(全域 8.0→6.8fps、近景 3.3→3.2fps)。heap(全域) 24→86MB。ネット: cold 約57MB(公式タイル)・warm 0.56MB、overlay 追加通信 0(ローカル選択)。JSエラー 0。
- **クリック誤選択**(近景・屋根点を投影して `scene.pick`、各120点×6): **ID誤り(wrongId) 0**。外れた80点/回はすべて「最前面が別の描画物(公式タイル/fast層。合成座標が実在の北部市街に重なるため)」で、`drillPick` で**全80点/回の直下に期待IDの補完が存在**(`noneButOverlayUnderneath`=80)。= 以前の「unverified が他をpick」は**別の建物による遮蔽であり、IDの取り違えではない**と判定(run1の単発失敗の原因は本計測では再現せず=引き続き断定はしない)。
- **② 最大要因**:
  - overlay 2万棟の追加コストは SwiftShader で p50 +33〜50ms(約17〜28%)で、**最大要因ではない**。試した2案はいずれも**改善せず(実験記録のみ、コードは戻した)**: (a) 区分×1km格子の空間バッチ+近い順生成(`exp-spatialbatch-overlay20k.json`: 全域 6.5fps/150ms・近景 3.2fps/367ms で無変化。合成が2km四方に密集し視錐台で切れない=効果を測れない条件でもある) (b) 押出し面を不透明+背面カリング(`exp-opaque-overlay20k.json`: 全域 5.2fps/200ms と**悪化**)。
  - **最大要因は fast 層の頂点数**: 同一条件で bin を 3,000棟→**600,000棟(合成)**にすると全域の p50 が 117ms → **約2,767ms(0.33fps)**(`fast600k-lod-off.json`)。1棟=20頂点(屋根4+壁16)×60万=1,200万頂点。全域(高度32km)では壁はほぼ見えない。
- **③ 実装(最小差分)**: `public/osaka24-fast.js` に**遠景LOD**を追加。同じ `buildTile` を `roof=true` で呼び、屋根の4頂点/6indexだけのPrimitiveを別に作り、カメラ高度 >16km で屋根のみ・<12km で壁つきへ(ヒステリシス。詳細切替 5.5〜7.5km より上)。**建物数・座標・高さ・色・クリック経路(bin から直接計算)は不変**で、壁だけを遠景で省略。`?fastlod=0` で無効化可。単一HTMLを `build-main-osaka24-single.mjs` で再生成済み(`--check` up-to-date)。
  | 60万棟(合成) 全域 | LOD off | LOD on |
  |---|---|---|
  | cold fps / p50 / p95 | 0.33 / 2,767 / 2,767 ms | **1.5 / 600 / 867 ms**(p50 約4.6倍短縮) |
  | warm fps / p50 | 0.5 / 2,550 ms | 1.7 / 617 ms |
  | fast層 構築時間(cold中央) | 約3.2〜6.8秒 | 約4.1〜8.2秒(屋根分+約20%頂点、ヒープ増) |
  近景は LOD の対象外(壁つきの同一描画)で、cold 3.7→3.8fps(差は誤差。warm の 1.3→4.0fps は long task の有無による変動で LOD 効果とは主張しない)。
- **未達(隠さない)**: 60万棟の全域は LOD on でも **1.5fps(p95 867ms)**。30FPS(p95≦33.3ms)には**遠く未達**で、3,000棟の全域(8fps)より遅い。SwiftShader(CPU描画)の値で、**実GPUでの合否は判定不可**。屋根だけになった遠景の**見た目は目視・画像比較していない**(高度16km超の斜視で壁が見えなくなる)。構築時間とメモリは増える。
- **次の最小工程**: (1) 実GPUで `osaka24-perf-ab.mjs --bin <実bin> --qs '&fastlod=0|1'` を比較 (2) 屋根LODの頂点を float32/共有頂点にして構築負荷とメモリを抑える (3) 遠景で1km格子を視錐台・距離で間引く/建物を面積しきい値で集約 (4) 実binのoverlay(#77実データ)で同A/B。overlay 側は現状で追加対策の根拠となる測定なし。
- **回帰**: `osaka24-local-overlay-check.mjs`(fast=0/1 とも **ok=true**、estimatedLabeled=true、不正JSON7種拒否、実クリック4/4、解除)。通常モード(fast=0)で1度 `badAllRejected` が偽になったのは、判定が scene 全体の primitive 数(区読込で増減)を見ていたハーネス側の不備で、overlay 分のみ(`ovPrims===0`)に修正(製品コード不変。拒否メッセージ自体は全7種で出ていた)。
  関連試験: `tests/osaka24-fast-lod.test.cjs`(新規3件)+ osaka24-local-overlay + screened-export-compat + shared-city-foundation = **68/68 pass**、overlay 系既存6ファイル **22/22 pass**。`build-main-osaka24-single.mjs --check` up-to-date。`npm test` 全体・html-regression(15 skip)・実GPUは未実行=未検証。
- **24区実機検収手順(実GPU・実データ)**: ① 実 `osaka24.bin`(PLATEAU 2025 から `osaka24-fast-pack.mjs` で生成、非公開)を配信し `livecity-osaka24-single.html?osaka24=1&fast=1` を実GPUのChromeで開く ② `osaka24-perf-ab.mjs --cesium <Cesium 1.121.1> --bin <実bin> --mode fast --qs '&fastlod=0'` と `'&fastlod=1'` を各 `--runs 3` ③ 実overlay(#77出力)がある場合 `--mode overlay`(合成docの代わりに実docを使う拡張が必要=未実装) ④ GPU名(WebGL renderer)を記録し SwiftShader/llvmpipe なら無効 ⑤ 合格目安: 全域・近景とも p95≦33.3ms、実測FPS≧30、区ごと既存建物クリック、補完ID一致。**実GPUなしでは合格扱いにしない。**
- 権利/公開: 実データ・座標・ID・画像は保存せず(合成の集計のみ)、overlay は `publishable=false` 維持。実R2・Secrets・workflow・有料API・追加課金・main/既存ブランチ変更・本番公開なし。
- 再現: `node tools/shared-city/osaka24-fast-pack.mjs --out temp/syn.bin --synthetic 3000`(60万は `--synthetic 600000`) → `node tools/shared-city/osaka24-perf-ab.mjs --cesium /tmp/cesium-x/package/Build/Cesium --bin temp/syn.bin --mode overlay|fast --runs 3 --out <新規json> [--qs '&fastlod=0']` → `node tools/shared-city/osaka24-perf-summary.mjs <json>`

## 第41段階 (2027-01-01) 遠景LODの構築負荷・メモリ削減（基点 96a222f = 第40段階の正常HEAD、headless SwiftShader・**実GPU未検証**・合成60万棟のみ・集計のみ）
- 先行確認: 基点 `96a222f` は `claude/issue-75-20270101-1743` の実HEAD。同種の並行ブランチなし → 重複せず実施。main・既存ブランチへ push なし。
- 比較した案(`?fastopt=`、同一 `buildTile` を共通利用): **f32**=タイルローカルENU[m]をFloat32で保持 / **single**=屋根LODと壁つきを1回の走査で生成(4隅計算を共有) / **lazy**=遠景中は屋根LODのみ、壁つきは中景(<12km)へ降りてから**視界内・近い順・予算8ms/slice**で遅延生成、操作中は1タイル/150msに抑制、遠景が15秒続けば**解放** / `all`=f32+single+lazy。
- 条件: 合成60万棟bin、viewport 1280x800、全域(homeOblique)→中景(高度9km, pitch-60°)→全域復帰(20秒待ち)。各phase 4秒。cold=新規ブラウザ、warm=同一ブラウザ再読込。control/lazy/all/default は n=3、f32/single は n=1。中央値[範囲]。JSエラーは全構成0。
- 計測の定義(実測/推定): **JSヒープpeak**=`performance.memory` 40ms間隔の最大(実測) / **GPUバッファ**=WebGL `bufferData`/`deleteBuffer` を計装した**APIレベルの実測バイト**(実VRAM使用量そのものではない。テクスチャ除く) / **RSS peak**=全chromiumプロセス合計の700ms間隔サンプル最大(実測・粗い) / 構築時間=fast層のbuildMs。
| 構成(cold) | 構築 ms | JSヒープpeak MB | 遠景のGPUバッファ MB | 中景のGPUバッファ MB | 遠景復帰後 MB | RSS peak MB |
|---|---|---|---|---|---|---|
| control(第40段階) | 4845 [2729–5187] | 655 [569–725] | 501.5 | 501.5 | 501.5(解放なし) | 3013 |
| f32 (n=1) | 2274 | 444 | 336.7 | 336.7 | 336.7 | 2414 |
| single (n=1) | 3217 | 636 | 501.5 | 501.5 | 501.5 | 2503 |
| lazy | 1259 [1256–1329] | 204 [178–210] | 80.6 | 195.1 | 80.6 | 2250 |
| all(f32+single+lazy) | 1095 [1069–1591] | 178 [162–181] | 53.1 | 130.0 | 53.1 | 2140 |
| **default = f32+lazy(採用)** | **1035 [1029–1306]** | **148 [141–175]** | **53.1** | **130.0** | **53.1** | 2177 |
  warm も同傾向(default: 構築1443ms/ヒープpeak 185MB、control: 2655ms/488MB)。
- フレーム(SwiftShader、cold中央値): 全域 p50 control 650ms → default 633ms、p95 767 → 733ms(**差は誤差**、fps 1.5同等)。中景 p50 817 → 800ms、p95 1250 → 833ms([816–1567]/[816–833]、範囲重なり=改善とは主張しない)。
- **採用の判断(証明できたものだけ)**:
  - **lazy 採用**: 構築 約4.8s→約1.0s、JSヒープpeak 約655→148MB、遠景GPU 501→53MB。遠景で使わない壁つきの頂点を作らない/アップロードしないため。遠景復帰でGPUが 130→53MB に戻ることも確認(解放82タイル)。
  - **f32 採用**: GPUバッファ -33%(501→337MB、単独n=1)。**画像は全ビューで画素単位一致**(下記)。CPUヒープ・構築時間への効果は単独では証明できず(主張しない)。
  - **single は不採用**: 構築・ヒープ・GPUに有意な差なし(n=1、controlの範囲内)。`?fastopt=single` の試験オプションとして残す。
  - **頂点/バッファの共有は未実現**: Cesium の Primitive 間で頂点バッファを共有できない(屋根LODと壁つきは別 VertexArray)。代わりに lazy で「同時に保持しない」ことで実質的に削減した。
- **トレードオフ(隠さない)**: 中景へ降りた直後の壁つき生成で「壁が揃うまで」が 約0.4s → 約2.4s(cold中央。未生成タイルは**屋根で代替表示=欠落なし**)。生成中の中景 p95 は範囲[816–1583]で、悪化かどうかは本計測では判別不能。
- **画像比較**(同一視点・合成のみ・画像はGit保存なし、`image-diff-default-vs-control.json`): 全域/中景/全域復帰 × cold/warm の6枚すべてで control と default の**平均絶対差0・閾値超過画素0%・最大チャネル差0**(control cold vs warm の雑音フロアも0)。画像は非自明(異なる色 7,155〜69,540)。f32・lazy・all・single も同様に0。
- **回帰**: `osaka24-local-overlay-check.mjs`(補完2万棟・合成)を既定(f32,lazy)の fast=1 と通常モード fast=0 で実行 → **両方 ok=true**(クリック、解除、不正JSON拒否、JSエラー0)。クリック経路は bin 直接計算で LOD/オプション非依存(変更なし)。関連試験 `osaka24-fast-lod`(新規3件追加=6)+ overlay + screened-export + shared-city-foundation = **71/71 pass**。`build-main-osaka24-single.mjs --check` up-to-date。
- **未検証・未達(隠さない)**: 実GPU/実データ(**30FPS・24区完成は宣言しない**。SwiftShaderで全域 1.5fps)。操作中の生成抑制(moving時1タイル/150ms)は静的確認のみで、パン中の実測は未実施。近景(<5.5km)詳細切替の実ブラウザ再測定は未実施(ヒステリシスと詳細モード中は壁を作らない分岐のコード確認のみ、overlay回帰は通過)。位置ずれ・欠落は画素一致で間接確認(実データでの欠落は未検証)。`npm test`全体・html-regression(15 skip)は未再実行。f32/singleは n=1。
- **24区実GPU用ローカルA/B手順**: ① 実 `osaka24.bin` を `osaka24-fast-pack.mjs` で生成(非公開) ② 実GPUのChromeで `gpu-check.mjs` によりGPU名確認(SwiftShader/llvmpipeなら無効) ③ `node tools/shared-city/osaka24-perf-ab.mjs --cesium <Cesium1.121.1> --bin <実bin> --mode fast --runs 3 --phases overview,mid,back --shots-dir <tmpdir> --qs '&fastopt=' --out <新規json>`(control)と `--qs ''`(既定 f32,lazy)を各実行 ④ `osaka24-lod41-summary.mjs control=<json> default=<json>` と `osaka24-img-diff.mjs <controlのshots> <defaultのshots>` ⑤ 合格目安: 全域・中景とも p95≦33.3ms・実測FPS≧30、画像差0(または許容内)、区ごと既存建物クリック・補完ID一致。**実GPUなしでは合格扱いにしない。**
- 再現: `node tools/shared-city/osaka24-fast-pack.mjs --out temp/syn600k.bin --synthetic 600000` → 上記 osaka24-perf-ab(`--qs '&fastopt=f32,single,lazy'` 等)。結果 `results/osaka24-lod41/`。権利/公開: 合成のみ・実データ/座標/ID/画像の保存なし、overlay は `publishable=false` 維持。実R2・Secrets・workflow・有料API・追加課金・main/既存ブランチ変更・本番公開なし。
- **次の最小工程**: (1) 実GPUで control vs default(上記手順) (2) 中景の生成待ち 約2.4s を短縮(視錐台の近傍だけ先に、または降下方向の先読み生成) (3) パン中の生成抑制と中景p95を専用harnessで実測 (4) 実binで同A/B。
