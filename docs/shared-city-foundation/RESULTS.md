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
