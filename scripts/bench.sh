#!/bin/sh
set -eu
cd "$(dirname "$0")/.."

BASE_URL="${BASE_URL:-http://127.0.0.1:4189}"
CHROMIUM_ONLY=0
DGPU=0
SHOTS_PREFIX=""

while [ "$#" -gt 0 ]; do
  case "$1" in
    --chromium-only)
      CHROMIUM_ONLY=1
      shift
      ;;
    --dgpu)
      DGPU=1
      shift
      ;;
    --shots)
      if [ "$#" -lt 2 ] || [ -z "$2" ]; then
        echo "bench.sh: --shots requires a prefix argument" >&2
        exit 1
      fi
      SHOTS_PREFIX="$2"
      shift 2
      ;;
    *)
      echo "bench.sh: unknown option '$1' (expected --chromium-only, --dgpu, or --shots <prefix>)" >&2
      exit 1
      ;;
  esac
done

mkdir -p /tmp/opencode build
TMP_DIR="$(mktemp -d /tmp/opencode/yendor-bench.XXXXXX)"
AB_SESSION="yendor-bench$$"
AB_OPEN=0
FF_PID=""

if [ "$DGPU" = "1" ]; then
  ICD_FILE="/usr/share/vulkan/icd.d/nvidia_icd.json"
else
  ICD_FILE="/usr/share/vulkan/icd.d/intel_icd.json"
fi

ab() {
  VK_DRIVER_FILES="$ICD_FILE" \
  VK_ICD_FILENAMES="$ICD_FILE" \
  timeout 60 agent-browser \
    --session "$AB_SESSION" \
    --args --use-angle=vulkan,--enable-features=Vulkan,--ignore-gpu-blocklist,--enable-gpu \
    "$@"
}

cleanup() {
  if [ -n "$FF_PID" ]; then
    kill "$FF_PID" 2>/dev/null || true
    wait "$FF_PID" 2>/dev/null || true
  fi
  if [ "$AB_OPEN" = "1" ]; then
    ab close >/dev/null 2>&1 || true
  fi
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT INT TERM

cat <<'EOF' > "$TMP_DIR/cr_wait.js"
new Promise((resolve, reject) => {
  const deadline = performance.now() + 25000;
  function check() {
    const prob = document.getElementById('problem');
    if (prob && prob.textContent && prob.textContent.trim()) {
      reject(new Error('App error: ' + prob.textContent.trim()));
      return;
    }
    if (window.__yendor && window.__yendor.ready) {
      resolve('ready');
      return;
    }
    if (performance.now() > deadline) {
      reject(new Error('Timed out waiting for Yendor to initialize'));
      return;
    }
    setTimeout(check, 100);
  }
  check();
});
EOF

cat <<'EOF' > "$TMP_DIR/cr_measure.js"
(async () => {
  const cfg = window.__benchCfg || {};
  const canvas = document.getElementById('view');
  const gl = canvas.getContext('webgl2');
  if (!gl) throw new Error('WebGL2 context unavailable');
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const tq = gl.getExtension('EXT_disjoint_timer_query_webgl2');

  const progNames = new Map();
  let nextAnonProg = 1;
  const origUseProgram = gl.useProgram.bind(gl);
  const origDrawElements = gl.drawElements.bind(gl);
  const origDrawElementsInst = gl.drawElementsInstanced.bind(gl);
  const origDrawArrays = gl.drawArrays.bind(gl);
  const origDrawArraysInst = gl.drawArraysInstanced.bind(gl);
  const origBlit = gl.blitFramebuffer.bind(gl);
  const origRaf = window.requestAnimationFrame.bind(window);

  function classifyProgram(prog) {
    if (!prog) return 'none';
    if (progNames.has(prog)) return progNames.get(prog);
    const name = prog.__yendorName || prog.__gotaName || `prog${nextAnonProg++}`;
    progNames.set(prog, name);
    return name;
  }

  let activePassFilter = null;
  let curProg = 'none';
  let inQuery = false;
  let frameDraws = 0;
  let frameTris = 0;
  let frameBlits = 0;
  let progDraws = {};
  let progTris = {};
  let recording = false;
  let currentQueries = [];
  let onFrameHook = null;

  gl.useProgram = function(p) {
    curProg = classifyProgram(p);
    return origUseProgram(p);
  };

  function recordDraw(tris) {
    if (!recording) return;
    frameDraws++;
    frameTris += tris;
    progDraws[curProg] = (progDraws[curProg] || 0) + 1;
    progTris[curProg] = (progTris[curProg] || 0) + tris;
  }

  function runWithFilter(passName, fn) {
    if (recording && activePassFilter === passName && tq && !inQuery) {
      const q = gl.createQuery();
      gl.beginQuery(tq.TIME_ELAPSED_EXT, q);
      inQuery = true;
      const r = fn();
      gl.endQuery(tq.TIME_ELAPSED_EXT);
      inQuery = false;
      currentQueries.push(q);
      return r;
    }
    return fn();
  }

  gl.drawElements = function(m, c, t, o) {
    recordDraw(c / 3);
    return runWithFilter(curProg, () => origDrawElements(m, c, t, o));
  };
  gl.drawElementsInstanced = function(m, c, t, o, n) {
    recordDraw((c / 3) * n);
    return runWithFilter(curProg, () => origDrawElementsInst(m, c, t, o, n));
  };
  gl.drawArrays = function(m, f, c) {
    recordDraw(c / 3);
    return runWithFilter(curProg, () => origDrawArrays(m, f, c));
  };
  gl.drawArraysInstanced = function(m, f, c, n) {
    recordDraw((c / 3) * n);
    return runWithFilter(curProg, () => origDrawArraysInst(m, f, c, n));
  };
  gl.blitFramebuffer = function(...args) {
    if (recording) frameBlits++;
    return runWithFilter('blit', () => origBlit(...args));
  };

  window.requestAnimationFrame = function(cb) {
    return origRaf(now => {
      if (onFrameHook) onFrameHook(now, cb);
      else cb(now);
    });
  };

  function captureFrames(count, filter) {
    return new Promise((resolve, reject) => {
      activePassFilter = filter;
      const cpu = [];
      const intervals = [];
      const pending = [];
      let lastNow = 0;
      let captured = 0;
      let idleFrames = 0;
      let lastDrawSummary = null;
      let doneSending = false;
      let extraWait = 0;

      onFrameHook = (now, cb) => {
        if (!doneSending) {
          recording = true;
          frameDraws = 0;
          frameTris = 0;
          frameBlits = 0;
          progDraws = {};
          progTris = {};
          currentQueries = [];
          let wholeQ = null;
          if (filter === null && tq) {
            wholeQ = gl.createQuery();
            gl.beginQuery(tq.TIME_ELAPSED_EXT, wholeQ);
          }
          const t0 = performance.now();
          cb(now);
          const t1 = performance.now();
          if (wholeQ) {
            gl.endQuery(tq.TIME_ELAPSED_EXT);
            currentQueries.push(wholeQ);
          }
          recording = false;
          if (frameDraws > 0) {
            idleFrames = 0;
            if (lastNow > 0) intervals.push(now - lastNow);
            lastNow = now;
            cpu.push(t1 - t0);
            pending.push(currentQueries);
            lastDrawSummary = {
              draws: frameDraws,
              tris: Math.round(frameTris),
              blits: frameBlits,
              progDraws: { ...progDraws },
              progTris: Object.fromEntries(Object.entries(progTris).map(([k, v]) => [k, Math.round(v)])),
            };
            captured++;
            if (captured >= count) doneSending = true;
          } else {
            for (const q of currentQueries) gl.deleteQuery(q);
            idleFrames++;
            if (idleFrames > 120) {
              onFrameHook = null;
              for (const qs of pending) for (const q of qs) gl.deleteQuery(q);
              reject(new Error('No WebGL draw calls observed during ' + cfg.id));
            }
          }
        } else {
          cb(now);
          extraWait++;
          const allReady = pending.every(qs => qs.every(q => gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)));
          if (allReady || extraWait > 40) {
            onFrameHook = null;
            const gpu = [];
            const disjoint = tq ? gl.getParameter(tq.GPU_DISJOINT_EXT) : false;
            for (const qs of pending) {
              let sumNs = 0;
              let ok = qs.length > 0;
              for (const q of qs) {
                if (gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) {
                  sumNs += gl.getQueryParameter(q, gl.QUERY_RESULT);
                } else {
                  ok = false;
                }
                gl.deleteQuery(q);
              }
              if (ok && !disjoint) gpu.push(sumNs / 1e6);
            }
            resolve({ cpu, intervals, gpu, lastDrawSummary });
          }
        }
      };
    });
  }

  function avg(arr) { return arr.length ? +(arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(2) : null; }
  function pct(arr, p) {
    if (!arr.length) return null;
    const s = arr.slice().sort((a, b) => a - b);
    return +s[Math.min(s.length - 1, Math.floor(s.length * p))].toFixed(2);
  }

  try {
    await captureFrames(10, null);
    const whole = await captureFrames(30, null);
    const passes = {};
    if (cfg.wantPasses) {
      const passList = Object.keys(whole.lastDrawSummary?.progDraws || {});
      if ((whole.lastDrawSummary?.blits || 0) > 0) passList.push('blit');
      for (const pass of passList) {
        const r = await captureFrames(10, pass);
        if (r.gpu.length) passes[pass] = pct(r.gpu, 0.5);
      }
    }
    const sortedPasses = Object.fromEntries(Object.entries(passes).sort((a, b) => b[1] - a[1]));
    const gpuP50 = pct(whole.gpu, 0.5);
    return JSON.stringify({
      id: cfg.id,
      label: cfg.label,
      renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
      resolution: canvas.width + 'x' + canvas.height,
      gpuMs: { mean: avg(whole.gpu), p50: gpuP50, p95: pct(whole.gpu, 0.95) },
      cpuMs: { mean: avg(whole.cpu), p50: pct(whole.cpu, 0.5), p95: pct(whole.cpu, 0.95) },
      frameMs: { mean: avg(whole.intervals), p50: pct(whole.intervals, 0.5), p95: pct(whole.intervals, 0.95) },
      equivMaxFps: gpuP50 ? +(1000 / gpuP50).toFixed(1) : null,
      passesMs: sortedPasses,
      drawStats: whole.lastDrawSummary,
    });
  } finally {
    onFrameHook = null;
    gl.useProgram = origUseProgram;
    gl.drawElements = origDrawElements;
    gl.drawElementsInstanced = origDrawElementsInst;
    gl.drawArrays = origDrawArrays;
    gl.drawArraysInstanced = origDrawArraysInst;
    gl.blitFramebuffer = origBlit;
    window.requestAnimationFrame = origRaf;
  }
})()
EOF

run_cr_scene() {
  id="$1"
  label="$2"
  query="$3"
  width="$4"
  height="$5"
  want_passes="$6"
  shot_path="$7"

  AB_OPEN=1
  ab set viewport "$width" "$height" >/dev/null
  ab open "${BASE_URL}/${query}" >/dev/null
  ab eval --stdin < "$TMP_DIR/cr_wait.js" >/dev/null
  ab eval "new Promise(r => setTimeout(r, 350))" >/dev/null

  if [ -n "$shot_path" ]; then
    ab screenshot "$shot_path" >/dev/null
  fi

  if [ "$want_passes" = "1" ]; then
    wp_js="true"
  else
    wp_js="false"
  fi

  ab eval "window.__benchCfg = { id: '${id}', label: '${label}', wantPasses: ${wp_js} }; 'ok';" >/dev/null
  raw_out="$(ab eval --json --stdin < "$TMP_DIR/cr_measure.js")"
  printf '%s\n' "$raw_out" >> "$TMP_DIR/cr_raw.ndjson"
}

BENCH_QUERY="${BENCH_QUERY:-}"
SHOT_GAME=""
if [ -n "$SHOTS_PREFIX" ]; then
  SHOT_GAME="build/bench-${SHOTS_PREFIX}-game.png"
fi

run_cr_scene "game-1080p" "Gameplay" "${BENCH_QUERY}" 1920 1080 1 "$SHOT_GAME"
run_cr_scene "game-720p" "Gameplay" "${BENCH_QUERY}" 1280 720 0 ""

ab close >/dev/null 2>&1 || true
AB_OPEN=0

if [ "$CHROMIUM_ONLY" = "0" ]; then
  FF_PORT="$(/usr/bin/node -e 'const net = require("net"); const s = net.createServer(); s.listen(0, "127.0.0.1", () => { console.log(s.address().port); s.close(); });')"
  mkdir -p "$TMP_DIR/ff-profile"

  if [ "$DGPU" = "1" ]; then
    MOZ_ENABLE_WAYLAND=0 \
    /usr/bin/firefox --headless --no-remote --profile "$TMP_DIR/ff-profile" --remote-debugging-port "$FF_PORT" about:blank >/dev/null 2>&1 &
    FF_PID=$!
  else
    DRI_PRIME=pci-0000_00_02_0 \
    __GLX_VENDOR_LIBRARY_NAME=mesa \
    __EGL_VENDOR_LIBRARY_FILENAMES=/usr/share/glvnd/egl_vendor.d/50_mesa.json \
    VK_DRIVER_FILES=/usr/share/vulkan/icd.d/intel_icd.json \
    MOZ_ENABLE_WAYLAND=0 \
    /usr/bin/firefox --headless --no-remote --profile "$TMP_DIR/ff-profile" --remote-debugging-port "$FF_PORT" about:blank >/dev/null 2>&1 &
    FF_PID=$!
  fi

  cat <<'EOF' > "$TMP_DIR/ff_bench.mjs"
import fs from 'node:fs';

const port = process.argv[2];
const baseUrl = process.argv[3];
const outPath = process.argv[4];

async function connect(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = null;
  while (Date.now() < deadline) {
    try {
      const ws = new WebSocket(url);
      await new Promise((resolve, reject) => {
        ws.onopen = resolve;
        ws.onerror = () => reject(new Error('WebSocket connect failed'));
      });
      return ws;
    } catch (err) {
      lastErr = err;
      await new Promise(r => setTimeout(r, 150));
    }
  }
  throw lastErr || new Error('Timed out connecting to Firefox WebDriver BiDi');
}

const ws = await connect(`ws://127.0.0.1:${port}/session`, 20000);
let nextId = 1;
const pending = new Map();
ws.onmessage = e => {
  const msg = JSON.parse(e.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.type === 'error') reject(new Error(`${msg.error}: ${msg.message}`));
    else resolve(msg.result);
  }
};

function send(method, params = {}) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

await send('session.new', { capabilities: {} });
const tree = await send('browsingContext.getTree', {});
const ctx = tree.contexts[0].context;

const scenes = [
  { id: 'game-1080p', label: 'Gameplay', query: '', w: 1920, h: 1080 },
  { id: 'game-720p', label: 'Gameplay', query: '', w: 1280, h: 720 },
];

const results = [];
for (const sc of scenes) {
  await send('browsingContext.setViewport', { context: ctx, viewport: { width: sc.w, height: sc.h }, devicePixelRatio: 1 });
  await send('browsingContext.navigate', { context: ctx, url: `${baseUrl}/${sc.query}`, wait: 'complete' });
  const expr = `(() => new Promise((resolve, reject) => {
    const cfg = ${JSON.stringify(sc)};
    const deadline = performance.now() + 25000;
    function waitReady() {
      const prob = document.getElementById('problem');
      if (prob && prob.textContent && prob.textContent.trim()) {
        reject(new Error('App error: ' + prob.textContent.trim()));
        return;
      }
      if (window.__yendor && window.__yendor.ready) {
        setTimeout(startBench, 350);
        return;
      }
      if (performance.now() > deadline) {
        reject(new Error('Timed out waiting for Yendor in Firefox'));
        return;
      }
      setTimeout(waitReady, 100);
    }
    function startBench() {
      const c = document.getElementById('view');
      const gl = c.getContext('webgl2');
      if (!gl) { reject(new Error('WebGL2 unavailable in Firefox')); return; }
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      const renderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
      const origDE = gl.drawElements.bind(gl);
      const origDEI = gl.drawElementsInstanced.bind(gl);
      const origDA = gl.drawArrays.bind(gl);
      const origDAI = gl.drawArraysInstanced.bind(gl);
      let drawsSinceLast = 0;
      gl.drawElements = function(...a) { drawsSinceLast++; return origDE(...a); };
      gl.drawElementsInstanced = function(...a) { drawsSinceLast++; return origDEI(...a); };
      gl.drawArrays = function(...a) { drawsSinceLast++; return origDA(...a); };
      gl.drawArraysInstanced = function(...a) { drawsSinceLast++; return origDAI(...a); };

      const times = [];
      let warmup = 0;
      let idle = 0;
      let last = 0;
      let measureStart = 0;

      function restore() {
        gl.drawElements = origDE;
        gl.drawElementsInstanced = origDEI;
        gl.drawArrays = origDA;
        gl.drawArraysInstanced = origDAI;
      }

      function step(now) {
        const drew = drawsSinceLast > 0;
        drawsSinceLast = 0;
        if (warmup < 10) {
          if (drew) {
            warmup++;
            idle = 0;
          } else {
            idle++;
            if (idle > 120) {
              restore();
              reject(new Error('No WebGL draws in Firefox for ' + cfg.id));
              return;
            }
          }
          if (warmup === 10) {
            measureStart = now;
            last = now;
          }
          requestAnimationFrame(step);
          return;
        }
        if (drew) {
          if (last > 0) times.push(now - last);
          last = now;
          idle = 0;
        } else {
          idle++;
          if (idle > 120) {
            restore();
            reject(new Error('WebGL draws stalled in Firefox for ' + cfg.id));
            return;
          }
        }
        if (now - measureStart < 3500 || times.length < 15) {
          requestAnimationFrame(step);
          return;
        }
        restore();
        const s = times.slice().sort((a, b) => a - b);
        const mean = +(times.reduce((a, b) => a + b, 0) / times.length).toFixed(2);
        const p50 = +s[Math.floor(s.length * 0.5)].toFixed(2);
        const p95 = +s[Math.min(s.length - 1, Math.floor(s.length * 0.95))].toFixed(2);
        resolve(JSON.stringify({
          id: cfg.id,
          label: cfg.label,
          renderer,
          resolution: c.width + 'x' + c.height,
          fps: +(1000 / mean).toFixed(1),
          frameMs: { mean, p50, p95 },
          samples: times.length,
        }));
      }
      requestAnimationFrame(step);
    }
    waitReady();
  }))()`;

  const res = await send('script.evaluate', {
    expression: expr,
    target: { context: ctx },
    awaitPromise: true,
  });
  if (res.type === 'exception') {
    throw new Error(`Firefox exception on ${sc.id}: ${res.exceptionDetails?.text || JSON.stringify(res)}`);
  }
  results.push(JSON.parse(res.result.value));
}

fs.writeFileSync(outPath, JSON.stringify(results));
await send('session.end', {});
ws.close();
EOF

  /usr/bin/node "$TMP_DIR/ff_bench.mjs" "$FF_PORT" "$BASE_URL" "$TMP_DIR/ff_results.json"
  kill "$FF_PID" 2>/dev/null || true
  wait "$FF_PID" 2>/dev/null || true
  FF_PID=""
fi

cat <<'EOF' > "$TMP_DIR/report.mjs"
import fs from 'node:fs';

const crPath = process.argv[2];
const ffPath = process.argv[3];
const dgpu = process.argv[4] === '1';
const chromiumOnly = process.argv[5] === '1';
const shotsPrefix = process.argv[6] || '';
const baseUrl = process.argv[7];

const crRows = fs.readFileSync(crPath, 'utf8')
  .trim()
  .split('\n')
  .filter(Boolean)
  .map(line => {
    const outer = JSON.parse(line);
    if (outer && outer.success === false) {
      throw new Error('Chromium eval failed: ' + (outer.error || line));
    }
    const payload = outer && outer.data && typeof outer.data.result === 'string'
      ? outer.data.result
      : outer;
    return typeof payload === 'string' ? JSON.parse(payload) : payload;
  });

const ffRows = (!chromiumOnly && fs.existsSync(ffPath))
  ? JSON.parse(fs.readFileSync(ffPath, 'utf8'))
  : [];

const ffById = new Map(ffRows.map(r => [r.id, r]));

const crRenderer = crRows[0]?.renderer || 'unknown';
const ffRenderer = ffRows[0]?.renderer || null;

const intelRe = /Intel.*770|UHD.*770|ADL-S/i;
const ffIntelRe = /Intel/i;
if (!dgpu) {
  if (!intelRe.test(crRenderer)) {
    console.error(`Expected Intel UHD 770 in Chromium UNMASKED_RENDERER_WEBGL, got: ${crRenderer}`);
    process.exit(1);
  }
  if (ffRenderer && !ffIntelRe.test(ffRenderer)) {
    console.error(`Expected Intel GPU in Firefox UNMASKED_RENDERER_WEBGL, got: ${ffRenderer}`);
    process.exit(1);
  }
}

const padR = (s, n) => String(s).padEnd(n, ' ');
const padL = (s, n) => String(s).padStart(n, ' ');
const fmtMs = v => (v === null || v === undefined) ? '-' : v.toFixed(2);
const fmtNum = v => (v === null || v === undefined) ? '-' : v.toLocaleString('en-US');

console.log(`Yendor Benchmark (${dgpu ? 'NVIDIA dGPU' : 'Intel UHD 770 iGPU'})  base=${baseUrl}`);
console.log(`Chromium renderer: ${crRenderer}`);
if (ffRenderer) console.log(`Firefox  renderer: ${ffRenderer}`);
console.log('');

const header = chromiumOnly
  ? [
      padR('Scene', 20),
      padR('Res', 10),
      padL('Cr GPU p50/p95', 16),
      padL('Cr CPU p50', 11),
      padL('Cr ~FPS', 8),
      padL('Draws', 6),
      padL('Tris', 9),
    ].join('  ')
  : [
      padR('Scene', 20),
      padR('Res', 10),
      padL('Cr GPU p50/p95', 16),
      padL('Cr CPU p50', 11),
      padL('Cr ~FPS', 8),
      padL('Draws', 6),
      padL('Tris', 9),
      padL('FF ms p50/p95', 15),
      padL('FF FPS', 7),
    ].join('  ');

console.log(header);
console.log('-'.repeat(header.length));

for (const cr of crRows) {
  const ff = ffById.get(cr.id);
  const crGpu = `${fmtMs(cr.gpuMs.p50)}/${fmtMs(cr.gpuMs.p95)}ms`;
  const crCpu = `${fmtMs(cr.cpuMs.p50)}ms`;
  const crFps = cr.equivMaxFps !== null ? cr.equivMaxFps.toFixed(1) : '-';
  const cols = [
    padR(cr.label, 20),
    padR(cr.resolution, 10),
    padL(crGpu, 16),
    padL(crCpu, 11),
    padL(crFps, 8),
    padL(fmtNum(cr.drawStats?.draws), 6),
    padL(fmtNum(cr.drawStats?.tris), 9),
  ];
  if (!chromiumOnly) {
    const ffMs = ff ? `${fmtMs(ff.frameMs.p50)}/${fmtMs(ff.frameMs.p95)}ms` : '-';
    const ffFps = ff ? ff.fps.toFixed(1) : '-';
    cols.push(padL(ffMs, 15));
    cols.push(padL(ffFps, 7));
  }
  console.log(cols.join('  '));
}

console.log('');
console.log('Per-pass GPU breakdown (Chromium 1080p, p50 ms):');
for (const cr of crRows) {
  const entries = Object.entries(cr.passesMs || {});
  if (!entries.length) continue;
  const total = cr.gpuMs.p50 || 0;
  console.log(`  ${cr.label} (${cr.resolution})  whole=${fmtMs(total)}ms  draws=${fmtNum(cr.drawStats?.draws)}  tris=${fmtNum(cr.drawStats?.tris)}`);
  for (const [name, ms] of entries) {
    const share = total > 0 ? `${((ms / total) * 100).toFixed(1)}%` : '-';
    const d = name === 'blit' ? (cr.drawStats?.blits || 0) : (cr.drawStats?.progDraws?.[name] || 0);
    const t = name === 'blit' ? 0 : (cr.drawStats?.progTris?.[name] || 0);
    console.log(`    ${padR(name, 16)} ${padL(fmtMs(ms) + 'ms', 9)} ${padL(share, 6)}  draws=${padL(d, 3)}  tris=${padL(fmtNum(t), 9)}`);
  }
}

if (shotsPrefix) {
  console.log('');
  console.log('Screenshots:');
  console.log(`  build/bench-${shotsPrefix}-game.png`);
}
EOF

/usr/bin/node "$TMP_DIR/report.mjs" \
  "$TMP_DIR/cr_raw.ndjson" \
  "$TMP_DIR/ff_results.json" \
  "$DGPU" \
  "$CHROMIUM_ONLY" \
  "$SHOTS_PREFIX" \
  "$BASE_URL"
