#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/../.."
mkdir -p build/tex web/models

pieces=(trapdoor arrow sleep beartrap teleport dart)
emissive=(teleport dart)
baku=./scripts/baku.sh
main=art/traps/main.blood

job() {
  local task=$1 p=$2 log=build/log_traps_${1}_${2}.txt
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
    if ! grep -q '"ok":true' "build/log_traps_${task}_${p}.txt"; then
      echo "TASK_FAIL ${task} ${p}" >&2
      cat "build/log_traps_${task}_${p}.txt" >&2
      rc=1
    fi
  done
  return $rc
}

is_emissive() {
  local p=$1
  for e in "${emissive[@]}"; do
    [ "$e" = "$p" ] && return 0
  done
  return 1
}

compress() {
  local p=$1
  local t=build/tex/traps-${p}
  magick "${t}_basecolor.png" -set colorspace RGB -colorspace sRGB -strip -quality 88 "${t}_basecolor.jpg"
  magick "${t}_normal.png" -alpha off -statistic median 3x3 -posterize 128 -strip -depth 8 -define png:color-type=2 -define png:compression-level=9 "${t}_normal_opt.png"
  magick \( "${t}_roughness.png" -colorspace Gray \) \( "${t}_roughness.png" -colorspace Gray \) \( "${t}_metallic.png" -colorspace Gray \) -combine -channel R -evaluate set 100% +channel -strip -depth 8 -define png:color-type=2 -define png:compression-level=9 "${t}_orm.png"
  if is_emissive "$p"; then
    magick "${t}_emission.png" -set colorspace RGB -colorspace sRGB -strip -quality 88 "${t}_emission.jpg"
  fi
}

"$baku" run "$main" --no-qa -- task=warm > build/log_traps_warm.txt 2>&1 || { cat build/log_traps_warm.txt >&2; exit 1; }
grep -q '"ok":true' build/log_traps_warm.txt || { cat build/log_traps_warm.txt >&2; exit 1; }

run_all bake 3

pids=()
for p in "${pieces[@]}"; do
  compress "$p" &
  pids+=($!)
done
for pid in "${pids[@]}"; do
  wait "$pid"
done

run_all export 6
run_all qa 6

fail=0
for p in "${pieces[@]}"; do
  glb="web/models/traps-${p}.glb"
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
  if is_emissive "$p" && [ "$has_emi" -ne 1 ]; then
    echo "MISSING_EMISSIVE ${glb}" >&2
    fail=1
  fi
  if ! is_emissive "$p" && [ "$has_emi" -ne 0 ]; then
    echo "UNEXPECTED_EMISSIVE ${glb}" >&2
    fail=1
  fi
  if [ "$sz" -gt 512000 ]; then
    echo "GLB_SIZE_FAIL ${glb} ${sz}" >&2
    fail=1
  fi
  for img in basecolor normal roughness metallic; do
    dim=$(magick identify -format '%wx%h' "build/tex/traps-${p}_${img}.png")
    if [ "$dim" != "512x512" ]; then
      echo "TEX_SIZE_FAIL ${p} ${img} ${dim}" >&2
      fail=1
    fi
  done
  qa=$(tr -d '\n' < "build/qa_traps-${p}.txt")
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
wait "$pid_hero" || { cat build/log_traps_hero_all.txt >&2; exit 1; }
wait "$pid_game" || { cat build/log_traps_game_all.txt >&2; exit 1; }
test -s build/traps-cycles-hero.png
test -s build/traps-game-glb.png
run_all glblook 3
for p in "${pieces[@]}"; do
  test -s "build/look_glb_${p}.png"
done
echo "BUILD_OK"
