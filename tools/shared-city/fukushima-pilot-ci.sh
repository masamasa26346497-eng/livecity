#!/usr/bin/env bash
# 福島区27103 非公開パイロットアーカイブの生成(無償公開データのみ、R2 secrets 不使用)。固定SHAのコードで実行される。
# 同一入力で2回生成し、contentDigest が一致した場合のみ成功(再現できなければ送信不可)。
# usage: fukushima-pilot-ci.sh <out-dir(新規 or 空)> <fixed-sha(40hex)>
# 環境変数 EXPECT_EXISTING / EXPECT_OVERLAY / EXPECT_GLB / EXPECT_CHUNKS(前実測と同等の入出力かの照合値。必須。workflow が渡す)。
# 終了コード: 0 成功 / 2 引数 / 3 再現不能 / 4 前実測と不一致(不完全データ) / その他 生成失敗
set -euo pipefail
OUT="${1:?out dir}"; SHA="${2:?fixed sha}"
[[ "$SHA" =~ ^[0-9a-f]{40}$ ]] || { echo "FAIL: fixed sha invalid"; exit 1; }
for v in EXPECT_EXISTING EXPECT_OVERLAY EXPECT_GLB EXPECT_CHUNKS; do [[ "${!v:-}" =~ ^[0-9]{1,9}$ ]] || { echo "FAIL: $v missing/invalid"; exit 2; }; done
if [ -e "$OUT" ]; then [ -d "$OUT" ] && [ -z "$(ls -A "$OUT")" ] || { echo "FAIL: out dir exists and not empty"; exit 1; }; fi
command -v uvx >/dev/null 2>&1 || { python3 -m pip install --user -q uv; export PATH="$HOME/.local/bin:$PATH"; }
gen() { # $1=tag
  rm -rf temp/mission79/fukushima-2025 temp/mission79/fukushima-work temp/ward-run/fukushima27103
  node tools/mission79-run.mjs --ward fukushima --max-mb 1200 >/dev/null
  node tools/supplement/run-ward-chunks.mjs --ward-code 27103 --release 2026-11-18.0 --work-root temp/ward-run/fukushima27103 --quarantine-self-intersections --include-regression >/dev/null
  node tools/shared-city/fukushima-pilot.mjs build --ward-dir temp/mission79/fukushima-2025 --overlay-dir temp/ward-run/fukushima27103/overlay-merged --state temp/ward-run/fukushima27103/state.json --out-dir "$RUNNER_TMP_PILOT/$1" --fixed-sha "$SHA"
}
RUNNER_TMP_PILOT="$(mktemp -d -p "${TMPDIR:-/tmp}")"
gen a > "$RUNNER_TMP_PILOT/a.json"
cp -a "$RUNNER_TMP_PILOT/a" "$RUNNER_TMP_PILOT/a-keep"
gen b > "$RUNNER_TMP_PILOT/b.json"
da="$(node -e "console.log(JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).contentDigest)" "$RUNNER_TMP_PILOT/a.json")"
db="$(node -e "console.log(JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).contentDigest)" "$RUNNER_TMP_PILOT/b.json")"
[ "$da" = "$db" ] && [[ "$da" =~ ^[0-9a-f]{64}$ ]] || { echo "FAIL: not reproducible (contentDigest differs) - upload forbidden"; exit 3; }
# 前実測(第28段階)と同等の入出力か: 不完全データは送信させない
node -e "
const r=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')),c=r.counts||{},e=process.env;
const want={existingBuildings:+e.EXPECT_EXISTING,overlayBuildings:+e.EXPECT_OVERLAY,chunksTotal:+e.EXPECT_CHUNKS,chunksDone:+e.EXPECT_CHUNKS,existingTilesGlb:+e.EXPECT_GLB};
const bad=Object.keys(want).filter(k=>c[k]!==want[k]);
const t=r.tilesetRefs||{};
if(bad.length||t.missing!==0||t.escaped!==0||t.tilesUnreferenced!==0||r.underCap256MiB!==true){console.log('FAIL: differs from previous measurement: '+bad.join(',')+' tilesetRefs='+JSON.stringify({missing:t.missing,escaped:t.escaped,unref:t.tilesUnreferenced}));process.exit(4);}
console.log('OK: counts match previous measurement');" "$RUNNER_TMP_PILOT/a.json" || exit 4
mkdir -p "$OUT"; cp "$RUNNER_TMP_PILOT/a-keep/fukushima-27103-pilot.tar.gz" "$RUNNER_TMP_PILOT/a-keep/fukushima-27103-pilot.tar.gz.sha256" "$OUT/"
echo "OK: reproducible contentDigest=$da"
