import { createGpuShell } from './gpu.js';
import { loadGlb } from './glb.js';
import { createAudioShell } from './audio.js';
import { createNetShell } from './net.js';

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

const SCANCODE_BITS = {
  KeyW: 1 << 0,
  KeyA: 1 << 1,
  KeyS: 1 << 2,
  KeyD: 1 << 3,
  ArrowUp: 1 << 4,
  ArrowDown: 1 << 5,
  ArrowLeft: 1 << 6,
  ArrowRight: 1 << 7,
  Space: 1 << 8,
  ShiftLeft: 1 << 9,
  ShiftRight: 1 << 9,
  KeyE: 1 << 10,
  KeyR: 1 << 11,
  KeyQ: 1 << 12,
  Tab: 1 << 13,
  Escape: 1 << 14,
  Enter: 1 << 15,
  KeyM: 1 << 16,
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

function normalizeTextures(textures) {
  if (!textures) return [];
  if (Array.isArray(textures)) return textures;
  if (typeof textures === 'object') {
    return Object.entries(textures).map(([key, val]) => {
      const id = Number(key);
      return typeof val === 'string' ? { id, url: val } : { id, ...val };
    });
  }
  return [];
}

const SHADER_HOOK_FILES = [
  ['worldCustomFs', 'world_custom.glsl'],
  ['glbPreSampleFs', 'glb_pre_sample.glsl'],
  ['glbCustomFs', 'glb_custom.glsl'],
  ['postPbrHook', 'post_pbr.glsl'],
  ['postProcessFs', 'post_process.glsl'],
  ['sprite2dCustomFs', 'sprite2d_custom.glsl'],
];

async function resolveShaders(shaders, shadersDir, shaderUrls) {
  const out = {};
  const tasks = [];
  if (typeof shadersDir === 'string' && shadersDir.length > 0) {
    const base = shadersDir.replace(/\/+$/, '');
    for (const [key, file] of SHADER_HOOK_FILES) {
      if ((shaders && shaders[key]) || (shaderUrls && shaderUrls[key])) continue;
      tasks.push((async () => {
        const resp = await fetch(`${base}/${file}`);
        if (resp.ok) out[key] = await resp.text();
        else if (resp.status !== 404) throw new Error(`Loading ${base}/${file} failed (${resp.status}).`);
      })());
    }
  }
  if (shaderUrls && typeof shaderUrls === 'object') {
    for (const [key, url] of Object.entries(shaderUrls)) {
      if (!url || (shaders && shaders[key])) continue;
      tasks.push((async () => {
        const resp = await fetch(url);
        if (!resp.ok) throw new Error(`Loading ${url} failed (${resp.status}).`);
        out[key] = await resp.text();
      })());
    }
  }
  if (tasks.length > 0) await Promise.all(tasks);
  return { ...out, ...(shaders || {}) };
}

export async function bootGame(config) {
  const {
    wasmUrl,
    ffiPrefix = 'game',
    manifestUrl = null,
    fontUrl = null,
    textures = null,
    audioCues = [],
    audioOptions = {},
    shaders = {},
    shadersDir = null,
    shaderUrls = null,
    mode2d = false,
    pointerLock = false,
    wantsPointerLock = null,
    net = null,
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
    const fnInputScancode = optFn('input_scancode');
    const fnInputLook = optFn('input_look');
    const fnInputPointerLock = optFn('input_pointer_lock');
    const fnInputGamepad = optFn('input_gamepad');
    const fnWantsPointerLock = optFn('wants_pointer_lock');
    const fnNetInCap = optFn('net_in_capacity');
    const fnNetOutCap = optFn('net_out_capacity');
    const fnNetApply = optFn('net_apply');
    const fnNetDrain = optFn('net_drain');

    function shouldLockPointer() {
      if (typeof wantsPointerLock === 'function') {
        return Boolean(wantsPointerLock(blood, statePtr));
      }
      if (!pointerLock) return false;
      if (typeof blood.gota_wants_pointer_lock === 'function') {
        return Boolean(blood.gota_wants_pointer_lock(statePtr));
      }
      if (fnWantsPointerLock) {
        return Boolean(fnWantsPointerLock(statePtr));
      }
      return true;
    }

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

    const hasNetExports = Boolean(fnNetApply && fnNetDrain);
    const netEnabled = net !== false && (Boolean(net) || hasNetExports);
    const netShell = netEnabled && hasNetExports ? createNetShell(typeof net === 'object' ? net : {}) : null;
    const netInCap = netShell ? (fnNetInCap ? fnNetInCap() >>> 0 : 24576) : 0;
    const netOutCap = netShell ? (fnNetOutCap ? fnNetOutCap() >>> 0 : 24576) : 0;
    const netInPtr = netShell ? (blood.blood_alloc(netInCap, 16) >>> 0) : 0;
    const netOutPtr = netShell ? (blood.blood_alloc(netOutCap, 16) >>> 0) : 0;
    if (netShell && (!netInPtr || !netOutPtr)) {
      throw new Error('Allocating WASM network buffers failed.');
    }

    fnInit(statePtr);

    if (persistence && typeof persistence.load === 'function') {
      try {
        persistence.load(blood, statePtr);
      } catch {}
    }

    onInit?.({ blood, statePtr, canvas });

    const resolvedShaders = await resolveShaders(shaders, shadersDir, shaderUrls);
    const audio = createAudioShell(audioCues, audioOptions);
    let gpu = createGpuShell(gl, canvas, audio, resolvedShaders, { mode2d });
    let contextLost = false;

    const textureEntries = normalizeTextures(textures);

    async function loadAllAssets(targetGpu) {
      const tasks = [];
      if (fontUrl) {
        tasks.push((async () => {
          const fontResp = await fetch(fontUrl);
          if (!fontResp.ok) throw new Error(`Loading ${fontUrl} failed (${fontResp.status}).`);
          const fontBitmap = await createImageBitmap(await fontResp.blob(), {
            imageOrientation: 'none',
            colorSpaceConversion: 'none',
          });
          targetGpu.setTextureImage(0, fontBitmap, 3);
          fontBitmap.close();
        })());
      }
      if (textureEntries.length > 0) {
        tasks.push((async () => {
          const failures = [];
          await Promise.all(textureEntries.map(async entry => {
            try {
              const id = Number(entry?.id);
              const url = entry?.url;
              if (!Number.isInteger(id) || id < 1 || id >= 32) {
                throw new Error(`Invalid texture id ${entry?.id} (expected integer 1..31).`);
              }
              if (typeof url !== 'string' || url.length === 0) {
                throw new Error(`Texture ${id} requires a non-empty url.`);
              }
              const texResp = await fetch(url);
              if (!texResp.ok) throw new Error(`HTTP ${texResp.status}`);
              const premul = entry.premultiplyAlpha !== false && !entry.normal;
              const bitmap = await createImageBitmap(await texResp.blob(), {
                imageOrientation: 'none',
                colorSpaceConversion: 'none',
                premultiplyAlpha: premul ? 'premultiply' : 'none',
              });
              targetGpu.setTextureImage(id, bitmap, 2, {
                filter: entry.filter,
                wrap: entry.wrap,
                srgb: entry.srgb,
                normal: entry.normal,
                premultiplyAlpha: premul,
                alreadyPremultiplied: premul,
                fixAlphaEdges: entry.fixAlphaEdges,
              });
              bitmap.close();
            } catch (err) {
              failures.push(`${entry?.url ?? entry?.id}: ${err instanceof Error ? err.message : String(err)}`);
            }
          }));
          if (failures.length > 0) {
            throw new Error(`Failed to load ${failures.length} texture(s): ${failures[0]}`);
          }
        })());
      }
      if (manifestUrl) {
        tasks.push((async () => {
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
        })());
      }
      await Promise.all(tasks);
    }

    await loadAllAssets(gpu);

    canvas.addEventListener('webglcontextlost', e => {
      e.preventDefault();
      contextLost = true;
      fail('WebGL2 graphics context lost. Attempting recovery...');
    });

    canvas.addEventListener('webglcontextrestored', async () => {
      try {
        gpu = createGpuShell(gl, canvas, audio, resolvedShaders, { mode2d });
        await loadAllAssets(gpu);
        fnResetGpu?.(statePtr);
        if (window[globalName]) {
          window[globalName].assetsLoaded = gpu.getAssetCount();
          window[globalName].texturesLoaded = gpu.getTextureCount();
        }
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
    let netInView = null;
    let netOutView = null;

    function syncViews() {
      const buf = blood.memory.buffer;
      if (buf !== memBuf || buf.byteLength !== memLen) {
        memBuf = buf;
        memLen = buf.byteLength;
        cmdView = new Uint32Array(buf, cmdPtr, cmdCap);
        dataView = new Float32Array(buf, dataPtr, dataCap);
        idxView = new Uint32Array(buf, idxPtr, idxCap);
        if (netShell) {
          netInView = new Uint8Array(buf, netInPtr, netInCap);
          netOutView = new Uint8Array(buf, netOutPtr, netOutCap);
        }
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
      const scanBit = SCANCODE_BITS[e.code] || 0;
      if (scanBit) {
        if (PREVENT_KEYS.has(e.key) || e.code === 'Space') e.preventDefault();
        fnInputScancode?.(statePtr, scanBit, 1);
      }
      const code = mapKeyCode(e.key);
      if (!code) return;
      if (PREVENT_KEYS.has(e.key)) e.preventDefault();
      fnInputKey?.(statePtr, code, keyMods(e), 1, e.repeat ? 1 : 0);
    });

    window.addEventListener('keyup', e => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      const scanBit = SCANCODE_BITS[e.code] || 0;
      if (scanBit) {
        fnInputScancode?.(statePtr, scanBit, 0);
      }
      const code = mapKeyCode(e.key);
      if (!code) return;
      fnInputKey?.(statePtr, code, keyMods(e), 0, 0);
    });

    window.addEventListener('blur', () => {
      fnInputScancode?.(statePtr, 0xffffffff, 0);
    });

    document.addEventListener('pointerlockchange', () => {
      const locked = document.pointerLockElement === canvas;
      fnInputPointerLock?.(statePtr, locked ? 1 : 0);
    });

    canvas.addEventListener('pointermove', e => {
      if (document.pointerLockElement === canvas) {
        fnInputLook?.(statePtr, e.movementX || 0, e.movementY || 0);
        return;
      }
      const [x, y] = pointerCoords(e);
      fnInputPointer?.(statePtr, 1, x, y, e.button || 0, 0);
    });

    canvas.addEventListener('pointerdown', e => {
      audio.unlock();
      if (shouldLockPointer() && document.pointerLockElement !== canvas) {
        try {
          Promise.resolve(canvas.requestPointerLock?.()).catch(() => {});
        } catch {}
      }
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

    let hadGamepad = false;
    function pollGamepad() {
      if (!fnInputGamepad || typeof navigator.getGamepads !== 'function') return;
      const pads = navigator.getGamepads();
      let gp = null;
      if (pads) {
        for (let i = 0; i < pads.length; i++) {
          if (pads[i] && pads[i].connected) {
            gp = pads[i];
            break;
          }
        }
      }
      if (!gp) {
        if (hadGamepad) {
          hadGamepad = false;
          fnInputGamepad(statePtr, 0, 0, 0, 0, 0, 0, 0, 0);
        }
        return;
      }
      hadGamepad = true;
      const ax = gp.axes || [];
      const bt = gp.buttons || [];
      const lx = ax[0] || 0;
      const ly = ax[1] || 0;
      const rx = ax[2] || 0;
      const ry = ax[3] || 0;
      const lt = bt[6]?.value || 0;
      const rt = bt[7]?.value || 0;
      const mask =
        (bt[0]?.pressed ? 1 : 0) |
        ((bt[2]?.pressed || bt[5]?.pressed) ? 2 : 0) |
        (bt[3]?.pressed ? 4 : 0) |
        (bt[9]?.pressed ? 8 : 0);
      fnInputGamepad(statePtr, lx, ly, rx, ry, lt, rt, mask >>> 0, 1);
    }

    const api = {
      ready: true,
      assetsLoaded: gpu.getAssetCount(),
      texturesLoaded: gpu.getTextureCount(),
      audioStats: () => audio.stats(),
      key(code, mods = 0, down = 1, repeat = 0) {
        fnInputKey?.(statePtr, code >>> 0, mods >>> 0, down ? 1 : 0, repeat ? 1 : 0);
      },
      scancode(mask, down = 1) {
        fnInputScancode?.(statePtr, mask >>> 0, down ? 1 : 0);
      },
      look(dx, dy) {
        fnInputLook?.(statePtr, dx, dy);
      },
      gamepad(lx, ly, rx, ry, lt, rt, buttons, connected = 1) {
        fnInputGamepad?.(statePtr, lx, ly, rx, ry, lt, rt, buttons >>> 0, connected ? 1 : 0);
      },
      pointer(kind, x, y, button = 0, wheel = 0) {
        fnInputPointer?.(statePtr, kind >>> 0, x, y, button >>> 0, wheel);
      },
      requestPointerLock() {
        try {
          Promise.resolve(canvas.requestPointerLock?.()).catch(() => {});
        } catch {}
      },
      net: netShell ? {
        mode: netShell.mode,
        state: () => netShell.state(),
        roomCode: () => netShell.roomCode(),
        inviteUrl: () => netShell.inviteUrl(),
        peers: () => netShell.peers(),
        close: () => netShell.close(),
      } : null,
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
        pollGamepad();
        if (netShell) {
          syncViews();
          const inLen = netShell.writeInboxWire(netInView);
          fnNetApply(statePtr, netInPtr, inLen);
        }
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
        if (netShell) {
          const outLen = Math.min(netOutCap, fnNetDrain(statePtr, netOutPtr, netOutCap) >>> 0);
          syncViews();
          if (outLen > 0) netShell.consumeOutboxWire(netOutView, outLen);
        }
        if (document.pointerLockElement === canvas && !shouldLockPointer()) {
          try {
            document.exitPointerLock?.();
          } catch {}
        }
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
