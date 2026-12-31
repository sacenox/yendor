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

wait_ready() {
  tab eval 'new Promise((resolve, reject) => {
    const deadline = performance.now() + 20000;
    function poll() {
      const prob = document.getElementById("problem");
      if (prob && prob.textContent && prob.textContent.trim()) {
        reject(new Error(prob.textContent.trim()));
        return;
      }
      if (window.__yendor && window.__yendor.ready) {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve("ready")));
        return;
      }
      if (performance.now() > deadline) {
        reject(new Error("Timed out waiting for __yendor.ready"));
        return;
      }
      setTimeout(poll, 80);
    }
    poll();
  })' >/dev/null
}

tab set viewport 1280 720 >/dev/null
tab open "${BASE_URL}/?shot=7&seed=4207" >/dev/null
wait_ready
tab screenshot "build/gate4w2-bestiary.png" >/dev/null
echo "gate4w2-bestiary: $(tab eval 'document.getElementById("problem").textContent || "ok"')"
tab errors

tab eval 'window.__yendor.preset(1, 4207); "gameplay"' >/dev/null
tab eval 'new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 250))))' >/dev/null
tab screenshot "build/gate4w2-gameplay.png" >/dev/null
echo "gate4w2-gameplay: ok"
tab errors

echo "live scene fps: $(tab eval 'new Promise(done => { let frames = 0; const start = performance.now(); const count = () => { frames++; performance.now() - start < 2000 ? requestAnimationFrame(count) : done((frames / 2).toFixed(1)); }; count(); })')"
