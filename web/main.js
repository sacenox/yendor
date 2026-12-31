import { createGpuShell } from './gpu.js';
import { loadGlb } from './glb.js';
import { createAudioShell } from './audio.js';

const SCORES_KEY = 'yendor_scores_v1';
const SCORE_INTS = 50;

const SPECIAL_KEYS = {
  ArrowUp: 256,
  ArrowDown: 257,
  ArrowLeft: 258,
  ArrowRight: 259,
  Enter: 260,
  Escape: 261,
  Tab: 262,
  Backspace: 263,
};

const PREVENT_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  ' ',
  'Tab',
  '/',
  "'",
  'Backspace',
]);

const canvas = document.getElementById('view');
const problemEl = document.getElementById('problem');

function fail(err) {
  problemEl.textContent = err instanceof Error ? err.message : String(err);
  problemEl.hidden = false;
}

function clearProblem() {
  problemEl.textContent = '';
  problemEl.hidden = true;
}

const DOUBLE_SIDED_ASSETS = new Set([
  'wanderer',
  'monsters-phantom',
  'monsters-early-bat',
  'monsters-early-kestrel',
  'monsters-dragon',
  'monsters-deep-griffin',
  'monsters-late-flytrap',
  'monsters-late-nymph',
  'monsters-late-wraith',
  'monsters-deep-vampire',
  'rip-monolith',
]);

function mapKeyCode(key) {
  if (key.length === 1) {
    const c = key.charCodeAt(0);
    if (c >= 32 && c <= 126) return c;
    return 0;
  }
  return SPECIAL_KEYS[key] || 0;
}

function keyMods(e) {
  return (e.shiftKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.altKey ? 4 : 0);
}

async function boot() {
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('WebGL2 context unavailable.');

  const resp = await fetch('yendor.wasm');
  if (!resp.ok) throw new Error(`Loading yendor.wasm failed (${resp.status}). Run scripts/build.sh.`);
  const { instance } = await WebAssembly.instantiate(await resp.arrayBuffer(), {});
  const blood = instance.exports;
  blood.__wasm_call_ctors?.();

  const stateBytes = blood.yendor_state_bytes() >>> 0;
  const cmdCap = blood.yendor_cmd_capacity() >>> 0;
  const dataCap = blood.yendor_data_capacity() >>> 0;
  const idxCap = blood.yendor_idx_capacity() >>> 0;

  const statePtr = blood.blood_alloc(stateBytes, 16) >>> 0;
  const cmdPtr = blood.blood_alloc(cmdCap * 4, 16) >>> 0;
  const dataPtr = blood.blood_alloc(dataCap * 4, 16) >>> 0;
  const idxPtr = blood.blood_alloc(idxCap * 4, 16) >>> 0;
  const scorePtr = blood.blood_alloc(SCORE_INTS * 4, 16) >>> 0;
  if (!statePtr || !cmdPtr || !dataPtr || !idxPtr || !scorePtr) {
    throw new Error('Allocating WASM buffers failed.');
  }

  blood.yendor_init(statePtr);

  function loadPersistedScores() {
    try {
      const raw = localStorage.getItem(SCORES_KEY);
      if (!raw) return;
      const arr = JSON.parse(raw);
      if (!Array.isArray(arr) || arr.length === 0) return;
      const view = new Int32Array(blood.memory.buffer, scorePtr, SCORE_INTS);
      const count = Math.min(SCORE_INTS, arr.length);
      for (let i = 0; i < count; i++) view[i] = arr[i] | 0;
      blood.yendor_scores_import(statePtr, scorePtr, SCORE_INTS, count >>> 0);
    } catch {}
  }

  function savePersistedScores() {
    try {
      const written = blood.yendor_scores_export(statePtr, scorePtr, SCORE_INTS) >>> 0;
      const view = new Int32Array(blood.memory.buffer, scorePtr, written);
      localStorage.setItem(SCORES_KEY, JSON.stringify(Array.from(view)));
    } catch {}
  }

  loadPersistedScores();

  const params = new URLSearchParams(window.location.search);
  const querySeed = parseInt(params.get('seed') || '0', 10) || 0;
  const queryShot = params.get('shot');
  if (queryShot !== null && queryShot !== '') {
    const presetId = parseInt(queryShot, 10) || 0;
    blood.yendor_debug_preset(statePtr, presetId >>> 0, querySeed >>> 0);
  } else if (querySeed > 0) {
    blood.yendor_debug_preset(statePtr, 0, querySeed >>> 0);
  }

  const audio = createAudioShell();
  let gpu = createGpuShell(gl, canvas, audio);
  let contextLost = false;

  async function loadAllAssets(targetGpu) {
    const [manifestResp, fontResp] = await Promise.all([
      fetch('models/manifest.json'),
      fetch('textures/font-sdf.png'),
    ]);
    if (!fontResp.ok) {
      throw new Error(`Loading textures/font-sdf.png failed (${fontResp.status}).`);
    }
    if (!manifestResp.ok) {
      throw new Error(`Loading models/manifest.json failed (${manifestResp.status}).`);
    }
    const fontBitmap = await createImageBitmap(await fontResp.blob(), {
      imageOrientation: 'none',
      colorSpaceConversion: 'none',
    });
    targetGpu.setTextureImage(0, fontBitmap, 3);
    fontBitmap.close();

    const manifest = await manifestResp.json();
    const failures = [];
    await Promise.all(manifest.map(async entry => {
      try {
        const allowDs = DOUBLE_SIDED_ASSETS.has(entry.name);
        const asset = await loadGlb(gl, entry.path, targetGpu.fallbacks, targetGpu.instanceVbo, allowDs);
        targetGpu.setAsset(entry.id, asset);
      } catch (err) {
        failures.push(`${entry.path}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }));
    if (failures.length > 0) {
      throw new Error(`Failed to load ${failures.length} asset(s): ${failures[0]}`);
    }
  }

  await loadAllAssets(gpu);

  canvas.addEventListener('webglcontextlost', e => {
    e.preventDefault();
    contextLost = true;
    fail('WebGL2 graphics context lost. Attempting recovery...');
  });

  canvas.addEventListener('webglcontextrestored', async () => {
    try {
      gpu = createGpuShell(gl, canvas, audio);
      await loadAllAssets(gpu);
      blood.yendor_reset_gpu_uploads(statePtr);
      window.__yendor.assetsLoaded = gpu.getAssetCount();
      contextLost = false;
      clearProblem();
    } catch (err) {
      fail(err);
    }
  });

  let memBuf = null;
  let memLen = 0;
  let cmdView = null;
  let dataView = null;
  let idxView = null;

  function syncViews() {
    const buf = blood.memory.buffer;
    if (buf !== memBuf || buf.byteLength !== memLen) {
      memBuf = buf;
      memLen = buf.byteLength;
      cmdView = new Uint32Array(buf, cmdPtr, cmdCap);
      dataView = new Float32Array(buf, dataPtr, dataCap);
      idxView = new Uint32Array(buf, idxPtr, idxCap);
    }
  }

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  }

  function pointerCoords(e) {
    const rect = canvas.getBoundingClientRect();
    const rw = rect.width || 1;
    const rh = rect.height || 1;
    return [
      (e.clientX - rect.left) * (canvas.width / rw),
      (e.clientY - rect.top) * (canvas.height / rh),
    ];
  }

  window.addEventListener('keydown', e => {
    audio.unlock();
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const code = mapKeyCode(e.key);
    if (!code) return;
    if (PREVENT_KEYS.has(e.key)) e.preventDefault();
    blood.yendor_input_key(statePtr, code, keyMods(e), 1, e.repeat ? 1 : 0);
  });

  window.addEventListener('keyup', e => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const code = mapKeyCode(e.key);
    if (!code) return;
    blood.yendor_input_key(statePtr, code, keyMods(e), 0, 0);
  });

  canvas.addEventListener('pointermove', e => {
    const [x, y] = pointerCoords(e);
    blood.yendor_input_pointer(statePtr, 1, x, y, e.button || 0, 0);
  });

  canvas.addEventListener('pointerdown', e => {
    audio.unlock();
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {}
    const [x, y] = pointerCoords(e);
    blood.yendor_input_pointer(statePtr, 2, x, y, e.button || 0, 0);
  });

  canvas.addEventListener('pointerup', e => {
    const [x, y] = pointerCoords(e);
    blood.yendor_input_pointer(statePtr, 3, x, y, e.button || 0, 0);
  });

  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    const [x, y] = pointerCoords(e);
    blood.yendor_input_pointer(statePtr, 4, x, y, 0, e.deltaY || 0);
  }, { passive: false });

  canvas.addEventListener('contextmenu', e => e.preventDefault());

  window.__yendor = {
    ready: true,
    assetsLoaded: gpu.getAssetCount(),
    key(code, mods = 0, down = 1, repeat = 0) {
      blood.yendor_input_key(statePtr, code >>> 0, mods >>> 0, down ? 1 : 0, repeat ? 1 : 0);
    },
    pointer(kind, x, y, button = 0, wheel = 0) {
      blood.yendor_input_pointer(statePtr, kind >>> 0, x, y, button >>> 0, wheel);
    },
    preset(id, seed = 4207) {
      blood.yendor_debug_preset(statePtr, id >>> 0, seed >>> 0);
    },
  };

  let lastTime = performance.now();

  function frame(now) {
    const dt = Math.min(0.1, Math.max(0, (now - lastTime) / 1000));
    lastTime = now;
    if (!contextLost) {
      resize();
      const written = Math.min(
        cmdCap,
        blood.yendor_step(
          statePtr,
          dt,
          canvas.width,
          canvas.height,
          cmdPtr,
          cmdCap,
          dataPtr,
          dataCap,
          idxPtr,
          idxCap,
        ) >>> 0,
      );
      if (blood.yendor_scores_dirty(statePtr) >>> 0) {
        savePersistedScores();
      }
      syncViews();
      gpu.execute(cmdView, written, dataView, idxView);
    }
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
}

boot().catch(fail);
