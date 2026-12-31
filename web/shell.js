import { createGpuShell } from './gpu.js';
import { loadGlb } from './glb.js';
import { createAudioShell } from './audio.js';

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

export async function bootGame(config) {
  const {
    wasmUrl,
    ffiPrefix = 'game',
    manifestUrl = null,
    fontUrl = null,
    audioCues = [],
    audioOptions = {},
    shaders = {},
    onInit = null,
    assetOptions = null,
    onFrame = null,
    persistence = null,
    debugHooks = null,
    canvasId = 'view',
    problemId = 'problem',
    globalName = '__gota',
  } = config || {};

  if (!wasmUrl) throw new Error('bootGame requires wasmUrl.');

  const canvas = document.getElementById(canvasId);
  const problemEl = document.getElementById(problemId);
  if (!canvas) throw new Error(`Canvas element #${canvasId} not found.`);

  function fail(err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (problemEl) {
      problemEl.textContent = msg;
      problemEl.hidden = false;
    }
    console.error(err);
  }

  function clearProblem() {
    if (problemEl) {
      problemEl.textContent = '';
      problemEl.hidden = true;
    }
  }

  try {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2 context unavailable.');

    const resp = await fetch(wasmUrl);
    if (!resp.ok) throw new Error(`Loading ${wasmUrl} failed (${resp.status}).`);
    const { instance } = await WebAssembly.instantiate(await resp.arrayBuffer(), {});
    const blood = instance.exports;
    blood.__wasm_call_ctors?.();

    const fn = name => {
      const full = `${ffiPrefix}_${name}`;
      if (typeof blood[full] !== 'function') {
        throw new Error(`WASM module misses required export ${full}.`);
      }
      return blood[full];
    };

    const optFn = name => {
      const full = `${ffiPrefix}_${name}`;
      return typeof blood[full] === 'function' ? blood[full] : null;
    };

    const fnStateBytes = fn('state_bytes');
    const fnCmdCap = fn('cmd_capacity');
    const fnDataCap = fn('data_capacity');
    const fnIdxCap = fn('idx_capacity');
    const fnInit = fn('init');
    const fnStep = fn('step');
    const fnResetGpu = optFn('reset_gpu_uploads');
    const fnInputKey = optFn('input_key');
    const fnInputPointer = optFn('input_pointer');

    const stateBytes = fnStateBytes() >>> 0;
    const cmdCap = fnCmdCap() >>> 0;
    const dataCap = fnDataCap() >>> 0;
    const idxCap = fnIdxCap() >>> 0;

    const statePtr = blood.blood_alloc(stateBytes, 16) >>> 0;
    const cmdPtr = blood.blood_alloc(cmdCap * 4, 16) >>> 0;
    const dataPtr = blood.blood_alloc(dataCap * 4, 16) >>> 0;
    const idxPtr = blood.blood_alloc(idxCap * 4, 16) >>> 0;
    if (!statePtr || !cmdPtr || !dataPtr || !idxPtr) {
      throw new Error('Allocating WASM buffers failed.');
    }

    fnInit(statePtr);

    if (persistence && typeof persistence.load === 'function') {
      try {
        persistence.load(blood, statePtr);
      } catch {}
    }

    onInit?.({ blood, statePtr, canvas });

    const audio = createAudioShell(audioCues, audioOptions);
    let gpu = createGpuShell(gl, canvas, audio, shaders);
    let contextLost = false;

    async function loadAllAssets(targetGpu) {
      if (fontUrl) {
        const fontResp = await fetch(fontUrl);
        if (!fontResp.ok) throw new Error(`Loading ${fontUrl} failed (${fontResp.status}).`);
        const fontBitmap = await createImageBitmap(await fontResp.blob(), {
          imageOrientation: 'none',
          colorSpaceConversion: 'none',
        });
        targetGpu.setTextureImage(0, fontBitmap, 3);
        fontBitmap.close();
      }
      if (manifestUrl) {
        const manifestResp = await fetch(manifestUrl);
        if (!manifestResp.ok) throw new Error(`Loading ${manifestUrl} failed (${manifestResp.status}).`);
        const manifest = await manifestResp.json();
        const failures = [];
        await Promise.all(manifest.map(async entry => {
          try {
            const loadOpts = typeof assetOptions === 'function'
              ? assetOptions(entry)
              : { doubleSided: entry.doubleSided ?? false };
            const asset = await loadGlb(
              gl,
              entry.path,
              targetGpu.fallbacks,
              targetGpu.instanceVbo,
              loadOpts,
            );
            targetGpu.setAsset(entry.id, asset);
          } catch (err) {
            failures.push(`${entry.path}: ${err instanceof Error ? err.message : String(err)}`);
          }
        }));
        if (failures.length > 0) {
          throw new Error(`Failed to load ${failures.length} asset(s): ${failures[0]}`);
        }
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
        gpu = createGpuShell(gl, canvas, audio, shaders);
        await loadAllAssets(gpu);
        fnResetGpu?.(statePtr);
        if (window[globalName]) window[globalName].assetsLoaded = gpu.getAssetCount();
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
      fnInputKey?.(statePtr, code, keyMods(e), 1, e.repeat ? 1 : 0);
    });

    window.addEventListener('keyup', e => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      const code = mapKeyCode(e.key);
      if (!code) return;
      fnInputKey?.(statePtr, code, keyMods(e), 0, 0);
    });

    canvas.addEventListener('pointermove', e => {
      const [x, y] = pointerCoords(e);
      fnInputPointer?.(statePtr, 1, x, y, e.button || 0, 0);
    });

    canvas.addEventListener('pointerdown', e => {
      audio.unlock();
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {}
      const [x, y] = pointerCoords(e);
      fnInputPointer?.(statePtr, 2, x, y, e.button || 0, 0);
    });

    canvas.addEventListener('pointerup', e => {
      const [x, y] = pointerCoords(e);
      fnInputPointer?.(statePtr, 3, x, y, e.button || 0, 0);
    });

    canvas.addEventListener('wheel', e => {
      e.preventDefault();
      const [x, y] = pointerCoords(e);
      fnInputPointer?.(statePtr, 4, x, y, 0, e.deltaY || 0);
    }, { passive: false });

    canvas.addEventListener('contextmenu', e => e.preventDefault());

    const api = {
      ready: true,
      assetsLoaded: gpu.getAssetCount(),
      audioStats: () => audio.stats(),
      key(code, mods = 0, down = 1, repeat = 0) {
        fnInputKey?.(statePtr, code >>> 0, mods >>> 0, down ? 1 : 0, repeat ? 1 : 0);
      },
      pointer(kind, x, y, button = 0, wheel = 0) {
        fnInputPointer?.(statePtr, kind >>> 0, x, y, button >>> 0, wheel);
      },
    };
    if (typeof debugHooks === 'function') {
      Object.assign(api, debugHooks({ blood, statePtr, gpu, audio, canvas }) || {});
    }
    window[globalName] = api;

    let lastTime = performance.now();

    function frame(now) {
      const dt = Math.min(0.1, Math.max(0, (now - lastTime) / 1000));
      lastTime = now;
      if (!contextLost) {
        resize();
        const written = Math.min(
          cmdCap,
          fnStep(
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
        if (persistence && typeof persistence.isDirty === 'function' && persistence.isDirty(blood, statePtr)) {
          try {
            persistence.save?.(blood, statePtr);
          } catch {}
        }
        syncViews();
        gpu.execute(cmdView, written, dataView, idxView);
        onFrame?.({ dt, blood, statePtr, gpu, audio, canvas });
      }
      requestAnimationFrame(frame);
    }

    requestAnimationFrame(frame);
    return api;
  } catch (err) {
    fail(err);
    throw err;
  }
}
