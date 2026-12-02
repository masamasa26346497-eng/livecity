# Mission 235A QA レポート（PR #74 / HEAD 6312897 時点）

## 結論
- Preview（認証付き Vercel）: **BLOCKED**。CI から HTTP 302 → `vercel.com/sso-api`。認証は回避していない。
- 実 PLATEAU データ・実 GPU: **NOT_TESTED**（CI に無い）。cold/warm 実測、位置ズレ、建物クリック、6地域スモーク、新旧 SHA 比較も **NOT_TESTED**。
- 実ブラウザ(Chrome 158 headless/SwiftShader) + 合成 fixture の E2E（`tools/cloud/e2e-ward-groups.mjs`）: **10/10 PASS**。
  fixture の GLB は空なので「建物が描画された」証拠ではない。配線・要求数・切替・解放のみ。
  console error は `towns-24.json 未接続`（fixture にデータが無いため。既知）。

## テスト
| 対象 | 結果 |
|---|---|
| 209/219b/22x/23x/45i/j/k/p 一括（18ファイル） | 149 件: pass 134 / fail 2 / skip 13（fail は下記 45R/45V。45R は本コミットで修正済み） |
| 45R sseMove | 旧文字列 assert（221B で丸め込み 8..128・wardgroups 許可へ仕様変更）。回帰ではない。現仕様に合わせ更新 → PASS |
| 45V E2E | 基点 `869b3d0` でも同じ assert（4xx/5xx）で FAIL。本 PR 起因ではない。原因（どの URL か）は未調査 |

## ユーザー実機での最小手順
1. ログイン済み Chrome で `<Preview>/mission37g-osaka-24ward-mvp.html?nobuiltin=1&ext45=1&lod2=1&lod2ov=1&lod2auto3d=0&wardgroups=1&wgdebug=1&perf=1`
2. 「都心」選択 → 建物が見えたら `JSON.stringify({wg:__lcWG.report(),s:__lcWG.snapshot(),m:__mission45m.snapshot(),l:__mission45l.snapshot()})` を貼る（cold / warm 各3回）。
3. 都心→他→都心を読み込み中に素早く行い `stats.wg.globalMount`（joins/active/max）を貼る。建物・道路・河川の位置ずれは目視で報告。

## 未解決
- 45V の 4xx/5xx の原因調査、Preview 実測、位置整合の代表点比較。
