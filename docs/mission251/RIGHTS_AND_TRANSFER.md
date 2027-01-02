# Mission 251: 実bin移管経路と権利整理(公開不可の台帳・所有者限定確認用途)

## 1. 既存の読取経路の確認(CI)
- `gh release view plateau2025-converted --repo masamasa26346497-eng/livecity-3d-data` → **release not found**(このCIのトークンからは見えない。private repo は権限外で、新secret/認証回避はしていない)。
- `gh repo list` で見えるのは `livecity` のみ。`livecity` の Actions artifacts に osaka24.bin 相当なし。
- 結論: CI側に同一ハッシュ(0c7c8b54…a513d)の実体は**確認できない**。ChatGPT側回収済みの現物を使う。

## 2. バンドル(実データ・secretを含めない)
`node tools/cloud/pack-viewer-bundle.mjs --out temp/viewer-bundle [--tar]`
- 含む: 本体HTML + 依存JS/CSS + 小規模data + 施設/写真索引allowlist + index.html + BUNDLE-MANIFEST.json(各ファイルsha256)。
- 含まない: PLATEAU 3D Tiles、osaka24.bin、補完候補、*.local.json。`findForbidden` と Candidates 検査で混入時は失敗。
- 受入(bin隣接配置): `--bin <回収bin> --sha256 0c7c8b54750c43925846c3b74d647915367ecfde20a0eee7a85bb7bed54a513d` → ハッシュ一致 + verifyBin(24区・非合成・原点一致)合格のときだけ `<out>/osaka24.bin` に配置。実数は `BUNDLE-MANIFEST.json` の `bin.count`(期待 615,231)。北19,602・中央18,655 は配置後に `__lc245.diagnose().a249` で確認。
- 詳細タイル(ext-3dtiles)は既存の `build-cloud-preview.mjs`(PLATEAU必要)の出力を使う。このバンドルはそれを置換しない。Actions artifact は workflow 変更禁止のため作っていない(artifact ID なし)。
- 手動入力ページへの回帰なし(既定は同一オリジン `./osaka24.bin` 自動読込。`sharedlocal=1` は明示時のみ)。

## 3. 権利整理(MLITサイトポリシーを確認。geospatial.jp の個別ページは CI から 403 で**未確認**)
- PDL1.0(CC BY 4.0互換)。出典明記と**加工の明示が必須**、国交省作成と誤認させる利用は不可。測量法に基づく成果などは個別制限あり。
- 確定: 出典表示の文言・加工明示(本体は「加工して作成」を表示)。
- 未確定: 大阪市2025個別ページの条件、2025万博特別データ(別扱い)該当の有無、回転矩形への簡略化の加工履歴記載。所有者がブラウザで個別ページを確認し台帳へ。
- 本バンドルは所有者限定の確認用途。公開配布は未承認のまま。
- 補完候補 16,073 件: publishable=false・license=unknown。転送/公開/採用/コミットしない。正式採用の条件=(a)元データの出典とライセンスの個別確認、(b)公開可否の所有者承認、(c)既存建物との重複排除検査、(d)#77台帳での区別coverage照合。

## 4. 未実施
実bin配置後の実数検査・北/中央の描画・タイル単位置換(建物ID被覆の証明が必要)・FPS は未実施。
