# Mission 255: 自動検収(quality report)

- 検収URL: `<Preview>/mission37g-osaka-24ward-mvp.html?nobuiltin=1&ext45=1&wardgroups=1&lod2=1&lod2ov=1&qa=1`
  開くだけで1回実行(約40秒)。右下のパネルで「コピー」「JSONダウンロード」。外部送信・位置/ログイン情報の収集・自動再読込なし。テストカメラは `?qa=1` のときだけ動く。
- 実装: `public/mission255-qa.js`(`LC255.run/evaluate`)。WebGL初期化失敗時は mission254 のガード経由でデータゲートのみ実行(描画/性能は `blocked`)。
- スキーマ `livecity.quality.report/1`: gates[{id,required,status(pass|fail|not_tested|blocked),class,evidence}], overall, dataClass, environmentClass, assetFingerprint(SHA256), scenarios, gpu, 時刻。
- **overall=pass** は、必須ゲートが全て pass、かつ dataClass=real-delivered(SHA256・615,231棟・285タイル・24区・北19,602・中央18,655 一致)、かつ 実GPU(SwiftShader等でない)。合成/SwiftShader/WebGL不可は pass にならない。
- 性能目標(未計測は未合格): 初期有用描画≤3s / FPS≥30 / p95≤33ms。
- 実描画数(visiblePrims)とヘッダ件数は別項目。白抜けのみでは欠損認定しない。補完候補16,073は採用0・転送なしを検査。
- 整合検査CLI: `node tools/qa/quality-report.cjs report.json` (0=pass,1=fail/不整合,2=incomplete/blocked)。
- CI: `node --test tests/mission255-quality.test.cjs`(合成入力の判定回帰)。`npm test` への接続と新workflowは権限上未実施。
- 未実装/制限: 区境・道路水面との空間照合、部分ロード失敗の注入、cold/warm 自動比較、転送量・可視タイル数の採取は未実装(not_tested)。シナリオ座標は概略地点。
