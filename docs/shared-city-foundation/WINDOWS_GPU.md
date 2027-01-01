# Windows 実GPU 計測手順と住吉区 合格チェックリスト

**状態: 実GPUでの計測は未実施。実GPUなしで住吉区の最終合格としない(保留)。** 以下は再現手順と合格基準の定義であり、結果ではない。
結果の SHA は `git rev-parse HEAD` で固定し、結果 JSON と一緒に記録する。SwiftShader(CI/headless)の既存結果(RESULTS.md)は実GPUの値ではない。

## 0. 前提(追加課金なし・外部アップロードなし・公開なし)
- Windows PC、Node.js 18+(`node -v`)、Chrome または Edge(ハードウェアアクセラレーション ON)、リポジトリを `claude/issue-75-*` の最新成果 SHA で checkout。
- **ライセンス/権利ゲート**: 住吉区の実データ(PLATEAU・OSM/ODbL 由来の既存資産)はリポジトリ内のものだけを使い、PC 上でローカル(127.0.0.1)にだけ配信する。
  結果 JSON・スクリーンショット・ログを外部へ送らない/Issue へ画像を貼らない(数値の要約のみ報告)。`manifest.rights.publish` は「未承認」のまま変更しない。
- Cesium: `mkdir C:\tmp\cesium-x; cd C:\tmp\cesium-x; npm pack cesium@1.121.1; tar xzf cesium-1.121.1.tgz`(以降 `C:/tmp/cesium-x/package/Build/Cesium`)

## 1. GPU が実際に使われていることの確認(必須・最初に実行)
```
$S = git rev-parse HEAD; $C = "C:/tmp/cesium-x/package/Build/Cesium"; $Chrome = "C:/Program Files/Google/Chrome/Application/chrome.exe"
node tools/shared-city/gpu-check.mjs --cesium $C --chrome $Chrome --out docs/shared-city-foundation/results/gpu-win/gpu-check.json
```
- **期待出力**: `"software": false`, `"valid": true`, `renderer` に実GPU名(例 `ANGLE (NVIDIA, NVIDIA GeForce ... Direct3D11 ...)`)、終了コード 0。
- `SwiftShader` / `llvmpipe` / `Microsoft Basic Render` 等なら `valid:false`・終了コード 1 → **以降の計測は無効**(ドライバ/ハードウェアアクセラレーション設定を直して再実行)。
- 併せて `chrome://gpu` で WebGL が "Hardware accelerated" であること、GPU 名・ドライバ版・Chrome 版・OS を結果に記録する。
- (自己検証済み: CI の headless SwiftShader で本ツールが `valid:false`/exit 1 を返すことを確認。`results/gpu-check-swiftshader-selftest.json`)

## 2. 計測(PowerShell、リポジトリ直下。中断しても同じコマンドで再開可)
```
$D = "docs/shared-city-foundation/results/gpu-win-n5"
foreach ($k in 1..5) { foreach ($m in "legacy","shared") { foreach ($c in "cold","warm") {
  node tools/shared-city/ab-bench.mjs --gpu --chrome $Chrome --cesium $C --runs $k --frames 180 --trial-timeout-ms 120000 --timeout-ms 600000 --modes $m --only "$m/$c" --sel-mode auto --trials-dir $D --resume --sha $S
}}}
node tools/shared-city/ab-aggregate.mjs --dir $D --sha $S --out $D/agg.json
```
- `--gpu` は headless/SwiftShader 引数を外す(ウィンドウは前面・他アプリを閉じる。スロットリング回避)。frames は実GPU向けに 180。
- **期待出力**: 各セル 5 試行 JSON(失敗 0)、`agg.json` に cold/warm × legacy/shared の中央値[範囲]。`env.gpuClass` が `real-gpu-or-chrome-default (user PC)`。
  公平性ゲート(`fairness`)が fair(実描画 leaf・LOD 一致、35 点 pick 一致)であること。fair でない結果は性能の根拠にしない。
- 30FPS 判定: `agg.json` の FPS 中央値(shared / legacy)と frame p50/p95 を見る。

## 3. 操作・品質の回帰(実GPU上でも実行。いずれも `--gpu` 対応)
```
node tools/shared-city/select-smoke.mjs --gpu --chrome $Chrome --cesium $C --out docs/shared-city-foundation/results/gpu-win/select-smoke.json
node tools/shared-city/click-test.mjs  --gpu --chrome $Chrome --cesium $C --out docs/shared-city-foundation/results/gpu-win/click-test.json
```
- 期待出力: select-smoke は `verdict: PASS`・8 視点で leaf 集合一致・pick 食い違い 0(604 点前後が両方 hit)。click-test は `allPass: true`(実 pointer のクリック/ドラッグ無視/miss/連打/復元/range250・220 境界)。
- 目視確認(任意): `node tools/shared-city/serve.mjs --cesium C:/tmp/cesium-x/package/Build/Cesium` → `http://127.0.0.1:8787/shared-city-pilot/index.html`(shared)/`?mode=legacy`。建物クリックで HUD に canonicalId/高さ/用途。

## 4. 結果の保存と報告
- `docs/shared-city-foundation/results/gpu-win*/` を**ローカルでコミット**(push は専用ブランチのみ、公開/外部アップロード禁止)。
- 報告に含める: SHA、gpu-check の renderer、Chrome/OS/ドライバ版、cold/warm 各 legacy/shared の中央値[範囲]、失敗数、fairness 判定、select-smoke/click-test の判定。

## 5. 住吉区 合格チェックリスト(項目ごとに別扱い。1つでも未達なら「条件付き/不合格」)
| # | 項目 | 基準 | 現状 |
|---|---|---|---|
| 0 | 実GPU確認 | gpu-check `valid:true` | **未実施** |
| 1 | 操作FPS(実GPU) | median 30FPS 以上(60 理想)、frame p95 が legacy 以下 | **未計測**(SwiftShader は 3〜7 FPS で判定不能) |
| 2 | 初期概要表示 | 遠景SVG 1秒以内 | headless で約 30〜60ms(実3Dとは別指標) |
| 3 | 詳細安定 | 1〜3秒、legacy 以下 | headless 参考値のみ(最終 n=5: shared 約 2.8s / legacy 3.3s)。実GPU未計測 |
| 4 | 描画欠落なし | 8視点で leaf 集合 legacy 一致、blank 連続 0 に近い | 8視点 PASS(SwiftShader, smoke10)。3Mbps 移動時 blank 約 3.8 秒は未解決(先読みは pf=off で保留) |
| 5 | クリックID/操作性 | 150点格子×視点で canonicalId 不一致 0、実クリックで ID/属性表示、pick 応答が legacy 同等以下 | 604/604 一致。**pilot 実 pointer クリックは SwiftShader で検証済み(click-test)**。実GPU未検証 |
| 6 | 通信量 | 初期転送が legacy 以下 | 約 -45%(同一バイト比較ではない) |
| 7 | 配信安全性 | root 外/秘密ファイル 403、不正URL 400、Range/ETag | serve-regress で確認(localhost のみ) |
| 8 | 既存テスト | shared-city テスト全 pass。全体 104 fail は既存(基点同数)。失敗ID差分は別途 | html-regression は本体HTML無しで 15 件 skip=**未検証** |
| 9 | 権利・公開ゲート | 公開未承認のまま | 維持(r2-layout は未承認なら stage 拒否) |

実GPU計測(#0,#1,#3,#5)が揃い、かつ上記が満たされるまで最終合格としない。

## 24区 遠景LOD A/B(第41段階追加・実GPUでのみ合否判定)
1. `node tools/shared-city/gpu-check.mjs`(SwiftShader/llvmpipe なら無効)。
2. 実 `osaka24.bin`(非公開)を用意し、対照と既定を各 `--runs 3` で実行:
   `node tools/shared-city/osaka24-perf-ab.mjs --cesium <Cesium1.121.1> --bin <bin> --mode fast --phases overview,mid,back --shots-dir <空dir> --qs "&fastopt=" --out <新規json>`(control=第40段階相当)と `--qs ""`(既定 f32,lazy)。
3. `node tools/shared-city/osaka24-lod41-summary.mjs control=<json> default=<json>`、`node tools/shared-city/osaka24-img-diff.mjs <control shots> <default shots>`。
4. 合格目安: p95≦33.3ms・実測FPS≧30、画像差が0または許容内、区ごとの既存建物クリック・補完ID一致。スクリーンショットと実データはGit/公開に出さない。
