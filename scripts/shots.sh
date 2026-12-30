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
tab open "${BASE_URL}/" >/dev/null
sleep 1.8
tab screenshot "build/gate2-gameplay.png" >/dev/null
echo "gate2-gameplay: $(tab eval 'document.getElementById("problem").textContent || "ok"')"
tab errors

tab eval 'window.__yendor.key(122, 0, 1, 0); "zoom"' >/dev/null
sleep 0.9
tab screenshot "build/gate2-closeup.png" >/dev/null
echo "gate2-closeup: ok"

tab eval 'window.__yendor.key(114, 0, 1, 0); window.__yendor.key(107, 0, 1, 0); const s=[108,108,108,108,108,108,108,108,106,108]; s.forEach((k,i)=>setTimeout(()=>window.__yendor.key(k,0,1,0),160*(i+1))); "dark"' >/dev/null
sleep 2.6
tab screenshot "build/gate2-dark-room.png" >/dev/null
echo "gate2-dark-room: ok"

tab eval 'window.__yendor.key(114, 0, 1, 0); window.__yendor.key(122, 0, 1, 0); setTimeout(() => window.__yendor.key(108, 0, 1, 0), 150); setTimeout(() => window.__yendor.key(108, 0, 1, 0), 340); setTimeout(() => window.__yendor.pointer(1, 955, 595, 0, 0), 500); "hud"' >/dev/null
sleep 1.1
tab screenshot "build/gate2-hud.png" >/dev/null
echo "gate2-hud: ok"
tab errors

echo "live scene fps: $(tab eval 'new Promise(done => { let frames = 0; const start = performance.now(); const count = () => { frames++; performance.now() - start < 2000 ? requestAnimationFrame(count) : done((frames / 2).toFixed(1)); }; count(); })')"
