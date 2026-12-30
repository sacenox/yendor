#!/bin/sh
set -eu
cd "$(dirname "$0")/../.."
mkdir -p web/models build

./scripts/baku.sh run art/hud/ --no-qa -- mode=export
chmod 644 web/models/hud-console.glb web/models/hud-globe.glb web/models/hud-meniscus.glb web/models/hud-key.glb web/models/hud-ledger.glb

node - <<'EOF'
const fs = require('fs');

function inspectGlb(path) {
  const buf = fs.readFileSync(path);
  const magic = buf.readUInt32LE(0);
  if (magic !== 0x46546c67) throw new Error(`${path}: invalid GLB magic`);
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.slice(20, 20 + jsonLen).toString('utf8'));
  const parts = [];
  let totalTris = 0;
  let min = [Infinity, Infinity, Infinity];
  let max = [-Infinity, -Infinity, -Infinity];
  for (const node of gltf.nodes || []) {
    if (node.mesh === undefined) continue;
    const mesh = gltf.meshes[node.mesh];
    for (const prim of mesh.primitives) {
      const idxAcc = gltf.accessors[prim.indices];
      const posAcc = gltf.accessors[prim.attributes.POSITION];
      const tris = Math.floor(idxAcc.count / 3);
      totalTris += tris;
      if (posAcc.min && posAcc.max) {
        for (let i = 0; i < 3; i++) {
          min[i] = Math.min(min[i], posAcc.min[i]);
          max[i] = Math.max(max[i], posAcc.max[i]);
        }
      }
      const mat = prim.material !== undefined ? gltf.materials[prim.material] : null;
      parts.push({
        node: node.name || '',
        mesh: mesh.name || '',
        tris,
        mat: mat ? {
          name: mat.name || '',
          alphaMode: mat.alphaMode || 'OPAQUE',
          baseColor: mat.pbrMetallicRoughness?.baseColorFactor || [1, 1, 1, 1],
          metallic: mat.pbrMetallicRoughness?.metallicFactor ?? 1,
          roughness: mat.pbrMetallicRoughness?.roughnessFactor ?? 1,
          emissive: mat.emissiveFactor || [0, 0, 0],
        } : null,
      });
    }
  }
  return { totalTris, parts, min, max, bytes: buf.length };
}

const consoleInfo = inspectGlb('web/models/hud-console.glb');
const globeInfo = inspectGlb('web/models/hud-globe.glb');
const menInfo = inspectGlb('web/models/hud-meniscus.glb');
const keyInfo = inspectGlb('web/models/hud-key.glb');
const ledgerInfo = inspectGlb('web/models/hud-ledger.glb');

console.log('hud-console.glb:', JSON.stringify({
  bytes: consoleInfo.bytes,
  tris: consoleInfo.totalTris,
  parts: consoleInfo.parts.length,
  min: consoleInfo.min.map(v => +v.toFixed(3)),
  max: consoleInfo.max.map(v => +v.toFixed(3)),
}));
console.log('hud-globe.glb:', JSON.stringify({
  bytes: globeInfo.bytes,
  tris: globeInfo.totalTris,
  parts: globeInfo.parts,
  min: globeInfo.min.map(v => +v.toFixed(3)),
  max: globeInfo.max.map(v => +v.toFixed(3)),
}));
console.log('hud-meniscus.glb:', JSON.stringify({ bytes: menInfo.bytes, tris: menInfo.totalTris }));
console.log('hud-key.glb:', JSON.stringify({
  bytes: keyInfo.bytes,
  tris: keyInfo.totalTris,
  parts: keyInfo.parts.length,
  min: keyInfo.min.map(v => +v.toFixed(3)),
  max: keyInfo.max.map(v => +v.toFixed(3)),
}));
console.log('hud-ledger.glb:', JSON.stringify({ bytes: ledgerInfo.bytes, tris: ledgerInfo.totalTris, parts: ledgerInfo.parts.length }));

if (consoleInfo.totalTris > 2600) throw new Error(`hud-console.glb exceeds 2600 tris: ${consoleInfo.totalTris}`);
if (globeInfo.totalTris > 1200) throw new Error(`hud-globe.glb exceeds 1200 tris: ${globeInfo.totalTris}`);
if (keyInfo.totalTris > 300) throw new Error(`hud-key.glb exceeds 300 tris: ${keyInfo.totalTris}`);
if (globeInfo.parts.length !== 2) throw new Error(`hud-globe.glb expected 2 parts, got ${globeInfo.parts.length}`);
if (globeInfo.parts[0].mat.alphaMode !== 'OPAQUE') throw new Error(`hud-globe.glb part 0 must be OPAQUE liquid`);
if (globeInfo.parts[1].mat.alphaMode !== 'BLEND') throw new Error(`hud-globe.glb part 1 must be BLEND glass`);
EOF

./scripts/baku.sh run art/hud/ --no-qa -- mode=preview spp="${SPP:-48}" out=build/art-hud-sheet.png
