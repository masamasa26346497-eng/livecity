# Windows 実GPU 計測手順と住吉区 合格チェックリスト

**状態: 実GPUでの計測は未実施。実GPUなしで最終合格としない。** 以下は再現手順と合格基準の定義であり、結果ではない。
計測対象コードSHAは `git rev-parse HEAD` で固定し、結果 JSON と一緒に記録する。

## 0. 前提(追加課金なし・外部アップロードなし)
- Windows PC、Node.js 18+、Chrome または Edge(実GPU有効。ハードウェアアクセラレーション ON)。
- 住吉区の実データはリポジトリ内の既存資産のみ使用。結果 JSON・スクリーンショットは公開しない(権利ゲート維持)。
- Cesium: `mkdir C:\tmp\cesium-x; cd C:\tmp\cesium-x; npm pack cesium@1.121.1; tar xzf cesium-1.121.1.tgz`

## 1. GPU が実際に使われていることの確認(必須)
Chrome で `chrome://gpu` を開き、WebGL が "Hardware accelerated"、レンダラが SwiftShader/llvmpipe でないことを確認し、
GPU 名・ドライバ版・Chrome 版を結果に記録する。SwiftShader の場合は `gpuClass` が実GPUにならないため不合格扱い(無効)。

## 2. 実行(PowerShell、リポジトリ直下)
```
$S = git rev-parse HEAD; $D = "docs/shared-city-foundation/results/gpu-win-n5"; $C = "C:/tmp/cesium-x/package/Build/Cesium"
$Chrome = "C:/Program Files/Google/Chrome/Application/chrome.exe"
foreach ($k in 1..5) { foreach ($m in "legacy","shared") { foreach ($c in "cold","warm") {
  node tools/shared-city/ab-bench.mjs --gpu --chrome $Chrome --cesium $C --runs $k --frames 180 --trial-timeout-ms 120000 --timeout-ms 600000 --modes $m --only "$m/$c" --sel-mode auto --trials-dir $D --resume --sha $S
}}}
node tools/shared-city/ab-aggregate.mjs --dir $D --sha $S --out $D/agg.json
```
- `--gpu` は headless/SwiftShader 引数を外す。ウィンドウは前面に出し、他アプリを閉じる(スロットリング回避)。
- 中断しても同じコマンドで再開できる(試行単位JSON)。結果の `env.gpuClass` は `real-gpu-or-chrome-default (user PC)`。
- 8視点回帰: `node tools/shared-city/select-smoke.mjs --gpu ...`(未対応の場合は SwiftShader 結果を参照し、実GPUでの再確認は未検証と明記)。

## 3. 住吉区 合格チェックリスト(項目ごとに別扱い。1つでも未達なら「条件付き/不合格」)
| # | 項目 | 基準 | 現状 |
|---|---|---|---|
| 1 | 操作FPS(実GPU) | median 30FPS 以上(60 理想)、frame p95 が legacy 以下 | **未計測**(SwiftShader は 3〜7 FPS で判定不能) |
| 2 | 初期概要表示 | 遠景SVG 1秒以内 | headless で約 30〜60ms(実3Dとは別指標) |
| 3 | 詳細安定 | 1〜3秒、legacy 以下 | headless 参考値のみ。実GPU未計測 |
| 4 | 描画欠落なし | 8視点で leaf 集合 legacy 一致、blank 連続 0 に近い | 8視点 PASS(SwiftShader)。3Mbps 移動時 blank 約 3.8 秒は未解決 |
| 5 | クリックID/操作性 | 150点格子×視点で canonicalId 不一致 0、pick 応答が legacy 同等以下 | 604/604 一致。応答は pickcull で改善(SwiftShader)。**pilot に click handler は無く、API 経由のみ** |
| 6 | 通信量 | 初期転送が legacy 以下 | 約 -45%(同一バイト比較ではない) |
| 7 | 配信安全性 | root 外/秘密ファイル 403、不正URL 400、Range/ETag | serve-regress で確認(localhost のみ) |
| 8 | 既存テスト | shared-city 42件 pass。全体 104 fail は既存(基点同数)。失敗ID差分は別途 | html-regression は本体HTML無しで 15 件 skip=**未検証** |
| 9 | 権利・公開ゲート | 公開未承認のまま | 維持 |

実GPU計測(#1,#3,#5 の応答)が揃い、かつ上記が満たされるまで最終合格としない。
