#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/../.."
mkdir -p build/tex web/models

pieces=(floor-plain floor-lit floor-corridor wall doorway stairs obelisk)
baku=./scripts/baku.sh
main=art/dungeon/main.blood

job() {
  local task=$1 p=$2 log=build/log_${1}_${2}.txt
  for attempt in 1 2 3; do
    if "$baku" run "$main" --no-qa -- "task=${task}" "piece=${p}" > "$log" 2>&1 && grep -q '"ok":true' "$log"; then
      return 0
    fi
    sleep $((attempt * 2))
  done
  return 1
}

run_all() {
  local task=$1 max=${2:-3}
  local pids=()
  for p in "${pieces[@]}"; do
    while [ "$(jobs -rp | wc -l)" -ge "$max" ]; do
      wait -n || true
    done
    job "$task" "$p" &
    pids+=($!)
  done
  local rc=0
  for pid in "${pids[@]}"; do
    wait "$pid" || rc=1
  done
  for p in "${pieces[@]}"; do
    if ! grep -q '"ok":true' "build/log_${task}_${p}.txt"; then
      echo "TASK_FAIL ${task} ${p}" >&2
      cat "build/log_${task}_${p}.txt" >&2
      rc=1
    fi
  done
  return $rc
}

compress() {
  local p=$1
  local t=build/tex/${p}
  magick "${t}_basecolor.png" -strip -quality 88 "${t}_basecolor.jpg"
  magick "${t}_normal.png" -strip -depth 8 -define png:color-type=2 -define png:compression-level=9 "${t}_normal_opt.png"
  magick \( "${t}_roughness.png" -colorspace Gray -evaluate set 100% \) \( "${t}_roughness.png" -colorspace Gray \) \( "${t}_roughness.png" -colorspace Gray -evaluate set 3% \) -set colorspace sRGB -combine -strip -depth 8 -define png:color-type=2 -define png:compression-level=9 "${t}_orm.png"
  if [ "$p" = "floor-lit" ]; then
    magick "${t}_emission.png" -strip -quality 90 "${t}_emission.jpg"
  fi
}

"$baku" run "$main" --no-qa -- task=warm > build/log_warm.txt 2>&1 || { cat build/log_warm.txt >&2; exit 1; }
grep -q '"ok":true' build/log_warm.txt || { cat build/log_warm.txt >&2; exit 1; }

run_all bake

pids=()
for p in "${pieces[@]}"; do
  compress "$p" &
  pids+=($!)
done
for pid in "${pids[@]}"; do
  wait "$pid"
done

run_all export 7
run_all qa 7

fail=0
for p in "${pieces[@]}"; do
  glb="web/models/dungeon-${p}.glb"
  sz=$(stat -c %s "$glb")
  hdr=$(head -c 16384 "$glb" | tr -cd '\11\12\15\40-\176')
  for key in baseColorTexture metallicRoughnessTexture normalTexture; do
    if ! printf '%s' "$hdr" | grep -q "\"${key}\""; then
      echo "MISSING_${key} ${glb}" >&2
      fail=1
    fi
  done
  has_emi=0
  if printf '%s' "$hdr" | grep -q '"emissiveTexture"'; then
    has_emi=1
  fi
  if [ "$p" = "floor-lit" ] && [ "$has_emi" -ne 1 ]; then
    echo "MISSING_EMISSIVE ${glb}" >&2
    fail=1
  fi
  if [ "$p" != "floor-lit" ] && [ "$has_emi" -ne 0 ]; then
    echo "UNEXPECTED_EMISSIVE ${glb}" >&2
    fail=1
  fi
  if [ "$sz" -gt 1572864 ]; then
    echo "GLB_SIZE_FAIL ${glb} ${sz}" >&2
    fail=1
  fi
  for img in basecolor normal; do
    dim=$(magick identify -format '%wx%h' "build/tex/${p}_${img}.png")
    if [ "$dim" != "512x512" ]; then
      echo "TEX_SIZE_FAIL ${p} ${img} ${dim}" >&2
      fail=1
    fi
  done
  qa=$(tr -d '\n' < "build/qa_${p}.txt")
  if ! printf '%s' "$qa" | grep -q 'status=PASS'; then
    fail=1
  fi
  printf '%s bytes=%s emissive=%s\n' "$qa" "$sz" "$has_emi"
done
if [ "$fail" -ne 0 ]; then
  echo "QA_FAILED" >&2
  exit 1
fi

job hero all &
pid_hero=$!
job game all &
pid_game=$!
wait "$pid_hero" || { cat build/log_hero_all.txt >&2; exit 1; }
wait "$pid_game" || { cat build/log_game_all.txt >&2; exit 1; }
test -s build/dungeon-cycles-hero.png
test -s build/dungeon-game-glb.png
echo "BUILD_OK"
