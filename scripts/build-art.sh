#!/bin/sh
set -eu
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

./art/dungeon/build.sh &
PID_DUNGEON=$!
./art/actors/build.sh &
PID_ACTORS=$!
./art/items/build.sh &
PID_ITEMS=$!
./art/hud/build.sh &
PID_HUD=$!

FAIL=0
wait "$PID_DUNGEON" || FAIL=1
wait "$PID_ACTORS" || FAIL=1
wait "$PID_ITEMS" || FAIL=1
wait "$PID_HUD" || FAIL=1

if [ "$FAIL" -ne 0 ]; then
    echo "build-art.sh: one or more art pipelines failed." >&2
    exit 1
fi

COUNT=0
TOTAL_BYTES=0
for f in web/models/*.glb; do
    [ -f "$f" ] || continue
    SZ=$(wc -c < "$f")
    COUNT=$((COUNT + 1))
    TOTAL_BYTES=$((TOTAL_BYTES + SZ))
    printf "  %-34s %7d bytes\n" "$f" "$SZ"
done
echo "Exported $COUNT GLB assets ($TOTAL_BYTES bytes total)."
