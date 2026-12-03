# PR#74 接続パッチ案（未適用・PR#74 には書込まない）

対象: `public/mission37g-osaka-24ward-mvp.html`（PR#74 HEAD `1a535a643bbd02687846b155e94a87b971b8ebf7` を read-only で確認。適用前に再 fetch して行番号を再確認すること）。
旧 `PR68-connection-patch.md` は適用対象ではない。

## PR#74 実コードで確認した接続点（行番号は上記 SHA）
| 用途 | 行 | 内容 |
|---|---|---|
| 投影 | 498-502 | `PROJ={clat:34.604208,clon:135.525020,mpd:111320}`, `toLon/toLat/toCart`（本モジュールの `projection.js` と同一式） |
| viewer | 540-546 | `new Cesium.Viewer(...)`（`requestRenderMode: RR`）→ 必ず `scene.requestRender()` が必要 |
| 逆変換 | 1606 | `cartToLocal` |
| クリック | 4177 | `handler.setInputAction(async (click)=>{ let picked = scene.pick(...)` … `LEFT_CLICK`(4282) |
| 区グループ切替 | 4379 / 4414 | `wgSelect(id,opt)` / `wgClear()`（どちらも `++bldgGen`） |

## 挿入1: viewer 生成後（IIFE 内、`const scene = viewer.scene;` の直後）
既定 OFF。`?supplement=1` のときだけ動的 import。`allowUnpublishable` は渡さない（URL では緩められない）。
```js
  let SUP = null;   // 補完レイヤー（既定OFF）
  if (q.get('supplement') === '1') {
    import('./supplement-layer/supplement-cesium-adapter.js').then((m) => {
      SUP = m.connectSupplement({ Cesium, viewer, PROJ, baseUrl: 'map-data/supplement/' });   // baseUrl は同一オリジン固定
      return SUP.enable();   // manifest 不在/publishable!==true は state に記録されるだけで地図は継続
    }).catch(() => { SUP = null; });
  }
```

## 挿入2: クリック処理（4177 行の `handler.setInputAction` 内、`const fpId = ...` の直前）
補完建物は `picked.id.layer==='supplement'`。既存 `bldg_` パネル・写真とは混ぜず、`describe()` の出典/高さ区分で別表示。
```js
    if (SUP && picked && picked.id && picked.id.layer === 'supplement') {
      const info = SUP.describe(SUP.pickRecord(picked));
      if (info) { /* 既存パネルの代わりに info.title / info.heightLabel / info.heightSource を表示。写真IDとは紐付けない */ return; }
    }
```
LOD0 の drillPick 補正（4181 行）より後ろに置くこと。LOD0 は補完の照合対象にしない。

## 挿入3: 区グループ切替（`wgSelect` 内の `++bldgGen;` の直後、`wgClear` 内の `++bldgGen;` の直後）
```js
    if (SUP) SUP.onGroupChange();   // 旧補完プリミティブを破棄し、新しい注視点で再取得（OFF なら無操作）
```

## 設計上の保証（テスト `tests/supplement-cesium-adapter.test.js`、NOT_TESTED）
- OFF: `?supplement=1` が無ければ import も通信もしない。
- 範囲: 画面中心の地表注視点（`camera.pickEllipsoid`）。取れなければカメラ直下に退避。
- 破棄: `onGroupChange` / `disable` で `scene.primitives.remove` し `requestRender`。
- 高さ: `height=z0`（底面）, `extrudedHeight=z0+h`（上面）。PR#74 の `toCart(..,0)` と同じ楕円体 0m 基準。地形標高には追従しない（PR#74 の建物底面標高との一致は未確認）。
- ID: `layer:'supplement'` + `key`（tile/元ID/高さ区分/分棟番号）。既存 `bldg_*`・poi・fp ID と衝突しない。
- 重複: 配信する manifest は差分監査（`supplement-pipeline`）を通した `new-candidate` のみ。LOD2/PLATEAU 既存と重なる候補は `matched-existing` で除外。
- 未適用事項: PR#74 の色トーン・底面標高との実機照合、速度劣化計測は未実施。
