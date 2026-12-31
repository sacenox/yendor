const DEFAULT_MASTER_GAIN = 0.72;

export function createAudioShell(cueFiles = [], options = {}) {
  const cues = Array.isArray(cueFiles) ? cueFiles.slice() : [];
  const masterLevel = typeof options.masterGain === 'number' ? options.masterGain : DEFAULT_MASTER_GAIN;
  let ctx = null;
  let masterGain = null;
  let unlocked = false;
  let loading = false;
  let muted = false;
  let decodedCount = 0;
  let playedCount = 0;
  const buffers = new Array(cues.length).fill(null);
  const failedCues = new Set();
  const lastPlayed = new Float64Array(cues.length);

  function ensureContext() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC({ latencyHint: 'interactive' });
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -10;
      comp.knee.value = 12;
      comp.ratio.value = 4;
      comp.attack.value = 0.004;
      comp.release.value = 0.08;

      masterGain = ctx.createGain();
      masterGain.gain.value = muted ? 0 : masterLevel;

      masterGain.connect(comp);
      comp.connect(ctx.destination);
    } catch {
      ctx = null;
      masterGain = null;
    }
    return ctx;
  }

  async function preload() {
    if (loading || cues.length === 0) return;
    const ac = ensureContext();
    if (!ac) return;
    loading = true;
    await Promise.all(cues.map(async (path, id) => {
      if (!path) return;
      try {
        const resp = await fetch(path);
        if (!resp.ok) {
          failedCues.add(path);
          return;
        }
        const arr = await resp.arrayBuffer();
        buffers[id] = await ac.decodeAudioData(arr);
        decodedCount++;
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

  function setMuted(nextMuted) {
    muted = Boolean(nextMuted);
    if (!ctx || !masterGain) return;
    masterGain.gain.setTargetAtTime(muted ? 0 : masterLevel, ctx.currentTime, 0.02);
  }

  function play(id, vol = 0.8, pitch = 1.0, pan = 0.0) {
    if (muted || !unlocked || !ctx || !masterGain) return;
    const idx = Math.round(id);
    if (idx <= 0 || idx >= buffers.length) return;
    const buf = buffers[idx];
    if (!buf) return;
    const now = performance.now();
    if (now - lastPlayed[idx] < 24) return;
    lastPlayed[idx] = now;
    try {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = Math.max(0.5, Math.min(2.0, pitch || 1.0));

      const gain = ctx.createGain();
      gain.gain.value = Math.max(0.0, Math.min(1.5, vol || 0.8));

      src.connect(gain);
      if (ctx.createStereoPanner) {
        const panner = ctx.createStereoPanner();
        panner.pan.value = Math.max(-1.0, Math.min(1.0, pan || 0.0));
        gain.connect(panner);
        panner.connect(masterGain);
      } else {
        gain.connect(masterGain);
      }
      src.start();
      playedCount++;
    } catch {}
  }

  function getFailedCues() {
    return Array.from(failedCues);
  }

  function stats() {
    let totalCues = 0;
    for (let i = 0; i < cues.length; i++) {
      if (cues[i]) totalCues++;
    }
    return {
      state: ctx ? ctx.state : 'uninitialized',
      decodedCount,
      totalCues,
      playedCount,
      muted,
      failedCues: getFailedCues(),
    };
  }

  return { unlock, preload, setMuted, play, getFailedCues, stats };
}
