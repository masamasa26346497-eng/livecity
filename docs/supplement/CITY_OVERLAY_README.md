# 24区 補完overlay 台帳・全市統合・検証(Issue #77)

全て非公開ローカル専用。`publishable=false`・採用確定0。形状/座標/IDは `temp/` 配下のみでGit・artifact・公開へ出さない。

1. 区別の再開可能な一括生成(429はバックオフ尊重・キャッシュ共有・lock外は未判定として記録):
   `node tools/supplement/run-all-wards.mjs --recount-judge --quarantine-self-intersections --keep-cache --budget-min 22`
   (区別の匿名集計 `docs/supplement/wards/<code>.json`、形状は `temp/ward-run/ward-<code>/overlay-merged`。`uvx`(overturemaps)が必要)
2. 台帳(匿名): `node tools/supplement/city-overlay.mjs ledger --out <新規.json> --md <新規.md>`
   状態: complete-chunks / partial-lock-gap(lock外=未判定) / needs-rerun / stale-judge / stale-keys / no-aggregate。
3. 全市統合: `node tools/supplement/city-overlay.mjs merge --out-dir <新規dir>`
   区コード昇順で決定的に、同一id・同一sourceId(区境重複)を除外、同一タイル(tx,tz)は連結、manifest契約(schema/tileSize/layer/znorth-neg-v1/publishable=false)が揃わない区は混ぜず rejected。
4. 検証: `node tools/supplement/city-overlay.mjs verify --dir <dir>`
5. 配信(127.0.0.1のみ): `node tools/supplement/city-overlay.mjs serve --dir <dir> [--port 8790]`
   #75 の `createMainServer({overlay})` → `window.__lcLocalPrivateSupplement` へ渡る。`?ext45=1&supplement=1`。
