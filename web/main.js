const CMD_CLEAR = 1;

const canvas = document.getElementById('view');
const problemEl = document.getElementById('problem');

function fail(err) {
  problemEl.textContent = err instanceof Error ? err.message : String(err);
  problemEl.hidden = false;
}

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(`Shader compile failed: ${gl.getShaderInfoLog(shader)}`);
  }
  return shader;
}

function createClearProgram(gl) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, `#version 300 es
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
void main() {
  gl_Position = vec4(POS[gl_VertexID], 0.0, 1.0);
}
`);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, `#version 300 es
precision mediump float;
uniform vec4 uColor;
out vec4 fragColor;
void main() {
  fragColor = uColor;
}
`);
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    throw new Error(`Program link failed: ${gl.getProgramInfoLog(prog)}`);
  }
  prog.__yendorName = 'clear';
  return { prog, uColor: gl.getUniformLocation(prog, 'uColor') };
}

async function boot() {
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('WebGL2 context unavailable.');

  const resp = await fetch('yendor.wasm');
  if (!resp.ok) throw new Error(`Loading yendor.wasm failed (${resp.status}). Run scripts/build.sh.`);
  const { instance } = await WebAssembly.instantiate(await resp.arrayBuffer(), {});
  const blood = instance.exports;
  blood.__wasm_call_ctors?.();

  const stateBytes = blood.yendor_state_bytes();
  const statePtr = blood.blood_alloc(stateBytes, 16) >>> 0;
  const cmdCapacity = blood.yendor_cmd_capacity();
  const cmdPtr = blood.blood_alloc(cmdCapacity * 4, 16) >>> 0;
  if (!statePtr || !cmdPtr) throw new Error('Allocating WASM buffers failed.');

  blood.yendor_init(statePtr);

  const clearPass = createClearProgram(gl);
  const emptyVao = gl.createVertexArray();
  let lastTime = performance.now();

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  }

  function executeCommands(words) {
    let i = 0;
    while (i + 2 <= words.length) {
      const op = words[i];
      const count = words[i + 1];
      if (i + 2 + count > words.length) break;
      if (op === CMD_CLEAR && count >= 4) {
        const r = words[i + 2] / 255;
        const g = words[i + 3] / 255;
        const b = words[i + 4] / 255;
        const a = words[i + 5] / 255;
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.useProgram(clearPass.prog);
        gl.uniform4f(clearPass.uColor, r, g, b, a);
        gl.bindVertexArray(emptyVao);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      i += 2 + count;
    }
  }

  window.__yendor = { ready: true };

  function frame(now) {
    const dt = Math.min(0.1, Math.max(0, (now - lastTime) / 1000));
    lastTime = now;
    resize();
    const written = blood.yendor_step(statePtr, dt, canvas.width, canvas.height, cmdPtr, cmdCapacity);
    const words = new Uint32Array(blood.memory.buffer, cmdPtr, written);
    executeCommands(words);
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
}

boot().catch(fail);
