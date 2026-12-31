import { bootGame } from './shell.js';

const SCORES_KEY = 'yendor_scores_v1';
const SCORE_INTS = 50;

const AUDIO_CUES = [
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

const YENDOR_WORLD_SHADER = `
bool evalCustomWorldShading(int shadingId, vec3 worldPos, vec3 localPos, vec3 N, vec3 V, vec4 color, vec3 emissive, float time, out vec4 result) {
  if (shadingId == 16) {
    float edgeFade = pow(abs(dot(N, V)), 3.2);
    float h = clamp(localPos.y, 0.0, 1.0);
    float bottomFade = smoothstep(0.04, 0.24, h);
    float topFade = 1.0 - smoothstep(0.42, 0.94, h);
    float shimmer = 0.94 + 0.06 * sin(localPos.x * 7.0 + localPos.y * 4.0 - time * 0.8);
    float alpha = edgeFade * bottomFade * topFade * color.a * shimmer;
    if (alpha < 0.0015) discard;
    vec3 col = pow(max(color.rgb, vec3(0.0)), vec3(2.2)) * (0.95 + 0.30 * (1.0 - h));
    result = vec4(col * alpha, alpha);
    return true;
  }
  result = vec4(0.0);
  return false;
}
`;

const YENDOR_GLB_PRE_SAMPLE = `
bool evalGlbPreSample(int shadingId, vec3 worldPos, vec3 localPos, vec3 N, vec2 uv, vec4 color, vec3 emissive, float time, float isSkinned, out vec4 result) {
  if (shadingId != 21 && worldPos.y < -1.85 && uMatPbr.w <= 0.0) {
    result = vec4(0.004, 0.005, 0.008, 1.0);
    return true;
  }
  result = vec4(0.0);
  return false;
}
`;

const YENDOR_GLB_SHADER = `
vec3 yendorEnvRadiance(vec3 d, float rough, vec3 keyDir, vec3 keyTint) {
  vec3 abyss = vec3(0.010, 0.012, 0.018);
  vec3 horizon = vec3(0.045, 0.056, 0.080);
  vec3 zenith = vec3(0.095, 0.115, 0.16);
  vec3 col = mix(abyss, horizon, smoothstep(-0.35, 0.15, d.y));
  col = mix(col, zenith, smoothstep(0.20, 0.85, d.y));
  float r2 = rough * rough;
  float dk = max(dot(d, keyDir), 0.0);
  col += keyTint * 0.48 * pow(dk, mix(36.0, 3.0, r2));
  return col;
}

bool evalCustomGlbShading(int shadingId, vec3 worldPos, vec3 localPos, vec3 N, vec3 V, vec3 albedo, float alpha, vec3 emissive, float ao, float metallic, float roughness, float time, float isSkinned, out vec4 result) {
  int code = shadingId - 16;
  bool isHud = (code == 5);
  bool isDeepSkirt = (!isHud && worldPos.y < -0.50);

  float cavityAo = ao;
  float inkFloor = mix(0.14, 0.28, isSkinned);
  float inkCrevice = mix(inkFloor, 1.0, pow(cavityAo, mix(1.65, 1.45, isSkinned)));
  vec3 nGeo = normalize(vNormal);
  float creaseEdge = isDeepSkirt ? 0.0 : length(fwidth(nGeo));
  float inkContour = 1.0 - smoothstep(0.20, 0.62, creaseEdge) * 0.34;
  vec3 effN = isDeepSkirt ? (gl_FrontFacing ? nGeo : -nGeo) : N;
  float ndv = max(dot(effN, V), 0.0);
  vec3 matEmissive = max(emissive - vEmissive, vec3(0.0));

  vec3 keyDir = length(uKeyDirAmbient.xyz) > 0.001
    ? normalize(uKeyDirAmbient.xyz)
    : normalize(vec3(-0.48, 0.78, -0.38));

  if (uMatPbr.z > 0.5 && code != 4) {
    vec3 H1 = normalize(keyDir + V);
    float specSharp = pow(max(dot(effN, H1), 0.0), 120.0);
    float specBroad = pow(max(dot(effN, H1), 0.0), 28.0) * 0.25;
    float fres = pow(1.0 - ndv, 2.6);
    vec3 glassCol = albedo * (0.20 + 0.35 * fres)
      + vec3(1.15, 0.92, 0.90) * (specSharp * 2.2 + specBroad)
      + vec3(0.75, 0.14, 0.14) * fres * 0.45;
    float glassAlpha = clamp(0.14 + fres * 0.54 + specSharp * 0.80, 0.0, 0.85);
    result = vec4(glassCol, glassAlpha);
    return true;
  }

  if (code == 4) {
    float hpRatio = clamp(vColor.a, 0.04, 1.0);
    float pulseRate = mix(5.8, 2.2, smoothstep(0.15, 0.55, hpRatio));
    float pulse = 0.88 + 0.12 * sin(time * pulseRate);
    vec2 p = (localPos.xz - vec2(-4.08, 0.0)) * 2.85;
    float r = length(p);
    float diamond = max(abs(p.x), abs(p.y)) * 0.72 + (abs(p.x) + abs(p.y)) * 0.38;
    float ripple = sin(r * 10.0 - time * 3.0) * 0.5 + 0.5;
    float swirl = sin(p.x * 6.5 + time * 1.6) * cos(p.y * 6.5 - time * 1.3) * 0.5 + 0.5;
    float facet = pow(max(dot(effN, normalize(vec3(-0.35, 0.86, 0.36))), 0.0), 34.0);
    float edgeDark = smoothstep(0.95, 0.42, diamond);
    float coreMask = smoothstep(0.88, 0.10, diamond);

    vec3 deepBlood = vec3(0.055, 0.002, 0.004);
    vec3 arterial = vec3(0.84, 0.018, 0.022);
    vec3 hotCore = vec3(1.88, 0.11, 0.058);

    float fillMask = smoothstep(0.0, 0.35, hpRatio);
    vec3 liquid = mix(deepBlood, arterial, edgeDark * (0.45 + 0.55 * fillMask));
    liquid += hotCore * (coreMask * (0.42 + 0.32 * ripple + 0.18 * swirl) * pulse * mix(0.32, 0.98, hpRatio));
    liquid += matEmissive * vec3(0.92, 0.22, 0.18) * (0.40 + 0.45 * hpRatio) * pulse;
    liquid += vec3(1.55, 0.56, 0.48) * facet * 0.75;
    float rim = pow(1.0 - ndv, 3.2);
    liquid += vec3(0.70, 0.04, 0.04) * rim * 0.30;
    result = vec4(liquid * inkContour, 1.0);
    return true;
  }

  if (code == 6) {
    float fres = pow(1.0 - ndv, 2.4);
    float ndl = max(dot(effN, keyDir), 0.0);
    float wrapNdl = clamp(dot(effN, keyDir) * 0.55 + 0.45, 0.0, 1.0);
    float foldShade = mix(0.24, 1.0, wrapNdl * inkCrevice * inkContour);
    vec3 ghostBody = mix(vec3(0.16, 0.21, 0.30), vec3(0.80, 0.86, 0.94), foldShade) * (0.42 + 0.68 * ndl);
    vec3 eerieGlow = vec3(0.66, 0.80, 0.96) * (0.56 * fres) * smoothstep(0.06, 0.28, localPos.y);
    float puddleMask = smoothstep(0.01, 0.09, localPos.y);
    vec3 outCol = mix(vec3(0.006, 0.007, 0.010), ghostBody + eerieGlow, puddleMask);
    result = vec4(outCol + emissive * 0.60, alpha);
    return true;
  }

  if (code == 3) {
    float luma = dot(albedo, vec3(0.299, 0.587, 0.114));
    vec3 slate = mix(albedo, vec3(max(luma, 0.04)) * vec3(0.46, 0.58, 0.76), 0.70);
    float ndl = max(dot(effN, keyDir), 0.0);
    float mignolaNdl = mix(ndl, smoothstep(0.02, 0.28, ndl), 0.32);
    float rim = pow(1.0 - ndv, 2.6) * max(effN.y * 0.5 + 0.5, 0.0);
    float depthFade = smoothstep(-1.95, -0.05, worldPos.y);
    vec3 lit = slate * inkCrevice * inkContour * (vec3(0.055, 0.075, 0.115) + vec3(0.24, 0.32, 0.46) * mignolaNdl)
      + vec3(0.24, 0.34, 0.50) * rim * 0.36;
    lit *= mix(0.08, 1.0, depthFade);
    result = vec4(lit + emissive * 0.12, alpha);
    return true;
  }

  float a = roughness * roughness;
  float a2 = a * a;
  float k = (roughness + 1.0) * (roughness + 1.0) * 0.125;
  float gvDenom = ndv * (1.0 - k) + k;
  vec3 f0 = mix(vec3(0.04), albedo, metallic);
  vec3 diffBase = (1.0 - metallic) * albedo * INV_PI;

  float ambStrength = uKeyDirAmbient.w > 0.001 ? uKeyDirAmbient.w : 0.08;
  bool isDark = (code == 2);
  bool isCrimson = (code == 1);

  vec3 keyCol = isCrimson
    ? vec3(1.36, 1.34, 1.42)
    : isHud
      ? vec3(1.08, 1.10, 1.16)
      : vec3(1.34, 1.42, 1.56);
  vec3 rimCol = isCrimson
    ? vec3(0.82, 0.42, 0.42)
    : isHud
      ? vec3(0.86, 0.92, 1.02)
      : vec3(0.88, 1.02, 1.24);

  float shadow = (isHud || isDark || isDeepSkirt) ? (isDeepSkirt ? 0.25 : 1.0) : sampleShadowPcf(vShadowPos, effN, keyDir);
  vec3 total = vec3(0.0);

  if (!isDark) {
    float rawNdl = max(dot(effN, keyDir), 0.0);
    float termBoost = mix(1.0, smoothstep(0.02, 0.26, rawNdl) / max(rawNdl, 0.05), 0.25);
    float actorKeyLift = mix(1.0, 1.34, isSkinned);
    total += shadeGgx(keyDir, keyCol * shadow * clamp(termBoost, 0.35, 1.22) * actorKeyLift, effN, V, diffBase, f0, a2, k, gvDenom);
    vec3 bounceDir = normalize(vec3(0.58, 0.46, 0.62));
    vec3 bounceCol = isCrimson
      ? vec3(0.22, 0.22, 0.28)
      : vec3(0.18, 0.24, 0.34);
    total += shadeGgx(bounceDir, bounceCol * mix(0.45, 1.0, shadow) * mix(1.0, 1.35, isSkinned), effN, V, diffBase, f0, a2, k, gvDenom);
  }

  for (int i = 0; i < 16; i++) {
    if (i >= uLightCount) break;
    vec4 posRad = uLightPosRad[i];
    vec4 colInt = uLightColInt[i];
    float rad = max(posRad.w, 0.001);
    if (isDark && rad > 2.55) continue;
    vec3 toL = posRad.xyz - worldPos;
    float dist2 = dot(toL, toL);
    float rad2 = rad * rad;
    if (dist2 < rad2) {
      float dist = sqrt(dist2);
      vec3 L = toL / max(dist, 0.0001);
      float ratio = dist / rad;
      float window = max(1.0 - ratio * ratio, 0.0);
      float atten = (window * window) / (1.0 + 0.55 * dist2);
      float darkBoost = isDark ? 1.75 : 1.0;
      vec3 radiance = colInt.rgb * (colInt.w * atten * 1.85 * darkBoost);
      total += shadeGgx(L, radiance, effN, V, diffBase, f0, a2, k, gvDenom);
    }
  }

  if (!isHud && !isDark) {
    for (int i = 0; i < 16; i++) {
      if (i >= uDynLightCount) break;
      vec4 posRad = uDynLightPosRad[i];
      vec4 colInt = uDynLightColInt[i];
      float rad = max(posRad.w, 0.001);
      vec3 toL = posRad.xyz - worldPos;
      float dist2 = dot(toL, toL);
      float rad2 = rad * rad;
      if (dist2 < rad2) {
        float dist = sqrt(dist2);
        vec3 L = toL / max(dist, 0.0001);
        float ratio = dist / rad;
        float window = max(1.0 - ratio * ratio, 0.0);
        float atten = (window * window) / (1.0 + 0.55 * dist2);
        vec3 radiance = colInt.rgb * (colInt.w * atten * 1.85);
        total += shadeGgx(L, radiance, effN, V, diffBase, f0, a2, k, gvDenom);
      }
    }
  }

  float undersideFade = isHud ? 1.0 : mix(0.04, 1.0, smoothstep(-1.90, -0.04, worldPos.y));
  vec3 hemiAmb = isDark
    ? vec3(0.0025, 0.0032, 0.0052)
    : isCrimson
      ? mix(vec3(0.014, 0.015, 0.022), vec3(0.072, 0.076, 0.092), effN.y * 0.5 + 0.5)
      : mix(vec3(0.012, 0.016, 0.024), vec3(0.068, 0.088, 0.125), effN.y * 0.5 + 0.5);

  vec3 refl = reflect(-V, effN);
  vec3 fEnv = fresnelRough(ndv, f0, roughness);
  vec3 kdEnv = (1.0 - fEnv) * (1.0 - metallic);
  vec3 specEnv = (isDark ? vec3(0.002) : yendorEnvRadiance(refl, roughness, keyDir, keyCol * 0.45))
    * fEnv * (1.0 - roughness * 0.55) * mix(0.30, 1.0, shadow);

  float fresRim = pow(1.0 - ndv, isCrimson ? 3.6 : 3.2) * smoothstep(-0.25, 0.80, effN.y) * (isDark ? 0.03 : 0.28);
  vec3 rimLight = rimCol * fresRim * mix(0.30, 1.0, shadow) * cavityAo;
  float actorFres = pow(1.0 - ndv, 2.35) * smoothstep(-0.32, 0.58, effN.y);
  vec3 actorBoneRim = vec3(0.92, 0.94, 1.00) * actorFres * (0.72 * isSkinned) * (isDark ? 0.42 : 1.0);
  vec3 actorTopFill = (albedo * 0.14 + vec3(0.012, 0.014, 0.020)) * (0.35 + 0.65 * max(effN.y, 0.0)) * isSkinned * (isDark ? 0.35 : 1.0);

  vec3 ambient = kdEnv * albedo * hemiAmb * (isDark ? 1.0 : (ambStrength * 6.4)) * mix(1.0, 1.65, isSkinned);
  vec3 lit = (ambient + total) * inkCrevice * inkContour * undersideFade + specEnv * undersideFade + (rimLight + actorBoneRim + actorTopFill) * undersideFade;

  float floorEmDamp = (!isHud && worldPos.y < 0.04 && effN.y > 0.75) ? 0.80 : 1.0;
  float emBoost = (isHud ? 1.24 : isDark ? 0.88 : 1.00) * floorEmDamp;
  vec3 rawEm = matEmissive * emBoost + vEmissive * undersideFade;
  float emPeak = max(rawEm.r, max(rawEm.g, rawEm.b));
  vec3 softEm = emPeak > 0.82 ? rawEm * ((0.82 + (emPeak - 0.82) / (1.0 + (emPeak - 0.82) * 1.05)) / max(emPeak, 1e-4)) : rawEm;
  lit += softEm;

  result = vec4(max(lit, vec3(0.0)), alpha);
  return true;
}
`;

let scorePtr = 0;

function ensureScoreBuf(blood) {
  if (!scorePtr) {
    scorePtr = blood.blood_alloc(SCORE_INTS * 4, 16) >>> 0;
  }
  return scorePtr;
}

bootGame({
  wasmUrl: 'yendor.wasm',
  ffiPrefix: 'yendor',
  manifestUrl: 'models/manifest.json',
  fontUrl: 'textures/font-sdf.png',
  textures: [{ id: 1, url: 'textures/ui-atlas.png', filter: 'linear', wrap: 'clamp' }],
  globalName: '__yendor',
  audioCues: AUDIO_CUES,
  audioOptions: { debounceMs: 0 },
  shaders: {
    worldCustomFs: YENDOR_WORLD_SHADER,
    glbPreSampleFs: YENDOR_GLB_PRE_SAMPLE,
    glbCustomFs: YENDOR_GLB_SHADER,
  },
  onInit({ blood, statePtr }) {
    const params = new URLSearchParams(window.location.search);
    const querySeed = parseInt(params.get('seed') || '0', 10) || 0;
    const queryShot = params.get('shot');
    if (queryShot !== null && queryShot !== '') {
      const presetId = parseInt(queryShot, 10) || 0;
      blood.yendor_debug_preset(statePtr, presetId >>> 0, querySeed >>> 0);
    } else if (querySeed > 0) {
      blood.yendor_debug_preset(statePtr, 0, querySeed >>> 0);
    }
  },
  persistence: {
    load(blood, statePtr) {
      const ptr = ensureScoreBuf(blood);
      if (!ptr) return;
      const raw = localStorage.getItem(SCORES_KEY);
      if (!raw) return;
      const arr = JSON.parse(raw);
      if (!Array.isArray(arr) || arr.length === 0) return;
      const view = new Int32Array(blood.memory.buffer, ptr, SCORE_INTS);
      const count = Math.min(SCORE_INTS, arr.length);
      for (let i = 0; i < count; i++) view[i] = arr[i] | 0;
      blood.yendor_scores_import(statePtr, ptr, SCORE_INTS, count >>> 0);
    },
    isDirty(blood, statePtr) {
      return (blood.yendor_scores_dirty(statePtr) >>> 0) !== 0;
    },
    save(blood, statePtr) {
      const ptr = ensureScoreBuf(blood);
      if (!ptr) return;
      const written = blood.yendor_scores_export(statePtr, ptr, SCORE_INTS) >>> 0;
      const view = new Int32Array(blood.memory.buffer, ptr, written);
      localStorage.setItem(SCORES_KEY, JSON.stringify(Array.from(view)));
    },
  },
  debugHooks({ blood, statePtr }) {
    return {
      preset(id, seed = 4207) {
        blood.yendor_debug_preset(statePtr, id >>> 0, seed >>> 0);
      },
    };
  },
});
