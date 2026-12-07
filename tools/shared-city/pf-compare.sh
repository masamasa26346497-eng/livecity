#!/bin/sh
# pan-path の pf=off(現行)/pf=dyn(動的先読み)を交互順で N 回ずつ実行。結果は <dir>/<thr>-<mode>-<k>.json に逐次保存(既存があればスキップ=resume)。
# 使い方: tools/shared-city/pf-compare.sh <cesiumDir> <outDir> <sha> [N=3]
C=$1; D=$2; S=$3; N=${4:-3}; mkdir -p "$D"
for k in $(seq 1 $N); do for thr in 3 0; do
  if [ $((k % 2)) -eq 1 ]; then ORDER="off dyn"; else ORDER="dyn off"; fi
  for m in $ORDER; do f="$D/t$thr-$m-$k.json"; [ -s "$f" ] && continue
    timeout 300 node tools/shared-city/pan-path.mjs --cesium "$C" --only path --throttle $thr --pf $m --sha "$S" --out "$f" 2>"$D/t$thr-$m-$k.stderr.log" >/dev/null || { echo "FAIL $f"; rm -f "$f"; }
  done; done; done
