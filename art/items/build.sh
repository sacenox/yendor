#!/bin/sh
set -eu
cd "$(dirname "$0")/../.."
mkdir -p build web/models

mode="${1:-all}"

export_glbs() {
    ./scripts/baku.sh run art/items/ --no-qa -- mode=export
    chmod 644 web/models/item-*.glb
}

verify_glbs() {
    node -e '
const fs = require("fs");
const items = [
  "item-mace.glb",
  "item-chainmail.glb",
  "item-potion.glb",
  "item-scroll.glb",
  "item-ring.glb",
  "item-wand.glb",
  "item-food.glb",
  "item-gold.glb",
  "item-amulet.glb",
];
let failed = false;
for (const file of items) {
  const path = "web/models/" + file;
  const buf = fs.readFileSync(path);
  const magic = buf.readUInt32LE(0);
  if (magic !== 0x46546c67) throw new Error(path + " invalid GLB");
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.slice(20, 20 + jsonLen).toString("utf8"));
  let totalTris = 0;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const parts = [];
  let partIdx = 0;
  for (const node of gltf.nodes || []) {
    if (node.mesh === undefined) continue;
    const mesh = gltf.meshes[node.mesh];
    for (const prim of mesh.primitives) {
      const idxAcc = gltf.accessors[prim.indices];
      const posAcc = gltf.accessors[prim.attributes.POSITION];
      const tris = idxAcc ? idxAcc.count / 3 : posAcc.count / 3;
      totalTris += tris;
      if (posAcc.min && posAcc.max) {
        for (let a = 0; a < 3; a++) {
          if (posAcc.min[a] < min[a]) min[a] = posAcc.min[a];
          if (posAcc.max[a] > max[a]) max[a] = posAcc.max[a];
        }
      }
      const matName = prim.material !== undefined ? gltf.materials[prim.material].name : "default";
      parts.push(partIdx + ":" + (node.name || mesh.name) + "(" + matName + "," + tris + "t)");
      partIdx++;
    }
  }
  const sz = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  const fmt = v => v.toFixed(3);
  console.log(
    file.padEnd(20) +
    " tris=" + String(totalTris).padStart(4) +
    " size=(" + fmt(sz[0]) + "," + fmt(sz[1]) + "," + fmt(sz[2]) + ")" +
    " min=(" + fmt(min[0]) + "," + fmt(min[1]) + "," + fmt(min[2]) + ")" +
    " max=(" + fmt(max[0]) + "," + fmt(max[1]) + "," + fmt(max[2]) + ")" +
    " parts=[" + parts.join(", ") + "]"
  );
  if (totalTris > 800) {
    console.error("OVER BUDGET: " + file + " has " + totalTris + " tris (> 800)");
    failed = true;
  }
}
if (failed) process.exit(1);
'
}

render_sheet() {
    ./scripts/baku.sh run art/items/ --no-qa -- mode=sheet spp="${SPP:-64}" out="build/art-items-sheet.png"
}

case "$mode" in
    all)
        export_glbs
        verify_glbs
        render_sheet
        ;;
    export)
        export_glbs
        verify_glbs
        ;;
    verify)
        verify_glbs
        ;;
    sheet)
        render_sheet
        ;;
    *)
        echo "usage: $0 [all|export|verify|sheet]" >&2
        exit 1
        ;;
esac
