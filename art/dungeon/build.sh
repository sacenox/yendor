#!/bin/sh
set -eu
cd "$(dirname "$0")/../.."
mkdir -p web/models build

export_one() {
    ./scripts/baku.sh run art/dungeon/ --no-qa -- mode=export "asset=$1" "out=web/models/$2.glb"
}

export_one torch dungeon-torch
export_one door-closed dungeon-door-closed
export_one door-open dungeon-door-open
export_one stairs dungeon-stairs
export_one trap-bear trap-bear
export_one trap-teleport trap-teleport

./scripts/baku.sh run art/dungeon/ --no-qa -- mode=sheet out=build/art-dungeon-sheet.png "spp=${SPP:-32}"
