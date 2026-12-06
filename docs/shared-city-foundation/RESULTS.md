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
