#!/bin/sh
set -eu
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

PIDS=""
for script in art/*/build.sh; do
    [ -x "$script" ] || continue
    "$script" &
    PIDS="$PIDS $!"
done

FAIL=0
for pid in $PIDS; do
    wait "$pid" || FAIL=1
done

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
