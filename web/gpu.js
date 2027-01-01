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
export const CMD_CAMERA_2D = 20;
export const CMD_LIGHT2D_AMBIENT = 21;
export const CMD_POINT_LIGHTS_2D = 22;
export const CMD_SPRITE_BATCH = 23;
export const CMD_AUDIO_MUTE = 24;
export const CMD_ENVIRONMENT = 25;
export const CMD_POST_GRADE = 26;
export const CMD_SSAO = 27;
export const CMD_TONEMAP = 28;

export const TONEMAP_ACES = 0;
export const TONEMAP_AGX = 1;
export const TONEMAP_PBR_NEUTRAL = 2;

export const UI_FLAG_NONE = 0;
export const UI_FLAG_MULTIPLY = 1;

export const SPRITE_FLAG_NONE = 0;
export const SPRITE_FLAG_SHADOW = 1;
export const SPRITE_FLAG_EMISSIVE = 2;
export const SPRITE_FLAG_ADDITIVE = 4;
export const SPRITE_FLAG_PIXEL_SNAP = 8;
export const SPRITE_FLAG_FLIP_H = 16;
export const SPRITE_FLAG_FLIP_V = 32;
export const SPRITE_FLAG_TRANSPOSE = 64;

export const CLEAR_COLOR = 1;
export const CLEAR_DEPTH = 2;
export const CLEAR_BOTH = 3;

const MAX_MESHES = 64;
const MAX_TEXTURES = 32;
const MAX_LIGHTS = 16;
const MAX_LIGHTS_2D = 32;
const MAX_ASSETS = 128;
const MAX_BONES = 16;
const SHADOW_SIZE = 2048;
const BLOOM_MIPS = 5;
const ENV_CUBE_SIZE = 128;
const ENV_CUBE_MIPS = 5;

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

const SHADOW_MASK_STATIC_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 2) in vec2 aUv;

uniform mat4 uLightViewProj;
uniform mat4 uModel;
uniform mat4 uPartModel;

out vec2 vUv;

void main() {
  vUv = aUv;
  gl_Position = uLightViewProj * (uModel * uPartModel * vec4(aPos, 1.0));
}
`;

const SHADOW_MASK_INST_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 2) in vec2 aUv;
layout(location = 6) in vec4 iPosYaw;
layout(location = 7) in vec4 iScaleMat;

uniform mat4 uLightViewProj;
uniform mat4 uPartModel;

out vec2 vUv;

void main() {
  vUv = aUv;
  vec4 lp = uPartModel * vec4(aPos, 1.0);
  vec3 p = lp.xyz * iScaleMat.xyz;
  float cy = cos(iPosYaw.w);
  float sy = sin(iPosYaw.w);
  vec3 wp = vec3(p.x * cy + p.z * sy, p.y, -p.x * sy + p.z * cy) + iPosYaw.xyz;
  gl_Position = uLightViewProj * vec4(wp, 1.0);
}
`;

const SHADOW_MASK_SKIN_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 2) in vec2 aUv;
layout(location = 4) in vec4 aJoints;
layout(location = 5) in vec4 aWeights;

uniform mat4 uLightViewProj;
uniform mat4 uModel;
uniform mat4 uPartModel;
uniform mat4 uBones[16];

out vec2 vUv;

void main() {
  vUv = aUv;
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

const SHADOW_MASK_FS = `#version 300 es
precision highp float;

in vec2 vUv;

uniform sampler2D uBaseMap;
uniform vec2 uAlphaParams;

void main() {
  float a = texture(uBaseMap, vUv).a * uAlphaParams.x;
  if (a < uAlphaParams.y) discard;
}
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
uniform vec3 uKeyColor;
uniform vec3 uSkyAmbientColor;
uniform vec3 uGroundAmbientColor;
uniform vec4 uFogColorDensity;
uniform vec4 uShadowParams;
uniform int uLightCount;
uniform vec4 uLightPosRad[16];
uniform vec4 uLightColInt[16];
uniform int uDynLightCount;
uniform vec4 uDynLightPosRad[16];
uniform vec4 uDynLightColInt[16];
uniform sampler2D uWorldTex;
uniform float uHasWorldTex;
uniform float uWorldTexPremul;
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

vec3 applyFog(vec3 color, vec3 worldPos) {
  if (uFogColorDensity.w <= 0.00001) return color;
  float dist = length(uCamPosTime.xyz - worldPos);
  float fogFactor = clamp(1.0 - exp(-uFogColorDensity.w * dist), 0.0, 1.0);
  return mix(color, uFogColorDensity.rgb, fogFactor);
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
    vec3 texRgb = (uWorldTexPremul > 0.5 && tex.a > 0.001) ? (tex.rgb / tex.a) : tex.rgb;
    albedo *= texRgb;
    alpha *= tex.a;
    if (alpha < 0.01) discard;
  }
  if (shadingId == 1) {
    fragColor = vec4(applyFog(max(albedo + vEmissive, vec3(0.0)), vWorldPos), alpha);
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

  vec3 keyCol = uKeyColor * 1.115;
  vec3 total = shadeGgx(keyDir, keyCol * shadow, N, V, diffBase, f0, a2, k, gvDenom);
  vec3 bounceDir = normalize(vec3(0.55, 0.38, 0.62));
  vec3 bounceCol = uSkyAmbientColor * 2.9;
  total += shadeGgx(bounceDir, bounceCol * mix(0.45, 1.0, shadow), N, V, diffBase, f0, a2, k, gvDenom);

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

  vec3 hemi = mix(uGroundAmbientColor, uSkyAmbientColor, N.y * 0.5 + 0.5);
  float rim = pow(1.0 - ndv, 3.2) * smoothstep(-0.2, 0.85, N.y) * 0.22;
  vec3 rimTint = uSkyAmbientColor * 8.0;
  vec3 lit = albedo * hemi * (amb * 6.0) + total + rimTint * rim * mix(0.35, 1.0, shadow) + vEmissive;
  lit = applyFog(max(lit, vec3(0.0)), vWorldPos);
  fragColor = vec4(lit, alpha);
}
`;
}

const GLB3D_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec4 aColor;
layout(location = 9) in vec4 aTangent;

uniform mat4 uViewProj;
uniform mat4 uModel;
uniform mat4 uPartModel;
uniform mat4 uLightViewProj;
uniform vec4 uTint;
uniform vec4 uEmissiveMat;

out vec3 vWorldPos;
out vec3 vLocalPos;
out vec3 vNormal;
out vec4 vTangent;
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
  vec3 t = m3 * aTangent.xyz;
  vTangent = vec4(length(t) > 1e-6 ? normalize(t) : vec3(0.0), aTangent.w);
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
layout(location = 9) in vec4 aTangent;

uniform mat4 uViewProj;
uniform mat4 uPartModel;
uniform mat4 uLightViewProj;

out vec3 vWorldPos;
out vec3 vLocalPos;
out vec3 vNormal;
out vec4 vTangent;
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

  vec3 lt = pm3 * aTangent.xyz;
  vec3 st = lt * sc;
  vec3 rotT = vec3(st.x * cy + st.z * sy, st.y, -st.x * sy + st.z * cy);
  vTangent = vec4(length(rotT) > 1e-6 ? normalize(rotT) : vec3(0.0), aTangent.w);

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
layout(location = 9) in vec4 aTangent;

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
out vec4 vTangent;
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
  vec3 t = m3 * aTangent.xyz;
  vTangent = vec4(length(t) > 1e-6 ? normalize(t) : vec3(0.0), aTangent.w);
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
in vec4 vTangent;
in vec2 vUv;
in vec4 vColor;
in vec3 vEmissive;
in float vMat;
in vec4 vShadowPos;
in float vIsSkinned;

uniform vec4 uCamPosTime;
uniform vec4 uKeyDirAmbient;
uniform vec3 uKeyColor;
uniform vec3 uSkyAmbientColor;
uniform vec3 uGroundAmbientColor;
uniform vec4 uFogColorDensity;
uniform vec3 uEnvZenith;
uniform vec3 uEnvHorizon;
uniform vec3 uEnvNadir;
uniform float uEnvSpecStrength;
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
uniform float uOcclusionStrength;
uniform sampler2D uBaseMap;
uniform sampler2D uMrMap;
uniform sampler2D uEmissiveMap;
uniform sampler2D uNormalMap;
uniform sampler2D uShadowMap;
uniform samplerCube uEnvMap;
uniform sampler2D uOcclusionMap;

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

vec2 envBrdfApprox(float roughness, float ndv) {
  const vec4 c0 = vec4(-1.0, -0.0275, -0.572, 0.022);
  const vec4 c1 = vec4(1.0, 0.0425, 1.04, -0.04);
  vec4 r = roughness * c0 + c1;
  float a004 = min(r.x * r.x, exp2(-9.28 * ndv)) * r.x + r.y;
  return vec2(-1.04, 1.04) * a004 + r.zw;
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

vec3 perturbNormal(vec3 N, vec4 tangent, vec3 wp, vec2 uv, float scale) {
  vec3 mapN = texture(uNormalMap, uv).xyz * 2.0 - 1.0;
  mapN.xy *= scale;
  if (length(tangent.xyz) > 0.5) {
    vec3 T = tangent.xyz - N * dot(N, tangent.xyz);
    float tLen = length(T);
    if (tLen > 1e-5) {
      T /= tLen;
      float hand = tangent.w < 0.0 ? -1.0 : 1.0;
      vec3 B = cross(N, T) * hand;
      return normalize(mat3(T, B, N) * mapN);
    }
  }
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
  vec3 col = mix(uEnvNadir, uEnvHorizon, smoothstep(-0.35, 0.15, d.y));
  col = mix(col, uEnvZenith, smoothstep(0.20, 0.85, d.y));
  float r2 = rough * rough;
  float dk = max(dot(d, keyDir), 0.0);
  col += keyTint * 0.45 * pow(dk, mix(36.0, 3.0, r2));
  return col;
}

vec3 applyFog(vec3 color, vec3 worldPos) {
  if (uFogColorDensity.w <= 0.00001) return color;
  float dist = length(uCamPosTime.xyz - worldPos);
  float fogFactor = clamp(1.0 - exp(-uFogColorDensity.w * dist), 0.0, 1.0);
  return mix(color, uFogColorDensity.rgb, fogFactor);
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
  float occSample = clamp(texture(uOcclusionMap, vUv).r, 0.0, 1.0);
  float ao = mix(1.0, occSample, clamp(uOcclusionStrength, 0.0, 1.0));
  float metallic = clamp(uMatPbr.x * orm.b, 0.0, 1.0);
  float roughness = clamp(uMatPbr.y * orm.g, 0.08, 1.0);

  vec3 matEmissive = texture(uEmissiveMap, vUv).rgb * uEmissiveFactor;
  vec3 totalEmissive = matEmissive + vEmissive;

  if (uNormalInfo.x > 0.5 && uNormalInfo.y > 0.001) {
    vec4 T = gl_FrontFacing ? vTangent : vec4(-vTangent.xyz, vTangent.w);
    N = perturbNormal(N, T, vWorldPos, vUv, uNormalInfo.y);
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
    fragColor = vec4(applyFog(max(albedo + totalEmissive, vec3(0.0)), vWorldPos), alpha);
    return;
  }

  vec3 keyDir = length(uKeyDirAmbient.xyz) > 0.001
    ? normalize(uKeyDirAmbient.xyz)
    : normalize(vec3(-0.48, 0.78, -0.38));

  if (uMatPbr.z > 0.001) {
    float trans = clamp(uMatPbr.z, 0.0, 1.0);
    vec3 H1 = normalize(keyDir + V);
    float specSharp = pow(max(dot(N, H1), 0.0), 120.0);
    float specBroad = pow(max(dot(N, H1), 0.0), 28.0) * 0.25;
    float fres = pow(1.0 - ndv, 2.6);
    vec3 glassCol = albedo * (0.20 + 0.35 * fres)
      + uKeyColor * 0.78 * (specSharp * 2.0 + specBroad)
      + totalEmissive;
    float glassAlpha = clamp(mix(alpha, 0.16 + fres * 0.54 + specSharp * 0.75, trans), 0.0, 0.92);
    fragColor = vec4(applyFog(max(glassCol, vec3(0.0)), vWorldPos), glassAlpha);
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

  vec3 keyCol = uKeyColor;
  vec3 total = shadeGgx(keyDir, keyCol * shadow, N, V, diffBase, f0, a2, k, gvDenom);
  vec3 bounceDir = normalize(vec3(0.58, 0.46, 0.62));
  vec3 bounceCol = uSkyAmbientColor * 2.5;
  total += shadeGgx(bounceDir, bounceCol * mix(0.42, 1.0, shadow), N, V, diffBase, f0, a2, k, gvDenom);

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

  vec3 hemiAmb = mix(uGroundAmbientColor, uSkyAmbientColor, N.y * 0.5 + 0.5);
  vec3 refl = reflect(-V, N);
  vec3 fEnv = fresnelRough(ndv, f0, roughness);
  vec3 kdEnv = (1.0 - fEnv) * (1.0 - metallic);
  vec2 brdf = envBrdfApprox(roughness, ndv);
  vec3 prefiltered = textureLod(uEnvMap, refl, roughness * 4.0).rgb;
  float specAO = clamp(pow(max(ndv + ao, 1e-4), exp2(-16.0 * roughness - 1.0)) - 1.0 + ao, 0.0, 1.0);
  vec3 specEnv = prefiltered * (f0 * brdf.x + brdf.y) * specAO * mix(0.42, 1.0, shadow) * uEnvSpecStrength;
  vec3 ambient = kdEnv * albedo * hemiAmb * (ambStrength * 6.4);
  vec3 lit = (ambient + total) * ao + specEnv + totalEmissive;
  lit = evalPostPbr(shadingId, lit, vWorldPos, vLocalPos, N, V, albedo, ao, metallic, roughness, shadow, time, vIsSkinned);
  lit = applyFog(max(lit, vec3(0.0)), vWorldPos);

  fragColor = vec4(lit, alpha);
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

const ENV_FACE_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform int uFace;
uniform vec3 uEnvZenith;
uniform vec3 uEnvHorizon;
uniform vec3 uEnvNadir;
uniform vec3 uKeyDir;
uniform vec3 uKeyColor;
out vec4 fragColor;

vec3 cubeFaceDir(int face, vec2 p) {
  if (face == 0) return normalize(vec3(1.0, -p.y, -p.x));
  if (face == 1) return normalize(vec3(-1.0, -p.y, p.x));
  if (face == 2) return normalize(vec3(p.x, 1.0, p.y));
  if (face == 3) return normalize(vec3(p.x, -1.0, -p.y));
  if (face == 4) return normalize(vec3(p.x, -p.y, 1.0));
  return normalize(vec3(-p.x, -p.y, -1.0));
}

float envHash(float n) {
  return fract(sin(n * 127.1 + 311.7) * 43758.5453);
}

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  vec3 d = cubeFaceDir(uFace, p);
  float y = d.y;
  float az = atan(d.z, d.x);

  vec3 zenith = uEnvZenith * 2.4;
  vec3 horizon = uEnvHorizon * 2.3;
  vec3 nadir = uEnvNadir * 1.9;

  vec3 col = y >= 0.0
    ? mix(horizon, zenith, pow(clamp(y, 0.0, 1.0), 0.55))
    : mix(horizon, nadir, pow(clamp(-y, 0.0, 1.0), 0.52));

  float skyMask = smoothstep(-0.04, 0.14, y);
  float panelA = sin(az * 2.0 + 0.6) * 0.5 + 0.5;
  float panelB = sin(az * 5.0 - 1.1 + y * 3.8) * 0.5 + 0.5;
  float panelC = cos(az * 3.0 + y * 6.0 - 0.8) * 0.5 + 0.5;
  float skylight = smoothstep(0.32, 0.88, panelA * 0.50 + panelB * 0.30 + panelC * 0.20);
  float zenithWindow = smoothstep(0.28, 0.88, y);
  col = mix(col * 0.62, col * 1.75 + horizon * 0.35, skylight * skyMask);
  col += (zenith + horizon * 0.6) * zenithWindow * (0.28 + 0.45 * panelA);

  float sector = floor((az + 3.14159265) * 3.82);
  float bldgH = 0.03 + envHash(sector) * 0.16;
  float bldgH2 = 0.02 + envHash(sector * 2.0 + 13.0) * 0.10;
  float skylineH = max(bldgH, bldgH2);
  float inSkyline = smoothstep(skylineH + 0.025, skylineH - 0.02, y) * smoothstep(-0.08, 0.02, y);
  float bayGap = smoothstep(0.35, 0.72, sin(az * 12.0 + sector * 1.7) * 0.5 + 0.5);
  col = mix(col, nadir * (0.35 + 0.30 * bayGap), inSkyline * 0.82);

  float horizonRim = exp(-pow((y - skylineH) * 18.0, 2.0));
  col += horizon * horizonRim * 0.55;

  float groundMask = smoothstep(0.02, -0.14, y);
  float floorVar = 0.65 + 0.35 * sin(az * 4.0 + y * 9.0) * cos(az * 2.0 - 0.5);
  col = mix(col, nadir * (0.55 + 0.75 * floorVar), groundMask * 0.65);

  vec3 keyDir = length(uKeyDir) > 0.001 ? normalize(uKeyDir) : normalize(vec3(-0.32, 0.72, -0.62));
  float dk = max(dot(d, keyDir), 0.0);
  col += uKeyColor * (pow(dk, 160.0) * 3.6 + pow(dk, 22.0) * 0.72 + pow(dk, 5.0) * 0.16);

  vec3 fillDir = normalize(vec3(-keyDir.x, 0.35, -keyDir.z));
  float df = max(dot(d, fillDir), 0.0);
  col += horizon * pow(df, 8.0) * 0.65;

  fragColor = vec4(max(col, vec3(0.0)), 1.0);
}
`;

const ENV_PREFILTER_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform samplerCube uEnvSrc;
uniform int uFace;
uniform float uRoughness;
out vec4 fragColor;

const float PI = 3.14159265359;

vec3 cubeFaceDir(int face, vec2 p) {
  if (face == 0) return normalize(vec3(1.0, -p.y, -p.x));
  if (face == 1) return normalize(vec3(-1.0, -p.y, p.x));
  if (face == 2) return normalize(vec3(p.x, 1.0, p.y));
  if (face == 3) return normalize(vec3(p.x, -1.0, -p.y));
  if (face == 4) return normalize(vec3(p.x, -p.y, 1.0));
  return normalize(vec3(-p.x, -p.y, -1.0));
}

float radicalInverseVdC(uint bits) {
  bits = (bits << 16u) | (bits >> 16u);
  bits = ((bits & 0x55555555u) << 1u) | ((bits & 0xAAAAAAAAu) >> 1u);
  bits = ((bits & 0x33333333u) << 2u) | ((bits & 0xCCCCCCCCu) >> 2u);
  bits = ((bits & 0x0F0F0F0Fu) << 4u) | ((bits & 0xF0F0F0F0u) >> 4u);
  bits = ((bits & 0x00FF00FFu) << 8u) | ((bits & 0xFF00FF00u) >> 8u);
  return float(bits) * 2.3283064365386963e-10;
}

vec2 hammersley(uint i, uint n) {
  return vec2(float(i) / float(n), radicalInverseVdC(i));
}

vec3 importanceSampleGgx(vec2 xi, vec3 N, float roughness) {
  float a = roughness * roughness;
  float phi = 2.0 * PI * xi.x;
  float cosTheta = sqrt((1.0 - xi.y) / (1.0 + (a * a - 1.0) * xi.y));
  float sinTheta = sqrt(max(1.0 - cosTheta * cosTheta, 0.0));
  vec3 H = vec3(cos(phi) * sinTheta, sin(phi) * sinTheta, cosTheta);
  vec3 up = abs(N.z) < 0.999 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
  vec3 tangent = normalize(cross(up, N));
  vec3 bitangent = cross(N, tangent);
  return normalize(tangent * H.x + bitangent * H.y + N * H.z);
}

float distributionGgx(float ndh, float roughness) {
  float a = roughness * roughness;
  float a2 = a * a;
  float d = ndh * ndh * (a2 - 1.0) + 1.0;
  return a2 / max(PI * d * d, 1e-6);
}

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  vec3 N = cubeFaceDir(uFace, p);
  if (uRoughness <= 0.01) {
    fragColor = vec4(textureLod(uEnvSrc, N, 0.0).rgb, 1.0);
    return;
  }
  vec3 V = N;
  const uint SAMPLE_COUNT = 28u;
  float totalWeight = 0.0;
  vec3 prefiltered = vec3(0.0);
  float saTexel = 4.0 * PI / (6.0 * 128.0 * 128.0);
  for (uint i = 0u; i < SAMPLE_COUNT; i++) {
    vec2 xi = hammersley(i, SAMPLE_COUNT);
    vec3 H = importanceSampleGgx(xi, N, uRoughness);
    vec3 L = normalize(2.0 * dot(V, H) * H - V);
    float ndl = max(dot(N, L), 0.0);
    if (ndl > 0.0) {
      float ndh = max(dot(N, H), 0.0);
      float hdv = max(dot(H, V), 0.0);
      float D = distributionGgx(ndh, uRoughness);
      float pdf = max((D * ndh / max(4.0 * hdv, 1e-4)), 1e-4);
      float saSample = 1.0 / (float(SAMPLE_COUNT) * pdf + 1e-4);
      float mipLevel = clamp(0.5 * log2(saSample / saTexel), 0.0, 5.0);
      prefiltered += textureLod(uEnvSrc, L, mipLevel).rgb * ndl;
      totalWeight += ndl;
    }
  }
  fragColor = vec4(prefiltered / max(totalWeight, 1e-4), 1.0);
}
`;

const SSAO_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uDepthTex;
uniform mat4 uInvViewProj;
uniform mat4 uViewProj;
uniform vec3 uCamPos;
uniform vec2 uInvFullRes;
uniform vec4 uSsaoParams;
out vec4 fragColor;

vec3 reconstructWorld(vec2 uv, float depth) {
  vec4 clip = vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
  vec4 wp = uInvViewProj * clip;
  return wp.xyz / (abs(wp.w) > 1e-5 ? wp.w : 1.0);
}

const vec3 SSAO_KERNEL[12] = vec3[12](
  vec3( 0.14,  0.05, 0.12),
  vec3(-0.16,  0.11, 0.15),
  vec3( 0.08, -0.22, 0.16),
  vec3(-0.26, -0.14, 0.22),
  vec3( 0.34,  0.18, 0.18),
  vec3(-0.12,  0.38, 0.26),
  vec3( 0.42, -0.24, 0.24),
  vec3(-0.46,  0.08, 0.30),
  vec3( 0.20,  0.52, 0.34),
  vec3(-0.32, -0.48, 0.36),
  vec3( 0.62,  0.28, 0.28),
  vec3(-0.56,  0.42, 0.40)
);

void main() {
  float dC = texture(uDepthTex, vUv).r;
  if (dC >= 0.9995) {
    fragColor = vec4(1.0);
    return;
  }
  vec3 pC = reconstructWorld(vUv, dC);
  float camDist = length(uCamPos - pC);
  float distFade = 1.0 - smoothstep(26.0, 46.0, camDist);
  if (distFade <= 0.001) {
    fragColor = vec4(1.0);
    return;
  }
  float dL = texture(uDepthTex, clamp(vUv - vec2(uInvFullRes.x, 0.0), vec2(0.0), vec2(1.0))).r;
  float dR = texture(uDepthTex, clamp(vUv + vec2(uInvFullRes.x, 0.0), vec2(0.0), vec2(1.0))).r;
  float dD = texture(uDepthTex, clamp(vUv - vec2(0.0, uInvFullRes.y), vec2(0.0), vec2(1.0))).r;
  float dU = texture(uDepthTex, clamp(vUv + vec2(0.0, uInvFullRes.y), vec2(0.0), vec2(1.0))).r;

  vec3 ddx = abs(dR - dC) < abs(dC - dL)
    ? (reconstructWorld(vUv + vec2(uInvFullRes.x, 0.0), dR) - pC)
    : (pC - reconstructWorld(vUv - vec2(uInvFullRes.x, 0.0), dL));
  vec3 ddy = abs(dU - dC) < abs(dC - dD)
    ? (reconstructWorld(vUv + vec2(0.0, uInvFullRes.y), dU) - pC)
    : (pC - reconstructWorld(vUv - vec2(0.0, uInvFullRes.y), dD));
  vec3 nCross = cross(ddx, ddy);
  float nLen = length(nCross);
  if (nLen < 1e-6) {
    fragColor = vec4(1.0);
    return;
  }
  vec3 N = nCross / nLen;
  vec3 V = normalize(uCamPos - pC);
  if (dot(N, V) < 0.0) N = -N;

  float strength = uSsaoParams.x;
  float radius = max(uSsaoParams.y, 0.05);
  float bias = max(uSsaoParams.z, 0.002);

  float angle = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
  float ca = cos(angle);
  float sa = sin(angle);
  vec3 up = abs(N.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 T0 = normalize(cross(up, N));
  vec3 B0 = cross(N, T0);
  vec3 T = T0 * ca + B0 * sa;
  vec3 B = -T0 * sa + B0 * ca;

  float occ = 0.0;
  for (int i = 0; i < 12; i++) {
    vec3 k = SSAO_KERNEL[i];
    vec3 samplePos = pC + (T * k.x + B * k.y + N * k.z) * radius;
    vec4 proj = uViewProj * vec4(samplePos, 1.0);
    if (proj.w <= 1e-4) continue;
    vec2 suv = (proj.xy / proj.w) * 0.5 + 0.5;
    if (suv.x < 0.001 || suv.x > 0.999 || suv.y < 0.001 || suv.y > 0.999) continue;
    float occD = texture(uDepthTex, suv).r;
    if (occD >= 0.9995) continue;
    vec3 occPos = reconstructWorld(suv, occD);
    vec3 diff = occPos - pC;
    float dist = length(diff);
    if (dist < 1e-4 || dist > radius * 1.45) continue;
    float horizon = dot(N, diff / dist);
    float rangeFade = 1.0 - smoothstep(radius * 0.35, radius * 1.45, dist);
    occ += max(0.0, horizon - bias) * rangeFade;
  }

  float ao = clamp(1.0 - (occ / 12.0) * strength * 2.4 * distFade, 0.14, 1.0);
  fragColor = vec4(ao, ao, ao, 1.0);
}
`;

const SSAO_BLUR_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uSsaoTex;
uniform sampler2D uDepthTex;
uniform vec2 uDir;
uniform mat4 uInvViewProj;
uniform vec3 uCamPos;
out vec4 fragColor;

float linearDist(vec2 uv) {
  float d = texture(uDepthTex, uv).r;
  if (d >= 0.9995) return 1000.0;
  vec4 clip = vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  vec4 wp = uInvViewProj * clip;
  vec3 p = wp.xyz / (abs(wp.w) > 1e-5 ? wp.w : 1.0);
  return length(p - uCamPos);
}

void main() {
  float centerAo = texture(uSsaoTex, vUv).r;
  float centerZ = linearDist(vUv);
  if (centerZ > 900.0) {
    fragColor = vec4(1.0);
    return;
  }
  const float W[4] = float[4](0.28, 0.22, 0.11, 0.03);
  float sum = centerAo * W[0];
  float wSum = W[0];
  float zScale = 2.4 / max(centerZ * 0.12, 0.08);
  for (int i = 1; i <= 3; i++) {
    vec2 off = uDir * float(i);
    vec2 uvP = clamp(vUv + off, vec2(0.0), vec2(1.0));
    vec2 uvN = clamp(vUv - off, vec2(0.0), vec2(1.0));
    float wP = W[i] * exp(-abs(linearDist(uvP) - centerZ) * zScale);
    float wN = W[i] * exp(-abs(linearDist(uvN) - centerZ) * zScale);
    sum += texture(uSsaoTex, uvP).r * wP + texture(uSsaoTex, uvN).r * wN;
    wSum += wP + wN;
  }
  float ao = sum / max(wSum, 1e-4);
  fragColor = vec4(ao, ao, ao, 1.0);
}
`;

const BLOOM_DOWN_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uTexelSize;
uniform float uThreshold;
uniform float uUseKaris;
out vec4 fragColor;

vec3 prefilterColor(vec3 col, float thresh) {
  col = max(col, vec3(0.0));
  float peak = max(col.r, max(col.g, col.b));
  float knee = max(thresh * 0.45, 0.05);
  float soft = clamp(peak - thresh + knee, 0.0, 2.0 * knee);
  soft = (soft * soft) / max(4.0 * knee, 1e-4);
  float contrib = max(soft, peak - thresh) / max(peak, 1e-4);
  return col * contrib;
}

float karisWeight(vec3 c) {
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  return 1.0 / (1.0 + max(luma, 0.0));
}

void main() {
  vec2 ts = uTexelSize;
  vec3 a = texture(uTex, vUv + vec2(-2.0,  2.0) * ts).rgb;
  vec3 b = texture(uTex, vUv + vec2( 0.0,  2.0) * ts).rgb;
  vec3 c = texture(uTex, vUv + vec2( 2.0,  2.0) * ts).rgb;
  vec3 d = texture(uTex, vUv + vec2(-1.0,  1.0) * ts).rgb;
  vec3 e = texture(uTex, vUv + vec2( 1.0,  1.0) * ts).rgb;
  vec3 f = texture(uTex, vUv + vec2(-2.0,  0.0) * ts).rgb;
  vec3 g = texture(uTex, vUv).rgb;
  vec3 h = texture(uTex, vUv + vec2( 2.0,  0.0) * ts).rgb;
  vec3 i = texture(uTex, vUv + vec2(-1.0, -1.0) * ts).rgb;
  vec3 j = texture(uTex, vUv + vec2( 1.0, -1.0) * ts).rgb;
  vec3 k = texture(uTex, vUv + vec2(-2.0, -2.0) * ts).rgb;
  vec3 l = texture(uTex, vUv + vec2( 0.0, -2.0) * ts).rgb;
  vec3 m = texture(uTex, vUv + vec2( 2.0, -2.0) * ts).rgb;

  if (uUseKaris > 0.5) {
    vec3 g0 = prefilterColor((d + e + i + j) * 0.25, uThreshold);
    vec3 g1 = prefilterColor((a + b + f + g) * 0.25, uThreshold);
    vec3 g2 = prefilterColor((b + c + g + h) * 0.25, uThreshold);
    vec3 g3 = prefilterColor((f + g + k + l) * 0.25, uThreshold);
    vec3 g4 = prefilterColor((g + h + l + m) * 0.25, uThreshold);
    float w0 = karisWeight(g0) * 0.5;
    float w1 = karisWeight(g1) * 0.125;
    float w2 = karisWeight(g2) * 0.125;
    float w3 = karisWeight(g3) * 0.125;
    float w4 = karisWeight(g4) * 0.125;
    vec3 sum = g0 * w0 + g1 * w1 + g2 * w2 + g3 * w3 + g4 * w4;
    fragColor = vec4(sum / max(w0 + w1 + w2 + w3 + w4, 1e-5), 1.0);
  } else {
    vec3 sum = g * 0.125;
    sum += (a + c + k + m) * 0.03125;
    sum += (b + f + h + l) * 0.0625;
    sum += (d + e + i + j) * 0.125;
    fragColor = vec4(max(sum, vec3(0.0)), 1.0);
  }
}
`;

const BLOOM_UP_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uTexelSize;
uniform float uWeight;
out vec4 fragColor;

void main() {
  vec2 ts = uTexelSize;
  vec3 a = texture(uTex, vUv + vec2(-1.0,  1.0) * ts).rgb;
  vec3 b = texture(uTex, vUv + vec2( 0.0,  1.0) * ts).rgb;
  vec3 c = texture(uTex, vUv + vec2( 1.0,  1.0) * ts).rgb;
  vec3 d = texture(uTex, vUv + vec2(-1.0,  0.0) * ts).rgb;
  vec3 e = texture(uTex, vUv).rgb;
  vec3 f = texture(uTex, vUv + vec2( 1.0,  0.0) * ts).rgb;
  vec3 g = texture(uTex, vUv + vec2(-1.0, -1.0) * ts).rgb;
  vec3 h = texture(uTex, vUv + vec2( 0.0, -1.0) * ts).rgb;
  vec3 i = texture(uTex, vUv + vec2( 1.0, -1.0) * ts).rgb;
  vec3 sum = e * 4.0 + (b + d + f + h) * 2.0 + (a + c + g + i);
  fragColor = vec4(sum * (uWeight / 16.0), 1.0);
}
`;

const DEFAULT_POST_PROCESS_HOOK = `
vec3 evalPostProcess(vec3 color, vec2 uv, float time, vec2 resolution) {
  return color;
}
`;

function buildPostFs(postProcessHook) {
  let hook = DEFAULT_POST_PROCESS_HOOK;
  if (typeof postProcessHook === 'string' && postProcessHook.trim()) {
    hook = /\bevalPostProcess\s*\(/.test(postProcessHook)
      ? postProcessHook
      : `vec3 evalPostProcess(vec3 color, vec2 uv, float time, vec2 resolution) {\n${postProcessHook}\nreturn color;\n}`;
  }
  return `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uSceneTex;
uniform sampler2D uBloomTex;
uniform sampler2D uDepthTex;
uniform sampler2D uSsaoTex;
uniform vec2 uInvRes;
uniform vec2 uResolution;
uniform float uTime;
uniform float uExposure;
uniform float uVignette;
uniform vec4 uPostParams;
uniform vec4 uOutlineParams;
uniform vec3 uOutlineColor;
uniform vec4 uPostGrade;
uniform vec4 uPostAnalog;
uniform float uSsaoMode;
uniform int uTonemapMode;
out vec4 fragColor;

vec3 tonemapAces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

vec3 agxDefaultContrastApprox(vec3 x) {
  vec3 x2 = x * x;
  vec3 x4 = x2 * x2;
  return + 15.5 * x4 * x2
         - 40.14 * x4 * x
         + 31.96 * x4
         - 6.868 * x2 * x
         + 0.4298 * x2
         + 0.1191 * x
         - 0.00232;
}

vec3 tonemapAgx(vec3 val) {
  const mat3 agxMat = mat3(
    0.842479062253094, 0.0423282422610123, 0.0423756549057051,
    0.0784335999999992, 0.878468636469772, 0.0784336,
    0.0792237451477643, 0.0791661274605434, 0.879142973793104
  );
  const mat3 agxMatInv = mat3(
    1.19687900512017, -0.0528968517574562, -0.0529716355144438,
    -0.0980208811401368, 1.15190312990417, -0.0980434501171241,
    -0.0990297440797205, -0.0989611768448433, 1.15107367264116
  );
  const float minEv = -12.47393;
  const float maxEv = 4.026069;
  val = agxMat * max(val, vec3(1e-6));
  val = clamp(log2(val), minEv, maxEv);
  val = (val - minEv) / (maxEv - minEv);
  val = agxDefaultContrastApprox(val);
  val = agxMatInv * val;
  return clamp(val, 0.0, 1.0);
}

vec3 tonemapPbrNeutral(vec3 color) {
  const float startCompression = 0.8 - 0.04;
  const float desaturation = 0.15;
  float x = min(color.r, min(color.g, color.b));
  float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
  color -= offset;
  float peak = max(color.r, max(color.g, color.b));
  if (peak < startCompression) return max(color, vec3(0.0));
  const float d = 1.0 - startCompression;
  float newPeak = 1.0 - d * d / (peak + d - startCompression);
  color *= newPeak / peak;
  float g = 1.0 - 1.0 / (desaturation * (peak - newPeak) + 1.0);
  return clamp(mix(color, vec3(newPeak), g), 0.0, 1.0);
}

float fastPerceptualLuma(vec3 c, float exposure) {
  float y = max(dot(c, vec3(0.299, 0.587, 0.114)) * exposure, 0.0);
  return sqrt(y / (1.0 + y));
}

float postHash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

${hook}

void main() {
  float bloomStr = uPostParams.y;
  float vigStr = uPostParams.z;
  float exposure = uPostParams.w > 0.001 ? uPostParams.w : 1.0;

  vec3 bloom = texture(uBloomTex, vUv).rgb * (bloomStr * 0.52);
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

  if (uPostAnalog.y > 0.001) {
    vec2 cDir = (vUv - 0.5) * uPostAnalog.y * uInvRes;
    vec3 hdrR = max(texture(uSceneTex, clamp(vUv + cDir, vec2(0.0), vec2(1.0))).rgb, vec3(0.0));
    vec3 hdrB = max(texture(uSceneTex, clamp(vUv - cDir, vec2(0.0), vec2(1.0))).rgb, vec3(0.0));
    aaHdr = vec3(hdrR.r, aaHdr.g, hdrB.b);
  }

  if (uSsaoMode > 0.5) {
    float vmDepth = texture(uDepthTex, vUv).r;
    if (uSsaoMode < 1.5 || vmDepth >= 0.9999) {
      float aoVal = texture(uSsaoTex, vUv).r;
      float hdrPeak = max(aaHdr.r, max(aaHdr.g, aaHdr.b));
      float emProtect = smoothstep(0.85, 2.2, hdrPeak);
      aaHdr *= mix(aoVal, 1.0, emProtect);
    }
  }

  vec3 hdrTotal = max(aaHdr + bloom, vec3(0.0)) * exposure;
  vec3 finalCol;
  if (uTonemapMode == 1) {
    finalCol = tonemapAgx(hdrTotal);
  } else if (uTonemapMode == 2) {
    finalCol = pow(tonemapPbrNeutral(hdrTotal), vec3(1.0 / 2.2));
  } else {
    finalCol = pow(tonemapAces(hdrTotal), vec3(1.0 / 2.2));
  }
  if (uOutlineParams.x > 0.001) {
    vec2 outlineStep = uInvRes * max(1.0, uResolution.y / 720.0);
    float dC = texture(uDepthTex, vUv).r;
    float dL = texture(uDepthTex, vUv + vec2(-1.0, 0.0) * outlineStep).r;
    float dR = texture(uDepthTex, vUv + vec2(1.0, 0.0) * outlineStep).r;
    float dU = texture(uDepthTex, vUv + vec2(0.0, -1.0) * outlineStep).r;
    float dD = texture(uDepthTex, vUv + vec2(0.0, 1.0) * outlineStep).r;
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

  if (abs(uPostAnalog.z - 1.0) > 0.0001) {
    float luma = dot(finalCol, vec3(0.2126, 0.7152, 0.0722));
    finalCol = mix(vec3(luma), finalCol, uPostAnalog.z);
  }
  if (abs(uPostGrade.w - 1.0) > 0.0001) {
    finalCol = (finalCol - 0.5) * uPostGrade.w + 0.5;
  }
  finalCol *= uPostGrade.rgb;
  if (uPostAnalog.x > 0.0001) {
    float gn = postHash12(gl_FragCoord.xy + vec2(fract(uPostAnalog.w) * 197.3, fract(uPostAnalog.w * 1.37) * 311.7)) - 0.5;
    finalCol += vec3(gn * uPostAnalog.x);
  }

  finalCol = evalPostProcess(finalCol, vUv, uTime, uResolution);
  fragColor = vec4(clamp(finalCol, vec3(0.0), vec3(1.0)), 1.0);
}
`;
}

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
uniform float uTexPremul;
uniform float uMultiply;

out vec4 fragColor;

void main() {
  vec4 outCol;
  if (vUvRect.x < 0.0) {
    outCol = vec4(vColor.rgb * vColor.a, vColor.a);
  } else if (uTexMode > 1.5) {
    float dist = texture(uTex, vUv).r;
    float w = clamp(fwidth(dist) * 0.85, 0.035, 0.14);
    float a = smoothstep(0.5 - w, 0.5 + w, dist);
    if (a < 0.01) discard;
    float fa = vColor.a * a;
    outCol = vec4(vColor.rgb * fa, fa);
  } else if (uTexMode > 0.5) {
    vec4 s = texture(uTex, vUv);
    float fa = vColor.a * s.a;
    vec3 rgb = uTexPremul > 0.5 ? (s.rgb * vColor.rgb * vColor.a) : (s.rgb * vColor.rgb * fa);
    outCol = vec4(rgb, fa);
  } else {
    float mask = texture(uTex, vUv).r;
    float fa = vColor.a * mask;
    outCol = vec4(vColor.rgb * fa, fa);
  }
  if (uMultiply > 0.5) {
    float a = clamp(outCol.a, 0.0, 1.0);
    fragColor = vec4(vec3(1.0 - a) + outCol.rgb, 1.0);
  } else {
    fragColor = outCol;
  }
}
`;

const SPRITE2D_SHADOW_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec4 iPosHopW;
layout(location = 1) in vec4 iHRotPivot;
layout(location = 3) in vec4 iColor;
layout(location = 4) in vec4 iMeta;

uniform mat4 uViewProj2D;

out vec2 vLocal;
out float vAlpha;

const vec2 CORNERS[4] = vec2[4](
  vec2(-1.0, -1.0),
  vec2(1.0, -1.0),
  vec2(-1.0, 1.0),
  vec2(1.0, 1.0)
);

void main() {
  int flags = int(floor(iMeta.w + 0.5));
  if ((flags & 1) == 0 || iColor.a <= 0.001) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vLocal = vec2(2.0);
    vAlpha = 0.0;
    return;
  }
  vec2 c = CORNERS[gl_VertexID];
  float aw = abs(iPosHopW.w);
  float ah = abs(iHRotPivot.x);
  float hop = max(iPosHopW.z, 0.0);
  float shrink = clamp(1.0 - hop * 0.008, 0.45, 1.0);
  float rx = aw * 0.36 * shrink;
  float ry = ah * 0.14 * shrink;
  vec2 foot = vec2(
    iPosHopW.x + (0.5 - iHRotPivot.z) * aw,
    iPosHopW.y + (1.0 - iHRotPivot.w) * ah
  );
  vec2 wp = foot + c * vec2(rx, ry);
  gl_Position = uViewProj2D * vec4(wp, 0.0, 1.0);
  vLocal = c;
  vAlpha = 0.38 * iColor.a * clamp(1.0 - hop * 0.006, 0.35, 1.0);
}
`;

const SPRITE2D_SHADOW_FS = `#version 300 es
precision highp float;

in vec2 vLocal;
in float vAlpha;

out vec4 fragColor;

void main() {
  float d2 = dot(vLocal, vLocal);
  if (d2 >= 1.0 || vAlpha <= 0.001) discard;
  float soft = smoothstep(1.0, 0.12, d2);
  float a = vAlpha * soft;
  fragColor = vec4(vec3(0.04, 0.03, 0.06) * a, a);
}
`;

const SPRITE2D_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec4 iPosHopW;
layout(location = 1) in vec4 iHRotPivot;
layout(location = 2) in vec4 iUvRect;
layout(location = 3) in vec4 iColor;
layout(location = 4) in vec4 iMeta;

uniform mat4 uViewProj2D;
uniform vec2 uViewport2D;

out vec3 vWorldPos;
out vec2 vUv;
out vec4 vColor;
out vec3 vFlashFlagsRot;
out vec2 vFlipSign;

const vec2 CORNERS[4] = vec2[4](
  vec2(0.0, 0.0),
  vec2(1.0, 0.0),
  vec2(0.0, 1.0),
  vec2(1.0, 1.0)
);

void main() {
  vec2 c = CORNERS[gl_VertexID];
  vec2 size = vec2(iPosHopW.w, iHRotPivot.x);
  vec2 pivot = iHRotPivot.zw;
  vec2 local = (c - pivot) * size;
  float rot = iHRotPivot.y;
  vec2 rotated = local;
  if (rot != 0.0) {
    float cr = cos(rot);
    float sr = sin(rot);
    rotated = vec2(local.x * cr - local.y * sr, local.x * sr + local.y * cr);
  }
  int flags = int(floor(iMeta.w + 0.5));
  vec2 basePos = vec2(iPosHopW.x, iPosHopW.y - iPosHopW.z);
  vec2 wp = basePos + rotated;
  vec4 clipPos = uViewProj2D * vec4(wp, 0.0, 1.0);
  if ((flags & 8) != 0) {
    vec2 vp = max(uViewport2D, vec2(1.0));
    vec2 px = (clipPos.xy * 0.5 + 0.5) * vp;
    px = floor(px + 0.5);
    clipPos.xy = (px / vp) * 2.0 - 1.0;
  }
  gl_Position = clipPos;
  vWorldPos = vec3(wp, iPosHopW.z);
  bool flagFlipH = (flags & 16) != 0;
  bool flagFlipV = (flags & 32) != 0;
  bool flagTranspose = (flags & 64) != 0;
  vec2 uvC = flagTranspose ? c.yx : c;
  if (flagFlipH) uvC.x = 1.0 - uvC.x;
  if (flagFlipV) uvC.y = 1.0 - uvC.y;
  vUv = mix(iUvRect.xy, iUvRect.zw, uvC);
  vColor = iColor;
  vFlashFlagsRot = vec3(iMeta.x, iMeta.w, rot);
  float fx = (size.x < 0.0 ? -1.0 : 1.0) * (iUvRect.z < iUvRect.x ? -1.0 : 1.0) * (flagFlipH ? -1.0 : 1.0);
  float fy = (size.y < 0.0 ? -1.0 : 1.0) * (iUvRect.w < iUvRect.y ? -1.0 : 1.0) * (flagFlipV ? -1.0 : 1.0);
  vFlipSign = vec2(fx, fy);
}
`;

const DEFAULT_SPRITE2D_CUSTOM_HOOK = `
vec4 evalCustomSprite2D(vec4 color, vec2 uv, vec3 worldPos, int flags, float flash) {
  return color;
}
`;

function buildSprite2dFs(customHook) {
  let hook = DEFAULT_SPRITE2D_CUSTOM_HOOK;
  if (typeof customHook === 'string' && customHook.trim()) {
    hook = /\bevalCustomSprite2D\s*\(/.test(customHook)
      ? customHook
      : `vec4 evalCustomSprite2D(vec4 color, vec2 uv, vec3 worldPos, int flags, float flash) {\n${customHook}\nreturn color;\n}`;
  }
  return `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec2 vUv;
in vec4 vColor;
in vec3 vFlashFlagsRot;
in vec2 vFlipSign;

uniform sampler2D uTex;
uniform sampler2D uNormalTex;
uniform float uHasTex;
uniform float uHasNormalTex;
uniform float uTexPremul;
uniform float uNormalPremul;
uniform vec4 uAmbient2D;
uniform int uLight2DCount;
uniform vec4 uLight2DPosRad[32];
uniform vec4 uLight2DColInt[32];

out vec4 fragColor;
${hook}
void main() {
  vec4 tex = uHasTex > 0.5 ? texture(uTex, vUv) : vec4(1.0);
  float alpha = tex.a * vColor.a;
  if (alpha < 0.01) discard;
  vec3 premulBase = (uHasTex > 0.5 && uTexPremul > 0.5)
    ? (tex.rgb * vColor.rgb * vColor.a)
    : (tex.rgb * vColor.rgb * alpha);

  int flags = int(floor(vFlashFlagsRot.y + 0.5));
  bool isEmissive = (flags & 2) != 0;
  bool isAdditive = (flags & 4) != 0;

  vec3 col;
  if (isEmissive || isAdditive) {
    col = premulBase;
  } else {
    vec3 N = vec3(0.0, 0.0, 1.0);
    if (uHasNormalTex > 0.5) {
      vec4 nTex = texture(uNormalTex, vUv);
      if (nTex.a > 0.001) {
        vec3 nRgb = uNormalPremul > 0.5 ? (nTex.rgb / nTex.a) : nTex.rgb;
        vec3 nMap = nRgb * 2.0 - 1.0;
        nMap.xy *= vFlipSign;
        if ((flags & 64) != 0) {
          nMap.xy = nMap.yx;
        }
        if (vFlashFlagsRot.z != 0.0) {
          float cr = cos(vFlashFlagsRot.z);
          float sr = sin(vFlashFlagsRot.z);
          nMap.xy = vec2(nMap.x * cr - nMap.y * sr, nMap.x * sr + nMap.y * cr);
        }
        N = length(nMap) > 1e-5 ? normalize(nMap) : vec3(0.0, 0.0, 1.0);
      }
    }
    vec3 lit = uAmbient2D.rgb * uAmbient2D.w;
    for (int i = 0; i < 32; i++) {
      if (i >= uLight2DCount) break;
      vec4 posRad = uLight2DPosRad[i];
      vec4 colInt = uLight2DColInt[i];
      float rad = max(posRad.w, 0.001);
      vec2 dxy = posRad.xy - vWorldPos.xy;
      float d2 = dot(dxy, dxy);
      if (d2 < rad * rad) {
        float d2d = sqrt(d2);
        vec3 toL = vec3(dxy, posRad.z - vWorldPos.z);
        float len3 = length(toL);
        vec3 L = len3 > 1e-4 ? (toL / len3) : vec3(0.0, 0.0, 1.0);
        float ndl = max(dot(N, L), 0.0);
        float ratio = d2d / rad;
        float falloff = max(1.0 - ratio * ratio, 0.0);
        falloff = falloff * falloff;
        lit += colInt.rgb * (colInt.w * ndl * falloff);
      }
    }
    lit = lit / (1.0 + max(lit - vec3(1.0), vec3(0.0)) * 0.45);
    col = premulBase * lit;
  }

  float flash = clamp(vFlashFlagsRot.x, 0.0, 1.0);
  col = mix(col, vec3(alpha), flash);
  fragColor = evalCustomSprite2D(vec4(col, alpha), vUv, vWorldPos, flags, flash);
}
`;
}

const POST_2D_FS = `#version 300 es
precision highp float;

in vec2 vUv;

uniform sampler2D uSceneTex;
uniform vec2 uInvRes;
uniform vec4 uPost2DParams;

out vec4 fragColor;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  float vigStr = uPost2DParams.x;
  float grainStr = uPost2DParams.y;
  float chromaPx = uPost2DParams.z;
  float timeSeed = uPost2DParams.w;

  vec3 col;
  if (chromaPx > 0.001) {
    vec2 dir = (vUv - 0.5) * chromaPx * uInvRes;
    float r = texture(uSceneTex, clamp(vUv + dir, vec2(0.0), vec2(1.0))).r;
    float g = texture(uSceneTex, vUv).g;
    float b = texture(uSceneTex, clamp(vUv - dir, vec2(0.0), vec2(1.0))).b;
    col = vec3(r, g, b);
  } else {
    col = texture(uSceneTex, vUv).rgb;
  }

  if (vigStr > 0.001) {
    vec2 d = vUv * 2.0 - 1.0;
    float vig = 1.0 - dot(d * vec2(0.85, 0.92), d * vec2(0.85, 0.92)) * vigStr;
    col *= clamp(vig, 0.35, 1.0);
  }

  if (grainStr > 0.001) {
    float n = hash12(gl_FragCoord.xy + vec2(fract(timeSeed) * 197.3, fract(timeSeed * 1.37) * 311.7)) - 0.5;
    col += vec3(n * grainStr);
  }

  fragColor = vec4(clamp(col, vec3(0.0), vec3(1.0)), 1.0);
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
  const pass = {
    prog,
    uLightViewProj: gl.getUniformLocation(prog, 'uLightViewProj'),
    uModel: gl.getUniformLocation(prog, 'uModel'),
    uPartModel: gl.getUniformLocation(prog, 'uPartModel'),
    uBones: gl.getUniformLocation(prog, 'uBones'),
    uAlphaParams: gl.getUniformLocation(prog, 'uAlphaParams'),
    shadowVersion: -1,
  };
  const bmLoc = gl.getUniformLocation(prog, 'uBaseMap');
  if (bmLoc !== null) {
    gl.useProgram(prog);
    gl.uniform1i(bmLoc, 0);
    gl.useProgram(null);
  }
  return pass;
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
    uWorldTexPremul: gl.getUniformLocation(prog, 'uWorldTexPremul'),
    uCamPosTime: gl.getUniformLocation(prog, 'uCamPosTime'),
    uKeyDirAmbient: gl.getUniformLocation(prog, 'uKeyDirAmbient'),
    uKeyColor: gl.getUniformLocation(prog, 'uKeyColor'),
    uSkyAmbientColor: gl.getUniformLocation(prog, 'uSkyAmbientColor'),
    uGroundAmbientColor: gl.getUniformLocation(prog, 'uGroundAmbientColor'),
    uFogColorDensity: gl.getUniformLocation(prog, 'uFogColorDensity'),
    uEnvZenith: gl.getUniformLocation(prog, 'uEnvZenith'),
    uEnvHorizon: gl.getUniformLocation(prog, 'uEnvHorizon'),
    uEnvNadir: gl.getUniformLocation(prog, 'uEnvNadir'),
    uEnvSpecStrength: gl.getUniformLocation(prog, 'uEnvSpecStrength'),
    uLightCount: gl.getUniformLocation(prog, 'uLightCount'),
    uLightPosRad: gl.getUniformLocation(prog, 'uLightPosRad'),
    uLightColInt: gl.getUniformLocation(prog, 'uLightColInt'),
    uDynLightCount: gl.getUniformLocation(prog, 'uDynLightCount'),
    uDynLightPosRad: gl.getUniformLocation(prog, 'uDynLightPosRad'),
    uDynLightColInt: gl.getUniformLocation(prog, 'uDynLightColInt'),
    camVersion: -1,
    envVersion: -1,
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
  base.uOcclusionStrength = gl.getUniformLocation(prog, 'uOcclusionStrength');
  base.uBones = gl.getUniformLocation(prog, 'uBones');
  gl.useProgram(prog);
  gl.uniform1i(gl.getUniformLocation(prog, 'uBaseMap'), 0);
  gl.uniform1i(gl.getUniformLocation(prog, 'uMrMap'), 1);
  gl.uniform1i(gl.getUniformLocation(prog, 'uEmissiveMap'), 2);
  gl.uniform1i(gl.getUniformLocation(prog, 'uNormalMap'), 3);
  gl.uniform1i(gl.getUniformLocation(prog, 'uShadowMap'), 4);
  const envLoc = gl.getUniformLocation(prog, 'uEnvMap');
  if (envLoc !== null) gl.uniform1i(envLoc, 5);
  const occLoc = gl.getUniformLocation(prog, 'uOcclusionMap');
  if (occLoc !== null) gl.uniform1i(occLoc, 6);
  gl.useProgram(null);
  return base;
}

export function createGpuShell(gl, canvas, audio = null, shaders = {}, options = {}) {
  const mode2dDefault = Boolean(options && options.mode2d);
  const hasHdrFbo = Boolean(gl.getExtension('EXT_color_buffer_float'));

  const shadowStatic = queryShadowUniforms(gl, linkProgram(gl, SHADOW_STATIC_VS, SHADOW_FS, 'shadowStatic'));
  const shadowInst = queryShadowUniforms(gl, linkProgram(gl, SHADOW_INST_VS, SHADOW_FS, 'shadowInst'));
  const shadowSkin = queryShadowUniforms(gl, linkProgram(gl, SHADOW_SKIN_VS, SHADOW_FS, 'shadowSkin'));
  const shadowMaskStatic = queryShadowUniforms(gl, linkProgram(gl, SHADOW_MASK_STATIC_VS, SHADOW_MASK_FS, 'shadowMaskStatic'));
  const shadowMaskInst = queryShadowUniforms(gl, linkProgram(gl, SHADOW_MASK_INST_VS, SHADOW_MASK_FS, 'shadowMaskInst'));
  const shadowMaskSkin = queryShadowUniforms(gl, linkProgram(gl, SHADOW_MASK_SKIN_VS, SHADOW_MASK_FS, 'shadowMaskSkin'));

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

  const envFaceProg = linkProgram(gl, FULLSCREEN_VS, ENV_FACE_FS, 'envFace');
  const envFacePass = {
    prog: envFaceProg,
    uFace: gl.getUniformLocation(envFaceProg, 'uFace'),
    uEnvZenith: gl.getUniformLocation(envFaceProg, 'uEnvZenith'),
    uEnvHorizon: gl.getUniformLocation(envFaceProg, 'uEnvHorizon'),
    uEnvNadir: gl.getUniformLocation(envFaceProg, 'uEnvNadir'),
    uKeyDir: gl.getUniformLocation(envFaceProg, 'uKeyDir'),
    uKeyColor: gl.getUniformLocation(envFaceProg, 'uKeyColor'),
  };

  const envPrefilterProg = linkProgram(gl, FULLSCREEN_VS, ENV_PREFILTER_FS, 'envPrefilter');
  const envPrefilterPass = {
    prog: envPrefilterProg,
    uEnvSrc: gl.getUniformLocation(envPrefilterProg, 'uEnvSrc'),
    uFace: gl.getUniformLocation(envPrefilterProg, 'uFace'),
    uRoughness: gl.getUniformLocation(envPrefilterProg, 'uRoughness'),
  };
  gl.useProgram(envPrefilterProg);
  gl.uniform1i(envPrefilterPass.uEnvSrc, 0);

  const ssaoProg = linkProgram(gl, FULLSCREEN_VS, SSAO_FS, 'ssao');
  const ssaoPass = {
    prog: ssaoProg,
    uDepthTex: gl.getUniformLocation(ssaoProg, 'uDepthTex'),
    uInvViewProj: gl.getUniformLocation(ssaoProg, 'uInvViewProj'),
    uViewProj: gl.getUniformLocation(ssaoProg, 'uViewProj'),
    uCamPos: gl.getUniformLocation(ssaoProg, 'uCamPos'),
    uInvFullRes: gl.getUniformLocation(ssaoProg, 'uInvFullRes'),
    uSsaoParams: gl.getUniformLocation(ssaoProg, 'uSsaoParams'),
  };
  gl.useProgram(ssaoProg);
  gl.uniform1i(ssaoPass.uDepthTex, 0);

  const ssaoBlurProg = linkProgram(gl, FULLSCREEN_VS, SSAO_BLUR_FS, 'ssaoBlur');
  const ssaoBlurPass = {
    prog: ssaoBlurProg,
    uSsaoTex: gl.getUniformLocation(ssaoBlurProg, 'uSsaoTex'),
    uDepthTex: gl.getUniformLocation(ssaoBlurProg, 'uDepthTex'),
    uDir: gl.getUniformLocation(ssaoBlurProg, 'uDir'),
    uInvViewProj: gl.getUniformLocation(ssaoBlurProg, 'uInvViewProj'),
    uCamPos: gl.getUniformLocation(ssaoBlurProg, 'uCamPos'),
  };
  gl.useProgram(ssaoBlurProg);
  gl.uniform1i(ssaoBlurPass.uSsaoTex, 0);
  gl.uniform1i(ssaoBlurPass.uDepthTex, 1);

  const bloomDownProg = linkProgram(gl, FULLSCREEN_VS, BLOOM_DOWN_FS, 'bloomDown');
  const bloomDown = {
    prog: bloomDownProg,
    uTex: gl.getUniformLocation(bloomDownProg, 'uTex'),
    uTexelSize: gl.getUniformLocation(bloomDownProg, 'uTexelSize'),
    uThreshold: gl.getUniformLocation(bloomDownProg, 'uThreshold'),
    uUseKaris: gl.getUniformLocation(bloomDownProg, 'uUseKaris'),
  };
  gl.useProgram(bloomDownProg);
  gl.uniform1i(bloomDown.uTex, 0);

  const bloomUpProg = linkProgram(gl, FULLSCREEN_VS, BLOOM_UP_FS, 'bloomUp');
  const bloomUp = {
    prog: bloomUpProg,
    uTex: gl.getUniformLocation(bloomUpProg, 'uTex'),
    uTexelSize: gl.getUniformLocation(bloomUpProg, 'uTexelSize'),
    uWeight: gl.getUniformLocation(bloomUpProg, 'uWeight'),
  };
  gl.useProgram(bloomUpProg);
  gl.uniform1i(bloomUp.uTex, 0);

  const postProg = linkProgram(gl, FULLSCREEN_VS, buildPostFs(shaders.postProcessFs), 'postComposite');
  const postPass = {
    prog: postProg,
    uSceneTex: gl.getUniformLocation(postProg, 'uSceneTex'),
    uBloomTex: gl.getUniformLocation(postProg, 'uBloomTex'),
    uDepthTex: gl.getUniformLocation(postProg, 'uDepthTex'),
    uSsaoTex: gl.getUniformLocation(postProg, 'uSsaoTex'),
    uInvRes: gl.getUniformLocation(postProg, 'uInvRes'),
    uResolution: gl.getUniformLocation(postProg, 'uResolution'),
    uTime: gl.getUniformLocation(postProg, 'uTime'),
    uExposure: gl.getUniformLocation(postProg, 'uExposure'),
    uVignette: gl.getUniformLocation(postProg, 'uVignette'),
    uPostParams: gl.getUniformLocation(postProg, 'uPostParams'),
    uOutlineParams: gl.getUniformLocation(postProg, 'uOutlineParams'),
    uOutlineColor: gl.getUniformLocation(postProg, 'uOutlineColor'),
    uPostGrade: gl.getUniformLocation(postProg, 'uPostGrade'),
    uPostAnalog: gl.getUniformLocation(postProg, 'uPostAnalog'),
    uSsaoMode: gl.getUniformLocation(postProg, 'uSsaoMode'),
    uTonemapMode: gl.getUniformLocation(postProg, 'uTonemapMode'),
  };
  gl.useProgram(postProg);
  gl.uniform1i(postPass.uSceneTex, 0);
  gl.uniform1i(postPass.uBloomTex, 1);
  gl.uniform1i(postPass.uDepthTex, 2);
  if (postPass.uSsaoTex !== null) gl.uniform1i(postPass.uSsaoTex, 3);

  const uiProg = linkProgram(gl, UI2D_VS, UI2D_FS, 'ui2d');
  const ui2d = {
    prog: uiProg,
    uViewport: gl.getUniformLocation(uiProg, 'uViewport'),
    uTex: gl.getUniformLocation(uiProg, 'uTex'),
    uTexMode: gl.getUniformLocation(uiProg, 'uTexMode'),
    uTexPremul: gl.getUniformLocation(uiProg, 'uTexPremul'),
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
    uTexPremul: gl.getUniformLocation(uiSpriteProg, 'uTexPremul'),
    uMultiply: gl.getUniformLocation(uiSpriteProg, 'uMultiply'),
  };
  gl.useProgram(uiSprites.prog);
  gl.uniform1i(uiSprites.uTex, 0);

  const sprite2dShadowProg = linkProgram(gl, SPRITE2D_SHADOW_VS, SPRITE2D_SHADOW_FS, 'sprite2dShadow');
  const sprite2dShadow = {
    prog: sprite2dShadowProg,
    uViewProj2D: gl.getUniformLocation(sprite2dShadowProg, 'uViewProj2D'),
  };

  const sprite2dProg = linkProgram(gl, SPRITE2D_VS, buildSprite2dFs(shaders.sprite2dCustomFs), 'sprite2d');
  const sprite2d = {
    prog: sprite2dProg,
    uViewProj2D: gl.getUniformLocation(sprite2dProg, 'uViewProj2D'),
    uViewport2D: gl.getUniformLocation(sprite2dProg, 'uViewport2D'),
    uTex: gl.getUniformLocation(sprite2dProg, 'uTex'),
    uNormalTex: gl.getUniformLocation(sprite2dProg, 'uNormalTex'),
    uHasTex: gl.getUniformLocation(sprite2dProg, 'uHasTex'),
    uHasNormalTex: gl.getUniformLocation(sprite2dProg, 'uHasNormalTex'),
    uTexPremul: gl.getUniformLocation(sprite2dProg, 'uTexPremul'),
    uNormalPremul: gl.getUniformLocation(sprite2dProg, 'uNormalPremul'),
    uAmbient2D: gl.getUniformLocation(sprite2dProg, 'uAmbient2D'),
    uLight2DCount: gl.getUniformLocation(sprite2dProg, 'uLight2DCount'),
    uLight2DPosRad: gl.getUniformLocation(sprite2dProg, 'uLight2DPosRad'),
    uLight2DColInt: gl.getUniformLocation(sprite2dProg, 'uLight2DColInt'),
  };
  gl.useProgram(sprite2d.prog);
  gl.uniform1i(sprite2d.uTex, 0);
  gl.uniform1i(sprite2d.uNormalTex, 1);

  const post2dProg = linkProgram(gl, FULLSCREEN_VS, POST_2D_FS, 'post2d');
  const post2dPass = {
    prog: post2dProg,
    uSceneTex: gl.getUniformLocation(post2dProg, 'uSceneTex'),
    uInvRes: gl.getUniformLocation(post2dProg, 'uInvRes'),
    uPost2DParams: gl.getUniformLocation(post2dProg, 'uPost2DParams'),
  };
  gl.useProgram(post2dPass.prog);
  gl.uniform1i(post2dPass.uSceneTex, 0);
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

  const envFbo = gl.createFramebuffer();
  const envFmt = hasHdrFbo ? gl.RGBA16F : gl.RGBA8;
  const envType = hasHdrFbo ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;

  function createEnvCubemap(mips) {
    const tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, tex);
    for (let m = 0; m < mips; m++) {
      const sz = Math.max(1, ENV_CUBE_SIZE >> m);
      for (let f = 0; f < 6; f++) {
        gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + f, m, envFmt, sz, sz, 0, gl.RGBA, envType, null);
      }
    }
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_BASE_LEVEL, 0);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAX_LEVEL, mips - 1);
    return tex;
  }

  const envSrcCube = createEnvCubemap(8);
  const envPrefilterCube = createEnvCubemap(ENV_CUBE_MIPS);
  gl.activeTexture(gl.TEXTURE5);
  gl.bindTexture(gl.TEXTURE_CUBE_MAP, envPrefilterCube);
  gl.activeTexture(gl.TEXTURE0);

  const lastBakedEnv = new Float32Array(15);
  let envCubeBaked = false;

  const maxRbSize = Math.min(
    gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) || 4096,
    gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096,
  );
  let rtWidth = 0;
  let rtHeight = 0;
  let ssaoW = 0;
  let ssaoH = 0;
  let fboReady = false;
  let sceneFbo = null;
  let sceneColorTex = null;
  let sceneDepthTex = null;
  let bloomMips = [];
  let ssaoFboA = null;
  let ssaoTexA = null;
  let ssaoFboB = null;
  let ssaoTexB = null;

  function createColorTarget(w, h, hdr = true) {
    const tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    const fmt = hdr && hasHdrFbo ? gl.RGBA16F : gl.RGBA8;
    const type = hdr && hasHdrFbo ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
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
    ssaoW = Math.max(1, w >> 1);
    ssaoH = Math.max(1, h >> 1);

    if (sceneFbo) gl.deleteFramebuffer(sceneFbo);
    if (sceneColorTex) gl.deleteTexture(sceneColorTex);
    if (sceneDepthTex) gl.deleteTexture(sceneDepthTex);
    for (let m = 0; m < bloomMips.length; m++) {
      gl.deleteFramebuffer(bloomMips[m].fbo);
      gl.deleteTexture(bloomMips[m].tex);
    }
    bloomMips = [];
    if (ssaoFboA) gl.deleteFramebuffer(ssaoFboA);
    if (ssaoTexA) gl.deleteTexture(ssaoTexA);
    if (ssaoFboB) gl.deleteFramebuffer(ssaoFboB);
    if (ssaoTexB) gl.deleteTexture(ssaoTexB);

    sceneColorTex = createColorTarget(w, h, true);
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

    let allComplete = sceneStatus === gl.FRAMEBUFFER_COMPLETE;
    let mw = w;
    let mh = h;
    for (let m = 0; m < BLOOM_MIPS; m++) {
      mw = Math.max(1, mw >> 1);
      mh = Math.max(1, mh >> 1);
      const tex = createColorTarget(mw, mh, true);
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) allComplete = false;
      bloomMips.push({ fbo, tex, w: mw, h: mh });
    }

    ssaoTexA = createColorTarget(ssaoW, ssaoH, false);
    ssaoFboA = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, ssaoFboA);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, ssaoTexA, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) allComplete = false;

    ssaoTexB = createColorTarget(ssaoW, ssaoH, false);
    ssaoFboB = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, ssaoFboB);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, ssaoTexB, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) allComplete = false;

    fboReady = allComplete;
    if (!fboReady) {
      console.warn(`Render target incomplete (scene=${sceneStatus}); falling back to default framebuffer.`);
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

  const sprite2dVbo = gl.createBuffer();
  let sprite2dCapFloats = 2048 * 20;
  gl.bindBuffer(gl.ARRAY_BUFFER, sprite2dVbo);
  gl.bufferData(gl.ARRAY_BUFFER, sprite2dCapFloats * 4, gl.DYNAMIC_DRAW);

  const sprite2dVao = gl.createVertexArray();
  gl.bindVertexArray(sprite2dVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, sprite2dVbo);
  for (let loc = 0; loc < 5; loc++) {
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, 80, loc * 16);
    gl.vertexAttribDivisor(loc, 1);
  }
  gl.bindVertexArray(null);
  gl.bindBuffer(gl.ARRAY_BUFFER, null);

  gl.vertexAttrib3f(1, 0, 1, 0);
  gl.vertexAttrib2f(2, 0, 0);
  gl.vertexAttrib4f(3, 1, 1, 1, 1);
  gl.vertexAttrib4f(4, 0, 0, 0, 0);
  gl.vertexAttrib4f(5, 1, 0, 0, 0);
  gl.vertexAttrib4f(9, 0, 0, 0, 0);

  const meshes = new Array(MAX_MESHES).fill(null);
  const textures = new Array(MAX_TEXTURES).fill(null);
  const assets = new Array(MAX_ASSETS).fill(null);

  const camViewProj = new Float32Array(16);
  const camInvViewProj = new Float32Array(16);
  camInvViewProj.set(IDENTITY_MAT4);
  const worldCamViewProj = new Float32Array(16);
  const worldCamInvViewProj = new Float32Array(16);
  worldCamInvViewProj.set(IDENTITY_MAT4);
  const worldCamPos = new Float32Array(3);
  let hasWorldCam = false;
  const camPosTime = new Float32Array(4);
  const camKeyDirAmbient = new Float32Array(4);
  let camExposure = 1.0;
  let camVersion = 0;
  let camInvVersion = -1;

  const ssaoParams = new Float32Array([0.0, 0.48, 0.025, 0.0]);
  let ssaoCapturedBeforeClear = false;
  let tonemapMode = TONEMAP_ACES;

  const envKeyColor = new Float32Array([1.38, 1.42, 1.50]);
  const envSkyAmbient = new Float32Array([0.072, 0.090, 0.128]);
  const envGroundAmbient = new Float32Array([0.016, 0.019, 0.028]);
  const envFogColorDensity = new Float32Array([0.30, 0.39, 0.52, 0.0]);
  const envZenith = new Float32Array([0.11, 0.13, 0.18]);
  const envHorizon = new Float32Array([0.055, 0.068, 0.095]);
  const envNadir = new Float32Array([0.014, 0.016, 0.022]);
  let envSpecStrength = 1.0;
  let envVersion = 0;
  let hasEnvOverride = false;
  let hasSkyboxEnv = false;

  const postGrade = new Float32Array([1.0, 1.0, 1.0, 1.0]);
  const postAnalog = new Float32Array([0.0, 0.0, 1.0, 0.0]);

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

  const cam2dViewProj = new Float32Array(IDENTITY_MAT4);
  let hasCam2d = false;
  const ambient2d = new Float32Array([1.0, 1.0, 1.0, 1.0]);
  const post2dParams = new Float32Array([0.0, 0.0, 0.0, 0.0]);
  const light2dPosRad = new Float32Array(MAX_LIGHTS_2D * 4);
  const light2dColInt = new Float32Array(MAX_LIGHTS_2D * 4);
  let light2dCount = 0;
  let frameCounter = 0;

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
  let stTex6 = null;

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
      else if (resolved === 3) gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      else if (resolved === 4) gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      else if (resolved === 5) gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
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
    } else if (unit === 6) {
      if (stTex6 !== tex) {
        stTex6 = tex;
        gl.activeTexture(gl.TEXTURE6);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.activeTexture(gl.TEXTURE0);
      }
    }
  }

  function ensureEnvCubemap() {
    let kx = camKeyDirAmbient[0];
    let ky = camKeyDirAmbient[1];
    let kz = camKeyDirAmbient[2];
    const kl = Math.hypot(kx, ky, kz);
    if (kl > 0.001) {
      kx /= kl;
      ky /= kl;
      kz /= kl;
    } else {
      kx = -0.32;
      ky = 0.72;
      kz = -0.62;
    }
    const cur = [
      envZenith[0], envZenith[1], envZenith[2],
      envHorizon[0], envHorizon[1], envHorizon[2],
      envNadir[0], envNadir[1], envNadir[2],
      kx, ky, kz,
      envKeyColor[0], envKeyColor[1], envKeyColor[2],
    ];
    let dirty = !envCubeBaked;
    if (!dirty) {
      for (let i = 0; i < 15; i++) {
        if (Math.abs(lastBakedEnv[i] - cur[i]) > 1e-4) {
          dirty = true;
          break;
        }
      }
    }
    if (!dirty) return;
    for (let i = 0; i < 15; i++) lastBakedEnv[i] = cur[i];
    envCubeBaked = true;

    setDepthTest(false);
    setDepthWrite(false);
    setBlend(false);
    setCull(false);
    setVao(emptyVao);

    gl.bindFramebuffer(gl.FRAMEBUFFER, envFbo);
    gl.viewport(0, 0, ENV_CUBE_SIZE, ENV_CUBE_SIZE);
    setProg(envFacePass.prog);
    gl.uniform3fv(envFacePass.uEnvZenith, envZenith);
    gl.uniform3fv(envFacePass.uEnvHorizon, envHorizon);
    gl.uniform3fv(envFacePass.uEnvNadir, envNadir);
    gl.uniform3f(envFacePass.uKeyDir, kx, ky, kz);
    gl.uniform3fv(envFacePass.uKeyColor, envKeyColor);
    for (let f = 0; f < 6; f++) {
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + f, envSrcCube, 0);
      gl.uniform1i(envFacePass.uFace, f);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, envSrcCube);
    gl.generateMipmap(gl.TEXTURE_CUBE_MAP);

    setProg(envPrefilterPass.prog);
    for (let m = 0; m < ENV_CUBE_MIPS; m++) {
      const sz = Math.max(1, ENV_CUBE_SIZE >> m);
      gl.viewport(0, 0, sz, sz);
      gl.uniform1f(envPrefilterPass.uRoughness, m / (ENV_CUBE_MIPS - 1));
      for (let f = 0; f < 6; f++) {
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + f, envPrefilterCube, m);
        gl.uniform1i(envPrefilterPass.uFace, f);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    }

    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, envPrefilterCube);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, null);
    stTex0 = null;
    gl.bindFramebuffer(gl.FRAMEBUFFER, usingSceneFbo && sceneFbo ? sceneFbo : null);
    gl.viewport(0, 0, canvas.width, canvas.height);
  }

  function runSsaoPass() {
    if (!sceneFbo || !ssaoFboA || !ssaoFboB || !hasWorldCam) return;
    setDepthTest(false);
    setDepthWrite(false);
    setBlend(false);
    setCull(false);
    setVao(emptyVao);

    gl.bindFramebuffer(gl.FRAMEBUFFER, ssaoFboA);
    gl.viewport(0, 0, ssaoW, ssaoH);
    setProg(ssaoPass.prog);
    setTexUnit(0, sceneDepthTex);
    gl.uniformMatrix4fv(ssaoPass.uInvViewProj, false, worldCamInvViewProj);
    gl.uniformMatrix4fv(ssaoPass.uViewProj, false, worldCamViewProj);
    gl.uniform3fv(ssaoPass.uCamPos, worldCamPos);
    gl.uniform2f(ssaoPass.uInvFullRes, 1.0 / Math.max(1, rtWidth), 1.0 / Math.max(1, rtHeight));
    gl.uniform4fv(ssaoPass.uSsaoParams, ssaoParams);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    setProg(ssaoBlurPass.prog);
    gl.uniformMatrix4fv(ssaoBlurPass.uInvViewProj, false, worldCamInvViewProj);
    gl.uniform3fv(ssaoBlurPass.uCamPos, worldCamPos);

    gl.bindFramebuffer(gl.FRAMEBUFFER, ssaoFboB);
    setTexUnit(0, ssaoTexA);
    setTexUnit(1, sceneDepthTex);
    gl.uniform2f(ssaoBlurPass.uDir, 1.0 / ssaoW, 0.0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, ssaoFboA);
    setTexUnit(0, ssaoTexB);
    setTexUnit(1, sceneDepthTex);
    gl.uniform2f(ssaoBlurPass.uDir, 0.0, 1.0 / ssaoH);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    setTexUnit(1, null);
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
    if (pass.envVersion !== envVersion) {
      pass.envVersion = envVersion;
      if (pass.uKeyColor) gl.uniform3fv(pass.uKeyColor, envKeyColor);
      if (pass.uSkyAmbientColor) gl.uniform3fv(pass.uSkyAmbientColor, envSkyAmbient);
      if (pass.uGroundAmbientColor) gl.uniform3fv(pass.uGroundAmbientColor, envGroundAmbient);
      if (pass.uFogColorDensity) gl.uniform4fv(pass.uFogColorDensity, envFogColorDensity);
      if (pass.uEnvZenith) gl.uniform3fv(pass.uEnvZenith, envZenith);
      if (pass.uEnvHorizon) gl.uniform3fv(pass.uEnvHorizon, envHorizon);
      if (pass.uEnvNadir) gl.uniform3fv(pass.uEnvNadir, envNadir);
      if (pass.uEnvSpecStrength) gl.uniform1f(pass.uEnvSpecStrength, envSpecStrength);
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
    setTexUnit(6, mat.occlusionMap ?? mat.mrMap);
    gl.uniformMatrix4fv(pass.uPartModel, false, part.nodeMatrix);
    gl.uniform4f(pass.uBaseColor, mat.baseColor[0], mat.baseColor[1], mat.baseColor[2], mat.baseColor[3]);
    gl.uniform3f(pass.uEmissiveFactor, mat.emissive[0], mat.emissive[1], mat.emissive[2]);
    gl.uniform4f(
      pass.uMatPbr,
      mat.metallic,
      mat.roughness,
      mat.transmission > 0.001 ? mat.transmission : 0.0,
      mat.alphaMode === 'MASK' ? mat.alphaCutoff : 0.0,
    );
    gl.uniform2f(pass.uNormalInfo, mat.hasNormalMap ? 1.0 : 0.0, mat.normalScale);
    if (pass.uOcclusionStrength !== null) {
      gl.uniform1f(pass.uOcclusionStrength, mat.occlusionStrength ?? 1.0);
    }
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

  function drawShadowParts(opaquePass, maskPass, asset, partMask, instCount, modelMat, bones, tintAlpha) {
    setDepthTest(true);
    setDepthWrite(true);
    setBlend(false);
    let opaqueBound = false;
    let maskBound = false;
    const parts = asset.parts;
    for (let k = 0; k < parts.length; k++) {
      const part = parts[k];
      const mat = part.material;
      if (mat.alphaMode === 'BLEND') continue;
      if (part.partIndex < 32 && ((partMask >>> part.partIndex) & 1) === 0) continue;
      if (part.count === 0) continue;
      const isMask = mat.alphaMode === 'MASK';
      const pass = isMask ? maskPass : opaquePass;
      setProg(pass.prog);
      syncShadowUniforms(pass);
      if (isMask) {
        if (!maskBound) {
          maskBound = true;
          if (modelMat && pass.uModel) gl.uniformMatrix4fv(pass.uModel, false, modelMat);
          if (bones && pass.uBones) gl.uniformMatrix4fv(pass.uBones, false, bones);
        }
        setTexUnit(0, mat.baseMap);
        if (pass.uAlphaParams) {
          gl.uniform2f(pass.uAlphaParams, mat.baseColor[3] * tintAlpha, mat.alphaCutoff);
        }
      } else if (!opaqueBound) {
        opaqueBound = true;
        if (modelMat && pass.uModel) gl.uniformMatrix4fv(pass.uModel, false, modelMat);
        if (bones && pass.uBones) gl.uniformMatrix4fv(pass.uBones, false, bones);
      }
      setCull(!mat.doubleSided);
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

    const ssaoEnabled = ssaoParams[0] > 0.001 && hasWorldCam && ssaoFboA && ssaoFboB;
    if (ssaoEnabled && !ssaoCapturedBeforeClear) {
      runSsaoPass();
    }

    let bloomTex = fallbacks.blackSrgb;
    if (bloomStrength > 0.001 && bloomMips.length === BLOOM_MIPS) {
      setProg(bloomDown.prog);
      for (let m = 0; m < BLOOM_MIPS; m++) {
        const dst = bloomMips[m];
        const srcTex = m === 0 ? sceneColorTex : bloomMips[m - 1].tex;
        const srcW = m === 0 ? rtWidth : bloomMips[m - 1].w;
        const srcH = m === 0 ? rtHeight : bloomMips[m - 1].h;
        gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
        gl.viewport(0, 0, dst.w, dst.h);
        setTexUnit(0, srcTex);
        gl.uniform2f(bloomDown.uTexelSize, 1.0 / Math.max(1, srcW), 1.0 / Math.max(1, srcH));
        gl.uniform1f(bloomDown.uThreshold, threshold);
        gl.uniform1f(bloomDown.uUseKaris, m === 0 ? 1.0 : 0.0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }

      setProg(bloomUp.prog);
      setBlend(true, 1);
      for (let m = BLOOM_MIPS - 1; m > 0; m--) {
        const src = bloomMips[m];
        const dst = bloomMips[m - 1];
        gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
        gl.viewport(0, 0, dst.w, dst.h);
        setTexUnit(0, src.tex);
        gl.uniform2f(bloomUp.uTexelSize, 1.0 / Math.max(1, src.w), 1.0 / Math.max(1, src.h));
        gl.uniform1f(bloomUp.uWeight, 0.55);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      setBlend(false);
      bloomTex = bloomMips[0].tex;
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    setProg(postPass.prog);
    setTexUnit(0, sceneColorTex);
    setTexUnit(1, bloomTex);
    setTexUnit(2, sceneDepthTex);
    setTexUnit(3, ssaoEnabled ? ssaoTexA : fallbacks.whiteLinear);
    const postExp = exposure > 0.001 ? exposure : 1.0;
    const effExposure = postExp * camExposure;
    const rw = Math.max(1, canvas.width);
    const rh = Math.max(1, canvas.height);
    gl.uniform2f(postPass.uInvRes, 1.0 / rw, 1.0 / rh);
    if (postPass.uResolution) gl.uniform2f(postPass.uResolution, rw, rh);
    if (postPass.uTime) gl.uniform1f(postPass.uTime, camPosTime[3]);
    if (postPass.uExposure) gl.uniform1f(postPass.uExposure, effExposure);
    if (postPass.uVignette) gl.uniform1f(postPass.uVignette, vignette);
    gl.uniform4f(postPass.uPostParams, threshold, bloomStrength, vignette, effExposure);
    gl.uniform4fv(postPass.uOutlineParams, outlineParams);
    gl.uniform3fv(postPass.uOutlineColor, outlineColor);
    if (postPass.uPostGrade) gl.uniform4fv(postPass.uPostGrade, postGrade);
    postAnalog[3] = frameCounter * 0.0166667;
    if (postPass.uPostAnalog) gl.uniform4fv(postPass.uPostAnalog, postAnalog);
    if (postPass.uSsaoMode !== null) {
      gl.uniform1f(postPass.uSsaoMode, ssaoEnabled ? (ssaoCapturedBeforeClear ? 2.0 : 1.0) : 0.0);
    }
    if (postPass.uTonemapMode !== null) {
      gl.uniform1i(postPass.uTonemapMode, tonemapMode);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    setTexUnit(1, null);
    setTexUnit(2, null);
    setTexUnit(3, null);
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

  function fixAlphaEdgesPixels(data, w, h) {
    const src = new Uint8ClampedArray(data);
    for (let y = 0; y < h; y++) {
      const y0 = y > 0 ? y - 1 : 0;
      const y1 = y + 1 < h ? y + 1 : h - 1;
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        if (src[idx + 3] !== 0) continue;
        const x0 = x > 0 ? x - 1 : 0;
        const x1 = x + 1 < w ? x + 1 : w - 1;
        let r = 0;
        let g = 0;
        let b = 0;
        let n = 0;
        for (let ny = y0; ny <= y1; ny++) {
          for (let nx = x0; nx <= x1; nx++) {
            const ni = (ny * w + nx) * 4;
            if (src[ni + 3] > 0) {
              r += src[ni];
              g += src[ni + 1];
              b += src[ni + 2];
              n++;
            }
          }
        }
        if (n > 0) {
          data[idx] = Math.round(r / n);
          data[idx + 1] = Math.round(g / n);
          data[idx + 2] = Math.round(b / n);
        }
      }
    }
  }

  function setTextureImage(texId, bitmap, format = 2, options = {}) {
    if (texId < 0 || texId >= MAX_TEXTURES || !bitmap) return;
    const premul = format !== 3 && !(options && (options.premultiplyAlpha === false || options.normal === true));
    let slot = textures[texId];
    if (!slot) {
      const glTex = gl.createTexture();
      slot = { glTex, format, premultiplied: premul };
      textures[texId] = slot;
    } else {
      slot.format = format;
      slot.premultiplied = premul;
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
    const isImageBitmap = typeof ImageBitmap !== 'undefined' && bitmap instanceof ImageBitmap;
    if (premul) {
      if (options && options.alreadyPremultiplied === true) {
        gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
      } else if (isImageBitmap && typeof document !== 'undefined' && bitmap.width > 0 && bitmap.height > 0) {
        const scratch = document.createElement('canvas');
        scratch.width = bitmap.width;
        scratch.height = bitmap.height;
        const ctx = scratch.getContext('2d');
        if (ctx) {
          ctx.drawImage(bitmap, 0, 0);
          gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
          gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, gl.RGBA, gl.UNSIGNED_BYTE, scratch);
          gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        } else {
          gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
        }
      } else {
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      }
    } else if (options && options.fixAlphaEdges !== false && typeof document !== 'undefined' && bitmap.width > 0 && bitmap.height > 0) {
      const scratch = document.createElement('canvas');
      scratch.width = bitmap.width;
      scratch.height = bitmap.height;
      const ctx = scratch.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        ctx.drawImage(bitmap, 0, 0);
        const imgData = ctx.getImageData(0, 0, scratch.width, scratch.height);
        fixAlphaEdgesPixels(imgData.data, scratch.width, scratch.height);
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          internalFormat,
          scratch.width,
          scratch.height,
          0,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          imgData.data,
        );
      } else {
        gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
      }
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
    }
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
    stTex6 = null;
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

  function runPost2D() {
    if (!usingSceneFbo || !sceneFbo) return;
    usingSceneFbo = false;
    setDepthTest(false);
    setDepthWrite(false);
    setBlend(false);
    setCull(false);
    setVao(emptyVao);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    setProg(post2dPass.prog);
    setTexUnit(0, sceneColorTex);
    gl.uniform2f(post2dPass.uInvRes, 1.0 / Math.max(1, canvas.width), 1.0 / Math.max(1, canvas.height));
    gl.uniform4f(
      post2dPass.uPost2DParams,
      post2dParams[0],
      post2dParams[1],
      post2dParams[2],
      frameCounter * 0.0166667,
    );
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function buildCam2dMatrix(out, cx, cy, zoom, rotRad, vw, vh) {
    const z = Math.max(zoom, 1e-4);
    const hw = Math.max((vw > 0 ? vw : canvas.width) * 0.5, 1e-4);
    const hh = Math.max((vh > 0 ? vh : canvas.height) * 0.5, 1e-4);
    const c = Math.cos(rotRad);
    const s = Math.sin(rotRad);
    const sx = z / hw;
    const sy = -z / hh;
    out[0] = c * sx;
    out[1] = -s * sy;
    out[2] = 0;
    out[3] = 0;
    out[4] = s * sx;
    out[5] = c * sy;
    out[6] = 0;
    out[7] = 0;
    out[8] = 0;
    out[9] = 0;
    out[10] = 1;
    out[11] = 0;
    out[12] = (-cx * c - cy * s) * sx;
    out[13] = (cx * s - cy * c) * sy;
    out[14] = 0;
    out[15] = 1;
  }

  function bindSprite2dBase(startIdx) {
    const baseBytes = startIdx * 80;
    gl.bindBuffer(gl.ARRAY_BUFFER, sprite2dVbo);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 80, baseBytes);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 80, baseBytes + 16);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 80, baseBytes + 32);
    gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 80, baseBytes + 48);
    gl.vertexAttribPointer(4, 4, gl.FLOAT, false, 80, baseBytes + 64);
  }

  function drawSprite2dRuns(data, off, startIdx, endIdx, vpMat) {
    let k = startIdx;
    setProg(sprite2d.prog);
    gl.uniformMatrix4fv(sprite2d.uViewProj2D, false, vpMat);
    gl.uniform2f(sprite2d.uViewport2D, canvas.width, canvas.height);
    gl.uniform4fv(sprite2d.uAmbient2D, ambient2d);
    gl.uniform1i(sprite2d.uLight2DCount, light2dCount);
    if (light2dCount > 0) {
      gl.uniform4fv(sprite2d.uLight2DPosRad, light2dPosRad);
      gl.uniform4fv(sprite2d.uLight2DColInt, light2dColInt);
    }
    while (k < endIdx) {
      const base = off + k * 20;
      const texId = Math.round(data[base + 17]);
      const normId = Math.round(data[base + 18]);
      const flags = Math.round(data[base + 19]);
      const additive = (flags & SPRITE_FLAG_ADDITIVE) !== 0;
      let runEnd = k + 1;
      while (runEnd < endIdx) {
        const nb = off + runEnd * 20;
        const nTex = Math.round(data[nb + 17]);
        const nNorm = Math.round(data[nb + 18]);
        const nAdd = (Math.round(data[nb + 19]) & SPRITE_FLAG_ADDITIVE) !== 0;
        if (nTex !== texId || nNorm !== normId || nAdd !== additive) break;
        runEnd++;
      }
      const slot = texId >= 0 && texId < MAX_TEXTURES ? textures[texId] : null;
      const nSlot = normId >= 0 && normId < MAX_TEXTURES ? textures[normId] : null;
      setBlend(true, additive ? 5 : 4);
      setTexUnit(0, slot ? slot.glTex : fallbackTex);
      setTexUnit(1, nSlot ? nSlot.glTex : fallbackTex);
      gl.uniform1f(sprite2d.uHasTex, slot ? 1.0 : 0.0);
      gl.uniform1f(sprite2d.uHasNormalTex, nSlot ? 1.0 : 0.0);
      gl.uniform1f(sprite2d.uTexPremul, slot && slot.premultiplied ? 1.0 : 0.0);
      gl.uniform1f(sprite2d.uNormalPremul, nSlot && nSlot.premultiplied ? 1.0 : 0.0);
      setVao(sprite2dVao);
      bindSprite2dBase(k);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, runEnd - k);
      k = runEnd;
    }
    setTexUnit(1, null);
  }

  function execute(cmd, written, data, idx) {
    frameCounter++;
    inShadowPass = false;
    usingSceneFbo = false;
    let used2dPass = mode2dDefault;
    let used3dPass = false;
    hasCam2d = false;
    ambient2d[0] = 1.0;
    ambient2d[1] = 1.0;
    ambient2d[2] = 1.0;
    ambient2d[3] = 1.0;
    post2dParams[0] = 0.0;
    post2dParams[1] = 0.0;
    post2dParams[2] = 0.0;
    post2dParams[3] = 0.0;
    light2dCount = 0;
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
    camExposure = 1.0;
    hasEnvOverride = false;
    hasSkyboxEnv = false;
    envKeyColor[0] = 1.38;
    envKeyColor[1] = 1.42;
    envKeyColor[2] = 1.50;
    envSkyAmbient[0] = 0.072;
    envSkyAmbient[1] = 0.090;
    envSkyAmbient[2] = 0.128;
    envGroundAmbient[0] = 0.016;
    envGroundAmbient[1] = 0.019;
    envGroundAmbient[2] = 0.028;
    envFogColorDensity[0] = 0.30;
    envFogColorDensity[1] = 0.39;
    envFogColorDensity[2] = 0.52;
    envFogColorDensity[3] = 0.0;
    envZenith[0] = 0.11;
    envZenith[1] = 0.13;
    envZenith[2] = 0.18;
    envHorizon[0] = 0.055;
    envHorizon[1] = 0.068;
    envHorizon[2] = 0.095;
    envNadir[0] = 0.014;
    envNadir[1] = 0.016;
    envNadir[2] = 0.022;
    envSpecStrength = 1.0;
    envVersion++;
    postGrade[0] = 1.0;
    postGrade[1] = 1.0;
    postGrade[2] = 1.0;
    postGrade[3] = 1.0;
    postAnalog[0] = 0.0;
    postAnalog[1] = 0.0;
    postAnalog[2] = 1.0;
    postAnalog[3] = 0.0;
    ssaoParams[0] = 0.0;
    ssaoParams[1] = 0.48;
    ssaoParams[2] = 0.025;
    ssaoParams[3] = 0.0;
    ssaoCapturedBeforeClear = false;
    hasWorldCam = false;
    tonemapMode = TONEMAP_ACES;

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
          if (!mode2dDefault) {
            gl.activeTexture(gl.TEXTURE4);
            gl.bindTexture(gl.TEXTURE_2D, shadowTex);
            gl.activeTexture(gl.TEXTURE5);
            gl.bindTexture(gl.TEXTURE_CUBE_MAP, envPrefilterCube);
            gl.activeTexture(gl.TEXTURE0);
          }
        } else if ((clearFlags & CLEAR_DEPTH) !== 0 && usingSceneFbo && ssaoParams[0] > 0.001 && !ssaoCapturedBeforeClear && hasWorldCam) {
          runSsaoPass();
          ssaoCapturedBeforeClear = true;
          gl.bindFramebuffer(gl.FRAMEBUFFER, sceneFbo);
          gl.viewport(0, 0, canvas.width, canvas.height);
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
          used3dPass = true;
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
          const zR = Math.pow(Math.max(0.0, data[off]), 2.2);
          const zG = Math.pow(Math.max(0.0, data[off + 1]), 2.2);
          const zB = Math.pow(Math.max(0.0, data[off + 2]), 2.2);
          const hR = Math.pow(Math.max(0.0, data[off + 3]), 2.2);
          const hG = Math.pow(Math.max(0.0, data[off + 4]), 2.2);
          const hB = Math.pow(Math.max(0.0, data[off + 5]), 2.2);
          const nR = Math.pow(Math.max(0.0, data[off + 6]), 2.2);
          const nG = Math.pow(Math.max(0.0, data[off + 7]), 2.2);
          const nB = Math.pow(Math.max(0.0, data[off + 8]), 2.2);
          envZenith[0] = zR * 0.38;
          envZenith[1] = zG * 0.38;
          envZenith[2] = zB * 0.38;
          envHorizon[0] = hR * 0.32;
          envHorizon[1] = hG * 0.32;
          envHorizon[2] = hB * 0.32;
          envNadir[0] = nR * 0.20;
          envNadir[1] = nG * 0.20;
          envNadir[2] = nB * 0.20;
          hasSkyboxEnv = true;
          if (!hasEnvOverride) {
            envFogColorDensity[0] = hR;
            envFogColorDensity[1] = hG;
            envFogColorDensity[2] = hB;
          }
          envVersion++;
        }
      } else if (op === CMD_ENVIRONMENT && argCount >= 1) {
        const off = cmd[args];
        if (off + 16 <= data.length) {
          hasEnvOverride = true;
          envKeyColor[0] = Math.max(0.0, data[off]) * 1.40;
          envKeyColor[1] = Math.max(0.0, data[off + 1]) * 1.40;
          envKeyColor[2] = Math.max(0.0, data[off + 2]) * 1.40;
          envSpecStrength = Math.max(0.0, data[off + 3]);
          const saR = Math.max(0.0, data[off + 4]);
          const saG = Math.max(0.0, data[off + 5]);
          const saB = Math.max(0.0, data[off + 6]);
          const gaR = Math.max(0.0, data[off + 8]);
          const gaG = Math.max(0.0, data[off + 9]);
          const gaB = Math.max(0.0, data[off + 10]);
          envSkyAmbient[0] = saR * 0.22;
          envSkyAmbient[1] = saG * 0.22;
          envSkyAmbient[2] = saB * 0.22;
          envGroundAmbient[0] = gaR * 0.22;
          envGroundAmbient[1] = gaG * 0.22;
          envGroundAmbient[2] = gaB * 0.22;
          envFogColorDensity[0] = Math.pow(Math.max(0.0, data[off + 12]), 2.2);
          envFogColorDensity[1] = Math.pow(Math.max(0.0, data[off + 13]), 2.2);
          envFogColorDensity[2] = Math.pow(Math.max(0.0, data[off + 14]), 2.2);
          if (!hasSkyboxEnv) {
            envZenith[0] = saR * 0.28;
            envZenith[1] = saG * 0.28;
            envZenith[2] = saB * 0.28;
            envHorizon[0] = (saR + gaR) * 0.12;
            envHorizon[1] = (saG + gaG) * 0.12;
            envHorizon[2] = (saB + gaB) * 0.12;
            envNadir[0] = gaR * 0.15;
            envNadir[1] = gaG * 0.15;
            envNadir[2] = gaB * 0.15;
          }
          envVersion++;
        }
      } else if (op === CMD_POST_GRADE && argCount >= 1) {
        const off = cmd[args];
        if (off + 8 <= data.length) {
          postAnalog[0] = Math.max(0.0, data[off]);
          postAnalog[1] = Math.max(0.0, data[off + 1]);
          postAnalog[2] = Math.max(0.0, data[off + 2]);
          postGrade[3] = Math.max(0.0, data[off + 3]);
          postGrade[0] = Math.max(0.0, data[off + 4]);
          postGrade[1] = Math.max(0.0, data[off + 5]);
          postGrade[2] = Math.max(0.0, data[off + 6]);
        }
      } else if (op === CMD_SSAO && argCount >= 1) {
        const off = cmd[args];
        if (off + 4 <= data.length) {
          ssaoParams[0] = Math.max(0.0, data[off]);
          ssaoParams[1] = Math.max(0.05, data[off + 1]);
          ssaoParams[2] = Math.max(0.002, data[off + 2]);
          ssaoParams[3] = 0.0;
        }
      } else if (op === CMD_TONEMAP && argCount >= 1) {
        const mode = cmd[args];
        tonemapMode = mode === 1 ? TONEMAP_AGX : mode === 2 ? TONEMAP_PBR_NEUTRAL : TONEMAP_ACES;
      } else if (op === CMD_CAMERA && argCount >= 1) {
        const off = cmd[args];
        if (off + 28 <= data.length) {
          camViewProj.set(data.subarray(off, off + 16));
          camPosTime.set(data.subarray(off + 16, off + 20));
          camKeyDirAmbient.set(data.subarray(off + 20, off + 24));
          if (!hasWorldCam) {
            worldCamViewProj.set(camViewProj);
            invertMat4(worldCamInvViewProj, worldCamViewProj);
            worldCamPos[0] = camPosTime[0];
            worldCamPos[1] = camPosTime[1];
            worldCamPos[2] = camPosTime[2];
            hasWorldCam = true;
          }
          const fogD = data[off + 25];
          const nextFog = Number.isFinite(fogD) && fogD > 0.0 ? fogD : 0.0;
          if (envFogColorDensity[3] !== nextFog) {
            envFogColorDensity[3] = nextFog;
            envVersion++;
          }
          const expV = data[off + 26];
          if (Number.isFinite(expV) && expV > 0.0) {
            camExposure = expV;
          }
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
      } else if (op === CMD_CAMERA_2D && argCount >= 1) {
        const off = cmd[args];
        if (off + 6 <= data.length) {
          buildCam2dMatrix(
            cam2dViewProj,
            data[off],
            data[off + 1],
            data[off + 2],
            data[off + 3],
            data[off + 4],
            data[off + 5],
          );
          hasCam2d = true;
          used2dPass = true;
        }
      } else if (op === CMD_LIGHT2D_AMBIENT && argCount >= 1) {
        const off = cmd[args];
        if (off + 7 <= data.length) {
          ambient2d[0] = data[off];
          ambient2d[1] = data[off + 1];
          ambient2d[2] = data[off + 2];
          ambient2d[3] = data[off + 3];
          post2dParams[0] = data[off + 4];
          post2dParams[1] = data[off + 5];
          post2dParams[2] = data[off + 6];
        }
      } else if (op === CMD_POINT_LIGHTS_2D && argCount >= 2) {
        const count = Math.min(MAX_LIGHTS_2D, cmd[args]);
        const off = cmd[args + 1];
        if (off + count * 8 <= data.length) {
          light2dCount = count;
          for (let k = 0; k < count; k++) {
            const s = off + k * 8;
            const d = k * 4;
            light2dPosRad[d] = data[s];
            light2dPosRad[d + 1] = data[s + 1];
            light2dPosRad[d + 2] = data[s + 2];
            light2dPosRad[d + 3] = data[s + 3];
            light2dColInt[d] = data[s + 4];
            light2dColInt[d + 1] = data[s + 5];
            light2dColInt[d + 2] = data[s + 6];
            light2dColInt[d + 3] = data[s + 7];
          }
        }
      } else if (op === CMD_SPRITE_BATCH && argCount >= 2) {
        const count = cmd[args];
        const off = cmd[args + 1];
        const needed = count * 20;
        if (!inShadowPass && count > 0 && off + needed <= data.length) {
          used2dPass = true;
          gl.bindBuffer(gl.ARRAY_BUFFER, sprite2dVbo);
          if (needed > sprite2dCapFloats) {
            sprite2dCapFloats = Math.max(needed, sprite2dCapFloats * 2);
            gl.bufferData(gl.ARRAY_BUFFER, sprite2dCapFloats * 4, gl.DYNAMIC_DRAW);
          }
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, data.subarray(off, off + needed));
          const vpMat = hasCam2d ? cam2dViewProj : camViewProj;
          setDepthTest(false);
          setDepthWrite(false);
          setCull(false);
          let firstShadow = -1;
          for (let k = 0; k < count; k++) {
            if ((Math.round(data[off + k * 20 + 19]) & SPRITE_FLAG_SHADOW) !== 0) {
              firstShadow = k;
              break;
            }
          }
          if (firstShadow < 0) {
            drawSprite2dRuns(data, off, 0, count, vpMat);
          } else {
            if (firstShadow > 0) {
              drawSprite2dRuns(data, off, 0, firstShadow, vpMat);
            }
            setBlend(true, 4);
            setProg(sprite2dShadow.prog);
            gl.uniformMatrix4fv(sprite2dShadow.uViewProj2D, false, vpMat);
            setVao(sprite2dVao);
            bindSprite2dBase(firstShadow);
            gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count - firstShadow);
            drawSprite2dRuns(data, off, firstShadow, count, vpMat);
          }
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
            used3dPass = true;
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
            if (world3d.uWorldTexPremul !== null) {
              gl.uniform1f(world3d.uWorldTexPremul, wSlot && wSlot.premultiplied ? 1.0 : 0.0);
            }
            setVao(mesh.vao);
            gl.drawElements(gl.TRIANGLES, mesh.idxCount, gl.UNSIGNED_INT, 0);
          }
        }
      } else if (op === CMD_UI_QUADS && argCount >= 3) {
        if (usingSceneFbo) {
          if (used2dPass && !used3dPass) runPost2D();
          else runPostProcess(0.95, 0.35, 0.35, 1.0);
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
          setBlend(true, 4);
          setCull(false);
          setProg(ui2d.prog);
          gl.uniform2f(ui2d.uViewport, canvas.width, canvas.height);
          const slot = texId < MAX_TEXTURES ? textures[texId] : null;
          setTex0(slot ? slot.glTex : fallbackTex);
          const mode = !slot ? 0.0 : slot.format === 3 ? 2.0 : slot.format === 2 ? 1.0 : 0.0;
          gl.uniform1f(ui2d.uTexMode, mode);
          gl.uniform1f(ui2d.uTexPremul, slot && slot.premultiplied ? 1.0 : 0.0);
          gl.uniform1f(ui2d.uMultiply, 0.0);
          setVao(uiVao);
          gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
        }
      } else if (op === CMD_UI_SPRITES && argCount >= 4) {
        if (usingSceneFbo) {
          if (used2dPass && !used3dPass) runPost2D();
          else runPostProcess(0.95, 0.35, 0.35, 1.0);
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
          setBlend(true, multiply ? 2 : 4);
          setCull(false);
          setProg(uiSprites.prog);
          gl.uniform2f(uiSprites.uViewport, canvas.width, canvas.height);
          const slot = texId < MAX_TEXTURES ? textures[texId] : null;
          setTex0(slot ? slot.glTex : fallbackTex);
          const mode = !slot ? 0.0 : slot.format === 3 ? 2.0 : slot.format === 2 ? 1.0 : 0.0;
          gl.uniform1f(uiSprites.uTexMode, mode);
          gl.uniform1f(uiSprites.uTexPremul, slot && slot.premultiplied ? 1.0 : 0.0);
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
      } else if (op === CMD_AUDIO_MUTE && argCount >= 1) {
        if (audio && typeof audio.setMuted === 'function') {
          audio.setMuted(cmd[args] !== 0);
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
            const modelSlice = data.subarray(off, off + 16);
            const tintAlpha = data[off + 19];
            if (boneCount > 0) {
              const bc = Math.min(MAX_BONES, boneCount);
              if (skinOff + bc * 16 <= data.length) {
                boneScratch.set(identityBones);
                boneScratch.set(data.subarray(skinOff, skinOff + bc * 16), 0);
                drawShadowParts(shadowSkin, shadowMaskSkin, asset, partMask, 0, modelSlice, boneScratch, tintAlpha);
              }
            } else {
              drawShadowParts(shadowStatic, shadowMaskStatic, asset, partMask, 0, modelSlice, null, tintAlpha);
            }
          } else if (boneCount > 0) {
            used3dPass = true;
            ensureEnvCubemap();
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
            used3dPass = true;
            ensureEnvCubemap();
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
            drawShadowParts(shadowInst, shadowMaskInst, asset, 0xffffffff, count, null, null, 1.0);
          } else {
            used3dPass = true;
            ensureEnvCubemap();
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
      if (used2dPass && !used3dPass) runPost2D();
      else runPostProcess(0.95, 0.35, 0.35, 1.0);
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
