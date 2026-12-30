#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
mkdir -p build
BASE_URL="${BASE_URL:-http://127.0.0.1:4189}"
AB_SESSION="yendor-shots$$"
tab() {
  timeout 20 agent-browser --session "$AB_SESSION" --args --use-angle=vulkan,--enable-features=Vulkan,--ignore-gpu-blocklist,--enable-gpu "$@"
}
shot() {
  tab set viewport "$3" "$4" >/dev/null
  tab open "${BASE_URL}/$2" >/dev/null
  sleep 1
  tab screenshot "build/web-$1.png" >/dev/null
  tab errors
  echo "$1 $(tab eval 'document.getElementById("problem").textContent || "no problem"')"
}
trap 'tab close >/dev/null 2>&1 || true' EXIT
shot game "" 1280 720
shot 1080p "" 1920 1080
tab set viewport 1280 720 >/dev/null
tab open "${BASE_URL}/" >/dev/null
sleep 1
echo "live scene, frames per second: $(tab eval 'new Promise(done => { let frames = 0; const start = performance.now(); const count = () => { frames++; performance.now() - start < 3000 ? requestAnimationFrame(count) : done((frames / 3).toFixed(1)); }; count(); })')"
