#!/usr/bin/env bash
set -euo pipefail

mkdir -p build/tex web/models

./scripts/baku.sh run art/hud/main.blood --no-qa -- task=bake piece=hud-console &
pid_c=$!
./scripts/baku.sh run art/hud/main.blood --no-qa -- task=bake piece=hud-ruby-well &
pid_r=$!

wait "$pid_c"
wait "$pid_r"

pieces=(hud-console hud-ruby-well)
pids=()
for p in "${pieces[@]}"; do
  (
    magick "build/tex/${p}_basecolor.png" -strip -quality 88 "build/tex/${p}_basecolor.jpg"
    magick "build/tex/${p}_emission.png" -strip -quality 88 "build/tex/${p}_emission.jpg"
    magick "build/tex/${p}_normal.png" -strip -depth 8 -define png:color-type=2 -define png:compression-level=9 "build/tex/${p}_normal_opt.png"
    magick \( "build/tex/${p}_roughness.png" -colorspace Gray \) \( "build/tex/${p}_roughness.png" -colorspace Gray \) \( "build/tex/${p}_metallic.png" -colorspace Gray \) -combine -channel R -evaluate set 100% +channel -strip -depth 8 -define png:color-type=2 -define png:compression-level=9 "build/tex/${p}_orm.png"
  ) &
  pids+=($!)
done
for pid in "${pids[@]}"; do
  wait "$pid"
done

./scripts/baku.sh run art/hud/main.blood --no-qa -- task=export piece=hud-console &
pid_ec=$!
./scripts/baku.sh run art/hud/main.blood --no-qa -- task=export piece=hud-ruby-well &
pid_er=$!

wait "$pid_ec"
wait "$pid_er"

jq -e '
  .coordinate_system == "gltf_y_up" and
  .console_bounds.min == [-5.0, 0.0, -0.75] and
  .console_bounds.max[0] == 5.0 and
  .console_bounds.max[2] == 0.75 and
  (.ruby_well.bounds | length == 5) and
  (.hunger_tray.bounds | length == 5) and
  (.stats_panel.bounds | length == 5) and
  (.message_panel.bounds | length == 5) and
  (.action_keys.pack.key == "i") and
  (.action_keys.codex.key == "D") and
  (.action_keys.search.key == "s") and
  (.action_keys.help.key == "?")
' art/hud/layout.json >/dev/null

./scripts/baku.sh run art/hud/main.blood --no-qa -- task=qa &
pid_qa=$!
./scripts/baku.sh run art/hud/main.blood --no-qa -- task=hero &
pid_hero=$!
./scripts/baku.sh run art/hud/main.blood --no-qa -- task=game &
pid_game=$!

wait "$pid_qa"
wait "$pid_hero"
wait "$pid_game"

test -s web/models/hud-console.glb
test -s web/models/hud-ruby-well.glb
test -s art/hud/layout.json
test -s build/hud-cycles-hero.png
test -s build/hud-game-glb.png
