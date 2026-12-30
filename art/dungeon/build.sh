#!/usr/bin/env bash
set -euo pipefail

mkdir -p build/tex web/models

pieces=(floor-lit floor-corridor wall doorway stairs obelisk)

pids=()
for p in floor-lit floor-corridor wall; do
  ./scripts/baku.sh run art/dungeon/main.blood --no-qa -- task=bake "piece=${p}" &
  pids+=($!)
done
for pid in "${pids[@]}"; do
  wait "$pid"
done

pids=()
for p in doorway stairs obelisk; do
  ./scripts/baku.sh run art/dungeon/main.blood --no-qa -- task=bake "piece=${p}" &
  pids+=($!)
done
for pid in "${pids[@]}"; do
  wait "$pid"
done

pids=()
for p in "${pieces[@]}"; do
  (
    magick "build/tex/${p}_basecolor.png" -strip -quality 88 "build/tex/${p}_basecolor.jpg"
    magick "build/tex/${p}_normal.png" -strip -depth 8 -define png:color-type=2 -define png:compression-level=9 "build/tex/${p}_normal_opt.png"
    magick \( "build/tex/${p}_roughness.png" -colorspace Gray \) \( "build/tex/${p}_roughness.png" -colorspace Gray \) \( "build/tex/${p}_metallic.png" -colorspace Gray \) -combine -channel R -evaluate set 100% +channel -strip -depth 8 -define png:color-type=2 -define png:compression-level=9 "build/tex/${p}_orm.png"
    if [ "$p" = "floor-lit" ]; then
      magick "build/tex/${p}_emission.png" -strip -quality 88 "build/tex/${p}_emission.jpg"
    fi
  ) &
  pids+=($!)
done
for pid in "${pids[@]}"; do
  wait "$pid"
done

pids=()
for p in "${pieces[@]}"; do
  ./scripts/baku.sh run art/dungeon/main.blood --no-qa -- task=export "piece=${p}" &
  pids+=($!)
done
for pid in "${pids[@]}"; do
  wait "$pid"
done

pids=()
for p in "${pieces[@]}"; do
  ./scripts/baku.sh run art/dungeon/main.blood --no-qa -- task=qa "piece=${p}" &
  pids+=($!)
done
for pid in "${pids[@]}"; do
  wait "$pid"
done

for p in "${pieces[@]}"; do
  glb="web/models/dungeon-${p}.glb"
  test -s "$glb"
  sz="$(stat -c %s "$glb")"
  if [ "$sz" -gt 1572864 ]; then
    echo "GLB_SIZE_FAIL ${glb} ${sz}" >&2
    exit 1
  fi
  hdr="$(head -c 16384 "$glb" | tr -cd '\11\12\15\40-\176')"
  printf '%s' "$hdr" | grep -q '"baseColorTexture"'
  printf '%s' "$hdr" | grep -q '"metallicRoughnessTexture"'
  printf '%s' "$hdr" | grep -q '"normalTexture"'
  if [ "$p" = "floor-lit" ]; then
    printf '%s' "$hdr" | grep -q '"emissiveTexture"'
  else
    if printf '%s' "$hdr" | grep -q '"emissiveTexture"'; then
      echo "UNEXPECTED_EMISSIVE ${glb}" >&2
      exit 1
    fi
  fi
  printf '%s bytes=%s\n' "$(cat "build/qa_${p}.txt" | tr -d '\n')" "$sz"
done

./scripts/baku.sh run art/dungeon/main.blood --no-qa -- task=hero &
pid_hero=$!
./scripts/baku.sh run art/dungeon/main.blood --no-qa -- task=game &
pid_game=$!

wait "$pid_hero"
wait "$pid_game"

test -s build/dungeon-cycles-hero.png
test -s build/dungeon-game-glb.png
