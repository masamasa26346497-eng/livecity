# ローカル非公開プレビュー(既存PLATEAU建物 + 補完候補)

目的: 既存の実PLATEAU建物と、住吉区の補完候補(Overture 由来)を、**自分のPCのブラウザだけ**で同じ画面に重ねて見る。
外部へは何も送らない・公開しない。補完候補は `publishable=false`(ライセンス/ODbL 未確定・正式採用0)。

## 守られること
- `127.0.0.1` のみで待受(ホスト変更オプションなし)。Vercel/Preview/R2/CDN/artifact には出ない。
- overlay は git 追跡外ディレクトリ(`temp/` 等)に置き、メモリに読み込んで loopback 配信するだけ。リポジトリには座標・形状・候補IDをコミットしない。
- 起動前診断(`preflight`)が不合格なら起動しない: schema=`livecity-supplement-layer-v1`、`publishable=false`、全タイル `layer=supplement`、manifest 件数と実読込の一致、overlay dir が git 追跡外、実3D Tiles(住吉9tile)と本体HTMLの存在。

## 手順(Windows PowerShell / macOS / Linux 共通。Node.js 18+、`uv` が必要)
1. リポジトリ取得後、`git checkout claude/issue-75-20261214-1118`(または以降の継続ブランチ)。
2. overlay 生成(無償の公開データのみ。初回 約1.2GB 取得、数十分。結果は `temp/` 配下で .gitignore 済み):
   ```
   node tools/supplement/run-ward-chunks.mjs --release 2026-11-18.0 --work-root temp/ward-run/sumiyoshi --include-regression
   ```
   `uvx`(`pip install uv`)が必要。完了すると `temp/ward-run/sumiyoshi/overlay-merged/manifest.json` ができる(785棟/208タイルが期待値。件数が違えば診断出力で分かる)。
3. 起動前診断のみ:
   ```
   node tools/shared-city/local-preview.mjs --overlay-dir temp/ward-run/sumiyoshi/overlay-merged --check-only
   ```
4. 起動:
   ```
   node tools/shared-city/local-preview.mjs --overlay-dir temp/ward-run/sumiyoshi/overlay-merged
   ```
5. 表示された `http://127.0.0.1:8790/...?ext45=1&wardgroups=1&supplement=1` を自分のブラウザで開く。住吉グループ(south)を選択 → 既存建物が出る。補完候補は「補完レイヤー(既存PLATEAU建物ではない)」として区別され、クリックで詳細が出る。Ctrl+C で停止。

## 制約・ブロッカー
- CI 側(GitHub Actions)で生成した overlay はジョブ終了で消える。公開リポジトリ/artifact に残さない方針のため、**見るにはユーザーPCで上記2を実行する**必要がある(Actions から画面を配信する手段は、外部公開に当たるため用意していない)。
- 本体HTMLは Cesium を jsdelivr CDN から読む(ネットワーク必須)。
- 実GPUでの描画性能は未検証(CI は SwiftShader)。
- 住吉の `source.json` は repo に無いため、起動サーバは `build-report.json` と区レジストリだけから `derived:true` の派生メタを返す(正規 source.json ではない)。

## 実起動の検証(2026-12-14)
`tools/shared-city/preview-smoke.mjs` が local-preview を実際に起動し、実Chromeで 表示/ドラッグ/ズーム/補完OFF→ON/両種クリック を確認済み(headless SwiftShader のみ。実GPU未検証、結果は RESULTS.md 第15段階)。
Windows では上記コマンドの `node` と `uv`(`pip install uv`)が使えれば同じ手順。**ユーザーPCには現在785候補データがない**ため手順2の生成が必要(約1.2GB取得、数十分)。補完のON/OFF UI は無く、確認は開発者向け API(`__lcSup`)経由。
