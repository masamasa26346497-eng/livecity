# Mission 236A: ユーザー実機診断(livecity.lod2.diagnose/1, 2026-12-02T10:55:27Z)の記録と対応

## ユーザー実測(都心・ログイン済み Chrome)
- allMode.on=true、4区 mounted(北・中央=detail、西・浪速=coarse)、計 54,724 棟、tilesets ready、browser.failed=0、ticks=25。
- LOD2: ready、10,698 棟、tileFailed=0。
- errors37g: `facilities:kita: HTTP 404 for ward-manifest.json` ×15。
- server.data.railOperators.ok=false / towns.ok=false / layers.attached=false。
- **未測定**: 起動秒数、FPS、フレーム p95、道路・建物の位置一致(真上視点では判定不能)。「ズレなし」とは言えない。

## 原因と対応
| 事象 | 原因 | 対応 |
|---|---|---|
| 施設 404 | `build-cloud-preview.mjs` の EXCLUDE_TOP に `map-data` があり成果物から丸ごと除外 | `tools/cloud/facilities-pack.mjs` で manifest 記載の 24 区 + manifest + startup + metadata のみ allowlist コピー(件数・パス検証、fail-closed)。`facilities.json`(44MB)は載せない。実データで 27 ファイル / 約 33.45MB |
| 404 連打 | loader が失敗を保持せず 1.5s ごとの facTick で再試行・エラー記録 | `failCooldownMs: 20000`(37G のみ指定、既定 0 で従来挙動)。クールダウン中は fetch せず `suppressed` を返し、HTML は再記録しない。経過後に自動再取得 |
| 誤ヒント | `selectValue!=='all'` のみ判定 | allMode.on / wardgroups=1 / mounted 有りでは出さない。`out.wardgroups` を追加 |

## 未解決(承認が必要。データを捏造しない)
- 町名 `mission145-data/towns-24.json`: リポジトリに無い。生成には e-Stat 境界データ等の新規取得が必要 → 要承認。
- 駅運営会社: `stations-24.json` は operatorData.connected=false。OSM 路線ソースの新規取得が必要 → 要承認。
- 24区道路/河川/公園: ビルドの `layersWards`/`layersReport` を伴う再ビルド(PLATEAU 大規模処理)が必要。配信漏れか未生成かは、実ビルド成果物で未監査(NOT_TESTED)。
- Preview の HTTP 200 確認: Vercel 認証(302)のため NOT_TESTED。
