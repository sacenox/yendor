#!/bin/sh
set -eu
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
mkdir -p web/models build

./scripts/baku.sh run ./art/actors/ -- actor=rodney out=web/models/hero-rodney.glb
./scripts/baku.sh run ./art/actors/ -- actor=bat out=web/models/monster-bat.glb
./scripts/baku.sh run ./art/actors/ -- actor=hobgoblin out=web/models/monster-hobgoblin.glb
./scripts/baku.sh run ./art/actors/ -- actor=dragon out=web/models/monster-dragon.glb
chmod 644 web/models/hero-rodney.glb web/models/monster-bat.glb web/models/monster-hobgoblin.glb web/models/monster-dragon.glb

node -e '
const fs = require("fs");
const specs = [
  {
    file: "web/models/hero-rodney.glb",
    joints: ["root", "pelvis", "torso", "head", "backpack", "arm_l", "arm_r", "leg_l", "leg_r"],
    minY: [-0.02, 0.02],
    maxY: [0.87, 0.91],
  },
  {
    file: "web/models/monster-bat.glb",
    joints: ["root", "body", "head", "ears", "wing_l", "wing_r"],
    minY: [0.44, 0.52],
    maxY: [0.82, 0.96],
  },
  {
    file: "web/models/monster-hobgoblin.glb",
    joints: ["root", "pelvis", "torso", "head", "arm_l", "arm_r", "leg_l", "leg_r"],
    minY: [-0.02, 0.02],
    maxY: [1.02, 1.08],
  },
  {
    file: "web/models/monster-dragon.glb",
    joints: ["root", "pelvis", "torso", "neck", "head", "jaw", "wing_l", "wing_r", "tail_1", "tail_2"],
    minY: [-0.02, 0.02],
    maxY: [1.25, 1.31],
  },
];

function readAccessor(json, bin, idx) {
  const acc = json.accessors[idx];
  const bv = json.bufferViews[acc.bufferView];
  const off = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  const compSizes = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
  const typeCounts = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
  const cnt = acc.count * typeCounts[acc.type];
  const sz = compSizes[acc.componentType];
  const ab = bin.buffer.slice(bin.byteOffset + off, bin.byteOffset + off + cnt * sz);
  if (acc.componentType === 5126) return new Float32Array(ab);
  if (acc.componentType === 5123) return new Uint16Array(ab);
  if (acc.componentType === 5121) return new Uint8Array(ab);
  if (acc.componentType === 5125) return new Uint32Array(ab);
  throw new Error("Unsupported componentType " + acc.componentType);
}

let failed = false;
for (const sp of specs) {
  const buf = fs.readFileSync(sp.file);
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.slice(20, 20 + jsonLen).toString("utf8"));
  const binOff = 20 + jsonLen;
  const binLen = buf.readUInt32LE(binOff);
  const bin = buf.slice(binOff + 8, binOff + 8 + binLen);

  const skins = json.skins || [];
  if (skins.length !== 1) {
    console.error("FAIL", sp.file, "skins.length =", skins.length);
    failed = true;
    continue;
  }
  const jointNodes = skins[0].joints;
  const jointNames = jointNodes.map((ni) => json.nodes[ni].name);
  if (JSON.stringify(jointNames) !== JSON.stringify(sp.joints)) {
    console.error("FAIL", sp.file, "joints mismatch:", jointNames, "vs", sp.joints);
    failed = true;
  }

  const ibm = readAccessor(json, bin, skins[0].inverseBindMatrices);
  const restHeads = [];
  for (let j = 0; j < jointNodes.length; j++) {
    const base = j * 16;
    const rx = -ibm[base + 12];
    const ry = -ibm[base + 13];
    const rz = -ibm[base + 14];
    restHeads.push(`${jointNames[j]}=(${rx.toFixed(3)},${ry.toFixed(3)},${rz.toFixed(3)})`);
    const node = json.nodes[jointNodes[j]];
    if (node.rotation) {
      const [qx, qy, qz, qw] = node.rotation;
      if (Math.abs(qx) > 1e-3 || Math.abs(qy) > 1e-3 || Math.abs(qz) > 1e-3 || Math.abs(qw - 1) > 1e-3) {
        console.error("FAIL", sp.file, "non-identity rest rotation on", jointNames[j], node.rotation);
        failed = true;
      }
    }
  }

  let tris = 0;
  let verts = 0;
  let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9, minZ = 1e9, maxZ = -1e9;
  let badWeightVerts = 0;
  const boneWeightCounts = new Array(jointNodes.length).fill(0);
  const parentMap = new Map();
  for (let ni = 0; ni < json.nodes.length; ni++) {
    for (const c of json.nodes[ni].children || []) parentMap.set(c, ni);
  }
  for (const node of json.nodes || []) {
    if (node.mesh === undefined) continue;
    if (node.skin !== 0) {
      console.error("FAIL", sp.file, "mesh node missing skin=0:", node.name);
      failed = true;
    }
    const mesh = json.meshes[node.mesh];
    for (const prim of mesh.primitives) {
      const a = prim.attributes;
      if (a.POSITION === undefined || a.JOINTS_0 === undefined || a.WEIGHTS_0 === undefined) {
        console.error("FAIL", sp.file, "missing skinning attrs on", node.name, Object.keys(a));
        failed = true;
        continue;
      }
      const pos = readAccessor(json, bin, a.POSITION);
      const jnt = readAccessor(json, bin, a.JOINTS_0);
      const wgt = readAccessor(json, bin, a.WEIGHTS_0);
      const nV = pos.length / 3;
      verts += nV;
      if (prim.indices !== undefined) {
        tris += json.accessors[prim.indices].count / 3;
      } else {
        tris += nV / 3;
      }
      for (let i = 0; i < nV; i++) {
        const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
        if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
        const ws = wgt[i * 4] + wgt[i * 4 + 1] + wgt[i * 4 + 2] + wgt[i * 4 + 3];
        if (Math.abs(ws - 1.0) > 0.01) badWeightVerts++;
        for (let k = 0; k < 4; k++) {
          const ji = jnt[i * 4 + k];
          if (ji >= jointNodes.length) badWeightVerts++;
          else if (wgt[i * 4 + k] > 0.001) boneWeightCounts[ji]++;
        }
      }
    }
  }
  for (let j = 1; j < jointNodes.length; j++) {
    if (boneWeightCounts[j] === 0) {
      console.error("FAIL", sp.file, "bone has zero weighted verts:", jointNames[j]);
      failed = true;
    }
  }
  const hierarchy = jointNodes.map((ni, j) => {
    const pNode = parentMap.get(ni);
    const pIdx = pNode === undefined ? -1 : jointNodes.indexOf(pNode);
    return `${j}:${jointNames[j]}(p=${pIdx},v=${boneWeightCounts[j]})`;
  });

  if (tris > 2400) {
    console.error("FAIL", sp.file, "tris > 2400:", tris);
    failed = true;
  }
  if (badWeightVerts > 0) {
    console.error("FAIL", sp.file, "bad weight verts:", badWeightVerts);
    failed = true;
  }
  if (minY < sp.minY[0] || minY > sp.minY[1] || maxY < sp.maxY[0] || maxY > sp.maxY[1]) {
    console.error("FAIL", sp.file, `Y bounds [${minY.toFixed(3)}, ${maxY.toFixed(3)}] out of expected`);
    failed = true;
  }
  console.log(
    `OK ${sp.file}: tris=${tris} verts=${verts} bones=${jointNodes.length} ` +
    `X=[${minX.toFixed(3)},${maxX.toFixed(3)}] Y=[${minY.toFixed(3)},${maxY.toFixed(3)}] Z=[${minZ.toFixed(3)},${maxZ.toFixed(3)}]`
  );
  console.log("  joints:", restHeads.join(" "));
  console.log("  rig:   ", hierarchy.join(" "));
}
if (failed) process.exit(1);
'

./scripts/baku.sh run ./art/actors/ --render build/art-actors-view-01-front.png --spp 24 --size 1600x720 --device GPU -- actor=sheet
./scripts/baku.sh run ./art/actors/ --render build/art-actors-view-02-back.png --spp 24 --size 1600x720 --device GPU -- actor=sheet_back
./scripts/baku.sh edit sheet --project . --images "build/art-actors-view-*.png" --cols 1 --rows 2 --labels --out build/art-actors-sheet.png
