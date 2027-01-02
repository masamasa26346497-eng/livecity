# Mission 252: バンドル artifact

GitHub App に `workflows` 権限がないため、workflow は push できない。`mission252-viewer-bundle.yml.txt` を
`.github/workflows/mission252-viewer-bundle.yml` にコピーして(所有者が Web UI から)コミットすると、PR74ブランチの push で発火する。
permissions: contents:read / retention 3日 / 実データ非同梱(osaka24.bin・候補・*.glb・*.local.json が混入すると失敗)。
artifact は 2 種: viewer-bundle.tgz(施設・写真索引入り)と viewer-bundle-code-only.tgz(`--code-only`: 施設/写真索引なし)。
ローカル実行: `node tools/cloud/pack-viewer-bundle.mjs --out temp/vb [--code-only] [--bin X --sha256 H] --tar`
