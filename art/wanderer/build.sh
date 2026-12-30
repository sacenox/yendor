#!/usr/bin/env bash
set -euo pipefail

mkdir -p build/tex web/models

./scripts/baku.sh run art/wanderer/main.blood --no-qa -- task=bake

magick build/tex/wanderer_basecolor.png -strip -quality 88 build/tex/wanderer_basecolor.jpg &
pid_c=$!
magick build/tex/wanderer_normal.png -strip -depth 8 -define png:color-type=2 -define png:compression-level=9 build/tex/wanderer_normal_opt.png &
pid_n=$!
magick \( build/tex/wanderer_roughness.png -colorspace Gray \) \( build/tex/wanderer_roughness.png -colorspace Gray \) \( build/tex/wanderer_metallic.png -colorspace Gray \) -combine -channel R -evaluate set 100% +channel -strip -depth 8 -define png:color-type=2 -define png:compression-level=9 build/tex/wanderer_orm.png &
pid_o=$!

wait "$pid_c"
wait "$pid_n"
wait "$pid_o"

./scripts/baku.sh run art/wanderer/main.blood --no-qa -- task=export_static
./scripts/baku.sh run art/wanderer/main.blood --no-qa -- task=rig
./scripts/baku.sh run art/wanderer/main.blood --no-qa -- task=qa

glb="web/models/wanderer.glb"
test -s "$glb"
test -s art/wanderer/rig.json

sz="$(stat -c %s "$glb")"
if [ "$sz" -gt 1572864 ]; then
  echo "GLB_SIZE_FAIL ${glb} ${sz}" >&2
  exit 1
fi

hdr="$(head -c 24576 "$glb" | tr -cd '\11\12\15\40-\176')"
printf '%s' "$hdr" | grep -q '"baseColorTexture"'
printf '%s' "$hdr" | grep -q '"metallicRoughnessTexture"'
printf '%s' "$hdr" | grep -q '"normalTexture"'
printf '%s' "$hdr" | grep -q '"JOINTS_0"'
printf '%s' "$hdr" | grep -q '"WEIGHTS_0"'
printf '%s' "$hdr" | grep -q '"name":"idle"'
printf '%s' "$hdr" | grep -q '"name":"walk"'
printf '%s' "$hdr" | grep -q '"name":"attack"'

cat build/qa_wanderer.txt

./scripts/baku.sh run art/wanderer/main.blood --no-qa -- task=hero &
pid_hero=$!
./scripts/baku.sh run art/wanderer/main.blood --no-qa -- task=game &
pid_game=$!

wait "$pid_hero"
wait "$pid_game"

test -s build/wanderer-cycles-hero.png
test -s build/wanderer-game-glb.png
