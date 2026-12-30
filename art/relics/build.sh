#!/usr/bin/env bash
set -euo pipefail

mkdir -p build/tex web/models

./scripts/baku.sh run art/relics/main.blood --no-qa -- task=potion &
pid_potion=$!
./scripts/baku.sh run art/relics/main.blood --no-qa -- task=scroll &
pid_scroll=$!
./scripts/baku.sh run art/relics/main.blood --no-qa -- task=gold &
pid_gold=$!
./scripts/baku.sh run art/relics/main.blood --no-qa -- task=ring &
pid_ring=$!

wait "$pid_potion"
wait "$pid_scroll"
wait "$pid_gold"
wait "$pid_ring"

./scripts/baku.sh run art/relics/main.blood --no-qa -- task=qa name=potion &
pid_qp=$!
./scripts/baku.sh run art/relics/main.blood --no-qa -- task=qa name=scroll &
pid_qs=$!
./scripts/baku.sh run art/relics/main.blood --no-qa -- task=qa name=gold &
pid_qg=$!
./scripts/baku.sh run art/relics/main.blood --no-qa -- task=qa name=ring &
pid_qr=$!

wait "$pid_qp"
wait "$pid_qs"
wait "$pid_qg"
wait "$pid_qr"

for r in potion scroll gold ring; do
  glb="web/models/relics-${r}.glb"
  test -s "$glb"
  hdr="$(head -c 8192 "$glb" | tr -cd '\11\12\15\40-\176')"
  printf '%s' "$hdr" | grep -q '"baseColorTexture"'
  printf '%s' "$hdr" | grep -q '"metallicRoughnessTexture"'
  printf '%s' "$hdr" | grep -q '"normalTexture"'
done

cat build/qa_potion.txt build/qa_scroll.txt build/qa_gold.txt build/qa_ring.txt

./scripts/baku.sh run art/relics/main.blood --no-qa -- task=hero &
pid_hero=$!
./scripts/baku.sh run art/relics/main.blood --no-qa -- task=game &
pid_game=$!

wait "$pid_hero"
wait "$pid_game"

test -s build/relics-cycles-hero.png
test -s build/relics-game-glb.png
