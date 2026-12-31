const SFX_FILES = [
  null,
  'audio/step.wav',
  'audio/swing.wav',
  'audio/hit.wav',
  'audio/hurt.wav',
  'audio/kill.wav',
  'audio/gold.wav',
  'audio/pickup.wav',
  'audio/quaff.wav',
  'audio/scroll.wav',
  'audio/zap.wav',
  'audio/trap.wav',
  'audio/stairs.wav',
  'audio/amulet.wav',
  'audio/death.wav',
  'audio/ui.wav',
];

export function createAudioShell() {
  let ctx = null;
  let unlocked = false;
  let loading = false;
  const buffers = new Array(SFX_FILES.length).fill(null);
  const failedCues = new Set();
  const lastPlayed = new Float64Array(SFX_FILES.length);

  function ensureContext() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
    } catch {
      ctx = null;
    }
    return ctx;
  }

  async function preload() {
    if (loading) return;
    const ac = ensureContext();
    if (!ac) return;
    loading = true;
    await Promise.all(SFX_FILES.map(async (path, id) => {
      if (!path) return;
      try {
        const resp = await fetch(path);
        if (!resp.ok) {
          failedCues.add(path);
          return;
        }
        const arr = await resp.arrayBuffer();
        buffers[id] = await ac.decodeAudioData(arr);
      } catch {
        failedCues.add(path);
      }
    }));
  }

  function unlock() {
    const ac = ensureContext();
    if (!ac) return;
    if (ac.state === 'suspended') {
      ac.resume().catch(() => {});
    }
    unlocked = true;
    if (!loading) preload();
  }

  function play(id, vol = 0.8, pitch = 1.0, pan = 0.0) {
    if (!unlocked || !ctx) return;
    const idx = Math.round(id);
    if (idx <= 0 || idx >= buffers.length) return;
    const buf = buffers[idx];
    if (!buf) return;
    const now = performance.now();
    if (now - lastPlayed[idx] < 32) return;
    lastPlayed[idx] = now;
    try {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = Math.max(0.5, Math.min(2.0, pitch || 1.0));
      const gain = ctx.createGain();
      gain.gain.value = Math.max(0.0, Math.min(1.0, vol || 0.8));
      src.connect(gain);
      if (ctx.createStereoPanner) {
        const panner = ctx.createStereoPanner();
        panner.pan.value = Math.max(-1.0, Math.min(1.0, pan || 0.0));
        gain.connect(panner);
        panner.connect(ctx.destination);
      } else {
        gain.connect(ctx.destination);
      }
      src.start();
    } catch {}
  }

  function getFailedCues() {
    return Array.from(failedCues);
  }

  return { unlock, play, getFailedCues };
}
