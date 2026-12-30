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
out vec3 vNormal;
out vec4 vColor;
out vec3 vEmissive;
out float vMat;

void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  gl_Position = uViewProj * wp;
  vWorldPos = wp.xyz;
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

vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

void main() {
  vec3 albedo = pow(max(vColor.rgb, vec3(0.0)), vec3(2.2));
  int matId = int(floor(vMat + 0.5));
  float exposure = uHudFogExposure.z > 0.01 ? uHudFogExposure.z : 1.0;

  if (matId == 2) {
    vec3 em = albedo * 1.45 + vEmissive;
    vec3 mapped = aces(max(em, vec3(0.0)) * exposure);
    fragColor = vec4(pow(mapped, vec3(1.0 / 2.2)), vColor.a);
    return;
  }

  vec3 N = normalize(vNormal);
  vec3 keyDir = length(uKeyDirAmbient.xyz) > 0.001
    ? normalize(uKeyDirAmbient.xyz)
    : normalize(vec3(0.32, 0.88, 0.35));
  float seamAo = mix(0.74, 1.0, smoothstep(0.0, 0.38, max(vWorldPos.y, 0.0)));

  if (matId == 1) {
    float luma = dot(albedo, vec3(0.299, 0.587, 0.114));
    vec3 slateAlbedo = mix(albedo, vec3(max(luma, 0.14)) * vec3(0.46, 0.66, 0.96), 0.68);
    float upFactor = N.y * 0.5 + 0.5;
    float keyNdotL = max(dot(N, keyDir), 0.0);
    vec3 fogLight = vec3(0.30, 0.40, 0.56) * (0.38 + 0.62 * upFactor)
      + vec3(0.44, 0.56, 0.76) * keyNdotL * 0.44;
    vec3 lit = slateAlbedo * fogLight * seamAo + vEmissive * 0.35;
    vec3 mapped = aces(max(lit, vec3(0.0)) * exposure);
    fragColor = vec4(pow(mapped, vec3(1.0 / 2.2)), vColor.a);
    return;
  }

  bool isMetal = (matId == 3);
  vec3 V = normalize(uCamPosTime.xyz - vWorldPos);
  float ambStrength = uKeyDirAmbient.w > 0.001 ? uKeyDirAmbient.w : 0.24;

  float hemi = N.y * 0.5 + 0.5;
  vec3 hemiCol = mix(vec3(0.14, 0.19, 0.30), vec3(0.36, 0.44, 0.60), hemi);
  vec3 ambient = albedo * hemiCol * ambStrength;

  float keyNdotL = max(dot(N, keyDir), 0.0);
  vec3 keyCol = vec3(1.04, 0.94, 0.78);
  vec3 diffuse = albedo * keyCol * keyNdotL * 0.72;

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
      float atten = (window * window) / (1.0 + 0.42 * dist2);
      float ndl = max(dot(N, L), 0.0);
      vec3 radiance = colInt.rgb * (colInt.w * atten);
      pointDiff += albedo * radiance * ndl;
      if (isMetal) {
        vec3 H = normalize(L + V);
        float ndh = max(dot(N, H), 0.0);
        pointSpec += radiance * pow(ndh, 48.0) * 0.72;
      }
    }
  }

  vec3 spec = vec3(0.0);
  if (isMetal) {
    vec3 Hk = normalize(keyDir + V);
    float keySpec = pow(max(dot(N, Hk), 0.0), 40.0);
    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 4.0);
    vec3 specTint = mix(vec3(1.0), albedo * 1.4, 0.45);
    spec = specTint * (keyCol * keySpec * 0.58 + pointSpec + hemiCol * fresnel * 0.22);
  }

  float rim = pow(1.0 - max(dot(N, V), 0.0), 3.2) * (0.25 + 0.75 * max(N.y, 0.0));
  vec3 rimCol = vec3(1.0, 0.80, 0.52) * rim * 0.14;

  vec3 lit = ambient * seamAo + (diffuse + pointDiff) * mix(0.86, 1.0, seamAo) + spec + rimCol + vEmissive;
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
uniform sampler2D uBaseMap;
uniform sampler2D uMrMap;
uniform sampler2D uEmissiveMap;

out vec4 fragColor;

vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

void main() {
  vec4 baseTex = texture(uBaseMap, vUv);
  float alpha = baseTex.a * uBaseColor.a * vColor.a;
  if (uMatPbr.w > 0.0 && alpha < uMatPbr.w) discard;

  vec3 albedo = baseTex.rgb * uBaseColor.rgb * vColor.rgb;
  vec3 matEmissive = texture(uEmissiveMap, vUv).rgb * uEmissiveFactor * vColor.rgb;
  vec3 totalEmissive = matEmissive + vEmissive;
  int matId = int(floor(vMat + 0.5));
  float exposure = uHudFogExposure.z > 0.01 ? uHudFogExposure.z : 1.0;

  if (matId == 2) {
    vec3 em = albedo * 1.45 + totalEmissive;
    vec3 mapped = aces(max(em, vec3(0.0)) * exposure);
    fragColor = vec4(pow(mapped, vec3(1.0 / 2.2)), alpha);
    return;
  }

  vec3 N = normalize(vNormal);
  if (!gl_FrontFacing) N = -N;

  vec3 keyDir = length(uKeyDirAmbient.xyz) > 0.001
    ? normalize(uKeyDirAmbient.xyz)
    : normalize(vec3(0.32, 0.88, 0.35));
  float seamAo = mix(0.74, 1.0, smoothstep(0.0, 0.38, max(vWorldPos.y, 0.0)));

  if (matId == 1) {
    float luma = dot(albedo, vec3(0.299, 0.587, 0.114));
    vec3 slateAlbedo = mix(albedo, vec3(max(luma, 0.14)) * vec3(0.46, 0.66, 0.96), 0.68);
    float upFactor = N.y * 0.5 + 0.5;
    float keyNdotL = max(dot(N, keyDir), 0.0);
    vec3 fogLight = vec3(0.30, 0.40, 0.56) * (0.38 + 0.62 * upFactor)
      + vec3(0.44, 0.56, 0.76) * keyNdotL * 0.44;
    vec3 lit = slateAlbedo * fogLight * seamAo + totalEmissive * 0.35;
    vec3 mapped = aces(max(lit, vec3(0.0)) * exposure);
    fragColor = vec4(pow(mapped, vec3(1.0 / 2.2)), alpha);
    return;
  }

  vec2 mrTex = texture(uMrMap, vUv).bg;
  float metallic = clamp(uMatPbr.x * mrTex.x, 0.0, 1.0);
  float roughness = clamp(uMatPbr.y * mrTex.y, 0.06, 1.0);
  bool isGlass = uMatPbr.z > 0.5;
  if (matId == 3) {
    metallic = max(metallic, 0.65);
    roughness = min(roughness, 0.25);
  }

  vec3 V = normalize(uCamPosTime.xyz - vWorldPos);
  float ndv = max(dot(N, V), 0.0);
  float ambStrength = uKeyDirAmbient.w > 0.001 ? uKeyDirAmbient.w : 0.24;

  vec3 diffAlbedo = albedo * (1.0 - metallic * 0.72);
  float hemi = N.y * 0.5 + 0.5;
  vec3 hemiCol = mix(vec3(0.14, 0.19, 0.30), vec3(0.36, 0.44, 0.60), hemi);
  vec3 ambient = diffAlbedo * hemiCol * ambStrength;

  float keyNdotL = max(dot(N, keyDir), 0.0);
  vec3 keyCol = vec3(1.04, 0.94, 0.78);
  vec3 diffuse = diffAlbedo * keyCol * keyNdotL * 0.72;

  float shininess = mix(96.0, 8.0, roughness * roughness);
  float specScale = mix(0.06, 0.85, metallic) + (1.0 - roughness) * (isGlass ? 0.85 : 0.32);
  vec3 specTint = mix(vec3(1.0), albedo * 1.35, metallic);

  vec3 Hk = normalize(keyDir + V);
  float keySpec = pow(max(dot(N, Hk), 0.0), shininess) * keyNdotL;
  vec3 spec = specTint * keyCol * keySpec * specScale * 0.68;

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
      float atten = (window * window) / (1.0 + 0.42 * dist2);
      float ndl = max(dot(N, L), 0.0);
      vec3 radiance = colInt.rgb * (colInt.w * atten);
      pointDiff += diffAlbedo * radiance * ndl;
      vec3 H = normalize(L + V);
      float ndh = max(dot(N, H), 0.0);
      pointSpec += radiance * pow(ndh, shininess) * ndl;
    }
  }
  spec += specTint * pointSpec * specScale * 0.72;

  float fresnel = pow(1.0 - ndv, 4.0);
  if (isGlass) {
    spec += vec3(0.84, 0.92, 1.0) * fresnel * 0.58;
    alpha = clamp(alpha + fresnel * 0.32, 0.0, 1.0);
  } else if (metallic > 0.15 || roughness < 0.35 || matId == 3) {
    spec += specTint * hemiCol * fresnel * (0.18 + 0.32 * (1.0 - roughness));
  }

  float rim = pow(1.0 - ndv, 3.2) * (0.25 + 0.75 * max(N.y, 0.0));
  vec3 rimCol = mix(vec3(0.54, 0.70, 0.96), vec3(1.0, 0.82, 0.54), 0.38) * rim * 0.16;

  vec3 lit = ambient * seamAo + (diffuse + pointDiff) * mix(0.86, 1.0, seamAo) + spec + rimCol + totalEmissive;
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
precision mediump float;

in vec2 vUv;
in vec4 vUvRect;
in vec4 vColor;

uniform sampler2D uTex;
uniform float uTexIsRgba;

out vec4 fragColor;

void main() {
  if (vUvRect.x < 0.0) {
    fragColor = vColor;
  } else if (uTexIsRgba > 0.5) {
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
  base.uBones = gl.getUniformLocation(prog, 'uBones');
  gl.useProgram(prog);
  gl.uniform1i(gl.getUniformLocation(prog, 'uBaseMap'), 0);
  gl.uniform1i(gl.getUniformLocation(prog, 'uMrMap'), 1);
  gl.uniform1i(gl.getUniformLocation(prog, 'uEmissiveMap'), 2);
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
    uTexIsRgba: gl.getUniformLocation(uiProg, 'uTexIsRgba'),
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

  function uploadTexture(texId, width, height, format, data, off) {
    if (texId >= MAX_TEXTURES || width === 0 || height === 0) return;
    const channels = format === 2 ? 4 : format === 1 ? 1 : 0;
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
      setTex0(glTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    } else {
      slot.format = format;
      setTex0(slot.glTex);
    }

    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    const bytes = texScratch.subarray(0, count);
    if (format === 1) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, width, height, 0, gl.RED, gl.UNSIGNED_BYTE, bytes);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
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
          gl.uniform1f(ui2d.uTexIsRgba, slot && slot.format === 2 ? 1.0 : 0.0);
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
    getAssetCount,
    fallbacks,
    instanceVbo,
  };
}
