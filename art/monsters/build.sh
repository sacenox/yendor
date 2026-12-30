#!/usr/bin/env bash
set -euo pipefail

mkdir -p build/tex web/models

./scripts/baku.sh run art/monsters/main.blood --no-qa -- task=bake name=dragon &
pid_bd=$!
./scripts/baku.sh run art/monsters/main.blood --no-qa -- task=bake name=phantom &
pid_bp=$!
./scripts/baku.sh run art/monsters/main.blood --no-qa -- task=bake name=xeroc &
pid_bx=$!

wait "$pid_bd"
wait "$pid_bp"
wait "$pid_bx"

compress_tex() {
  local m="$1"
  local has_emit="$2"
  magick "build/tex/${m}_basecolor.png" -strip -quality 88 "build/tex/${m}_basecolor.jpg" &
  local p1=$!
  magick "build/tex/${m}_normal.png" -strip -depth 8 -define png:color-type=2 -define png:compression-level=9 "build/tex/${m}_normal_opt.png" &
  local p2=$!
  magick \( "build/tex/${m}_roughness.png" -colorspace Gray \) \( "build/tex/${m}_roughness.png" -colorspace Gray \) \( "build/tex/${m}_metallic.png" -colorspace Gray \) -combine -channel R -evaluate set 100% +channel -strip -depth 8 -define png:color-type=2 -define png:compression-level=9 "build/tex/${m}_orm.png" &
  local p3=$!
  if [ "$has_emit" = "1" ]; then
    magick "build/tex/${m}_emissive.png" -strip -quality 88 "build/tex/${m}_emissive.jpg" &
    local p4=$!
    wait "$p4"
  fi
  wait "$p1"
  wait "$p2"
  wait "$p3"
}

compress_tex dragon 1 &
pid_cd=$!
compress_tex phantom 0 &
pid_cp=$!
compress_tex xeroc 1 &
pid_cx=$!

wait "$pid_cd"
wait "$pid_cp"
wait "$pid_cx"

./scripts/baku.sh run art/monsters/main.blood --no-qa -- task=export_static name=dragon &
pid_ed=$!
./scripts/baku.sh run art/monsters/main.blood --no-qa -- task=export_static name=phantom &
pid_ep=$!
./scripts/baku.sh run art/monsters/main.blood --no-qa -- task=export_static name=xeroc &
pid_ex=$!

wait "$pid_ed"
wait "$pid_ep"
wait "$pid_ex"

./scripts/baku.sh run art/monsters/main.blood --no-qa -- task=rig name=dragon &
pid_rd=$!
./scripts/baku.sh run art/monsters/main.blood --no-qa -- task=rig name=phantom &
pid_rp=$!
./scripts/baku.sh run art/monsters/main.blood --no-qa -- task=rig name=xeroc &
pid_rx=$!
./scripts/baku.sh run art/monsters/main.blood --no-qa -- task=rigs_json &
pid_rj=$!

wait "$pid_rd"
wait "$pid_rp"
wait "$pid_rx"
wait "$pid_rj"

./scripts/baku.sh run art/monsters/main.blood --no-qa -- task=qa name=dragon &
pid_qd=$!
./scripts/baku.sh run art/monsters/main.blood --no-qa -- task=qa name=phantom &
pid_qp=$!
./scripts/baku.sh run art/monsters/main.blood --no-qa -- task=qa name=xeroc &
pid_qx=$!

wait "$pid_qd"
wait "$pid_qp"
wait "$pid_qx"

test -s art/monsters/rigs.json

for m in dragon phantom xeroc; do
  glb="web/models/monsters-${m}.glb"
  test -s "$glb"
  sz="$(stat -c %s "$glb")"
  if [ "$sz" -gt 1572864 ]; then
    echo "GLB_SIZE_FAIL ${glb} ${sz}" >&2
    exit 1
  fi
  hdr="$(head -c 32768 "$glb" | tr -cd '\11\12\15\40-\176')"
  printf '%s' "$hdr" | grep -q '"baseColorTexture"'
  printf '%s' "$hdr" | grep -q '"metallicRoughnessTexture"'
  printf '%s' "$hdr" | grep -q '"normalTexture"'
  printf '%s' "$hdr" | grep -q '"JOINTS_0"'
  printf '%s' "$hdr" | grep -q '"WEIGHTS_0"'
  printf '%s' "$hdr" | grep -q '"name":"idle"'
done

for m in dragon xeroc; do
  glb="web/models/monsters-${m}.glb"
  hdr="$(head -c 32768 "$glb" | tr -cd '\11\12\15\40-\176')"
  printf '%s' "$hdr" | grep -q '"emissiveTexture"'
done

head -c 32768 web/models/monsters-dragon.glb | tr -cd '\11\12\15\40-\176' | grep -q '"name":"attack"'
head -c 32768 web/models/monsters-xeroc.glb | tr -cd '\11\12\15\40-\176' | grep -q '"name":"chomp"'

cat build/qa_dragon.txt build/qa_phantom.txt build/qa_xeroc.txt

./scripts/baku.sh run art/monsters/main.blood --no-qa -- task=hero &
pid_hero=$!
./scripts/baku.sh run art/monsters/main.blood --no-qa -- task=game &
pid_game=$!

wait "$pid_hero"
wait "$pid_game"

test -s build/monsters-cycles-hero.png
test -s build/monsters-game-glb.png
