import { createFallbackTextures } from './glb.js';

export const CMD_CLEAR = 1;
export const CMD_CAMERA = 2;
export const CMD_LIGHTS = 3;
export const CMD_UPLOAD_TEXTURE = 4;
export const CMD_UPLOAD_MESH = 5;
export const CMD_DRAW_MESH = 6;
export const CMD_DRAW_INSTANCED = 7;
export const CMD_UI_QUADS = 8;
export const CMD_AUDIO_EVENTS = 9;
export const CMD_DRAW_ASSET = 10;
export const CMD_DRAW_ASSET_INSTANCED = 11;

export const CLEAR_COLOR = 1;
export const CLEAR_DEPTH = 2;
export const CLEAR_BOTH = 3;

const MAX_MESHES = 64;
const MAX_TEXTURES = 16;
const MAX_LIGHTS = 16;
const MAX_ASSETS = 128;
const MAX_BONES = 16;

const WORLD3D_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;
layout(location = 3) in float aMat;

uniform mat4 uViewProj;
uniform mat4 uModel;
uniform vec4 uTint;
uniform vec4 uEmissiveMat;

out vec3 vWorldPos;
out vec3 vLocalPos;
out vec3 vNormal;
out vec4 vColor;
out vec3 vEmissive;
out float vMat;

void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  gl_Position = uViewProj * wp;
  vWorldPos = wp.xyz;
  vLocalPos = aPos;
  mat3 m3 = mat3(uModel);
  float det = determinant(m3);
  vec3 n = abs(det) > 1e-6 ? (transpose(inverse(m3)) * aNormal) : (m3 * aNormal);
  vNormal = normalize(n);
  vColor = vec4(aColor * uTint.rgb, uTint.a);
  vEmissive = uEmissiveMat.rgb;
  vMat = uEmissiveMat.w >= 0.0 ? uEmissiveMat.w : aMat;
}
`;

const INST3D_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;
layout(location = 3) in float aMat;
layout(location = 4) in vec4 iPosYaw;
layout(location = 5) in vec4 iScaleMat;
layout(location = 6) in vec4 iColorEmissive;

uniform mat4 uViewProj;

out vec3 vWorldPos;
out vec3 vLocalPos;
out vec3 vNormal;
out vec4 vColor;
out vec3 vEmissive;
out float vMat;

void main() {
  vec3 sc = iScaleMat.xyz;
  vec3 p = aPos * sc;
  float cy = cos(iPosYaw.w);
  float sy = sin(iPosYaw.w);
  vec3 rotPos = vec3(p.x * cy + p.z * sy, p.y, -p.x * sy + p.z * cy);
  vec3 wp = rotPos + iPosYaw.xyz;
  gl_Position = uViewProj * vec4(wp, 1.0);
  vWorldPos = wp;
  vLocalPos = aPos;
  vec3 safeSc = vec3(
    abs(sc.x) > 1e-4 ? sc.x : 1.0,
    abs(sc.y) > 1e-4 ? sc.y : 1.0,
    abs(sc.z) > 1e-4 ? sc.z : 1.0
  );
  vec3 sn = aNormal / safeSc;
  vec3 rotN = vec3(sn.x * cy + sn.z * sy, sn.y, -sn.x * sy + sn.z * cy);
  vNormal = normalize(rotN);
  vec3 col = aColor * iColorEmissive.rgb;
  vColor = vec4(col, 1.0);
  vEmissive = col * iColorEmissive.a;
  vMat = iScaleMat.w >= 0.0 ? iScaleMat.w : aMat;
}
`;

const LIT3D_FS = `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vLocalPos;
in vec3 vNormal;
in vec4 vColor;
in vec3 vEmissive;
in float vMat;

uniform vec4 uCamPosTime;
uniform vec4 uKeyDirAmbient;
uniform vec4 uHudFogExposure;
uniform int uLightCount;
uniform vec4 uLightPosRad[16];
uniform vec4 uLightColInt[16];

out vec4 fragColor;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm2(vec2 p) {
  float v = 0.0;
  v += 0.55 * vnoise(p);
  v += 0.30 * vnoise(p * 2.13 + vec2(13.7, 7.3));
  v += 0.15 * vnoise(p * 4.47 + vec2(3.1, 19.4));
  return v;
}

vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

void stoneDetail(vec3 wp, vec3 nBase, out vec3 nOut, out float shadeMul, out float mortarMask) {
  nOut = nBase;
  shadeMul = 1.0;
  mortarMask = 0.0;

  if (nBase.y > 0.65) {
    bool isWallCap = wp.y > 0.22;
    vec2 p = (wp.xz + vec2(0.5)) * (isWallCap ? vec2(2.0, 2.0) : vec2(2.0, 2.0));
    if (isWallCap) {
      float row = floor(p.y);
      p.x += mod(row, 2.0) * 0.5;
    }
    vec2 cell = floor(p);
    vec2 f = fract(p);
    float jx = (hash21(cell) - 0.5) * 0.04;
    float jy = (hash21(cell + vec2(17.3, 9.1)) - 0.5) * 0.04;
    vec2 fp = clamp(f + vec2(jx, jy), 0.0, 1.0);

    float dL = fp.x;
    float dR = 1.0 - fp.x;
    float dB = fp.y;
    float dT = 1.0 - fp.y;
    float dEdge = min(min(dL, dR), min(dB, dT));

    float groove = 1.0 - smoothstep(0.022, 0.068, dEdge);
    float bevel = 1.0 - smoothstep(0.045, 0.17, dEdge);

    vec2 grad = vec2(0.0);
    if (dL < 0.16) grad.x -= (0.16 - dL) * 3.0;
    if (dR < 0.16) grad.x += (0.16 - dR) * 3.0;
    if (dB < 0.16) grad.y -= (0.16 - dB) * 3.0;
    if (dT < 0.16) grad.y += (0.16 - dT) * 3.0;

    float grain = fbm2(wp.xz * 7.5 + cell * 1.7);
    float fine = vnoise(wp.xz * 22.0);
    float gX = vnoise(wp.xz * 12.0 + vec2(0.08, 0.0)) - vnoise(wp.xz * 12.0 - vec2(0.08, 0.0));
    float gZ = vnoise(wp.xz * 12.0 + vec2(0.0, 0.08)) - vnoise(wp.xz * 12.0 - vec2(0.0, 0.08));

    nOut = normalize(nBase + vec3(grad.x * 0.34 + gX * 0.14, 0.0, grad.y * 0.34 + gZ * 0.14));
    float tone = 0.90 + 0.18 * hash21(cell + vec2(5.2, 11.8));
    float micro = 0.91 + 0.15 * grain + 0.04 * (fine - 0.5);
    float edgeHighlight = bevel * (1.0 - groove) * 0.06;
    shadeMul = tone * micro * mix(1.0, 0.44, groove) + edgeHighlight;
    mortarMask = groove;
  } else {
    float horiz = abs(nBase.z) > 0.5 ? wp.x : wp.z;
    float courseH = 0.335;
    float row = floor(max(wp.y + 0.04, 0.0) / courseH);
    float u = (horiz + 0.5) * 2.0 + mod(row, 2.0) * 0.5;
    float v = fract(max(wp.y + 0.04, 0.0) / courseH);
    vec2 cell = vec2(floor(u), row);
    float fu = fract(u);

    float dU = min(fu, 1.0 - fu);
    float dV = min(v, 1.0 - v);
    float dEdge = min(dU * 1.15, dV * 0.88);
    float groove = 1.0 - smoothstep(0.025, 0.080, dEdge);
    float bevel = 1.0 - smoothstep(0.06, 0.20, dEdge);

    float gU = 0.0;
    if (fu < 0.16) gU -= (0.16 - fu) * 2.8;
    if (1.0 - fu < 0.16) gU += (0.16 - (1.0 - fu)) * 2.8;
    float gV = 0.0;
    if (v < 0.18) gV -= (0.18 - v) * 2.8;
    if (1.0 - v < 0.18) gV += (0.18 - (1.0 - v)) * 2.8;

    vec3 tangU = abs(nBase.z) > 0.5 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 0.0, 1.0);
    float grain = fbm2(vec2(horiz * 6.5, wp.y * 6.5) + cell * 2.3);
    float bumpU = vnoise(vec2(horiz * 14.0 + 0.08, wp.y * 14.0)) - vnoise(vec2(horiz * 14.0 - 0.08, wp.y * 14.0));
    float bumpV = vnoise(vec2(horiz * 14.0, wp.y * 14.0 + 0.08)) - vnoise(vec2(horiz * 14.0, wp.y * 14.0 - 0.08));

    nOut = normalize(nBase + tangU * (gU * 0.30 + bumpU * 0.14) + vec3(0.0, gV * 0.30 + bumpV * 0.14, 0.0));
    float tone = 0.86 + 0.26 * hash21(cell + vec2(3.7, 19.1));
    float micro = 0.90 + 0.18 * grain;
    float topCourseBoost = smoothstep(0.85, 1.32, wp.y) * 0.06;
    shadeMul = (tone * micro + topCourseBoost) * mix(1.0, 0.36, groove) + bevel * (1.0 - groove) * 0.04;
    mortarMask = groove;
  }
}

void main() {
  int matId = int(floor(vMat + 0.5));
  if (matId == 5) {
    float r = length(vLocalPos.xz) * 2.0;
    float a = clamp((1.0 - smoothstep(0.18, 1.0, r)) * vColor.a, 0.0, 1.0);
    if (a < 0.004) discard;
    fragColor = vec4(0.015, 0.012, 0.018, a);
    return;
  }

  vec3 albedo = pow(max(vColor.rgb, vec3(0.0)), vec3(2.2));
  float exposure = uHudFogExposure.z > 0.01 ? uHudFogExposure.z : 1.0;

  if (matId == 2) {
    vec3 em = albedo * 1.45 + vEmissive;
    vec3 mapped = aces(max(em, vec3(0.0)) * exposure);
    fragColor = vec4(pow(mapped, vec3(1.0 / 2.2)), vColor.a);
    return;
  }

  vec3 nBase = normalize(vNormal);
  vec3 N;
  float stoneShade;
  float mortar;
  stoneDetail(vWorldPos, nBase, N, stoneShade, mortar);

  vec3 keyDir = length(uKeyDirAmbient.xyz) > 0.001
    ? normalize(uKeyDirAmbient.xyz)
    : normalize(vec3(-0.35, 0.85, 0.38));
  float seamAo = mix(0.62, 1.0, smoothstep(0.0, 0.36, max(vWorldPos.y, 0.0)));
  vec3 detAlbedo = albedo * stoneShade;

  if (matId == 1) {
    float luma = dot(detAlbedo, vec3(0.299, 0.587, 0.114));
    vec3 slateAlbedo = mix(detAlbedo, vec3(max(luma, 0.06)) * vec3(0.56, 0.72, 0.92), 0.74);
    float upFactor = N.y * 0.5 + 0.5;
    float keyNdotL = max(dot(N, keyDir), 0.0);
    vec3 fogLight = vec3(0.18, 0.25, 0.36) * (0.34 + 0.66 * upFactor)
      + vec3(0.36, 0.48, 0.66) * keyNdotL * 0.58;
    vec3 V = normalize(uCamPosTime.xyz - vWorldPos);
    vec3 Hk = normalize(keyDir + V);
    float spec = pow(max(dot(N, Hk), 0.0), 18.0) * (1.0 - mortar) * 0.055;
    vec3 lit = slateAlbedo * fogLight * seamAo + vec3(0.42, 0.56, 0.74) * spec + vEmissive * 0.35;
    vec3 mapped = aces(max(lit, vec3(0.0)) * exposure);
    fragColor = vec4(pow(mapped, vec3(1.0 / 2.2)), vColor.a);
    return;
  }

  vec3 V = normalize(uCamPosTime.xyz - vWorldPos);
  float ambStrength = uKeyDirAmbient.w > 0.001 ? uKeyDirAmbient.w : 0.22;

  float hemi = N.y * 0.5 + 0.5;
  vec3 hemiCol = mix(vec3(0.12, 0.15, 0.22), vec3(0.34, 0.42, 0.56), hemi);
  vec3 ambient = detAlbedo * hemiCol * ambStrength;

  float keyNdotL = max(dot(N, keyDir), 0.0);
  vec3 keyCol = vec3(1.05, 0.93, 0.76);
  vec3 diffuse = detAlbedo * keyCol * keyNdotL * 0.62;

  vec3 pointDiff = vec3(0.0);
  vec3 pointSpec = vec3(0.0);
  for (int i = 0; i < 16; i++) {
    if (i >= uLightCount) break;
    vec4 posRad = uLightPosRad[i];
    vec4 colInt = uLightColInt[i];
    vec3 toL = posRad.xyz - vWorldPos;
    float dist2 = dot(toL, toL);
    float rad = max(posRad.w, 0.001);
    float rad2 = rad * rad;
    if (dist2 < rad2) {
      float dist = sqrt(dist2);
      vec3 L = toL / max(dist, 0.0001);
      float ratio = dist / rad;
      float window = max(1.0 - ratio * ratio, 0.0);
      float atten = (window * window) / (1.0 + 0.36 * dist2);
      float ndl = max(dot(N, L), 0.0);
      vec3 radiance = colInt.rgb * (colInt.w * atten);
      pointDiff += detAlbedo * radiance * ndl;
      vec3 H = normalize(L + V);
      float ndh = max(dot(N, H), 0.0);
      pointSpec += radiance * pow(ndh, 22.0) * ndl * (1.0 - mortar) * 0.08;
    }
  }

  vec3 Hk = normalize(keyDir + V);
  float keySpec = pow(max(dot(N, Hk), 0.0), 20.0) * keyNdotL * (1.0 - mortar);
  vec3 spec = keyCol * keySpec * 0.065 + pointSpec;

  float rim = pow(1.0 - max(dot(N, V), 0.0), 3.4) * (0.20 + 0.80 * max(N.y, 0.0)) * (1.0 - mortar);
  vec3 rimCol = vec3(0.95, 0.78, 0.52) * rim * 0.07;

  vec3 lit = ambient * seamAo + (diffuse + pointDiff) * mix(0.76, 1.0, seamAo) + spec + rimCol + vEmissive;
  vec3 mapped = aces(max(lit, vec3(0.0)) * exposure);
  fragColor = vec4(pow(mapped, vec3(1.0 / 2.2)), vColor.a);
}
`;

const GLB3D_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec4 aColor;

uniform mat4 uViewProj;
uniform mat4 uModel;
uniform mat4 uPartModel;
uniform vec4 uTint;
uniform vec4 uEmissiveMat;

out vec3 vWorldPos;
out vec3 vLocalPos;
out vec3 vNormal;
out vec2 vUv;
out vec4 vColor;
out vec3 vEmissive;
out float vMat;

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

out vec3 vWorldPos;
out vec3 vLocalPos;
out vec3 vNormal;
out vec2 vUv;
out vec4 vColor;
out vec3 vEmissive;
out float vMat;

void main() {
  vec4 lp = uPartModel * vec4(aPos, 1.0);
  mat3 pm3 = mat3(uPartModel);
  float pdet = determinant(pm3);
  vec3 ln = abs(pdet) > 1e-6 ? (transpose(inverse(pm3)) * aNormal) : (pm3 * aNormal);

  vec3 sc = iScaleMat.xyz;
  vec3 p = lp.xyz * sc;
  float cy = cos(iPosYaw.w);
  float sy = sin(iPosYaw.w);
  vec3 rotPos = vec3(p.x * cy + p.z * sy, p.y, -p.x * sy + p.z * cy);
  vec3 wp = rotPos + iPosYaw.xyz;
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
}
`;

const GLB3D_FS = `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vLocalPos;
in vec3 vNormal;
in vec2 vUv;
in vec4 vColor;
in vec3 vEmissive;
in float vMat;

uniform vec4 uCamPosTime;
uniform vec4 uKeyDirAmbient;
uniform vec4 uHudFogExposure;
uniform int uLightCount;
uniform vec4 uLightPosRad[16];
uniform vec4 uLightColInt[16];

uniform vec4 uBaseColor;
uniform vec3 uEmissiveFactor;
uniform vec4 uMatPbr;
uniform vec2 uNormalInfo;
uniform sampler2D uBaseMap;
uniform sampler2D uMrMap;
uniform sampler2D uEmissiveMap;
uniform sampler2D uNormalMap;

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

vec3 envRadiance(vec3 d, float rough, vec3 keyDir) {
  vec3 floorBounce = vec3(0.14, 0.10, 0.07);
  vec3 horizon = vec3(0.16, 0.22, 0.30);
  vec3 zenith = vec3(0.28, 0.35, 0.48);
  vec3 col = mix(floorBounce, horizon, smoothstep(-0.35, 0.12, d.y));
  col = mix(col, zenith, smoothstep(0.18, 0.85, d.y));
  float r2 = rough * rough;
  float keyFocus = mix(42.0, 3.0, r2);
  float dk = max(dot(d, keyDir), 0.0);
  col += vec3(1.15, 0.96, 0.72) * 0.65 * pow(dk, keyFocus);
  vec3 rimDir = normalize(vec3(0.52, 0.58, -0.62));
  float dr = max(dot(d, rimDir), 0.0);
  col += vec3(0.42, 0.58, 0.84) * 0.36 * pow(dr, mix(20.0, 2.5, rough));
  return col;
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

vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

void main() {
  int matId = int(floor(vMat + 0.5));
  float exposure = uHudFogExposure.z > 0.01 ? uHudFogExposure.z : 1.0;
  float time = uCamPosTime.w;

  if (matId == 4) {
    float fillRatio = clamp(vColor.a, 0.05, 0.98);
    float fillY = mix(-0.78, 0.66, fillRatio);
    float wave = sin(vLocalPos.x * 5.2 + time * 2.8) * 0.010 + cos(vLocalPos.z * 4.8 - time * 2.2) * 0.008;
    if (vLocalPos.y > fillY + wave) discard;

    vec3 N = normalize(vNormal);
    if (!gl_FrontFacing) N = -N;
    vec3 V = normalize(uCamPosTime.xyz - vWorldPos);
    float ndv = max(dot(N, V), 0.0);
    float heightFrac = clamp((vLocalPos.y + 0.86) / max(fillY + 0.86, 0.05), 0.0, 1.0);
    vec3 deepCol = vColor.rgb * 0.16;
    vec3 midCol = vColor.rgb * 0.88;
    vec3 brightCol = vColor.rgb * 1.55;

    float coreGlow = pow(ndv, 1.8);
    vec3 body = mix(deepCol, midCol, smoothstep(0.0, 0.78, heightFrac));
    body = mix(body, brightCol, coreGlow * 0.34 + smoothstep(0.84, 1.0, heightFrac) * 0.42);

    float bubA = sin(vLocalPos.x * 26.0 + sin(vLocalPos.y * 8.0 - time * 2.4)) * cos(vLocalPos.y * 22.0 - time * 3.1 + vLocalPos.z * 18.0);
    float bub = smoothstep(0.94, 0.99, bubA) * 0.16;

    float fres = pow(1.0 - ndv, 3.0);
    vec3 lit = body + vEmissive * (0.45 + 0.55 * heightFrac) + brightCol * (bub + fres * 0.18);
    vec3 mapped = aces(max(lit, vec3(0.0)) * exposure);
    fragColor = vec4(pow(mapped, vec3(1.0 / 2.2)), 0.96);
    return;
  }

  if (matId == 6) {
    vec3 V = normalize(uCamPosTime.xyz - vWorldPos);
    vec3 N = normalize(vNormal);
    float r = length(vLocalPos.xz);
    float rim = smoothstep(0.74, 0.98, r);
    float innerGrad = smoothstep(0.0, 0.85, r);
    float ripple = sin(r * 18.0 - time * 3.0) * 0.04 + sin(vLocalPos.x * 9.0 + time * 2.0) * 0.03;
    vec3 baseCol = vColor.rgb;
    vec3 centerCol = baseCol * 0.42;
    vec3 midRing = baseCol * 0.82;
    vec3 rimCol = baseCol * 1.65 + vec3(0.18, 0.08, 0.03) * rim;
    vec3 surf = mix(mix(centerCol, midRing, innerGrad), rimCol, rim) * (1.0 + ripple);
    vec3 keyDir = length(uKeyDirAmbient.xyz) > 0.001 ? normalize(uKeyDirAmbient.xyz) : normalize(vec3(-0.45, 0.82, 0.35));
    vec3 H = normalize(keyDir + V);
    float spec = pow(max(dot(N, H), 0.0), 72.0) * 0.34;
    vec3 lit = surf + vEmissive * (0.35 + 0.55 * rim) + vec3(1.0, 0.90, 0.78) * spec;
    vec3 mapped = aces(max(lit, vec3(0.0)) * exposure);
    fragColor = vec4(pow(mapped, vec3(1.0 / 2.2)), 0.95);
    return;
  }

  vec4 baseTex = texture(uBaseMap, vUv);
  float alpha = baseTex.a * uBaseColor.a * vColor.a;
  if (uMatPbr.w > 0.0 && alpha < uMatPbr.w) discard;

  vec3 albedo = baseTex.rgb * uBaseColor.rgb * vColor.rgb;
  vec3 matEmissive = texture(uEmissiveMap, vUv).rgb * uEmissiveFactor * vColor.rgb;
  vec3 totalEmissive = matEmissive + vEmissive;

  if (matId == 2) {
    vec3 em = albedo * 1.45 + totalEmissive;
    vec3 mapped = aces(max(em, vec3(0.0)) * exposure);
    fragColor = vec4(pow(mapped, vec3(1.0 / 2.2)), alpha);
    return;
  }

  vec3 N = normalize(vNormal);
  if (!gl_FrontFacing) N = -N;
  if (uNormalInfo.x > 0.5 && uNormalInfo.y > 0.001) {
    N = perturbNormal(N, vWorldPos, vUv, uNormalInfo.y);
  }

  vec3 keyDir = length(uKeyDirAmbient.xyz) > 0.001
    ? normalize(uKeyDirAmbient.xyz)
    : normalize(vec3(-0.35, 0.85, 0.38));
  float seamAo = mix(0.76, 1.0, smoothstep(0.0, 0.32, max(vWorldPos.y, 0.0)));

  if (matId == 1) {
    float luma = dot(albedo, vec3(0.299, 0.587, 0.114));
    vec3 slateAlbedo = mix(albedo, vec3(max(luma, 0.08)) * vec3(0.56, 0.72, 0.92), 0.74);
    float upFactor = N.y * 0.5 + 0.5;
    float keyNdotL = max(dot(N, keyDir), 0.0);
    vec3 fogLight = vec3(0.18, 0.25, 0.36) * (0.34 + 0.66 * upFactor)
      + vec3(0.36, 0.48, 0.66) * keyNdotL * 0.58;
    vec3 lit = slateAlbedo * fogLight * seamAo + totalEmissive * 0.35;
    vec3 mapped = aces(max(lit, vec3(0.0)) * exposure);
    fragColor = vec4(pow(mapped, vec3(1.0 / 2.2)), alpha);
    return;
  }

  vec3 V = normalize(uCamPosTime.xyz - vWorldPos);
  float ndv = max(dot(N, V), 0.0);
  bool isGlass = uMatPbr.z > 0.5;

  if (isGlass) {
    vec3 refl = reflect(-V, N);
    float fres = pow(1.0 - ndv, 3.2);
    vec3 hiDir1 = normalize(vec3(-0.48, 0.72, 0.50));
    vec3 hiDir2 = normalize(vec3(0.55, 0.48, -0.58));
    vec3 H1 = normalize(hiDir1 + V);
    vec3 H2 = normalize(hiDir2 + V);
    float specSharp = pow(max(dot(N, H1), 0.0), 160.0);
    float specBroad = pow(max(dot(N, H1), 0.0), 42.0) * 0.24;
    float specRim = pow(max(dot(N, H2), 0.0), 36.0) * 0.28;
    float lowerGlow = smoothstep(0.10, -0.85, N.y) * fres;

    vec3 envC = envRadiance(refl, 0.06, keyDir);
    vec3 glassCol = envC * (0.28 + 1.15 * fres)
      + vec3(1.0, 0.98, 0.94) * (specSharp * 2.6 + specBroad)
      + vec3(0.86, 0.93, 1.0) * specRim
      + totalEmissive * (0.25 + lowerGlow * 1.4);

    float outA = clamp(0.02 + fres * 0.52 + specSharp * 0.88 + specBroad * 0.26 + specRim * 0.20, 0.0, 0.92);
    vec3 mapped = aces(max(glassCol, vec3(0.0)) * exposure);
    fragColor = vec4(pow(mapped, vec3(1.0 / 2.2)), outA);
    return;
  }

  vec2 mrTex = texture(uMrMap, vUv).bg;
  float metallic = clamp(uMatPbr.x * mrTex.x, 0.0, 1.0);
  float roughness = clamp(uMatPbr.y * mrTex.y, 0.08, 1.0);
  if (matId == 3) {
    metallic = max(metallic, 0.72);
    roughness = min(roughness, 0.24);
  }

  float a = roughness * roughness;
  float a2 = a * a;
  float rough1 = roughness + 1.0;
  float k = rough1 * rough1 * 0.125;
  float gvDenom = ndv * (1.0 - k) + k;
  vec3 f0 = mix(vec3(0.04), albedo, metallic);
  vec3 diffBase = (1.0 - metallic) * albedo * INV_PI;

  float ambStrength = uKeyDirAmbient.w > 0.001 ? uKeyDirAmbient.w : 0.24;
  vec3 keyCol = vec3(1.18, 1.04, 0.84) * 1.55;
  vec3 total = shadeGgx(keyDir, keyCol, N, V, diffBase, f0, a2, k, gvDenom);

  vec3 fillDir = normalize(vec3(0.55, 0.42, 0.65));
  vec3 fillCol = vec3(0.46, 0.56, 0.74) * 0.42;
  total += shadeGgx(fillDir, fillCol, N, V, diffBase, f0, a2, k, gvDenom);

  for (int i = 0; i < 16; i++) {
    if (i >= uLightCount) break;
    vec4 posRad = uLightPosRad[i];
    vec4 colInt = uLightColInt[i];
    vec3 toL = posRad.xyz - vWorldPos;
    float dist2 = dot(toL, toL);
    float rad = max(posRad.w, 0.001);
    float rad2 = rad * rad;
    if (dist2 < rad2) {
      float dist = sqrt(dist2);
      vec3 L = toL / max(dist, 0.0001);
      float ratio = dist / rad;
      float window = max(1.0 - ratio * ratio, 0.0);
      float atten = (window * window) / (1.0 + 0.36 * dist2);
      vec3 radiance = colInt.rgb * (colInt.w * atten * 2.15);
      total += shadeGgx(L, radiance, N, V, diffBase, f0, a2, k, gvDenom);
    }
  }

  vec3 refl = reflect(-V, N);
  vec3 fEnv = fresnelRough(ndv, f0, roughness);
  vec3 kdEnv = (1.0 - fEnv) * (1.0 - metallic);
  vec3 irr = mix(vec3(0.16, 0.14, 0.15), vec3(0.42, 0.48, 0.60), N.y * 0.5 + 0.5) * ambStrength * 1.35;
  vec3 specEnv = envRadiance(refl, roughness, keyDir) * fEnv * (1.0 - roughness * 0.45);

  vec3 lit = (kdEnv * albedo * irr + total) * mix(0.84, 1.0, seamAo) + specEnv + totalEmissive;
  vec3 mapped = aces(max(lit, vec3(0.0)) * exposure);
  fragColor = vec4(pow(mapped, vec3(1.0 / 2.2)), alpha);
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

const UI2D_FS = `#version 300 es
precision highp float;

in vec2 vUv;
in vec4 vUvRect;
in vec4 vColor;

uniform sampler2D uTex;
uniform float uTexMode;

out vec4 fragColor;

void main() {
  if (vUvRect.x < 0.0) {
    fragColor = vColor;
  } else if (uTexMode > 1.5) {
    float dist = texture(uTex, vUv).r;
    float w = clamp(fwidth(dist) * 0.85, 0.035, 0.14);
    float a = smoothstep(0.5 - w, 0.5 + w, dist);
    if (a < 0.01) discard;
    fragColor = vec4(vColor.rgb, vColor.a * a);
  } else if (uTexMode > 0.5) {
    vec4 s = texture(uTex, vUv);
    fragColor = vec4(vColor.rgb * s.rgb, vColor.a * s.a);
  } else {
    float mask = texture(uTex, vUv).r;
    fragColor = vec4(vColor.rgb, vColor.a * mask);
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
  prog.__yendorName = name;
  return prog;
}

function queryLitUniforms(gl, prog) {
  return {
    prog,
    uViewProj: gl.getUniformLocation(prog, 'uViewProj'),
    uModel: gl.getUniformLocation(prog, 'uModel'),
    uTint: gl.getUniformLocation(prog, 'uTint'),
    uEmissiveMat: gl.getUniformLocation(prog, 'uEmissiveMat'),
    uCamPosTime: gl.getUniformLocation(prog, 'uCamPosTime'),
    uKeyDirAmbient: gl.getUniformLocation(prog, 'uKeyDirAmbient'),
    uHudFogExposure: gl.getUniformLocation(prog, 'uHudFogExposure'),
    uLightCount: gl.getUniformLocation(prog, 'uLightCount'),
    uLightPosRad: gl.getUniformLocation(prog, 'uLightPosRad'),
    uLightColInt: gl.getUniformLocation(prog, 'uLightColInt'),
    camVersion: -1,
    lightVersion: -1,
  };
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
  gl.useProgram(null);
  return base;
}

export function createGpuShell(gl, canvas) {
  const world3d = queryLitUniforms(gl, linkProgram(gl, WORLD3D_VS, LIT3D_FS, 'world3d'));
  const inst3d = queryLitUniforms(gl, linkProgram(gl, INST3D_VS, LIT3D_FS, 'inst3d'));
  const glb3d = queryGlbUniforms(gl, linkProgram(gl, GLB3D_VS, GLB3D_FS, 'glb3d'));
  const glbInst3d = queryGlbUniforms(gl, linkProgram(gl, GLB_INST3D_VS, GLB3D_FS, 'glbInst3d'));
  const glbSkin3d = queryGlbUniforms(gl, linkProgram(gl, GLB_SKIN3D_VS, GLB3D_FS, 'glbSkin3d'));

  const uiProg = linkProgram(gl, UI2D_VS, UI2D_FS, 'ui2d');
  const ui2d = {
    prog: uiProg,
    uViewport: gl.getUniformLocation(uiProg, 'uViewport'),
    uTex: gl.getUniformLocation(uiProg, 'uTex'),
    uTexMode: gl.getUniformLocation(uiProg, 'uTexMode'),
  };
  gl.useProgram(ui2d.prog);
  gl.uniform1i(ui2d.uTex, 0);
  gl.useProgram(null);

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
  const camPosTime = new Float32Array(4);
  const camKeyDirAmbient = new Float32Array(4);
  const camHudFogExposure = new Float32Array(4);
  let camVersion = 0;

  const lightPosRad = new Float32Array(MAX_LIGHTS * 4);
  const lightColInt = new Float32Array(MAX_LIGHTS * 4);
  let lightCount = 0;
  let lightVersion = 0;

  const boneScratch = new Float32Array(MAX_BONES * 16);
  const identityBones = new Float32Array(MAX_BONES * 16);
  for (let b = 0; b < MAX_BONES; b++) {
    const o = b * 16;
    identityBones[o] = 1;
    identityBones[o + 5] = 1;
    identityBones[o + 10] = 1;
    identityBones[o + 15] = 1;
  }

  let texScratch = new Uint8Array(65536);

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

  function setBlend(enabled) {
    if (stBlend !== enabled) {
      stBlend = enabled;
      if (enabled) gl.enable(gl.BLEND);
      else gl.disable(gl.BLEND);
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
    const blend = (flags & 2) !== 0;
    const cull = (flags & 4) === 0;
    setDepthTest(depthTest);
    setDepthWrite(depthTest && !blend);
    setBlend(blend);
    setCull(cull);
  }

  function applyPartDrawFlags(flags, mat) {
    const depthTest = (flags & 1) === 0;
    const blend = (flags & 2) !== 0 || mat.alphaMode === 'BLEND';
    const cull = (flags & 4) === 0 && !mat.doubleSided;
    setDepthTest(depthTest);
    setDepthWrite(depthTest && !blend);
    setBlend(blend);
    setCull(cull);
  }

  function syncLitUniforms(pass) {
    if (pass.camVersion !== camVersion) {
      pass.camVersion = camVersion;
      gl.uniformMatrix4fv(pass.uViewProj, false, camViewProj);
      gl.uniform4fv(pass.uCamPosTime, camPosTime);
      gl.uniform4fv(pass.uKeyDirAmbient, camKeyDirAmbient);
      gl.uniform4fv(pass.uHudFogExposure, camHudFogExposure);
    }
    if (pass.lightVersion !== lightVersion) {
      pass.lightVersion = lightVersion;
      gl.uniform1i(pass.uLightCount, lightCount);
      gl.uniform4fv(pass.uLightPosRad, lightPosRad);
      gl.uniform4fv(pass.uLightColInt, lightColInt);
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

  function createMeshSlot() {
    const vbo = gl.createBuffer();
    const ibo = gl.createBuffer();
    const vao = gl.createVertexArray();
    const instVao = gl.createVertexArray();

    setVao(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 40, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 40, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 40, 24);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 40, 36);

    setVao(instVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 40, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 40, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 40, 24);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 40, 36);
    gl.bindBuffer(gl.ARRAY_BUFFER, instanceVbo);
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 4, gl.FLOAT, false, 48, 0);
    gl.vertexAttribDivisor(4, 1);
    gl.enableVertexAttribArray(5);
    gl.vertexAttribPointer(5, 4, gl.FLOAT, false, 48, 16);
    gl.vertexAttribDivisor(5, 1);
    gl.enableVertexAttribArray(6);
    gl.vertexAttribPointer(6, 4, gl.FLOAT, false, 48, 32);
    gl.vertexAttribDivisor(6, 1);

    setVao(null);
    return { vbo, ibo, vao, instVao, vboCapFloats: 0, iboCapIndices: 0, idxCount: 0 };
  }

  function setTextureImage(texId, bitmap, format) {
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
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if (format === 3) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, bitmap);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  function uploadTexture(texId, width, height, format, data, off) {
    if (texId >= MAX_TEXTURES || width === 0 || height === 0) return;
    const channels = format === 2 ? 4 : (format === 1 || format === 3) ? 1 : 0;
    if (channels === 0) return;
    const count = width * height * channels;
    if (off + count > data.length) return;
    if (texScratch.length < count) {
      let next = texScratch.length;
      while (next < count) next *= 2;
      texScratch = new Uint8Array(next);
    }
    for (let k = 0; k < count; k++) {
      const v = data[off + k];
      texScratch[k] = v <= 0 ? 0 : v >= 1 ? 255 : (v * 255 + 0.5) | 0;
    }

    let slot = textures[texId];
    if (!slot) {
      const glTex = gl.createTexture();
      slot = { glTex, format };
      textures[texId] = slot;
    } else {
      slot.format = format;
    }
    setTex0(slot.glTex);
    const filt = format === 3 ? gl.LINEAR : gl.NEAREST;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filt);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filt);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    const bytes = texScratch.subarray(0, count);
    if (format === 2) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, width, height, 0, gl.RED, gl.UNSIGNED_BYTE, bytes);
    }
  }

  function uploadMesh(meshId, vertCount, idxCount, data, vertOff, idx, idxOff) {
    if (meshId >= MAX_MESHES) return;
    const vertFloats = vertCount * 10;
    if (vertOff + vertFloats > data.length || idxOff + idxCount > idx.length) return;

    let mesh = meshes[meshId];
    if (!mesh) {
      mesh = createMeshSlot();
      meshes[meshId] = mesh;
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

  function execute(cmd, written, data, idx) {
    let i = 0;
    while (i + 2 <= written) {
      const op = cmd[i];
      const argCount = cmd[i + 1];
      const args = i + 2;
      if (args + argCount > written) break;

      if (op === CMD_CLEAR && argCount >= 1) {
        const off = cmd[args];
        const clearFlags = argCount >= 2 ? cmd[args + 1] : CLEAR_BOTH;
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
      } else if (op === CMD_CAMERA && argCount >= 1) {
        const off = cmd[args];
        if (off + 28 <= data.length) {
          camViewProj.set(data.subarray(off, off + 16));
          camPosTime.set(data.subarray(off + 16, off + 20));
          camKeyDirAmbient.set(data.subarray(off + 20, off + 24));
          camHudFogExposure.set(data.subarray(off + 24, off + 28));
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
      } else if (op === CMD_UPLOAD_TEXTURE && argCount >= 5) {
        uploadTexture(cmd[args], cmd[args + 1], cmd[args + 2], cmd[args + 3], data, cmd[args + 4]);
      } else if (op === CMD_UPLOAD_MESH && argCount >= 5) {
        uploadMesh(cmd[args], cmd[args + 1], cmd[args + 2], data, cmd[args + 3], idx, cmd[args + 4]);
      } else if (op === CMD_DRAW_MESH && argCount >= 3) {
        const meshId = cmd[args];
        const flags = cmd[args + 1];
        const off = cmd[args + 2];
        const mesh = meshId < MAX_MESHES ? meshes[meshId] : null;
        if (mesh && mesh.idxCount > 0 && off + 24 <= data.length) {
          applyDrawFlags(flags);
          setProg(world3d.prog);
          syncLitUniforms(world3d);
          gl.uniformMatrix4fv(world3d.uModel, false, data.subarray(off, off + 16));
          gl.uniform4f(world3d.uTint, data[off + 16], data[off + 17], data[off + 18], data[off + 19]);
          gl.uniform4f(world3d.uEmissiveMat, data[off + 20], data[off + 21], data[off + 22], data[off + 23]);
          setVao(mesh.vao);
          gl.drawElements(gl.TRIANGLES, mesh.idxCount, gl.UNSIGNED_INT, 0);
        }
      } else if (op === CMD_DRAW_INSTANCED && argCount >= 4) {
        const meshId = cmd[args];
        const count = cmd[args + 1];
        const flags = cmd[args + 2];
        const off = cmd[args + 3];
        const mesh = meshId < MAX_MESHES ? meshes[meshId] : null;
        const needed = count * 12;
        if (mesh && mesh.idxCount > 0 && count > 0 && off + needed <= data.length) {
          gl.bindBuffer(gl.ARRAY_BUFFER, instanceVbo);
          if (needed > instanceCapFloats) {
            instanceCapFloats = Math.max(needed, instanceCapFloats * 2);
            gl.bufferData(gl.ARRAY_BUFFER, instanceCapFloats * 4, gl.DYNAMIC_DRAW);
          }
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, data.subarray(off, off + needed));
          applyDrawFlags(flags);
          setProg(inst3d.prog);
          syncLitUniforms(inst3d);
          setVao(mesh.instVao);
          gl.drawElementsInstanced(gl.TRIANGLES, mesh.idxCount, gl.UNSIGNED_INT, 0, count);
        }
      } else if (op === CMD_UI_QUADS && argCount >= 3) {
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
          setBlend(true);
          setCull(false);
          setProg(ui2d.prog);
          gl.uniform2f(ui2d.uViewport, canvas.width, canvas.height);
          const slot = texId < MAX_TEXTURES ? textures[texId] : null;
          setTex0(slot ? slot.glTex : fallbackTex);
          const mode = !slot ? 0.0 : slot.format === 3 ? 2.0 : slot.format === 2 ? 1.0 : 0.0;
          gl.uniform1f(ui2d.uTexMode, mode);
          setVao(uiVao);
          gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
        }
      } else if (op === CMD_AUDIO_EVENTS) {
      } else if (op === CMD_DRAW_ASSET && argCount >= 6) {
        const assetId = cmd[args];
        const partMask = cmd[args + 1];
        const flags = cmd[args + 2];
        const off = cmd[args + 3];
        const skinOff = cmd[args + 4];
        const boneCount = cmd[args + 5];
        const asset = assetId < MAX_ASSETS ? assets[assetId] : null;
        if (asset && partMask !== 0 && off + 24 <= data.length) {
          if (boneCount > 0) {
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
          setProg(glbInst3d.prog);
          syncLitUniforms(glbInst3d);
          drawGlbParts(glbInst3d, asset, 0xffffffff, flags, count);
        }
      }

      i = args + argCount;
    }
  }

  return {
    execute,
    setAsset,
    setTextureImage,
    getAssetCount,
    fallbacks,
    instanceVbo,
  };
}
