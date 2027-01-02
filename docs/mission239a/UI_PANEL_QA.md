# Mission 239A: LOD2 診断ナビの既定クローズ化

## 変更前後
| | 変更前 | 変更後 |
|---|---|---|
| 右側 LOD2 ナビ | 常時全開 (幅330px・高さ最大80vh、右上) | 既定は閉。右下の「LOD2 診断」ボタンで開閉 (`?lod2panel=1` で初期表示) |
| ポーリング | 1秒 DOM 更新 + 3秒 `/__lod2/diag.json` を常時 | 閉じている間は 0。開いたとき 1 回更新し interval 開始、閉じると解除 |
| 左下凡例 | 常時全文 | 出典 1 行(PLATEAU 出典)は常時表示、説明・「LOD2 建物へ移動」・「LOD2表示」は折りたたみ |
| 誤案内 | `wardgroups=1`/mounted 区があっても「3D表示モードを全域3Dに」と表示 | wardgroups=1 または mounted 区があれば出さない |

## UI 挙動
- ボタン: `aria-expanded` / `aria-controls="lc152-panel"` / `aria-label`。開くと先頭ボタンにフォーカス、Esc で閉じてトグルへ戻す。
- 狭幅: `max-width: calc(100vw - 16px)`、`max-height: min(60vh, 100vh-100px)`、スクロール。
- `__lc152.diagnose()` / `overview` / `goSpot` / `setPanelOpen(bool)` は閉じていても使える(diagnose.js の読込とパネル開閉は独立)。
- LOD2 建物の描画・カメラ処理には触れていない。

## テスト
- 新規 `tests/mission239a-panel-collapse.test.cjs` 4件: 実コードの開閉ブロックを切り出し、偽 DOM/偽タイマーで実行(既定閉・ポーリング0、開閉で interval 作成/解除、Esc、`lod2panel=1`)。**実ブラウザ/DOM ではない**。
- `mission171` の1件は 237A の文言変更(「登録なし」)に追従して assert を更新(237A 起因の既存失敗)。
- 実 Chrome での見え方、狭幅の実表示、実建物描画との同時確認は **NOT_TESTED**(Vercel 認証のため)。

## ユーザー確認のお願い
新 SHA の Preview で `lod2=1` のまま開き、(1) 右側に大きなパネルが出ていない (2) 右下「LOD2 診断」で開閉でき「診断をコピー」が使える (3) 左下は出典 1 行のみ、をご確認ください。
