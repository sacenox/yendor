#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
mkdir -p build

PORT="${PORT:-4189}"
BASE_URL="${BASE_URL:-http://127.0.0.1:${PORT}}"
AB_SESSION="yendor-shots$$"
SERVE_PID=""

if ! curl -sf "${BASE_URL}/" >/dev/null 2>&1; then
  ./scripts/serve.sh "$PORT" >/dev/null 2>&1 &
  SERVE_PID=$!
  i=0
  while [ "$i" -lt 30 ]; do
    if curl -sf "${BASE_URL}/" >/dev/null 2>&1; then
      break
    fi
    sleep 0.1
    i=$((i + 1))
  done
fi

tab() {
  timeout 30 agent-browser --session "$AB_SESSION" --args --use-angle=vulkan,--enable-features=Vulkan,--ignore-gpu-blocklist,--enable-gpu "$@"
}

cleanup() {
  tab close >/dev/null 2>&1 || true
  if [ -n "$SERVE_PID" ]; then
    kill "$SERVE_PID" 2>/dev/null || true
    wait "$SERVE_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

tab set viewport 1280 720 >/dev/null
tab open "${BASE_URL}/?shot=1&seed=4207" >/dev/null
sleep 1.8
tab screenshot "build/gate3-gameplay.png" >/dev/null
echo "gate3-gameplay: $(tab eval 'document.getElementById("problem").textContent || "ok"')"
tab errors

tab eval 'window.__yendor.preset(2, 4207); "dark"' >/dev/null
sleep 0.8
tab screenshot "build/gate3-dark-room.png" >/dev/null
echo "gate3-dark-room: ok"

tab eval 'window.__yendor.preset(3, 4207); "pack"' >/dev/null
sleep 0.7
tab screenshot "build/gate3-pack.png" >/dev/null
echo "gate3-pack: ok"

tab eval 'window.__yendor.preset(4, 4207); "codex"' >/dev/null
sleep 0.7
tab screenshot "build/gate3-codex.png" >/dev/null
echo "gate3-codex: ok"

tab eval 'window.__yendor.preset(5, 4207); "rip"' >/dev/null
sleep 0.8
tab screenshot "build/gate3-rip.png" >/dev/null
echo "gate3-rip: ok"
tab errors

tab eval 'window.__yendor.preset(1, 4207); "bench"' >/dev/null
sleep 0.6
echo "live scene fps: $(tab eval 'new Promise(done => { let frames = 0; const start = performance.now(); const count = () => { frames++; performance.now() - start < 2000 ? requestAnimationFrame(count) : done((frames / 2).toFixed(1)); }; count(); })')"
