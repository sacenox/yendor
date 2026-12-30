#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/../.."
mkdir -p build/tex web/models

monsters=(kestrel emu bat snake hobgoblin ice)
baku=./scripts/baku.sh
main=art/monsters-early/main.blood

job() {
  local task=$1 name=$2 log=build/log_early_${1}_${2}.txt
  for attempt in 1 2 3; do
    if "$baku" run "$main" --no-qa -- "task=${task}" "name=${name}" > "$log" 2>&1 && grep -q '"ok":true' "$log"; then
      return 0
    fi
    sleep $((attempt * 2))
  done
  return 1
}

run_all() {
  local task=$1 max=${2:-6}
  local pids=()
  for m in "${monsters[@]}"; do
    while [ "$(jobs -rp | wc -l)" -ge "$max" ]; do
      wait -n || true
    done
    job "$task" "$m" &
    pids+=($!)
  done
  local rc=0
  for pid in "${pids[@]}"; do
    wait "$pid" || rc=1
  done
  for m in "${monsters[@]}"; do
    if ! grep -q '"ok":true' "build/log_early_${task}_${m}.txt"; then
      echo "TASK_FAIL ${task} ${m}" >&2
      cat "build/log_early_${task}_${m}.txt" >&2
      rc=1
    fi
  done
  return $rc
}

compress_tex() {
  local m=$1
  local t=build/tex/early_${m}
  magick "${t}_basecolor.png" -set colorspace RGB -colorspace sRGB -strip -quality 88 "${t}_basecolor.jpg" &
  local p1=$!
  magick "${t}_normal.png" -alpha off -statistic median 3x3 -posterize 128 -strip -depth 8 -define png:color-type=2 -define png:compression-level=9 "${t}_normal_opt.png" &
  local p2=$!
  magick \( "${t}_roughness.png" -colorspace Gray \) \( "${t}_roughness.png" -colorspace Gray \) \( "${t}_metallic.png" -colorspace Gray \) -combine -channel R -evaluate set 100% +channel -strip -depth 8 -define png:color-type=2 -define png:compression-level=9 "${t}_orm.png" &
  local p3=$!
  magick "${t}_emissive.png" -set colorspace RGB -colorspace sRGB -strip -quality 88 "${t}_emissive.jpg" &
  local p4=$!
  wait "$p1"
  wait "$p2"
  wait "$p3"
  wait "$p4"
}

"$baku" run "$main" --no-qa -- task=warm > build/log_early_warm.txt 2>&1 || { cat build/log_early_warm.txt >&2; exit 1; }
grep -q '"ok":true' build/log_early_warm.txt || { cat build/log_early_warm.txt >&2; exit 1; }

run_all bake 6

pids=()
for m in "${monsters[@]}"; do
  compress_tex "$m" &
  pids+=($!)
done
for pid in "${pids[@]}"; do
  wait "$pid"
done

run_all export_static 6

pids=()
for m in "${monsters[@]}"; do
  job rig "$m" &
  pids+=($!)
done
job rigs_json all &
pids+=($!)
for pid in "${pids[@]}"; do
  wait "$pid"
done
for m in "${monsters[@]}"; do
  grep -q '"ok":true' "build/log_early_rig_${m}.txt" || { cat "build/log_early_rig_${m}.txt" >&2; exit 1; }
done
grep -q '"ok":true' build/log_early_rigs_json_all.txt || { cat build/log_early_rigs_json_all.txt >&2; exit 1; }

run_all qa 6

test -s art/monsters-early/rigs.json

for m in "${monsters[@]}"; do
  glb="web/models/monsters-early-${m}.glb"
  test -s "$glb"
  sz="$(stat -c %s "$glb")"
  if [ "$sz" -gt 563200 ]; then
    echo "GLB_SIZE_FAIL ${glb} ${sz}" >&2
    exit 1
  fi
  hdr="$(head -c 32768 "$glb" | tr -cd '\11\12\15\40-\176')"
  for key in baseColorTexture metallicRoughnessTexture normalTexture emissiveTexture JOINTS_0 WEIGHTS_0; do
    printf '%s' "$hdr" | grep -q "\"${key}\"" || { echo "MISSING_${key} ${glb}" >&2; exit 1; }
  done
  printf '%s' "$hdr" | grep -q '"name":"idle"' || { echo "MISSING_IDLE ${glb}" >&2; exit 1; }
  printf '%s' "$hdr" | grep -q '"name":"attack"' || { echo "MISSING_ATTACK ${glb}" >&2; exit 1; }
  for img in basecolor emissive; do
    dim="$(magick identify -format '%wx%h' "build/tex/early_${m}_${img}.png")"
    if [ "$dim" != "512x512" ]; then
      echo "TEX_SIZE_FAIL ${m} ${img} ${dim}" >&2
      exit 1
    fi
  done
  for img in normal roughness metallic; do
    dim="$(magick identify -format '%wx%h' "build/tex/early_${m}_${img}.png")"
    if [ "$dim" != "256x256" ]; then
      echo "TEX_SIZE_FAIL ${m} ${img} ${dim}" >&2
      exit 1
    fi
  done
done

for m in "${monsters[@]}"; do
  cat "build/qa_early_${m}.txt"
done

job hero all &
pid_hero=$!
job game all &
pid_game=$!
wait "$pid_hero" || { cat build/log_early_hero_all.txt >&2; exit 1; }
wait "$pid_game" || { cat build/log_early_game_all.txt >&2; exit 1; }

test -s build/monsters-early-cycles-hero.png
test -s build/monsters-early-game-glb.png
echo "BUILD_OK"
