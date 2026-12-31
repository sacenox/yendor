import { createFallbackTextures } from './glb.js';

export const CMD_CLEAR = 1;
export const CMD_CAMERA = 2;
export const CMD_LIGHTS = 3;
export const CMD_UPLOAD_MESH = 5;
export const CMD_DRAW_MESH = 6;
export const CMD_UI_QUADS = 8;
export const CMD_AUDIO_EVENTS = 9;
export const CMD_DRAW_ASSET = 10;
export const CMD_DRAW_ASSET_INSTANCED = 11;
export const CMD_SHADOW_PASS = 12;
export const CMD_POST_PROCESS = 13;
export const CMD_SKYBOX = 14;
export const CMD_AUDIO_LOOPS = 15;
export const CMD_UI_SPRITES = 16;
export const CMD_WORLD_BIND_TEX = 17;
export const CMD_POINT_LIGHTS = 18;
export const CMD_OUTLINE_CONFIG = 19;

export const UI_FLAG_NONE = 0;
export const UI_FLAG_MULTIPLY = 1;

export const CLEAR_COLOR = 1;
export const CLEAR_DEPTH = 2;
export const CLEAR_BOTH = 3;

const MAX_MESHES = 64;
const MAX_TEXTURES = 32;
const MAX_LIGHTS = 16;
const MAX_ASSETS = 128;
const MAX_BONES = 16;
const SHADOW_SIZE = 2048;

const IDENTITY_MAT4 = new Float32Array([
  1, 0, 0, 0,
  0, 1, 0, 0,
  0, 0, 1, 0,
  0, 0, 0, 1,
]);

const SHADOW_STATIC_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;

uniform mat4 uLightViewProj;
uniform mat4 uModel;
uniform mat4 uPartModel;

void main() {
  gl_Position = uLightViewProj * (uModel * uPartModel * vec4(aPos, 1.0));
}
`;

const SHADOW_INST_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 6) in vec4 iPosYaw;
layout(location = 7) in vec4 iScaleMat;

uniform mat4 uLightViewProj;
uniform mat4 uPartModel;

void main() {
  vec4 lp = uPartModel * vec4(aPos, 1.0);
  vec3 p = lp.xyz * iScaleMat.xyz;
  float cy = cos(iPosYaw.w);
  float sy = sin(iPosYaw.w);
  vec3 wp = vec3(p.x * cy + p.z * sy, p.y, -p.x * sy + p.z * cy) + iPosYaw.xyz;
  gl_Position = uLightViewProj * vec4(wp, 1.0);
}
`;

const SHADOW_SKIN_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 4) in vec4 aJoints;
layout(location = 5) in vec4 aWeights;

uniform mat4 uLightViewProj;
uniform mat4 uModel;
uniform mat4 uPartModel;
uniform mat4 uBones[16];

void main() {
  ivec4 j = clamp(ivec4(aJoints + 0.5), ivec4(0), ivec4(15));
  float wsum = aWeights.x + aWeights.y + aWeights.z + aWeights.w;
  mat4 skinMat = mat4(1.0);
  if (wsum >= 0.001) {
    vec4 w = aWeights / wsum;
    skinMat = w.x * uBones[j.x] + w.y * uBones[j.y] + w.z * uBones[j.z] + w.w * uBones[j.w];
  }
  gl_Position = uLightViewProj * (uModel * uPartModel * skinMat * vec4(aPos, 1.0));
}
`;

const SHADOW_FS = `#version 300 es
precision highp float;
void main() {}
`;

const WORLD3D_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;
layout(location = 3) in float aMat;
layout(location = 4) in vec2 aUv;

uniform mat4 uViewProj;
uniform mat4 uModel;
uniform mat4 uLightViewProj;
uniform vec4 uTint;
uniform vec4 uEmissiveMat;
uniform float uUseVertAlpha;

out vec3 vWorldPos;
out vec3 vLocalPos;
out vec3 vNormal;
out vec2 vUv;
out vec4 vColor;
out vec3 vEmissive;
out float vMat;
out vec4 vShadowPos;

void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  gl_Position = uViewProj * wp;
  vWorldPos = wp.xyz;
  vLocalPos = aPos;
  mat3 m3 = mat3(uModel);
  float det = determinant(m3);
  vec3 n = abs(det) > 1e-6 ? (transpose(inverse(m3)) * aNormal) : (m3 * aNormal);
  vNormal = length(n) > 1e-6 ? normalize(n) : vec3(0.0, 1.0, 0.0);
  vUv = aUv;
  float vAlpha = uUseVertAlpha > 0.5 ? clamp(aMat, 0.0, 1.0) * uTint.a : uTint.a;
  vColor = vec4(aColor * uTint.rgb, vAlpha);
  vEmissive = uEmissiveMat.rgb;
  vMat = uEmissiveMat.w >= 0.0 ? uEmissiveMat.w : (uUseVertAlpha > 0.5 ? 1.0 : aMat);
  vShadowPos = uLightViewProj * wp;
}
`;

const DEFAULT_WORLD_CUSTOM_HOOK = `
bool evalCustomWorldShading(int shadingId, vec3 worldPos, vec3 localPos, vec3 N, vec3 V, vec4 color, vec3 emissive, float time, out vec4 result) {
  result = vec4(0.0);
  return false;
}
`;

function buildWorldFs(customHook) {
  const hook = typeof customHook === 'string' && customHook.trim() ? customHook : DEFAULT_WORLD_CUSTOM_HOOK;
  return `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vLocalPos;
in vec3 vNormal;
in vec2 vUv;
in vec4 vColor;
in vec3 vEmissive;
in float vMat;
in vec4 vShadowPos;

uniform vec4 uCamPosTime;
uniform vec4 uKeyDirAmbient;
uniform vec4 uShadowParams;
uniform int uLightCount;
uniform vec4 uLightPosRad[16];
uniform vec4 uLightColInt[16];
uniform int uDynLightCount;
uniform vec4 uDynLightPosRad[16];
uniform vec4 uDynLightColInt[16];
uniform sampler2D uWorldTex;
uniform float uHasWorldTex;
uniform sampler2D uShadowMap;

out vec4 fragColor;

const float INV_PI = 0.31830988618;

float pow5(float x) {
  float x2 = x * x;
  return x2 * x2 * x;
}

vec3 fresnelSchlick(float cosTheta, vec3 f0) {
  return f0 + (1.0 - f0) * pow5(clamp(1.0 - cosTheta, 0.0, 1.0));
}

vec3 shadeGgx(vec3 l, vec3 radiance, vec3 n, vec3 v, vec3 diffBase, vec3 f0, float a2, float k, float gvDenom) {
  float ndl = max(dot(n, l), 0.0);
  if (ndl <= 0.0) return vec3(0.0);
  vec3 h = normalize(v + l);
  float ndh = max(dot(n, h), 0.0);
  float vdh = max(dot(v, h), 0.0);
  vec3 f = fresnelSchlick(vdh, f0);
  float dd = ndh * ndh * (a2 - 1.0) + 1.0;
  float omk = 1.0 - k;
  float dVis = (a2 * 0.25) / (max(3.14159265 * dd * dd, 1e-6) * max(gvDenom * (ndl * omk + k), 1e-5));
  return ((1.0 - f) * diffBase + dVis * f) * (radiance * ndl);
}

float sampleShadowPcf(vec4 shadowPos, vec3 N, vec3 L) {
  if (uShadowParams.y <= 0.001) return 1.0;
  float ndl = max(dot(N, L), 0.0);
  if (ndl <= 0.01) return 1.0 - uShadowParams.y;
  vec3 proj = shadowPos.xyz / max(shadowPos.w, 1e-5);
  proj = proj * 0.5 + 0.5;
  float edgeX = smoothstep(0.0, 0.05, proj.x) * (1.0 - smoothstep(0.95, 1.0, proj.x));
  float edgeY = smoothstep(0.0, 0.05, proj.y) * (1.0 - smoothstep(0.95, 1.0, proj.y));
  float edgeFade = edgeX * edgeY;
  if (edgeFade <= 0.001 || proj.z > 0.999) return 1.0;
  float bias = max(uShadowParams.x * (1.0 - ndl) * 1.35, uShadowParams.x * 0.36);
  vec2 texel = vec2(1.0 / 2048.0);
  float lit = 0.0;
  for (int x = -1; x <= 1; x++) {
    for (int y = -1; y <= 1; y++) {
      float depth = texture(uShadowMap, proj.xy + vec2(float(x), float(y)) * texel * 1.2).r;
      lit += (proj.z - bias <= depth) ? 1.0 : 0.0;
    }
  }
  lit /= 9.0;
  return mix(1.0, lit, uShadowParams.y * edgeFade);
}

vec3 evalDynamicLights(vec3 worldPos, vec3 normal, vec3 viewDir, vec3 albedo, float roughness, float metallic) {
  if (uDynLightCount <= 0) return vec3(0.0);
  float r = clamp(roughness, 0.08, 1.0);
  float a = r * r;
  float a2 = a * a;
  float r1 = r + 1.0;
  float k = r1 * r1 * 0.125;
  float ndv = max(dot(normal, viewDir), 0.0);
  float gvDenom = ndv * (1.0 - k) + k;
  float m = clamp(metallic, 0.0, 1.0);
  vec3 f0 = mix(vec3(0.04), albedo, m);
  vec3 diffBase = (1.0 - m) * albedo * INV_PI;
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 16; i++) {
    if (i >= uDynLightCount) break;
    vec4 posRad = uDynLightPosRad[i];
    vec4 colInt = uDynLightColInt[i];
    float rad = max(posRad.w, 0.001);
    vec3 toL = posRad.xyz - worldPos;
    float dist2 = dot(toL, toL);
    if (dist2 < rad * rad) {
      float dist = sqrt(dist2);
      vec3 L = toL / max(dist, 0.0001);
      float ratio = dist / rad;
      float window = max(1.0 - ratio * ratio, 0.0);
      float atten = (window * window) / (1.0 + 0.55 * dist2);
      acc += shadeGgx(L, colInt.rgb * (colInt.w * atten * 1.85), normal, viewDir, diffBase, f0, a2, k, gvDenom);
    }
  }
  return acc;
}

${hook}

void main() {
  int shadingId = int(floor(vMat + 0.5));
  vec3 N = normalize(vNormal);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(uCamPosTime.xyz - vWorldPos);

  if (shadingId >= 16) {
    vec4 customOut;
    if (evalCustomWorldShading(shadingId, vWorldPos, vLocalPos, N, V, vColor, vEmissive, uCamPosTime.w, customOut)) {
      fragColor = customOut;
      return;
    }
  }

  vec3 albedo = pow(max(vColor.rgb, vec3(0.0)), vec3(2.2));
  float alpha = vColor.a;
  if (uHasWorldTex > 0.5) {
    vec4 tex = texture(uWorldTex, vUv);
    albedo *= tex.rgb;
    alpha *= tex.a;
    if (alpha < 0.01) discard;
  }
  if (shadingId == 1) {
    fragColor = vec4(albedo + vEmissive, alpha);
    return;
  }

  vec3 keyDir = length(uKeyDirAmbient.xyz) > 0.001
    ? normalize(uKeyDirAmbient.xyz)
    : normalize(vec3(-0.48, 0.78, -0.38));
  float amb = uKeyDirAmbient.w > 0.001 ? uKeyDirAmbient.w : 0.08;
  float roughness = 0.34;
  float a = roughness * roughness;
  float a2 = a * a;
  float k = (roughness + 1.0) * (roughness + 1.0) * 0.125;
  float ndv = max(dot(N, V), 0.0);
  float gvDenom = ndv * (1.0 - k) + k;
  vec3 f0 = vec3(0.045);
  vec3 diffBase = albedo * INV_PI;
  float shadow = sampleShadowPcf(vShadowPos, N, keyDir);

  vec3 total = shadeGgx(keyDir, vec3(1.55, 1.58, 1.66) * shadow, N, V, diffBase, f0, a2, k, gvDenom);
  vec3 bounceDir = normalize(vec3(0.55, 0.38, 0.62));
  total += shadeGgx(bounceDir, vec3(0.22, 0.28, 0.38) * mix(0.45, 1.0, shadow), N, V, diffBase, f0, a2, k, gvDenom);

  for (int i = 0; i < 16; i++) {
    if (i >= uLightCount) break;
    vec4 posRad = uLightPosRad[i];
    vec4 colInt = uLightColInt[i];
    float rad = max(posRad.w, 0.001);
    vec3 toL = posRad.xyz - vWorldPos;
    float dist2 = dot(toL, toL);
    if (dist2 < rad * rad) {
      float dist = sqrt(dist2);
      vec3 L = toL / max(dist, 0.0001);
      float ratio = dist / rad;
      float window = max(1.0 - ratio * ratio, 0.0);
      float atten = (window * window) / (1.0 + 0.55 * dist2);
      total += shadeGgx(L, colInt.rgb * (colInt.w * atten * 1.85), N, V, diffBase, f0, a2, k, gvDenom);
    }
  }
  total += evalDynamicLights(vWorldPos, N, V, albedo, roughness, 0.0);

  vec3 hemi = mix(vec3(0.018, 0.022, 0.032), vec3(0.075, 0.095, 0.135), N.y * 0.5 + 0.5);
  float rim = pow(1.0 - ndv, 3.2) * smoothstep(-0.2, 0.85, N.y) * 0.22;
  vec3 lit = albedo * hemi * (amb * 6.0) + total + vec3(0.75, 0.85, 1.0) * rim * mix(0.35, 1.0, shadow) + vEmissive;
  fragColor = vec4(max(lit, vec3(0.0)), alpha);
}
`;
}

const GLB3D_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec4 aColor;

uniform mat4 uViewProj;
uniform mat4 uModel;
uniform mat4 uPartModel;
uniform mat4 uLightViewProj;
uniform vec4 uTint;
uniform vec4 uEmissiveMat;

out vec3 vWorldPos;
out vec3 vLocalPos;
out vec3 vNormal;
out vec2 vUv;
out vec4 vColor;
out vec3 vEmissive;
out float vMat;
out vec4 vShadowPos;
out float vIsSkinned;

void main() {
  mat4 worldMat = uModel * uPartModel;
  vec4 wp = worldMat * vec4(aPos, 1.0);
  gl_Position = uViewProj * wp;
  vWorldPos = wp.xyz;
  vLocalPos = (uPartModel * vec4(aPos, 1.0)).xyz;
  mat3 m3 = mat3(worldMat);
  float det = determinant(m3);
  vec3 n = abs(det) > 1e-6 ? (transpose(inverse(m3)) * aNormal) : (m3 * aNormal);
  vNormal = length(n) > 1e-6 ? normalize(n) : vec3(0.0, 1.0, 0.0);
  vUv = aUv;
  vec3 tintLin = pow(max(uTint.rgb, vec3(0.0)), vec3(2.2));
  vColor = vec4(aColor.rgb * tintLin, aColor.a * uTint.a);
  vEmissive = uEmissiveMat.rgb;
  vMat = uEmissiveMat.w;
  vShadowPos = uLightViewProj * wp;
  vIsSkinned = 0.0;
}
`;

const GLB_INST3D_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec4 aColor;
layout(location = 6) in vec4 iPosYaw;
layout(location = 7) in vec4 iScaleMat;
layout(location = 8) in vec4 iColorEmissive;

uniform mat4 uViewProj;
uniform mat4 uPartModel;
uniform mat4 uLightViewProj;

out vec3 vWorldPos;
out vec3 vLocalPos;
out vec3 vNormal;
out vec2 vUv;
out vec4 vColor;
out vec3 vEmissive;
out float vMat;
out vec4 vShadowPos;
out float vIsSkinned;

void main() {
  vec4 lp = uPartModel * vec4(aPos, 1.0);
  mat3 pm3 = mat3(uPartModel);
  float pdet = determinant(pm3);
  vec3 ln = abs(pdet) > 1e-6 ? (transpose(inverse(pm3)) * aNormal) : (pm3 * aNormal);

  vec3 sc = iScaleMat.xyz;
  vec3 p = lp.xyz * sc;
  float cy = cos(iPosYaw.w);
  float sy = sin(iPosYaw.w);
  vec3 wp = vec3(p.x * cy + p.z * sy, p.y, -p.x * sy + p.z * cy) + iPosYaw.xyz;
  gl_Position = uViewProj * vec4(wp, 1.0);
  vWorldPos = wp;
  vLocalPos = lp.xyz;

  vec3 safeSc = vec3(
    abs(sc.x) > 1e-4 ? sc.x : 1.0,
    abs(sc.y) > 1e-4 ? sc.y : 1.0,
    abs(sc.z) > 1e-4 ? sc.z : 1.0
  );
  vec3 sn = ln / safeSc;
  vec3 rotN = vec3(sn.x * cy + sn.z * sy, sn.y, -sn.x * sy + sn.z * cy);
  vNormal = length(rotN) > 1e-6 ? normalize(rotN) : vec3(0.0, 1.0, 0.0);

  vUv = aUv;
  vec3 tintLin = pow(max(iColorEmissive.rgb, vec3(0.0)), vec3(2.2));
  vec3 col = aColor.rgb * tintLin;
  vColor = vec4(col, aColor.a);
  vEmissive = col * iColorEmissive.a;
  vMat = iScaleMat.w;
  vShadowPos = uLightViewProj * vec4(wp, 1.0);
  vIsSkinned = 0.0;
}
`;

const GLB_SKIN3D_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec4 aColor;
layout(location = 4) in vec4 aJoints;
layout(location = 5) in vec4 aWeights;

uniform mat4 uViewProj;
uniform mat4 uModel;
uniform mat4 uPartModel;
uniform mat4 uLightViewProj;
uniform vec4 uTint;
uniform vec4 uEmissiveMat;
uniform mat4 uBones[16];

out vec3 vWorldPos;
out vec3 vLocalPos;
out vec3 vNormal;
out vec2 vUv;
out vec4 vColor;
out vec3 vEmissive;
out float vMat;
out vec4 vShadowPos;
out float vIsSkinned;

void main() {
  ivec4 j = clamp(ivec4(aJoints + 0.5), ivec4(0), ivec4(15));
  float weightSum = aWeights.x + aWeights.y + aWeights.z + aWeights.w;
  mat4 skinMat = mat4(1.0);
  if (weightSum >= 0.001) {
    vec4 w = aWeights / weightSum;
    skinMat = w.x * uBones[j.x]
      + w.y * uBones[j.y]
      + w.z * uBones[j.z]
      + w.w * uBones[j.w];
  }
  mat4 fullMat = uModel * uPartModel * skinMat;
  vec4 wp = fullMat * vec4(aPos, 1.0);
  gl_Position = uViewProj * wp;
  vWorldPos = wp.xyz;
  vLocalPos = (uPartModel * skinMat * vec4(aPos, 1.0)).xyz;
  mat3 m3 = mat3(fullMat);
  float det = determinant(m3);
  vec3 n = abs(det) > 1e-6 ? (transpose(inverse(m3)) * aNormal) : (m3 * aNormal);
  vNormal = length(n) > 1e-6 ? normalize(n) : vec3(0.0, 1.0, 0.0);
  vUv = aUv;
  vec3 tintLin = pow(max(uTint.rgb, vec3(0.0)), vec3(2.2));
  vColor = vec4(aColor.rgb * tintLin, aColor.a * uTint.a);
  vEmissive = uEmissiveMat.rgb;
  vMat = uEmissiveMat.w;
  vShadowPos = uLightViewProj * wp;
  vIsSkinned = 1.0;
}
`;

const DEFAULT_GLB_PRE_SAMPLE_HOOK = `
bool evalGlbPreSample(int shadingId, vec3 worldPos, vec3 localPos, vec3 N, vec2 uv, vec4 color, vec3 emissive, float time, float isSkinned, out vec4 result) {
  result = vec4(0.0);
  return false;
}
`;

const DEFAULT_GLB_CUSTOM_HOOK = `
bool evalCustomGlbShading(int shadingId, vec3 worldPos, vec3 localPos, vec3 N, vec3 V, vec3 albedo, float alpha, vec3 emissive, float ao, float metallic, float roughness, float time, float isSkinned, out vec4 result) {
  result = vec4(0.0);
  return false;
}
`;

const DEFAULT_POST_PBR_HOOK = `
vec3 evalPostPbr(int shadingId, vec3 lit, vec3 worldPos, vec3 localPos, vec3 N, vec3 V, vec3 albedo, float ao, float metallic, float roughness, float shadow, float time, float isSkinned) {
  return lit;
}
`;

function buildGlbFs(preSampleHook, customHook, postPbrHook) {
  const preHook = typeof preSampleHook === 'string' && preSampleHook.trim() ? preSampleHook : DEFAULT_GLB_PRE_SAMPLE_HOOK;
  const hook = typeof customHook === 'string' && customHook.trim() ? customHook : DEFAULT_GLB_CUSTOM_HOOK;
  const postHook = typeof postPbrHook === 'string' && postPbrHook.trim() ? postPbrHook : DEFAULT_POST_PBR_HOOK;
  return `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vLocalPos;
in vec3 vNormal;
in vec2 vUv;
in vec4 vColor;
in vec3 vEmissive;
in float vMat;
in vec4 vShadowPos;
in float vIsSkinned;

uniform vec4 uCamPosTime;
uniform vec4 uKeyDirAmbient;
uniform vec4 uShadowParams;
uniform int uLightCount;
uniform vec4 uLightPosRad[16];
uniform vec4 uLightColInt[16];
uniform int uDynLightCount;
uniform vec4 uDynLightPosRad[16];
uniform vec4 uDynLightColInt[16];

uniform vec4 uBaseColor;
uniform vec3 uEmissiveFactor;
uniform vec4 uMatPbr;
uniform vec2 uNormalInfo;
uniform sampler2D uBaseMap;
uniform sampler2D uMrMap;
uniform sampler2D uEmissiveMap;
uniform sampler2D uNormalMap;
uniform sampler2D uShadowMap;

out vec4 fragColor;

const float INV_PI = 0.31830988618;

float pow5(float x) {
  float x2 = x * x;
  return x2 * x2 * x;
}

vec3 fresnelSchlick(float cosTheta, vec3 f0) {
  return f0 + (1.0 - f0) * pow5(clamp(1.0 - cosTheta, 0.0, 1.0));
}

vec3 fresnelRough(float cosTheta, vec3 f0, float rough) {
  return f0 + (max(vec3(1.0 - rough), f0) - f0) * pow5(clamp(1.0 - cosTheta, 0.0, 1.0));
}

vec3 shadeGgx(vec3 l, vec3 radiance, vec3 n, vec3 v, vec3 diffBase, vec3 f0, float a2, float k, float gvDenom) {
  float ndl = max(dot(n, l), 0.0);
  if (ndl <= 0.0) return vec3(0.0);
  vec3 h = normalize(v + l);
  float ndh = max(dot(n, h), 0.0);
  float vdh = max(dot(v, h), 0.0);
  vec3 f = fresnelSchlick(vdh, f0);
  float dd = ndh * ndh * (a2 - 1.0) + 1.0;
  float omk = 1.0 - k;
  float dVis = (a2 * 0.25) / (max(3.14159265 * dd * dd, 1e-6) * max(gvDenom * (ndl * omk + k), 1e-5));
  return ((1.0 - f) * diffBase + dVis * f) * (radiance * ndl);
}

vec3 perturbNormal(vec3 N, vec3 wp, vec2 uv, float scale) {
  vec3 mapN = texture(uNormalMap, uv).xyz * 2.0 - 1.0;
  mapN.xy *= scale;
  vec3 dp1 = dFdx(wp);
  vec3 dp2 = dFdy(wp);
  vec2 duv1 = dFdx(uv);
  vec2 duv2 = dFdy(uv);
  vec3 dp2perp = cross(dp2, N);
  vec3 dp1perp = cross(N, dp1);
  vec3 T = dp2perp * duv1.x + dp1perp * duv2.x;
  vec3 B = dp2perp * duv1.y + dp1perp * duv2.y;
  float invmax = inversesqrt(max(dot(T, T), dot(B, B)) + 1e-8);
  mat3 TBN = mat3(T * invmax, B * invmax, N);
  return normalize(TBN * mapN);
}

float sampleShadowPcf(vec4 shadowPos, vec3 N, vec3 L) {
  if (uShadowParams.y <= 0.001) return 1.0;
  float ndl = max(dot(N, L), 0.0);
  if (ndl <= 0.01) return 1.0 - uShadowParams.y;
  vec3 proj = shadowPos.xyz / max(shadowPos.w, 1e-5);
  proj = proj * 0.5 + 0.5;
  float edgeX = smoothstep(0.0, 0.06, proj.x) * (1.0 - smoothstep(0.94, 1.0, proj.x));
  float edgeY = smoothstep(0.0, 0.06, proj.y) * (1.0 - smoothstep(0.94, 1.0, proj.y));
  float edgeFade = edgeX * edgeY;
  if (edgeFade <= 0.001 || proj.z > 0.999) return 1.0;
  float bias = max(uShadowParams.x * (1.0 - ndl) * 1.35, uShadowParams.x * 0.36);
  vec2 texel = vec2(1.0 / 2048.0);
  float lit = 0.0;
  for (int x = -1; x <= 1; x++) {
    for (int y = -1; y <= 1; y++) {
      float depth = texture(uShadowMap, proj.xy + vec2(float(x), float(y)) * texel * 1.20).r;
      lit += (proj.z - bias <= depth) ? 1.0 : 0.0;
    }
  }
  lit /= 9.0;
  return mix(1.0, lit, uShadowParams.y * edgeFade);
}

vec3 envRadiance(vec3 d, float rough, vec3 keyDir, vec3 keyTint) {
  vec3 ground = vec3(0.014, 0.016, 0.022);
  vec3 horizon = vec3(0.055, 0.068, 0.095);
  vec3 zenith = vec3(0.11, 0.13, 0.18);
  vec3 col = mix(ground, horizon, smoothstep(-0.35, 0.15, d.y));
  col = mix(col, zenith, smoothstep(0.20, 0.85, d.y));
  float r2 = rough * rough;
  float dk = max(dot(d, keyDir), 0.0);
  col += keyTint * 0.45 * pow(dk, mix(36.0, 3.0, r2));
  return col;
}

vec3 evalDynamicLights(vec3 worldPos, vec3 normal, vec3 viewDir, vec3 albedo, float roughness, float metallic) {
  if (uDynLightCount <= 0) return vec3(0.0);
  float r = clamp(roughness, 0.08, 1.0);
  float a = r * r;
  float a2 = a * a;
  float r1 = r + 1.0;
  float k = r1 * r1 * 0.125;
  float ndv = max(dot(normal, viewDir), 0.0);
  float gvDenom = ndv * (1.0 - k) + k;
  float m = clamp(metallic, 0.0, 1.0);
  vec3 f0 = mix(vec3(0.04), albedo, m);
  vec3 diffBase = (1.0 - m) * albedo * INV_PI;
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 16; i++) {
    if (i >= uDynLightCount) break;
    vec4 posRad = uDynLightPosRad[i];
    vec4 colInt = uDynLightColInt[i];
    float rad = max(posRad.w, 0.001);
    vec3 toL = posRad.xyz - worldPos;
    float dist2 = dot(toL, toL);
    if (dist2 < rad * rad) {
      float dist = sqrt(dist2);
      vec3 L = toL / max(dist, 0.0001);
      float ratio = dist / rad;
      float window = max(1.0 - ratio * ratio, 0.0);
      float atten = (window * window) / (1.0 + 0.55 * dist2);
      acc += shadeGgx(L, colInt.rgb * (colInt.w * atten * 1.85), normal, viewDir, diffBase, f0, a2, k, gvDenom);
    }
  }
  return acc;
}

${preHook}

${hook}

${postHook}

void main() {
  int shadingId = int(floor(vMat + 0.5));
  float time = uCamPosTime.w;

  vec3 N = normalize(vNormal);
  if (!gl_FrontFacing) N = -N;
  vec4 preOut;
  if (evalGlbPreSample(shadingId, vWorldPos, vLocalPos, N, vUv, vColor, vEmissive, time, vIsSkinned, preOut)) {
    fragColor = preOut;
    return;
  }

  vec4 baseTex = texture(uBaseMap, vUv);
  float alpha = baseTex.a * uBaseColor.a * vColor.a;
  if (uMatPbr.w > 0.0 && alpha < uMatPbr.w) discard;

  vec3 albedo = baseTex.rgb * uBaseColor.rgb * vColor.rgb;
  vec3 orm = texture(uMrMap, vUv).rgb;
  float ao = clamp(orm.r, 0.0, 1.0);
  float metallic = clamp(uMatPbr.x * orm.b, 0.0, 1.0);
  float roughness = clamp(uMatPbr.y * orm.g, 0.08, 1.0);

  vec3 matEmissive = texture(uEmissiveMap, vUv).rgb * uEmissiveFactor;
  vec3 totalEmissive = matEmissive + vEmissive;

  if (uNormalInfo.x > 0.5 && uNormalInfo.y > 0.001) {
    N = perturbNormal(N, vWorldPos, vUv, uNormalInfo.y);
  }
  vec3 V = normalize(uCamPosTime.xyz - vWorldPos);
  float ndv = max(dot(N, V), 0.0);

  if (shadingId >= 16) {
    vec4 customOut;
    if (evalCustomGlbShading(shadingId, vWorldPos, vLocalPos, N, V, albedo, alpha, totalEmissive, ao, metallic, roughness, time, vIsSkinned, customOut)) {
      fragColor = customOut;
      return;
    }
  }

  if (shadingId == 1) {
    fragColor = vec4(albedo + totalEmissive, alpha);
    return;
  }

  vec3 keyDir = length(uKeyDirAmbient.xyz) > 0.001
    ? normalize(uKeyDirAmbient.xyz)
    : normalize(vec3(-0.48, 0.78, -0.38));

  if (uMatPbr.z > 0.5) {
    vec3 H1 = normalize(keyDir + V);
    float specSharp = pow(max(dot(N, H1), 0.0), 120.0);
    float specBroad = pow(max(dot(N, H1), 0.0), 28.0) * 0.25;
    float fres = pow(1.0 - ndv, 2.6);
    vec3 glassCol = albedo * (0.20 + 0.35 * fres)
      + vec3(1.10, 1.05, 1.02) * (specSharp * 2.0 + specBroad)
      + totalEmissive;
    float glassAlpha = clamp(0.16 + fres * 0.54 + specSharp * 0.75, 0.0, 0.88);
    fragColor = vec4(glassCol, glassAlpha);
    return;
  }

  float a = roughness * roughness;
  float a2 = a * a;
  float rough1 = roughness + 1.0;
  float k = rough1 * rough1 * 0.125;
  float gvDenom = ndv * (1.0 - k) + k;
  vec3 f0 = mix(vec3(0.04), albedo, metallic);
  vec3 diffBase = (1.0 - metallic) * albedo * INV_PI;
  float ambStrength = uKeyDirAmbient.w > 0.001 ? uKeyDirAmbient.w : 0.08;
  float shadow = sampleShadowPcf(vShadowPos, N, keyDir);

  vec3 keyCol = vec3(1.38, 1.42, 1.50);
  vec3 total = shadeGgx(keyDir, keyCol * shadow, N, V, diffBase, f0, a2, k, gvDenom);
  vec3 bounceDir = normalize(vec3(0.58, 0.46, 0.62));
  total += shadeGgx(bounceDir, vec3(0.18, 0.23, 0.32) * mix(0.42, 1.0, shadow), N, V, diffBase, f0, a2, k, gvDenom);

  for (int i = 0; i < 16; i++) {
    if (i >= uLightCount) break;
    vec4 posRad = uLightPosRad[i];
    vec4 colInt = uLightColInt[i];
    float rad = max(posRad.w, 0.001);
    vec3 toL = posRad.xyz - vWorldPos;
    float dist2 = dot(toL, toL);
    if (dist2 < rad * rad) {
      float dist = sqrt(dist2);
      vec3 L = toL / max(dist, 0.0001);
      float ratio = dist / rad;
      float window = max(1.0 - ratio * ratio, 0.0);
      float atten = (window * window) / (1.0 + 0.55 * dist2);
      total += shadeGgx(L, colInt.rgb * (colInt.w * atten * 1.85), N, V, diffBase, f0, a2, k, gvDenom);
    }
  }
  total += evalDynamicLights(vWorldPos, N, V, albedo, roughness, metallic);

  vec3 hemiAmb = mix(vec3(0.015, 0.018, 0.026), vec3(0.070, 0.088, 0.125), N.y * 0.5 + 0.5);
  vec3 refl = reflect(-V, N);
  vec3 fEnv = fresnelRough(ndv, f0, roughness);
  vec3 kdEnv = (1.0 - fEnv) * (1.0 - metallic);
  vec3 specEnv = envRadiance(refl, roughness, keyDir, keyCol * 0.45) * fEnv * (1.0 - roughness * 0.55) * mix(0.32, 1.0, shadow);
  vec3 ambient = kdEnv * albedo * hemiAmb * (ambStrength * 6.4);
  vec3 lit = (ambient + total) * ao + specEnv + totalEmissive;
  lit = evalPostPbr(shadingId, lit, vWorldPos, vLocalPos, N, V, albedo, ao, metallic, roughness, shadow, time, vIsSkinned);

  fragColor = vec4(max(lit, vec3(0.0)), alpha);
}
`;
}

const FULLSCREEN_VS = `#version 300 es
precision highp float;
out vec2 vUv;
const vec2 POS[3] = vec2[3](
  vec2(-1.0, -1.0),
  vec2(3.0, -1.0),
  vec2(-1.0, 3.0)
);
void main() {
  vec2 p = POS[gl_VertexID];
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

const SKYBOX_VS = `#version 300 es
precision highp float;
out vec2 vNdc;
const vec2 POS[3] = vec2[3](
  vec2(-1.0, -1.0),
  vec2(3.0, -1.0),
  vec2(-1.0, 3.0)
);
void main() {
  vec2 p = POS[gl_VertexID];
  vNdc = p;
  gl_Position = vec4(p, 1.0, 1.0);
}
`;

const SKYBOX_FS = `#version 300 es
precision highp float;

in vec2 vNdc;

uniform mat4 uInvViewProj;
uniform vec4 uCamPosTime;
uniform vec3 uSkyZenith;
uniform vec3 uSkyHorizon;
uniform vec3 uSkyNadir;
uniform vec3 uSkySunDir;
uniform vec4 uSkySunRgbMist;

out vec4 fragColor;

float skyNoise(vec2 p) {
  return sin(p.x * 1.7 + sin(p.y * 1.3)) * 0.5 + 0.5;
}

void main() {
  vec4 nearP = uInvViewProj * vec4(vNdc, -1.0, 1.0);
  vec4 farP = uInvViewProj * vec4(vNdc, 1.0, 1.0);
  vec3 p0 = nearP.xyz / (abs(nearP.w) > 1e-5 ? nearP.w : 1.0);
  vec3 p1 = farP.xyz / (abs(farP.w) > 1e-5 ? farP.w : 1.0);
  vec3 dir = normalize(p1 - p0);

  vec3 zenithLin = pow(max(uSkyZenith, vec3(0.0)), vec3(2.2));
  vec3 horizonLin = pow(max(uSkyHorizon, vec3(0.0)), vec3(2.2));
  vec3 nadirLin = pow(max(uSkyNadir, vec3(0.0)), vec3(2.2));
  vec3 sunLin = pow(max(uSkySunRgbMist.rgb, vec3(0.0)), vec3(2.2));

  float y = clamp(dir.y, -1.0, 1.0);
  vec3 col = y >= 0.0
    ? mix(horizonLin, zenithLin, pow(y, 0.52))
    : mix(horizonLin, nadirLin, pow(-y, 0.65));

  float mist = clamp(uSkySunRgbMist.w, 0.0, 1.0);
  if (mist > 0.001) {
    float az = atan(dir.z, dir.x);
    float drift = uCamPosTime.w * 0.035;
    float w1 = skyNoise(vec2(az * 2.4 + drift, y * 6.5));
    float w2 = skyNoise(vec2(az * 5.2 - drift * 0.7, y * 11.0 + 1.4));
    float cloud = smoothstep(0.32, 0.86, w1 * 0.65 + w2 * 0.35);
    float band = exp(-pow((y - 0.06) * 5.2, 2.0));
    col = mix(col, mix(horizonLin, sunLin, 0.25) * 1.12, cloud * band * mist * 0.65);
  }

  vec3 sunDir = length(uSkySunDir) > 0.001 ? normalize(uSkySunDir) : normalize(vec3(-0.4, 0.75, -0.35));
  float sd = max(dot(dir, sunDir), 0.0);
  float halo = pow(sd, 10.0) * 0.26 + pow(sd, 96.0) * 0.72;
  float disc = smoothstep(0.9982, 0.9994, sd) * 2.4;
  col += sunLin * (halo + disc);

  fragColor = vec4(max(col, vec3(0.0)), 1.0);
}
`;

const BLOOM_EXTRACT_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uSceneTex;
uniform float uThreshold;
out vec4 fragColor;

void main() {
  vec3 col = texture(uSceneTex, vUv).rgb;
  float peak = max(col.r, max(col.g, col.b));
  float soft = smoothstep(uThreshold * 0.75, uThreshold * 1.45, peak);
  float contrib = max(peak - uThreshold, 0.0) / max(peak, 1e-4);
  fragColor = vec4(col * max(contrib, soft * 0.38), 1.0);
}
`;

const BLOOM_BLUR_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uDir;
out vec4 fragColor;

void main() {
  vec3 sum = texture(uTex, vUv).rgb * 0.227027;
  sum += texture(uTex, vUv + uDir * 1.384615).rgb * 0.316216;
  sum += texture(uTex, vUv - uDir * 1.384615).rgb * 0.316216;
  sum += texture(uTex, vUv + uDir * 3.230769).rgb * 0.070270;
  sum += texture(uTex, vUv - uDir * 3.230769).rgb * 0.070270;
  fragColor = vec4(sum, 1.0);
}
`;

const POST_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uSceneTex;
uniform sampler2D uBloomTex;
uniform sampler2D uDepthTex;
uniform vec2 uInvRes;
uniform vec4 uPostParams;
uniform vec4 uOutlineParams;
uniform vec3 uOutlineColor;
out vec4 fragColor;

vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

float fastPerceptualLuma(vec3 c, float exposure) {
  float y = max(dot(c, vec3(0.299, 0.587, 0.114)) * exposure, 0.0);
  return sqrt(y / (1.0 + y));
}

void main() {
  float bloomStr = uPostParams.y;
  float vigStr = uPostParams.z;
  float exposure = uPostParams.w > 0.01 ? uPostParams.w : 1.0;

  vec3 bloom = texture(uBloomTex, vUv).rgb * bloomStr;
  vec3 rgbM = max(texture(uSceneTex, vUv).rgb, vec3(0.0));
  float lM = fastPerceptualLuma(rgbM, exposure);
  float lNW = fastPerceptualLuma(texture(uSceneTex, vUv + vec2(-1.0, -1.0) * uInvRes).rgb, exposure);
  float lNE = fastPerceptualLuma(texture(uSceneTex, vUv + vec2(1.0, -1.0) * uInvRes).rgb, exposure);
  float lSW = fastPerceptualLuma(texture(uSceneTex, vUv + vec2(-1.0, 1.0) * uInvRes).rgb, exposure);
  float lSE = fastPerceptualLuma(texture(uSceneTex, vUv + vec2(1.0, 1.0) * uInvRes).rgb, exposure);

  float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE)));
  float lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));

  vec3 aaHdr = rgbM;
  if (lMax - lMin > max(0.04, lMax * 0.12)) {
    vec2 dir;
    dir.x = -((lNW + lNE) - (lSW + lSE));
    dir.y = ((lNW + lSW) - (lNE + lSE));
    float dirReduce = max((lNW + lNE + lSW + lSE) * 0.03125, 0.0078125);
    float rcpDirMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
    dir = clamp(dir * rcpDirMin, vec2(-4.0), vec2(4.0)) * uInvRes;
    vec3 rgbA = 0.5 * (
      max(texture(uSceneTex, vUv + dir * (1.0 / 3.0 - 0.5)).rgb, vec3(0.0)) +
      max(texture(uSceneTex, vUv + dir * (2.0 / 3.0 - 0.5)).rgb, vec3(0.0))
    );
    vec3 rgbB = rgbA * 0.5 + 0.25 * (
      max(texture(uSceneTex, vUv + dir * -0.5).rgb, vec3(0.0)) +
      max(texture(uSceneTex, vUv + dir * 0.5).rgb, vec3(0.0))
    );
    float lB = fastPerceptualLuma(rgbB, exposure);
    aaHdr = (lB < lMin || lB > lMax) ? rgbA : rgbB;
  }

  vec3 mapped = aces(max(aaHdr + bloom, vec3(0.0)) * exposure);
  vec3 finalCol = pow(mapped, vec3(1.0 / 2.2));
  if (uOutlineParams.x > 0.001) {
    float dC = texture(uDepthTex, vUv).r;
    float dL = texture(uDepthTex, vUv + vec2(-1.0, 0.0) * uInvRes).r;
    float dR = texture(uDepthTex, vUv + vec2(1.0, 0.0) * uInvRes).r;
    float dU = texture(uDepthTex, vUv + vec2(0.0, -1.0) * uInvRes).r;
    float dD = texture(uDepthTex, vUv + vec2(0.0, 1.0) * uInvRes).r;
    float zC = 1.0 / max(1.0 - dC, 1e-4);
    float zL = 1.0 / max(1.0 - dL, 1e-4);
    float zR = 1.0 / max(1.0 - dR, 1e-4);
    float zU = 1.0 / max(1.0 - dU, 1e-4);
    float zD = 1.0 / max(1.0 - dD, 1e-4);
    float minZ = min(zC, min(min(zL, zR), min(zU, zD)));
    float edge = (abs(zL - zC) + abs(zR - zC) + abs(zU - zC) + abs(zD - zC)) / max(minZ, 1.0);
    float thresh = max(uOutlineParams.y, 0.001);
    float ink = smoothstep(thresh * 0.5, thresh * 1.5, edge) * clamp(uOutlineParams.x, 0.0, 1.0);
    finalCol = mix(finalCol, uOutlineColor, ink);
  }
  vec2 d = vUv * 2.0 - 1.0;
  float vig = 1.0 - dot(d * vec2(0.85, 0.92), d * vec2(0.85, 0.92)) * vigStr;
  finalCol *= clamp(vig, 0.35, 1.0);
  fragColor = vec4(finalCol, 1.0);
}
`;

const UI2D_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec4 iRect;
layout(location = 1) in vec4 iUvRect;
layout(location = 2) in vec4 iColor;

uniform vec2 uViewport;

out vec2 vUv;
out vec4 vUvRect;
out vec4 vColor;

const vec2 CORNERS[4] = vec2[4](
  vec2(0.0, 0.0),
  vec2(1.0, 0.0),
  vec2(0.0, 1.0),
  vec2(1.0, 1.0)
);

void main() {
  vec2 c = CORNERS[gl_VertexID];
  vec2 px = iRect.xy + c * iRect.zw;
  vec2 ndc = vec2(
    (px.x / uViewport.x) * 2.0 - 1.0,
    1.0 - (px.y / uViewport.y) * 2.0
  );
  gl_Position = vec4(ndc, 0.0, 1.0);
  vUv = mix(iUvRect.xy, iUvRect.zw, c);
  vUvRect = iUvRect;
  vColor = iColor;
}
`;

const UI2D_SPRITE_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec4 iGeom;
layout(location = 1) in vec4 iUvRect;
layout(location = 2) in vec4 iColor;
layout(location = 3) in vec4 iXform;

uniform vec2 uViewport;

out vec2 vUv;
out vec4 vUvRect;
out vec4 vColor;

const vec2 CORNERS[4] = vec2[4](
  vec2(0.0, 0.0),
  vec2(1.0, 0.0),
  vec2(0.0, 1.0),
  vec2(1.0, 1.0)
);

void main() {
  vec2 c = CORNERS[gl_VertexID];
  vec2 local = (c - 0.5) * iGeom.zw;
  float ca = cos(iXform.x);
  float sa = sin(iXform.x);
  vec2 rot = vec2(local.x * ca - local.y * sa, local.x * sa + local.y * ca);
  vec2 px = iGeom.xy + rot;
  vec2 ndc = vec2(
    (px.x / uViewport.x) * 2.0 - 1.0,
    1.0 - (px.y / uViewport.y) * 2.0
  );
  gl_Position = vec4(ndc, 0.0, 1.0);
  vUv = mix(iUvRect.xy, iUvRect.zw, c);
  vUvRect = iUvRect;
  vColor = iColor;
}
`;

const UI2D_FS = `#version 300 es
precision highp float;

in vec2 vUv;
in vec4 vUvRect;
in vec4 vColor;

uniform sampler2D uTex;
uniform float uTexMode;
uniform float uMultiply;

out vec4 fragColor;

void main() {
  vec4 outCol;
  if (vUvRect.x < 0.0) {
    outCol = vColor;
  } else if (uTexMode > 1.5) {
    float dist = texture(uTex, vUv).r;
    float w = clamp(fwidth(dist) * 0.85, 0.035, 0.14);
    float a = smoothstep(0.5 - w, 0.5 + w, dist);
    if (a < 0.01) discard;
    outCol = vec4(vColor.rgb, vColor.a * a);
  } else if (uTexMode > 0.5) {
    vec4 s = texture(uTex, vUv);
    outCol = vec4(vColor.rgb * s.rgb, vColor.a * s.a);
  } else {
    float mask = texture(uTex, vUv).r;
    outCol = vec4(vColor.rgb, vColor.a * mask);
  }
  if (uMultiply > 0.5) {
    fragColor = vec4(mix(vec3(1.0), outCol.rgb, clamp(outCol.a, 0.0, 1.0)), 1.0);
  } else {
    fragColor = outCol;
  }
}
`;

function compileShader(gl, type, source, label) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`Shader compile failed (${label}): ${log}`);
  }
  return shader;
}

function linkProgram(gl, vsSrc, fsSrc, name) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc, `${name}:vs`);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc, `${name}:fs`);
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(prog);
    gl.deleteProgram(prog);
    throw new Error(`Program link failed (${name}): ${log}`);
  }
  prog.__gotaName = name;
  return prog;
}

function queryShadowUniforms(gl, prog) {
  return {
    prog,
    uLightViewProj: gl.getUniformLocation(prog, 'uLightViewProj'),
    uModel: gl.getUniformLocation(prog, 'uModel'),
    uPartModel: gl.getUniformLocation(prog, 'uPartModel'),
    uBones: gl.getUniformLocation(prog, 'uBones'),
    shadowVersion: -1,
  };
}

function invertMat4(out, m) {
  const a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3];
  const a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7];
  const a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11];
  const a30 = m[12], a31 = m[13], a32 = m[14], a33 = m[15];
  const b00 = a00 * a11 - a01 * a10;
  const b01 = a00 * a12 - a02 * a10;
  const b02 = a00 * a13 - a03 * a10;
  const b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11;
  const b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30;
  const b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30;
  const b09 = a21 * a32 - a22 * a31;
  const b10 = a21 * a33 - a23 * a31;
  const b11 = a22 * a33 - a23 * a32;
  const det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (Math.abs(det) < 1e-12) {
    out.set(IDENTITY_MAT4);
    return false;
  }
  const inv = 1.0 / det;
  out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * inv;
  out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * inv;
  out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * inv;
  out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * inv;
  out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * inv;
  out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * inv;
  out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * inv;
  out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * inv;
  out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * inv;
  out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * inv;
  out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * inv;
  out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * inv;
  out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * inv;
  out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * inv;
  out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * inv;
  out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * inv;
  return true;
}

function queryLitUniforms(gl, prog) {
  const pass = {
    prog,
    uViewProj: gl.getUniformLocation(prog, 'uViewProj'),
    uModel: gl.getUniformLocation(prog, 'uModel'),
    uLightViewProj: gl.getUniformLocation(prog, 'uLightViewProj'),
    uShadowParams: gl.getUniformLocation(prog, 'uShadowParams'),
    uTint: gl.getUniformLocation(prog, 'uTint'),
    uEmissiveMat: gl.getUniformLocation(prog, 'uEmissiveMat'),
    uUseVertAlpha: gl.getUniformLocation(prog, 'uUseVertAlpha'),
    uHasWorldTex: gl.getUniformLocation(prog, 'uHasWorldTex'),
    uCamPosTime: gl.getUniformLocation(prog, 'uCamPosTime'),
    uKeyDirAmbient: gl.getUniformLocation(prog, 'uKeyDirAmbient'),
    uLightCount: gl.getUniformLocation(prog, 'uLightCount'),
    uLightPosRad: gl.getUniformLocation(prog, 'uLightPosRad'),
    uLightColInt: gl.getUniformLocation(prog, 'uLightColInt'),
    uDynLightCount: gl.getUniformLocation(prog, 'uDynLightCount'),
    uDynLightPosRad: gl.getUniformLocation(prog, 'uDynLightPosRad'),
    uDynLightColInt: gl.getUniformLocation(prog, 'uDynLightColInt'),
    camVersion: -1,
    lightVersion: -1,
    dynLightVersion: -1,
    shadowVersion: -1,
  };
  const smLoc = gl.getUniformLocation(prog, 'uShadowMap');
  const wtLoc = gl.getUniformLocation(prog, 'uWorldTex');
  if (smLoc !== null || wtLoc !== null) {
    gl.useProgram(prog);
    if (smLoc !== null) gl.uniform1i(smLoc, 4);
    if (wtLoc !== null) gl.uniform1i(wtLoc, 0);
    gl.useProgram(null);
  }
  return pass;
}

function queryGlbUniforms(gl, prog) {
  const base = queryLitUniforms(gl, prog);
  base.uPartModel = gl.getUniformLocation(prog, 'uPartModel');
  base.uBaseColor = gl.getUniformLocation(prog, 'uBaseColor');
  base.uEmissiveFactor = gl.getUniformLocation(prog, 'uEmissiveFactor');
  base.uMatPbr = gl.getUniformLocation(prog, 'uMatPbr');
  base.uNormalInfo = gl.getUniformLocation(prog, 'uNormalInfo');
  base.uBones = gl.getUniformLocation(prog, 'uBones');
  gl.useProgram(prog);
  gl.uniform1i(gl.getUniformLocation(prog, 'uBaseMap'), 0);
  gl.uniform1i(gl.getUniformLocation(prog, 'uMrMap'), 1);
  gl.uniform1i(gl.getUniformLocation(prog, 'uEmissiveMap'), 2);
  gl.uniform1i(gl.getUniformLocation(prog, 'uNormalMap'), 3);
  gl.uniform1i(gl.getUniformLocation(prog, 'uShadowMap'), 4);
  gl.useProgram(null);
  return base;
}

export function createGpuShell(gl, canvas, audio = null, shaders = {}) {
  const hasHdrFbo = Boolean(gl.getExtension('EXT_color_buffer_float'));

  const shadowStatic = queryShadowUniforms(gl, linkProgram(gl, SHADOW_STATIC_VS, SHADOW_FS, 'shadowStatic'));
  const shadowInst = queryShadowUniforms(gl, linkProgram(gl, SHADOW_INST_VS, SHADOW_FS, 'shadowInst'));
  const shadowSkin = queryShadowUniforms(gl, linkProgram(gl, SHADOW_SKIN_VS, SHADOW_FS, 'shadowSkin'));

  const worldFs = buildWorldFs(shaders.worldCustomFs);
  const glbFs = buildGlbFs(shaders.glbPreSampleFs, shaders.glbCustomFs, shaders.postPbrHook);

  const world3d = queryLitUniforms(gl, linkProgram(gl, WORLD3D_VS, worldFs, 'world3d'));
  const glb3d = queryGlbUniforms(gl, linkProgram(gl, GLB3D_VS, glbFs, 'glb3d'));
  const glbInst3d = queryGlbUniforms(gl, linkProgram(gl, GLB_INST3D_VS, glbFs, 'glbInst3d'));
  const glbSkin3d = queryGlbUniforms(gl, linkProgram(gl, GLB_SKIN3D_VS, glbFs, 'glbSkin3d'));

  const skyProg = linkProgram(gl, SKYBOX_VS, SKYBOX_FS, 'skybox');
  const skyPass = {
    prog: skyProg,
    uInvViewProj: gl.getUniformLocation(skyProg, 'uInvViewProj'),
    uCamPosTime: gl.getUniformLocation(skyProg, 'uCamPosTime'),
    uSkyZenith: gl.getUniformLocation(skyProg, 'uSkyZenith'),
    uSkyHorizon: gl.getUniformLocation(skyProg, 'uSkyHorizon'),
    uSkyNadir: gl.getUniformLocation(skyProg, 'uSkyNadir'),
    uSkySunDir: gl.getUniformLocation(skyProg, 'uSkySunDir'),
    uSkySunRgbMist: gl.getUniformLocation(skyProg, 'uSkySunRgbMist'),
  };

  const bloomExtractProg = linkProgram(gl, FULLSCREEN_VS, BLOOM_EXTRACT_FS, 'bloomExtract');
  const bloomExtract = {
    prog: bloomExtractProg,
    uSceneTex: gl.getUniformLocation(bloomExtractProg, 'uSceneTex'),
    uThreshold: gl.getUniformLocation(bloomExtractProg, 'uThreshold'),
  };
  gl.useProgram(bloomExtractProg);
  gl.uniform1i(bloomExtract.uSceneTex, 0);

  const bloomBlurProg = linkProgram(gl, FULLSCREEN_VS, BLOOM_BLUR_FS, 'bloomBlur');
  const bloomBlur = {
    prog: bloomBlurProg,
    uTex: gl.getUniformLocation(bloomBlurProg, 'uTex'),
    uDir: gl.getUniformLocation(bloomBlurProg, 'uDir'),
  };
  gl.useProgram(bloomBlurProg);
  gl.uniform1i(bloomBlur.uTex, 0);

  const postProg = linkProgram(gl, FULLSCREEN_VS, POST_FS, 'postComposite');
  const postPass = {
    prog: postProg,
    uSceneTex: gl.getUniformLocation(postProg, 'uSceneTex'),
    uBloomTex: gl.getUniformLocation(postProg, 'uBloomTex'),
    uDepthTex: gl.getUniformLocation(postProg, 'uDepthTex'),
    uInvRes: gl.getUniformLocation(postProg, 'uInvRes'),
    uPostParams: gl.getUniformLocation(postProg, 'uPostParams'),
    uOutlineParams: gl.getUniformLocation(postProg, 'uOutlineParams'),
    uOutlineColor: gl.getUniformLocation(postProg, 'uOutlineColor'),
  };
  gl.useProgram(postProg);
  gl.uniform1i(postPass.uSceneTex, 0);
  gl.uniform1i(postPass.uBloomTex, 1);
  gl.uniform1i(postPass.uDepthTex, 2);

  const uiProg = linkProgram(gl, UI2D_VS, UI2D_FS, 'ui2d');
  const ui2d = {
    prog: uiProg,
    uViewport: gl.getUniformLocation(uiProg, 'uViewport'),
    uTex: gl.getUniformLocation(uiProg, 'uTex'),
    uTexMode: gl.getUniformLocation(uiProg, 'uTexMode'),
    uMultiply: gl.getUniformLocation(uiProg, 'uMultiply'),
  };
  gl.useProgram(ui2d.prog);
  gl.uniform1i(ui2d.uTex, 0);

  const uiSpriteProg = linkProgram(gl, UI2D_SPRITE_VS, UI2D_FS, 'uiSprites');
  const uiSprites = {
    prog: uiSpriteProg,
    uViewport: gl.getUniformLocation(uiSpriteProg, 'uViewport'),
    uTex: gl.getUniformLocation(uiSpriteProg, 'uTex'),
    uTexMode: gl.getUniformLocation(uiSpriteProg, 'uTexMode'),
    uMultiply: gl.getUniformLocation(uiSpriteProg, 'uMultiply'),
  };
  gl.useProgram(uiSprites.prog);
  gl.uniform1i(uiSprites.uTex, 0);
  gl.useProgram(null);

  const emptyVao = gl.createVertexArray();
  const fallbacks = createFallbackTextures(gl);

  const fallbackTex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, fallbackTex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 1, 1, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array([255]));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  const shadowTex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE4);
  gl.bindTexture(gl.TEXTURE_2D, shadowTex);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADOW_SIZE, SHADOW_SIZE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.activeTexture(gl.TEXTURE0);

  const shadowFbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shadowTex, 0);
  gl.drawBuffers([gl.NONE]);
  gl.readBuffer(gl.NONE);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  const maxRbSize = Math.min(
    gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) || 4096,
    gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096,
  );
  let rtWidth = 0;
  let rtHeight = 0;
  let bloomW = 0;
  let bloomH = 0;
  let fboReady = false;
  let sceneFbo = null;
  let sceneColorTex = null;
  let sceneDepthTex = null;
  let bloomFboA = null;
  let bloomTexA = null;
  let bloomFboB = null;
  let bloomTexB = null;

  function createColorTarget(w, h) {
    const tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    const fmt = hasHdrFbo ? gl.RGBA16F : gl.RGBA8;
    const type = hasHdrFbo ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
    gl.texImage2D(gl.TEXTURE_2D, 0, fmt, w, h, 0, gl.RGBA, type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  function ensureRenderTargets(reqW, reqH) {
    if (reqW <= 0 || reqH <= 0) return;
    const w = Math.max(1, Math.min(reqW, maxRbSize));
    const h = Math.max(1, Math.min(reqH, maxRbSize));
    if (rtWidth === w && rtHeight === h && sceneFbo && fboReady) return;
    rtWidth = w;
    rtHeight = h;
    bloomW = Math.max(1, w >> 1);
    bloomH = Math.max(1, h >> 1);

    if (sceneFbo) gl.deleteFramebuffer(sceneFbo);
    if (sceneColorTex) gl.deleteTexture(sceneColorTex);
    if (sceneDepthTex) gl.deleteTexture(sceneDepthTex);
    if (bloomFboA) gl.deleteFramebuffer(bloomFboA);
    if (bloomTexA) gl.deleteTexture(bloomTexA);
    if (bloomFboB) gl.deleteFramebuffer(bloomFboB);
    if (bloomTexB) gl.deleteTexture(bloomTexB);

    sceneColorTex = createColorTarget(w, h);
    sceneDepthTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, sceneDepthTex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    sceneFbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, sceneFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sceneColorTex, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, sceneDepthTex, 0);
    const sceneStatus = gl.checkFramebufferStatus(gl.FRAMEBUFFER);

    bloomTexA = createColorTarget(bloomW, bloomH);
    bloomFboA = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, bloomFboA);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, bloomTexA, 0);
    const bloomAStatus = gl.checkFramebufferStatus(gl.FRAMEBUFFER);

    bloomTexB = createColorTarget(bloomW, bloomH);
    bloomFboB = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, bloomFboB);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, bloomTexB, 0);
    const bloomBStatus = gl.checkFramebufferStatus(gl.FRAMEBUFFER);

    fboReady = (
      sceneStatus === gl.FRAMEBUFFER_COMPLETE &&
      bloomAStatus === gl.FRAMEBUFFER_COMPLETE &&
      bloomBStatus === gl.FRAMEBUFFER_COMPLETE
    );
    if (!fboReady) {
      console.warn(`Render target incomplete (scene=${sceneStatus}, bloomA=${bloomAStatus}, bloomB=${bloomBStatus}); falling back to default framebuffer.`);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    stTex0 = null;
  }

  const instanceVbo = gl.createBuffer();
  let instanceCapFloats = 1024 * 12;
  gl.bindBuffer(gl.ARRAY_BUFFER, instanceVbo);
  gl.bufferData(gl.ARRAY_BUFFER, instanceCapFloats * 4, gl.DYNAMIC_DRAW);

  const uiVbo = gl.createBuffer();
  let uiCapFloats = 2048 * 12;
  gl.bindBuffer(gl.ARRAY_BUFFER, uiVbo);
  gl.bufferData(gl.ARRAY_BUFFER, uiCapFloats * 4, gl.DYNAMIC_DRAW);

  const uiVao = gl.createVertexArray();
  gl.bindVertexArray(uiVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, uiVbo);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 48, 0);
  gl.vertexAttribDivisor(0, 1);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 48, 16);
  gl.vertexAttribDivisor(1, 1);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 48, 32);
  gl.vertexAttribDivisor(2, 1);

  const uiSpriteVbo = gl.createBuffer();
  let uiSpriteCapFloats = 2048 * 16;
  gl.bindBuffer(gl.ARRAY_BUFFER, uiSpriteVbo);
  gl.bufferData(gl.ARRAY_BUFFER, uiSpriteCapFloats * 4, gl.DYNAMIC_DRAW);

  const uiSpriteVao = gl.createVertexArray();
  gl.bindVertexArray(uiSpriteVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, uiSpriteVbo);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 64, 0);
  gl.vertexAttribDivisor(0, 1);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 64, 16);
  gl.vertexAttribDivisor(1, 1);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 64, 32);
  gl.vertexAttribDivisor(2, 1);
  gl.enableVertexAttribArray(3);
  gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 64, 48);
  gl.vertexAttribDivisor(3, 1);
  gl.bindVertexArray(null);
  gl.bindBuffer(gl.ARRAY_BUFFER, null);

  gl.vertexAttrib3f(1, 0, 1, 0);
  gl.vertexAttrib2f(2, 0, 0);
  gl.vertexAttrib4f(3, 1, 1, 1, 1);
  gl.vertexAttrib4f(4, 0, 0, 0, 0);
  gl.vertexAttrib4f(5, 1, 0, 0, 0);

  const meshes = new Array(MAX_MESHES).fill(null);
  const textures = new Array(MAX_TEXTURES).fill(null);
  const assets = new Array(MAX_ASSETS).fill(null);

  const camViewProj = new Float32Array(16);
  const camInvViewProj = new Float32Array(16);
  camInvViewProj.set(IDENTITY_MAT4);
  const camPosTime = new Float32Array(4);
  const camKeyDirAmbient = new Float32Array(4);
  let camVersion = 0;
  let camInvVersion = -1;

  const lightViewProj = new Float32Array(16);
  const shadowParams = new Float32Array([0.0014, 0.0, 0.0, 0.0]);
  let shadowVersion = 0;
  let inShadowPass = false;
  let usingSceneFbo = false;

  const lightPosRad = new Float32Array(MAX_LIGHTS * 4);
  const lightColInt = new Float32Array(MAX_LIGHTS * 4);
  let lightCount = 0;
  let lightVersion = 0;

  const dynLightPosRad = new Float32Array(MAX_LIGHTS * 4);
  const dynLightColInt = new Float32Array(MAX_LIGHTS * 4);
  let dynLightCount = 0;
  let dynLightVersion = 0;

  const outlineParams = new Float32Array([0.0, 0.25, 0.0, 0.0]);
  const outlineColor = new Float32Array([0.06, 0.05, 0.07]);

  const boneScratch = new Float32Array(MAX_BONES * 16);
  const identityBones = new Float32Array(MAX_BONES * 16);
  for (let b = 0; b < MAX_BONES; b++) {
    const o = b * 16;
    identityBones[o] = 1;
    identityBones[o + 5] = 1;
    identityBones[o + 10] = 1;
    identityBones[o + 15] = 1;
  }

  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.depthMask(true);
  gl.enable(gl.CULL_FACE);
  gl.cullFace(gl.BACK);
  gl.frontFace(gl.CCW);
  gl.disable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

  let stDepthTest = true;
  let stDepthWrite = true;
  let stBlend = false;
  let stBlendMode = 0;
  let stCull = true;
  let stProg = null;
  let stVao = null;
  let stTex0 = fallbackTex;
  let stTex1 = null;
  let stTex2 = null;
  let stTex3 = null;

  function setDepthTest(enabled) {
    if (stDepthTest !== enabled) {
      stDepthTest = enabled;
      if (enabled) gl.enable(gl.DEPTH_TEST);
      else gl.disable(gl.DEPTH_TEST);
    }
  }

  function setDepthWrite(enabled) {
    if (stDepthWrite !== enabled) {
      stDepthWrite = enabled;
      gl.depthMask(enabled);
    }
  }

  function setBlend(enabled, mode = 0) {
    if (stBlend !== enabled) {
      stBlend = enabled;
      if (enabled) gl.enable(gl.BLEND);
      else gl.disable(gl.BLEND);
    }
    const resolved = typeof mode === 'boolean' ? (mode ? 1 : 0) : mode;
    if (enabled && stBlendMode !== resolved) {
      stBlendMode = resolved;
      if (resolved === 1) gl.blendFunc(gl.ONE, gl.ONE);
      else if (resolved === 2) gl.blendFuncSeparate(gl.DST_COLOR, gl.ZERO, gl.ZERO, gl.ONE);
      else gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    }
  }

  function setCull(enabled) {
    if (stCull !== enabled) {
      stCull = enabled;
      if (enabled) gl.enable(gl.CULL_FACE);
      else gl.disable(gl.CULL_FACE);
    }
  }

  function setProg(prog) {
    if (stProg !== prog) {
      stProg = prog;
      gl.useProgram(prog);
    }
  }

  function setVao(vao) {
    if (stVao !== vao) {
      stVao = vao;
      gl.bindVertexArray(vao);
    }
  }

  function setTex0(tex) {
    if (stTex0 !== tex) {
      stTex0 = tex;
      gl.bindTexture(gl.TEXTURE_2D, tex);
    }
  }

  function setTexUnit(unit, tex) {
    if (unit === 0) {
      setTex0(tex);
    } else if (unit === 1) {
      if (stTex1 !== tex) {
        stTex1 = tex;
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.activeTexture(gl.TEXTURE0);
      }
    } else if (unit === 2) {
      if (stTex2 !== tex) {
        stTex2 = tex;
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.activeTexture(gl.TEXTURE0);
      }
    } else if (unit === 3) {
      if (stTex3 !== tex) {
        stTex3 = tex;
        gl.activeTexture(gl.TEXTURE3);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.activeTexture(gl.TEXTURE0);
      }
    }
  }

  function applyDrawFlags(flags) {
    const depthTest = (flags & 1) === 0;
    const additive = (flags & 8) !== 0;
    const blend = (flags & 2) !== 0 || additive;
    const cull = (flags & 4) === 0;
    const noDepthWrite = (flags & 32) !== 0;
    setDepthTest(depthTest);
    setDepthWrite(depthTest && !blend && !noDepthWrite);
    setBlend(blend, additive);
    setCull(cull);
  }

  function applyPartDrawFlags(flags, mat) {
    const depthTest = (flags & 1) === 0;
    const additive = (flags & 8) !== 0;
    const blend = (flags & 2) !== 0 || additive || mat.alphaMode === 'BLEND';
    const cull = (flags & 4) === 0 && !mat.doubleSided;
    const noDepthWrite = (flags & 32) !== 0;
    setDepthTest(depthTest);
    setDepthWrite(depthTest && !blend && !noDepthWrite);
    setBlend(blend, additive);
    setCull(cull);
  }

  function syncLitUniforms(pass) {
    if (pass.camVersion !== camVersion) {
      pass.camVersion = camVersion;
      gl.uniformMatrix4fv(pass.uViewProj, false, camViewProj);
      if (pass.uCamPosTime) gl.uniform4fv(pass.uCamPosTime, camPosTime);
      if (pass.uKeyDirAmbient) gl.uniform4fv(pass.uKeyDirAmbient, camKeyDirAmbient);
    }
    if (pass.lightVersion !== lightVersion && pass.uLightCount) {
      pass.lightVersion = lightVersion;
      gl.uniform1i(pass.uLightCount, lightCount);
      gl.uniform4fv(pass.uLightPosRad, lightPosRad);
      gl.uniform4fv(pass.uLightColInt, lightColInt);
    }
    if (pass.dynLightVersion !== dynLightVersion && pass.uDynLightCount) {
      pass.dynLightVersion = dynLightVersion;
      gl.uniform1i(pass.uDynLightCount, dynLightCount);
      gl.uniform4fv(pass.uDynLightPosRad, dynLightPosRad);
      gl.uniform4fv(pass.uDynLightColInt, dynLightColInt);
    }
    if (pass.uLightViewProj && pass.shadowVersion !== shadowVersion) {
      pass.shadowVersion = shadowVersion;
      gl.uniformMatrix4fv(pass.uLightViewProj, false, lightViewProj);
      if (pass.uShadowParams) gl.uniform4fv(pass.uShadowParams, shadowParams);
    }
  }

  function syncShadowUniforms(pass) {
    if (pass.shadowVersion !== shadowVersion) {
      pass.shadowVersion = shadowVersion;
      gl.uniformMatrix4fv(pass.uLightViewProj, false, lightViewProj);
    }
  }

  function bindGlbPart(pass, part, flags) {
    const mat = part.material;
    applyPartDrawFlags(flags, mat);
    setTexUnit(0, mat.baseMap);
    setTexUnit(1, mat.mrMap);
    setTexUnit(2, mat.emissiveMap);
    setTexUnit(3, mat.normalMap);
    gl.uniformMatrix4fv(pass.uPartModel, false, part.nodeMatrix);
    gl.uniform4f(pass.uBaseColor, mat.baseColor[0], mat.baseColor[1], mat.baseColor[2], mat.baseColor[3]);
    gl.uniform3f(pass.uEmissiveFactor, mat.emissive[0], mat.emissive[1], mat.emissive[2]);
    gl.uniform4f(
      pass.uMatPbr,
      mat.metallic,
      mat.roughness,
      mat.alphaMode === 'BLEND' ? 1.0 : 0.0,
      mat.alphaMode === 'MASK' ? mat.alphaCutoff : 0.0,
    );
    gl.uniform2f(pass.uNormalInfo, mat.hasNormalMap ? 1.0 : 0.0, mat.normalScale);
  }

  function drawGlbParts(pass, asset, partMask, flags, instCount) {
    const parts = asset.parts;
    const passes = asset.hasBlend ? 2 : 1;
    for (let p = 0; p < passes; p++) {
      const wantBlend = p === 1;
      for (let k = 0; k < parts.length; k++) {
        const part = parts[k];
        if (asset.hasBlend && (part.material.alphaMode === 'BLEND') !== wantBlend) continue;
        if (part.partIndex < 32 && ((partMask >>> part.partIndex) & 1) === 0) continue;
        if (part.count === 0) continue;
        bindGlbPart(pass, part, flags);
        if (instCount > 0) {
          setVao(part.instVao);
          if (part.indexType !== null) {
            gl.drawElementsInstanced(part.mode, part.count, part.indexType, 0, instCount);
          } else {
            gl.drawArraysInstanced(part.mode, 0, part.count, instCount);
          }
        } else {
          setVao(part.vao);
          if (part.indexType !== null) {
            gl.drawElements(part.mode, part.count, part.indexType, 0);
          } else {
            gl.drawArrays(part.mode, 0, part.count);
          }
        }
      }
    }
  }

  function drawShadowParts(pass, asset, partMask, instCount) {
    setDepthTest(true);
    setDepthWrite(true);
    setBlend(false);
    setCull(true);
    const parts = asset.parts;
    for (let k = 0; k < parts.length; k++) {
      const part = parts[k];
      if (part.material.alphaMode === 'BLEND') continue;
      if (part.partIndex < 32 && ((partMask >>> part.partIndex) & 1) === 0) continue;
      if (part.count === 0) continue;
      gl.uniformMatrix4fv(pass.uPartModel, false, part.nodeMatrix);
      if (instCount > 0) {
        setVao(part.instVao);
        if (part.indexType !== null) {
          gl.drawElementsInstanced(part.mode, part.count, part.indexType, 0, instCount);
        } else {
          gl.drawArraysInstanced(part.mode, 0, part.count, instCount);
        }
      } else {
        setVao(part.vao);
        if (part.indexType !== null) {
          gl.drawElements(part.mode, part.count, part.indexType, 0);
        } else {
          gl.drawArrays(part.mode, 0, part.count);
        }
      }
    }
  }

  function runPostProcess(threshold, bloomStrength, vignette, exposure) {
    if (!usingSceneFbo || !sceneFbo) return;
    usingSceneFbo = false;
    setDepthTest(false);
    setDepthWrite(false);
    setBlend(false);
    setCull(false);
    setVao(emptyVao);

    gl.bindFramebuffer(gl.FRAMEBUFFER, bloomFboA);
    gl.viewport(0, 0, bloomW, bloomH);
    setProg(bloomExtract.prog);
    setTexUnit(0, sceneColorTex);
    gl.uniform1f(bloomExtract.uThreshold, threshold);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    setProg(bloomBlur.prog);
    for (let pass = 0; pass < 2; pass++) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, bloomFboB);
      setTexUnit(0, bloomTexA);
      gl.uniform2f(bloomBlur.uDir, 1.0 / bloomW, 0.0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.bindFramebuffer(gl.FRAMEBUFFER, bloomFboA);
      setTexUnit(0, bloomTexB);
      gl.uniform2f(bloomBlur.uDir, 0.0, 1.0 / bloomH);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    setProg(postPass.prog);
    setTexUnit(0, sceneColorTex);
    setTexUnit(1, bloomTexA);
    setTexUnit(2, sceneDepthTex);
    gl.uniform2f(postPass.uInvRes, 1.0 / Math.max(1, canvas.width), 1.0 / Math.max(1, canvas.height));
    gl.uniform4f(postPass.uPostParams, threshold, bloomStrength, vignette, exposure);
    gl.uniform4fv(postPass.uOutlineParams, outlineParams);
    gl.uniform3fv(postPass.uOutlineColor, outlineColor);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    setTexUnit(1, null);
    setTexUnit(2, null);
  }

  function configureMeshVao(mesh, hasUv) {
    const byteStride = hasUv ? 48 : 40;
    setVao(mesh.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vbo);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.ibo);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, byteStride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, byteStride, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, byteStride, 24);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, byteStride, 36);
    if (hasUv) {
      gl.enableVertexAttribArray(4);
      gl.vertexAttribPointer(4, 2, gl.FLOAT, false, byteStride, 40);
    } else {
      gl.disableVertexAttribArray(4);
    }
    mesh.hasUv = hasUv;
    setVao(null);
  }

  function createMeshSlot(hasUv) {
    const mesh = {
      vbo: gl.createBuffer(),
      ibo: gl.createBuffer(),
      vao: gl.createVertexArray(),
      vboCapFloats: 0,
      iboCapIndices: 0,
      idxCount: 0,
      hasUv,
    };
    configureMeshVao(mesh, hasUv);
    return mesh;
  }

  function setTextureImage(texId, bitmap, format = 2, options = {}) {
    if (texId < 0 || texId >= MAX_TEXTURES || !bitmap) return;
    let slot = textures[texId];
    if (!slot) {
      const glTex = gl.createTexture();
      slot = { glTex, format };
      textures[texId] = slot;
    } else {
      slot.format = format;
    }
    setTex0(slot.glTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if (format === 3) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, bitmap);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return;
    }
    const internalFormat = options && options.srgb === true ? gl.SRGB8_ALPHA8 : gl.RGBA8;
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
    if (options && options.filter === 'nearest') {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    } else {
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    }
    const wrap = options && options.wrap === 'repeat' ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  }

  function uploadMesh(meshId, vertCount, idxCount, data, vertOff, idx, idxOff, stride = 10) {
    if (meshId >= MAX_MESHES) return;
    const hasUv = stride === 12;
    const vertFloats = vertCount * (hasUv ? 12 : 10);
    if (vertOff + vertFloats > data.length || idxOff + idxCount > idx.length) return;
    let mesh = meshes[meshId];
    if (!mesh) {
      mesh = createMeshSlot(hasUv);
      meshes[meshId] = mesh;
    } else if (mesh.hasUv !== hasUv) {
      configureMeshVao(mesh, hasUv);
    }
    mesh.idxCount = idxCount;
    setVao(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vbo);
    if (vertFloats > 0) {
      const vertView = data.subarray(vertOff, vertOff + vertFloats);
      if (vertFloats > mesh.vboCapFloats) {
        mesh.vboCapFloats = Math.max(vertFloats, mesh.vboCapFloats * 2);
        gl.bufferData(gl.ARRAY_BUFFER, mesh.vboCapFloats * 4, gl.DYNAMIC_DRAW);
      }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, vertView);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.ibo);
    if (idxCount > 0) {
      const idxView = idx.subarray(idxOff, idxOff + idxCount);
      if (idxCount > mesh.iboCapIndices) {
        mesh.iboCapIndices = Math.max(idxCount, mesh.iboCapIndices * 2);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.iboCapIndices * 4, gl.DYNAMIC_DRAW);
      }
      gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, 0, idxView);
    }
  }

  function setAsset(assetId, asset) {
    if (assetId < 0 || assetId >= MAX_ASSETS) return;
    const prev = assets[assetId];
    if (prev && prev !== asset && prev.glResources) {
      for (const vao of prev.glResources.vaos) gl.deleteVertexArray(vao);
      for (const buf of prev.glResources.buffers) gl.deleteBuffer(buf);
      for (const tex of prev.glResources.textures) gl.deleteTexture(tex);
    }
    assets[assetId] = asset;
    stTex0 = null;
    stTex1 = null;
    stTex2 = null;
    stTex3 = null;
    stVao = null;
  }

  function getAssetCount() {
    let n = 0;
    for (let i = 0; i < MAX_ASSETS; i++) {
      if (assets[i]) n++;
    }
    return n;
  }

  function getTextureCount() {
    let n = 0;
    for (let i = 0; i < MAX_TEXTURES; i++) {
      if (textures[i]) n++;
    }
    return n;
  }

  function execute(cmd, written, data, idx) {
    inShadowPass = false;
    usingSceneFbo = false;
    let worldTexId = 0;
    if (shadowParams[1] !== 0.0) {
      shadowParams[1] = 0.0;
      shadowVersion++;
    }
    if (dynLightCount !== 0) {
      dynLightCount = 0;
      dynLightVersion++;
    }
    outlineParams[0] = 0.0;

    let i = 0;
    while (i + 2 <= written) {
      const op = cmd[i];
      const argCount = cmd[i + 1];
      const args = i + 2;
      if (args + argCount > written) break;

      if (op === CMD_SHADOW_PASS && argCount >= 1) {
        const off = cmd[args];
        if (off + 20 <= data.length) {
          lightViewProj.set(data.subarray(off, off + 16));
          shadowParams.set(data.subarray(off + 16, off + 20));
          shadowVersion++;
          inShadowPass = true;
          gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFbo);
          gl.viewport(0, 0, SHADOW_SIZE, SHADOW_SIZE);
          setDepthTest(true);
          setDepthWrite(true);
          setBlend(false);
          setCull(true);
          gl.enable(gl.POLYGON_OFFSET_FILL);
          gl.polygonOffset(0.85, 1.15);
          gl.clear(gl.DEPTH_BUFFER_BIT);
        }
      } else if (op === CMD_CLEAR && argCount >= 1) {
        const off = cmd[args];
        const clearFlags = argCount >= 2 ? cmd[args + 1] : CLEAR_BOTH;
        if (inShadowPass) {
          inShadowPass = false;
          gl.disable(gl.POLYGON_OFFSET_FILL);
        }
        if ((clearFlags & CLEAR_COLOR) !== 0) {
          ensureRenderTargets(canvas.width, canvas.height);
          if (fboReady && sceneFbo) {
            gl.bindFramebuffer(gl.FRAMEBUFFER, sceneFbo);
            usingSceneFbo = true;
          } else {
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            usingSceneFbo = false;
          }
          gl.activeTexture(gl.TEXTURE4);
          gl.bindTexture(gl.TEXTURE_2D, shadowTex);
          gl.activeTexture(gl.TEXTURE0);
        }
        let mask = 0;
        if ((clearFlags & CLEAR_COLOR) !== 0 && off + 4 <= data.length) {
          gl.clearColor(data[off], data[off + 1], data[off + 2], data[off + 3]);
          mask |= gl.COLOR_BUFFER_BIT;
        }
        if ((clearFlags & CLEAR_DEPTH) !== 0) {
          setDepthWrite(true);
          mask |= gl.DEPTH_BUFFER_BIT;
        }
        if (mask !== 0) {
          gl.viewport(0, 0, canvas.width, canvas.height);
          gl.clear(mask);
        }
      } else if (op === CMD_POST_PROCESS && argCount >= 1) {
        const off = cmd[args];
        if (off + 4 <= data.length) {
          runPostProcess(data[off], data[off + 1], data[off + 2], data[off + 3]);
        }
      } else if (op === CMD_SKYBOX && argCount >= 1) {
        const off = cmd[args];
        if (!inShadowPass && off + 16 <= data.length) {
          if (camInvVersion !== camVersion) {
            invertMat4(camInvViewProj, camViewProj);
            camInvVersion = camVersion;
          }
          setDepthTest(true);
          setDepthWrite(false);
          setBlend(false);
          setCull(false);
          setProg(skyPass.prog);
          setVao(emptyVao);
          gl.uniformMatrix4fv(skyPass.uInvViewProj, false, camInvViewProj);
          gl.uniform4fv(skyPass.uCamPosTime, camPosTime);
          gl.uniform3f(skyPass.uSkyZenith, data[off], data[off + 1], data[off + 2]);
          gl.uniform3f(skyPass.uSkyHorizon, data[off + 3], data[off + 4], data[off + 5]);
          gl.uniform3f(skyPass.uSkyNadir, data[off + 6], data[off + 7], data[off + 8]);
          gl.uniform3f(skyPass.uSkySunDir, data[off + 9], data[off + 10], data[off + 11]);
          gl.uniform4f(skyPass.uSkySunRgbMist, data[off + 12], data[off + 13], data[off + 14], data[off + 15]);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
        }
      } else if (op === CMD_CAMERA && argCount >= 1) {
        const off = cmd[args];
        if (off + 28 <= data.length) {
          camViewProj.set(data.subarray(off, off + 16));
          camPosTime.set(data.subarray(off + 16, off + 20));
          camKeyDirAmbient.set(data.subarray(off + 20, off + 24));
          camVersion++;
        }
      } else if (op === CMD_LIGHTS && argCount >= 2) {
        const count = Math.min(MAX_LIGHTS, cmd[args]);
        const off = cmd[args + 1];
        if (off + count * 8 <= data.length) {
          lightCount = count;
          for (let k = 0; k < count; k++) {
            const s = off + k * 8;
            const d = k * 4;
            lightPosRad[d] = data[s];
            lightPosRad[d + 1] = data[s + 1];
            lightPosRad[d + 2] = data[s + 2];
            lightPosRad[d + 3] = data[s + 3];
            lightColInt[d] = data[s + 4];
            lightColInt[d + 1] = data[s + 5];
            lightColInt[d + 2] = data[s + 6];
            lightColInt[d + 3] = data[s + 7];
          }
          lightVersion++;
        }
      } else if (op === CMD_POINT_LIGHTS && argCount >= 2) {
        const count = Math.min(MAX_LIGHTS, cmd[args]);
        const off = cmd[args + 1];
        if (off + count * 8 <= data.length) {
          dynLightCount = count;
          for (let k = 0; k < count; k++) {
            const s = off + k * 8;
            const d = k * 4;
            dynLightPosRad[d] = data[s];
            dynLightPosRad[d + 1] = data[s + 1];
            dynLightPosRad[d + 2] = data[s + 2];
            dynLightPosRad[d + 3] = data[s + 3];
            dynLightColInt[d] = data[s + 4];
            dynLightColInt[d + 1] = data[s + 5];
            dynLightColInt[d + 2] = data[s + 6];
            dynLightColInt[d + 3] = data[s + 7];
          }
          dynLightVersion++;
        }
      } else if (op === CMD_OUTLINE_CONFIG && argCount >= 1) {
        const off = cmd[args];
        if (off + 5 <= data.length) {
          outlineParams[0] = data[off];
          outlineParams[1] = data[off + 1];
          outlineColor[0] = data[off + 2];
          outlineColor[1] = data[off + 3];
          outlineColor[2] = data[off + 4];
        }
      } else if (op === CMD_UPLOAD_MESH && argCount >= 5) {
        const stride = argCount >= 6 ? cmd[args + 5] : 10;
        uploadMesh(cmd[args], cmd[args + 1], cmd[args + 2], data, cmd[args + 3], idx, cmd[args + 4], stride);
      } else if (op === CMD_WORLD_BIND_TEX && argCount >= 1) {
        worldTexId = cmd[args];
      } else if (op === CMD_DRAW_MESH && argCount >= 3) {
        const meshId = cmd[args];
        const flags = cmd[args + 1];
        const off = cmd[args + 2];
        const mesh = meshId < MAX_MESHES ? meshes[meshId] : null;
        if (mesh && mesh.idxCount > 0 && off + 24 <= data.length) {
          if (inShadowPass) {
            if ((flags & 2) === 0 && (flags & 8) === 0) {
              setDepthTest(true);
              setDepthWrite(true);
              setBlend(false);
              setCull((flags & 4) === 0);
              setProg(shadowStatic.prog);
              syncShadowUniforms(shadowStatic);
              gl.uniformMatrix4fv(shadowStatic.uModel, false, data.subarray(off, off + 16));
              gl.uniformMatrix4fv(shadowStatic.uPartModel, false, IDENTITY_MAT4);
              setVao(mesh.vao);
              gl.drawElements(gl.TRIANGLES, mesh.idxCount, gl.UNSIGNED_INT, 0);
            }
          } else {
            applyDrawFlags(flags);
            setProg(world3d.prog);
            syncLitUniforms(world3d);
            gl.uniformMatrix4fv(world3d.uModel, false, data.subarray(off, off + 16));
            gl.uniform4f(world3d.uTint, data[off + 16], data[off + 17], data[off + 18], data[off + 19]);
            gl.uniform4f(world3d.uEmissiveMat, data[off + 20], data[off + 21], data[off + 22], data[off + 23]);
            if (world3d.uUseVertAlpha !== null) {
              gl.uniform1f(world3d.uUseVertAlpha, (flags & 16) !== 0 ? 1.0 : 0.0);
            }
            const wSlot = worldTexId > 0 && worldTexId < MAX_TEXTURES ? textures[worldTexId] : null;
            setTex0(wSlot ? wSlot.glTex : fallbackTex);
            if (world3d.uHasWorldTex !== null) {
              gl.uniform1f(world3d.uHasWorldTex, wSlot ? 1.0 : 0.0);
            }
            setVao(mesh.vao);
            gl.drawElements(gl.TRIANGLES, mesh.idxCount, gl.UNSIGNED_INT, 0);
          }
        }
      } else if (op === CMD_UI_QUADS && argCount >= 3) {
        if (usingSceneFbo) {
          runPostProcess(0.95, 0.35, 0.35, 1.0);
        }
        const texId = cmd[args];
        const count = cmd[args + 1];
        const off = cmd[args + 2];
        const needed = count * 12;
        if (count > 0 && off + needed <= data.length) {
          gl.bindBuffer(gl.ARRAY_BUFFER, uiVbo);
          if (needed > uiCapFloats) {
            uiCapFloats = Math.max(needed, uiCapFloats * 2);
            gl.bufferData(gl.ARRAY_BUFFER, uiCapFloats * 4, gl.DYNAMIC_DRAW);
          }
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, data.subarray(off, off + needed));
          setDepthTest(false);
          setDepthWrite(false);
          setBlend(true, 0);
          setCull(false);
          setProg(ui2d.prog);
          gl.uniform2f(ui2d.uViewport, canvas.width, canvas.height);
          const slot = texId < MAX_TEXTURES ? textures[texId] : null;
          setTex0(slot ? slot.glTex : fallbackTex);
          const mode = !slot ? 0.0 : slot.format === 3 ? 2.0 : slot.format === 2 ? 1.0 : 0.0;
          gl.uniform1f(ui2d.uTexMode, mode);
          gl.uniform1f(ui2d.uMultiply, 0.0);
          setVao(uiVao);
          gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
        }
      } else if (op === CMD_UI_SPRITES && argCount >= 4) {
        if (usingSceneFbo) {
          runPostProcess(0.95, 0.35, 0.35, 1.0);
        }
        const texId = cmd[args];
        const uiFlags = cmd[args + 1];
        const count = cmd[args + 2];
        const off = cmd[args + 3];
        const needed = count * 16;
        if (count > 0 && off + needed <= data.length) {
          gl.bindBuffer(gl.ARRAY_BUFFER, uiSpriteVbo);
          if (needed > uiSpriteCapFloats) {
            uiSpriteCapFloats = Math.max(needed, uiSpriteCapFloats * 2);
            gl.bufferData(gl.ARRAY_BUFFER, uiSpriteCapFloats * 4, gl.DYNAMIC_DRAW);
          }
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, data.subarray(off, off + needed));
          const multiply = (uiFlags & UI_FLAG_MULTIPLY) !== 0;
          setDepthTest(false);
          setDepthWrite(false);
          setBlend(true, multiply ? 2 : 0);
          setCull(false);
          setProg(uiSprites.prog);
          gl.uniform2f(uiSprites.uViewport, canvas.width, canvas.height);
          const slot = texId < MAX_TEXTURES ? textures[texId] : null;
          setTex0(slot ? slot.glTex : fallbackTex);
          const mode = !slot ? 0.0 : slot.format === 3 ? 2.0 : slot.format === 2 ? 1.0 : 0.0;
          gl.uniform1f(uiSprites.uTexMode, mode);
          gl.uniform1f(uiSprites.uMultiply, multiply ? 1.0 : 0.0);
          setVao(uiSpriteVao);
          gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
        }
      } else if (op === CMD_AUDIO_EVENTS && argCount >= 2) {
        const count = cmd[args];
        const off = cmd[args + 1];
        if (audio && count > 0 && off + count * 4 <= data.length) {
          audio.playEvents(data, count, off);
        }
      } else if (op === CMD_AUDIO_LOOPS && argCount >= 2) {
        const count = cmd[args];
        const off = cmd[args + 1];
        if (audio && typeof audio.updateLoops === 'function') {
          if (count === 0) {
            audio.updateLoops(data, 0, off);
          } else if (off + count * 4 <= data.length) {
            audio.updateLoops(data, count, off);
          }
        }
      } else if (op === CMD_DRAW_ASSET && argCount >= 6) {
        const assetId = cmd[args];
        const partMask = cmd[args + 1];
        const flags = cmd[args + 2];
        const off = cmd[args + 3];
        const skinOff = cmd[args + 4];
        const boneCount = cmd[args + 5];
        const asset = assetId < MAX_ASSETS ? assets[assetId] : null;
        if (asset && partMask !== 0 && off + 24 <= data.length) {
          if (inShadowPass) {
            if (boneCount > 0) {
              const bc = Math.min(MAX_BONES, boneCount);
              if (skinOff + bc * 16 <= data.length) {
                boneScratch.set(identityBones);
                boneScratch.set(data.subarray(skinOff, skinOff + bc * 16), 0);
                setProg(shadowSkin.prog);
                syncShadowUniforms(shadowSkin);
                gl.uniformMatrix4fv(shadowSkin.uModel, false, data.subarray(off, off + 16));
                gl.uniformMatrix4fv(shadowSkin.uBones, false, boneScratch);
                drawShadowParts(shadowSkin, asset, partMask, 0);
              }
            } else {
              setProg(shadowStatic.prog);
              syncShadowUniforms(shadowStatic);
              gl.uniformMatrix4fv(shadowStatic.uModel, false, data.subarray(off, off + 16));
              drawShadowParts(shadowStatic, asset, partMask, 0);
            }
          } else if (boneCount > 0) {
            const bc = Math.min(MAX_BONES, boneCount);
            if (skinOff + bc * 16 <= data.length) {
              boneScratch.set(identityBones);
              boneScratch.set(data.subarray(skinOff, skinOff + bc * 16), 0);
              setProg(glbSkin3d.prog);
              syncLitUniforms(glbSkin3d);
              gl.uniformMatrix4fv(glbSkin3d.uModel, false, data.subarray(off, off + 16));
              gl.uniform4f(glbSkin3d.uTint, data[off + 16], data[off + 17], data[off + 18], data[off + 19]);
              gl.uniform4f(glbSkin3d.uEmissiveMat, data[off + 20], data[off + 21], data[off + 22], data[off + 23]);
              gl.uniformMatrix4fv(glbSkin3d.uBones, false, boneScratch);
              drawGlbParts(glbSkin3d, asset, partMask, flags, 0);
            }
          } else {
            setProg(glb3d.prog);
            syncLitUniforms(glb3d);
            gl.uniformMatrix4fv(glb3d.uModel, false, data.subarray(off, off + 16));
            gl.uniform4f(glb3d.uTint, data[off + 16], data[off + 17], data[off + 18], data[off + 19]);
            gl.uniform4f(glb3d.uEmissiveMat, data[off + 20], data[off + 21], data[off + 22], data[off + 23]);
            drawGlbParts(glb3d, asset, partMask, flags, 0);
          }
        }
      } else if (op === CMD_DRAW_ASSET_INSTANCED && argCount >= 4) {
        const assetId = cmd[args];
        const count = cmd[args + 1];
        const flags = cmd[args + 2];
        const off = cmd[args + 3];
        const asset = assetId < MAX_ASSETS ? assets[assetId] : null;
        const needed = count * 12;
        if (asset && count > 0 && off + needed <= data.length) {
          gl.bindBuffer(gl.ARRAY_BUFFER, instanceVbo);
          if (needed > instanceCapFloats) {
            instanceCapFloats = Math.max(needed, instanceCapFloats * 2);
            gl.bufferData(gl.ARRAY_BUFFER, instanceCapFloats * 4, gl.DYNAMIC_DRAW);
          }
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, data.subarray(off, off + needed));
          if (inShadowPass) {
            setProg(shadowInst.prog);
            syncShadowUniforms(shadowInst);
            drawShadowParts(shadowInst, asset, 0xffffffff, count);
          } else {
            setProg(glbInst3d.prog);
            syncLitUniforms(glbInst3d);
            drawGlbParts(glbInst3d, asset, 0xffffffff, flags, count);
          }
        }
      }

      i = args + argCount;
    }

    if (inShadowPass) {
      inShadowPass = false;
      gl.disable(gl.POLYGON_OFFSET_FILL);
    }
    if (usingSceneFbo) {
      runPostProcess(0.95, 0.35, 0.35, 1.0);
    }
  }

  return {
    execute,
    setAsset,
    setTextureImage,
    getAssetCount,
    getTextureCount,
    fallbacks,
    instanceVbo,
  };
}
