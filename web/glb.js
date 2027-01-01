const GLB_MAGIC = 0x46546c67;
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;

const COMPONENT_SIZE = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const TYPE_COUNT = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };

function identityMat4() {
  return new Float32Array([
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    0, 0, 0, 1,
  ]);
}

function mulMat4(a, b) {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    const c4 = c * 4;
    const b0 = b[c4];
    const b1 = b[c4 + 1];
    const b2 = b[c4 + 2];
    const b3 = b[c4 + 3];
    out[c4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
    out[c4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
    out[c4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    out[c4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  return out;
}

export function composeTrs(t, q, s, out = new Float32Array(16)) {
  const [x, y, z, w] = q;
  const x2 = x + x;
  const y2 = y + y;
  const z2 = z + z;
  const xx = x * x2;
  const xy = x * y2;
  const xz = x * z2;
  const yy = y * y2;
  const yz = y * z2;
  const zz = z * z2;
  const wx = w * x2;
  const wy = w * y2;
  const wz = w * z2;
  const [sx, sy, sz] = s;
  out[0] = (1 - (yy + zz)) * sx;
  out[1] = (xy + wz) * sx;
  out[2] = (xz - wy) * sx;
  out[3] = 0;
  out[4] = (xy - wz) * sy;
  out[5] = (1 - (xx + zz)) * sy;
  out[6] = (yz + wx) * sy;
  out[7] = 0;
  out[8] = (xz + wy) * sz;
  out[9] = (yz - wx) * sz;
  out[10] = (1 - (xx + yy)) * sz;
  out[11] = 0;
  out[12] = t[0];
  out[13] = t[1];
  out[14] = t[2];
  out[15] = 1;
  return out;
}

function nodeLocalMatrix(node) {
  if (node.matrix) return new Float32Array(node.matrix);
  const t = node.translation ?? [0, 0, 0];
  const r = node.rotation ?? [0, 0, 0, 1];
  const s = node.scale ?? [1, 1, 1];
  return composeTrs(t, r, s);
}

function createSolidTexture(gl, rgba, srgb) {
  const tex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(rgba));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  return tex;
}

export function createFallbackTextures(gl) {
  return {
    whiteSrgb: createSolidTexture(gl, [255, 255, 255, 255], true),
    whiteLinear: createSolidTexture(gl, [255, 255, 255, 255], false),
    flatNormal: createSolidTexture(gl, [128, 128, 255, 255], false),
    blackSrgb: createSolidTexture(gl, [0, 0, 0, 255], true),
  };
}

function uploadBitmap(gl, bitmap, srgb, maxAniso, anisoExt) {
  const tex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  const levels = 1 + Math.floor(Math.log2(Math.max(1, bitmap.width, bitmap.height)));
  gl.texStorage2D(gl.TEXTURE_2D, levels, srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, bitmap.width, bitmap.height);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  if (anisoExt && maxAniso > 1) {
    gl.texParameterf(gl.TEXTURE_2D, anisoExt.TEXTURE_MAX_ANISOTROPY_EXT, maxAniso);
  }
  return tex;
}

function accessorBytes(gltf, bin, index) {
  const acc = gltf.accessors[index];
  const view = gltf.bufferViews[acc.bufferView];
  const count = TYPE_COUNT[acc.type];
  const size = COMPONENT_SIZE[acc.componentType];
  const stride = view.byteStride ?? count * size;
  const start = (view.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const byteLen = acc.count > 0 ? (acc.count - 1) * stride + count * size : 0;
  return {
    acc,
    stride,
    count,
    size,
    bytes: new Uint8Array(bin.buffer, bin.byteOffset + start, byteLen),
  };
}

function createAttrBuffer(gl, gltf, bin, index, loc, forcedNormalized) {
  const { acc, stride, count, size, bytes } = accessorBytes(gltf, bin, index);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, bytes, gl.STATIC_DRAW);
  const packedStride = stride === count * size ? 0 : stride;
  const normalized = forcedNormalized !== undefined ? forcedNormalized : Boolean(acc.normalized);
  return {
    loc,
    buffer,
    components: count,
    type: acc.componentType,
    normalized,
    stride: packedStride,
  };
}

function bindVaoAttributes(gl, vao, indexBuffer, attrs, instanceVbo) {
  gl.bindVertexArray(vao);
  if (indexBuffer) gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
  for (let i = 0; i < attrs.length; i++) {
    const a = attrs[i];
    gl.bindBuffer(gl.ARRAY_BUFFER, a.buffer);
    gl.enableVertexAttribArray(a.loc);
    gl.vertexAttribPointer(a.loc, a.components, a.type, a.normalized, a.stride, 0);
  }
  if (instanceVbo) {
    gl.bindBuffer(gl.ARRAY_BUFFER, instanceVbo);
    gl.enableVertexAttribArray(6);
    gl.vertexAttribPointer(6, 4, gl.FLOAT, false, 48, 0);
    gl.vertexAttribDivisor(6, 1);
    gl.enableVertexAttribArray(7);
    gl.vertexAttribPointer(7, 4, gl.FLOAT, false, 48, 16);
    gl.vertexAttribDivisor(7, 1);
    gl.enableVertexAttribArray(8);
    gl.vertexAttribPointer(8, 4, gl.FLOAT, false, 48, 32);
    gl.vertexAttribDivisor(8, 1);
  }
}

function computePositionBounds(posInfo) {
  const acc = posInfo.acc;
  if (Array.isArray(acc.min) && acc.min.length >= 3 && Array.isArray(acc.max) && acc.max.length >= 3) {
    const localMin = [acc.min[0], acc.min[1], acc.min[2]];
    const localMax = [acc.max[0], acc.max[1], acc.max[2]];
    return {
      localMin,
      localMax,
      localCenter: [
        (localMin[0] + localMax[0]) * 0.5,
        (localMin[1] + localMax[1]) * 0.5,
        (localMin[2] + localMax[2]) * 0.5,
      ],
    };
  }
  const view = new DataView(posInfo.bytes.buffer, posInfo.bytes.byteOffset, posInfo.bytes.byteLength);
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < acc.count; i++) {
    const o = i * posInfo.stride;
    const x = view.getFloat32(o, true);
    const y = view.getFloat32(o + 4, true);
    const z = view.getFloat32(o + 8, true);
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  if (!Number.isFinite(minX)) {
    return { localMin: [0, 0, 0], localMax: [0, 0, 0], localCenter: [0, 0, 0] };
  }
  return {
    localMin: [minX, minY, minZ],
    localMax: [maxX, maxY, maxZ],
    localCenter: [(minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5],
  };
}

export async function loadGlb(gl, url, fallbacks, instanceVbo, options = false) {
  const doubleSidedMode = typeof options === 'object' && options !== null
    ? (options.doubleSided ?? false)
    : options;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Loading ${url} failed with status ${response.status}.`);
  const buffer = await response.arrayBuffer();
  const header = new DataView(buffer);
  if (buffer.byteLength < 12 || header.getUint32(0, true) !== GLB_MAGIC) {
    throw new Error(`${url} holds invalid GLB magic.`);
  }

  let gltf = null;
  let bin = null;
  let offset = 12;
  while (offset + 8 <= buffer.byteLength) {
    const length = header.getUint32(offset, true);
    const kind = header.getUint32(offset + 4, true);
    const slice = new Uint8Array(buffer, offset + 8, length);
    if (kind === JSON_CHUNK) gltf = JSON.parse(new TextDecoder().decode(slice));
    else if (kind === BIN_CHUNK) bin = slice;
    offset += 8 + length;
  }
  if (!gltf || !bin) throw new Error(`${url} misses a JSON or BIN chunk.`);

  const srgbImages = new Set();
  const gltfTextures = gltf.textures ?? [];
  for (const mat of gltf.materials ?? []) {
    const baseIdx = mat.pbrMetallicRoughness?.baseColorTexture?.index;
    const emIdx = mat.emissiveTexture?.index;
    if (baseIdx !== undefined && gltfTextures[baseIdx]?.source !== undefined) {
      srgbImages.add(gltfTextures[baseIdx].source);
    }
    if (emIdx !== undefined && gltfTextures[emIdx]?.source !== undefined) {
      srgbImages.add(gltfTextures[emIdx].source);
    }
  }

  const anisoExt = gl.getExtension('EXT_texture_filter_anisotropic');
  const maxAniso = anisoExt ? Math.min(8, gl.getParameter(anisoExt.MAX_TEXTURE_MAX_ANISOTROPY_EXT)) : 1;

  const bitmaps = await Promise.all((gltf.images ?? []).map(async img => {
    if (img.bufferView === undefined) return null;
    const view = gltf.bufferViews[img.bufferView];
    const start = view.byteOffset ?? 0;
    const slice = bin.subarray(start, start + view.byteLength);
    return createImageBitmap(new Blob([slice], { type: img.mimeType ?? 'image/png' }), {
      imageOrientation: 'none',
      colorSpaceConversion: 'none',
    });
  }));

  const textures = bitmaps.map((bitmap, index) => {
    if (!bitmap) return null;
    const tex = uploadBitmap(gl, bitmap, srgbImages.has(index), maxAniso, anisoExt);
    bitmap.close();
    return tex;
  });

  const texAt = ref => {
    if (ref === undefined) return null;
    const src = gltfTextures[ref.index]?.source;
    return src !== undefined ? (textures[src] ?? null) : null;
  };

  const materials = (gltf.materials ?? []).map(mat => {
    const pbr = mat.pbrMetallicRoughness ?? {};
    const emissiveStrength = mat.extensions?.KHR_materials_emissive_strength?.emissiveStrength ?? 1.0;
    const emissiveFactor = mat.emissiveFactor ?? [0, 0, 0];
    const transmission = mat.extensions?.KHR_materials_transmission?.transmissionFactor ?? 0.0;
    const normalTex = texAt(mat.normalTexture);
    const mrTex = texAt(pbr.metallicRoughnessTexture) ?? fallbacks.whiteLinear;
    const occTex = texAt(mat.occlusionTexture);
    const occlusionStrength = occTex !== null ? (mat.occlusionTexture?.strength ?? 1.0) : 1.0;
    const doubleSided = doubleSidedMode === true
      ? true
      : doubleSidedMode === 'gltf'
        ? Boolean(mat.doubleSided)
        : Boolean(mat.doubleSided && (transmission > 0.001 || mat.alphaMode === 'BLEND'));
    return {
      name: mat.name ?? '',
      baseColor: pbr.baseColorFactor ?? [1, 1, 1, 1],
      metallic: pbr.metallicFactor ?? 1.0,
      roughness: pbr.roughnessFactor ?? 1.0,
      emissive: emissiveFactor.map(v => v * emissiveStrength),
      alphaMode: transmission > 0.001 ? 'BLEND' : (mat.alphaMode ?? 'OPAQUE'),
      alphaCutoff: mat.alphaCutoff ?? 0.5,
      transmission,
      doubleSided,
      normalScale: mat.normalTexture?.scale ?? 1.0,
      hasNormalMap: normalTex !== null,
      occlusionStrength,
      baseMap: texAt(pbr.baseColorTexture) ?? fallbacks.whiteSrgb,
      mrMap: mrTex,
      occlusionMap: occTex ?? mrTex,
      normalMap: normalTex ?? fallbacks.flatNormal,
      emissiveMap: texAt(mat.emissiveTexture) ?? (emissiveFactor.some(v => v > 0) ? fallbacks.whiteSrgb : fallbacks.blackSrgb),
    };
  });

  const defaultMaterial = {
    name: 'default',
    baseColor: [0.8, 0.8, 0.8, 1],
    metallic: 0.0,
    roughness: 0.7,
    emissive: [0, 0, 0],
    alphaMode: 'OPAQUE',
    alphaCutoff: 0.5,
    transmission: 0.0,
    doubleSided: doubleSidedMode === true,
    normalScale: 1.0,
    hasNormalMap: false,
    occlusionStrength: 1.0,
    baseMap: fallbacks.whiteSrgb,
    mrMap: fallbacks.whiteLinear,
    occlusionMap: fallbacks.whiteLinear,
    normalMap: fallbacks.flatNormal,
    emissiveMap: fallbacks.blackSrgb,
  };

  const nodes = gltf.nodes ?? [];
  const parts = [];
  const ownedBuffers = [];
  const ownedVaos = [];
  const ownedTextures = textures.filter(t => t !== null);
  let triCount = 0;
  let hasBlend = false;

  gl.bindVertexArray(null);

  function addNodePrimitives(node, worldMat) {
    if (node.mesh === undefined) return;
    const mesh = gltf.meshes[node.mesh];
    if (!mesh) return;
    const isSkinnedNode = node.skin !== undefined;
    const partMat = isSkinnedNode ? identityMat4() : worldMat;

    for (const prim of mesh.primitives ?? []) {
      if (prim.attributes?.POSITION === undefined) continue;
      const attrs = [];
      const posInfo = accessorBytes(gltf, bin, prim.attributes.POSITION);
      attrs.push(createAttrBuffer(gl, gltf, bin, prim.attributes.POSITION, 0, false));
      if (prim.attributes.NORMAL !== undefined) {
        attrs.push(createAttrBuffer(gl, gltf, bin, prim.attributes.NORMAL, 1, false));
      }
      if (prim.attributes.TEXCOORD_0 !== undefined) {
        const uvAcc = gltf.accessors[prim.attributes.TEXCOORD_0];
        attrs.push(createAttrBuffer(gl, gltf, bin, prim.attributes.TEXCOORD_0, 2, uvAcc.componentType !== 5126));
      }
      if (prim.attributes.COLOR_0 !== undefined) {
        const colAcc = gltf.accessors[prim.attributes.COLOR_0];
        attrs.push(createAttrBuffer(gl, gltf, bin, prim.attributes.COLOR_0, 3, colAcc.componentType !== 5126));
      }
      if (prim.attributes.JOINTS_0 !== undefined) {
        attrs.push(createAttrBuffer(gl, gltf, bin, prim.attributes.JOINTS_0, 4, false));
      }
      if (prim.attributes.WEIGHTS_0 !== undefined) {
        const wAcc = gltf.accessors[prim.attributes.WEIGHTS_0];
        attrs.push(createAttrBuffer(gl, gltf, bin, prim.attributes.WEIGHTS_0, 5, wAcc.componentType !== 5126));
      }
      const hasTangent = prim.attributes.TANGENT !== undefined;
      if (hasTangent) {
        attrs.push(createAttrBuffer(gl, gltf, bin, prim.attributes.TANGENT, 9, false));
      }
      const bounds = computePositionBounds(posInfo);
      for (const a of attrs) ownedBuffers.push(a.buffer);

      let indexType = null;
      let indexBuffer = null;
      let count = posInfo.acc.count;
      if (prim.indices !== undefined) {
        const idxInfo = accessorBytes(gltf, bin, prim.indices);
        indexBuffer = gl.createBuffer();
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idxInfo.bytes, gl.STATIC_DRAW);
        indexType = idxInfo.acc.componentType;
        count = idxInfo.acc.count;
        ownedBuffers.push(indexBuffer);
      }

      const vao = gl.createVertexArray();
      bindVaoAttributes(gl, vao, indexBuffer, attrs, null);
      ownedVaos.push(vao);

      const instVao = gl.createVertexArray();
      bindVaoAttributes(gl, instVao, indexBuffer, attrs, instanceVbo);
      ownedVaos.push(instVao);

      gl.bindVertexArray(null);

      const material = prim.material !== undefined ? (materials[prim.material] ?? defaultMaterial) : defaultMaterial;
      if (material.alphaMode === 'BLEND') hasBlend = true;
      const mode = prim.mode ?? gl.TRIANGLES;
      if (mode === gl.TRIANGLES) triCount += Math.floor(count / 3);

      parts.push({
        partIndex: parts.length,
        name: node.name ?? '',
        vao,
        instVao,
        count,
        indexType,
        mode,
        nodeMatrix: partMat,
        restTranslation: node.translation ? node.translation.slice() : [0, 0, 0],
        restRotation: node.rotation ? node.rotation.slice() : [0, 0, 0, 1],
        restScale: node.scale ? node.scale.slice() : [1, 1, 1],
        localMin: bounds.localMin,
        localMax: bounds.localMax,
        localCenter: bounds.localCenter,
        hasTangent,
        skinned: isSkinnedNode && prim.attributes.JOINTS_0 !== undefined,
        material,
      });
    }
  }

  function walkNode(nodeIdx, parentMat) {
    const node = nodes[nodeIdx];
    if (!node) return;
    const worldMat = mulMat4(parentMat, nodeLocalMatrix(node));
    addNodePrimitives(node, worldMat);
    for (const childIdx of node.children ?? []) {
      walkNode(childIdx, worldMat);
    }
  }

  const rootMat = identityMat4();
  const sceneIdx = gltf.scene ?? 0;
  const sceneRoots = gltf.scenes?.[sceneIdx]?.nodes;
  if (sceneRoots && sceneRoots.length > 0) {
    for (const rootIdx of sceneRoots) {
      walkNode(rootIdx, rootMat);
    }
  } else {
    const childSet = new Set();
    for (const node of nodes) {
      for (const c of node.children ?? []) childSet.add(c);
    }
    for (let i = 0; i < nodes.length; i++) {
      if (!childSet.has(i)) walkNode(i, rootMat);
    }
  }

  gl.bindVertexArray(null);
  gl.bindBuffer(gl.ARRAY_BUFFER, null);

  const jointNames = (gltf.skins?.[0]?.joints ?? []).map(j => nodes[j]?.name ?? '');

  return {
    parts,
    jointNames,
    triCount,
    hasBlend,
    glResources: {
      buffers: ownedBuffers,
      vaos: ownedVaos,
      textures: ownedTextures,
    },
  };
}
