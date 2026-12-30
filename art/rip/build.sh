#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/../.."
mkdir -p build/tex web/models

baku=./scripts/baku.sh
main=art/rip/main.blood

job() {
  local task=$1 log=build/log_rip_${1}.txt
  for attempt in 1 2 3; do
    if "$baku" run "$main" --no-qa -- "task=${task}" > "$log" 2>&1 && grep -q '"ok":true' "$log"; then
      return 0
    fi
    sleep $((attempt * 2))
  done
  cat "$log" >&2
  return 1
}

job warm
job bake

t=build/tex/rip-monolith
magick "${t}_basecolor.png" -set colorspace RGB -colorspace sRGB -strip -quality 88 "${t}_basecolor.jpg" &
pid_c=$!
magick "${t}_normal.png" -alpha off -statistic median 3x3 -posterize 128 -strip -depth 8 -define png:color-type=2 -define png:compression-level=9 "${t}_normal_opt.png" &
pid_n=$!
magick \( "${t}_roughness.png" -colorspace Gray \) \( "${t}_roughness.png" -colorspace Gray \) \( "${t}_metallic.png" -colorspace Gray \) -combine -channel R -evaluate set 100% +channel -posterize 64 -strip -depth 8 -define png:color-type=2 -define png:compression-level=9 "${t}_orm.png" &
pid_o=$!
magick "${t}_emission.png" -set colorspace RGB -colorspace sRGB -strip -quality 88 "${t}_emission.jpg" &
pid_e=$!
wait "$pid_c" "$pid_n" "$pid_o" "$pid_e"

job export
job qa

glb=web/models/rip-monolith.glb
sz=$(stat -c %s "$glb")
if [ "$sz" -gt 768000 ]; then
  echo "GLB_SIZE_FAIL ${glb} ${sz}" >&2
  exit 1
fi
for img in basecolor normal roughness metallic emission; do
  dim=$(magick identify -format '%wx%h' "${t}_${img}.png")
  if [ "$dim" != "512x512" ]; then
    echo "TEX_SIZE_FAIL ${img} ${dim}" >&2
    exit 1
  fi
done
qa=$(tr -d '\n' < build/qa_rip.txt)
printf '%s\n' "$qa"
if ! printf '%s' "$qa" | grep -q 'status=PASS'; then
  echo "QA_FAILED" >&2
  exit 1
fi
test -s art/rip/layout.json

job hero &
pid_hero=$!
job game &
pid_game=$!
wait "$pid_hero"
wait "$pid_game"

test -s build/rip-cycles-hero.png
test -s build/rip-game-glb.png
echo "BUILD_OK"
