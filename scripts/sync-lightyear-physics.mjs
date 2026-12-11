#!/usr/bin/env node
// Copies the canonical shared Lightyear + deterministic Rapier 3D forklift
// physics modules and MFSY/MA00 native collision data from `new-yokosuka`
// into `new-yokosuka-server/tools/physics-worker/shared/` so client and server
// execute byte-identical physics code.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientRoot = path.resolve(__dirname, "..");
const serverRoot = path.resolve(clientRoot, "../new-yokosuka-server");
const targetRoot = path.join(serverRoot, "tools/physics-worker/shared");

const files = [
  ["src/netcode/lightyear/InputBuffer.js", "netcode/lightyear/InputBuffer.js"],
  ["src/netcode/lightyear/Smoothing.js", "netcode/lightyear/Smoothing.js"],
  ["src/physics/BinaryTerrainTrimesh.js", "physics/BinaryTerrainTrimesh.js"],
  ["src/physics/NativeWorldCollisionGeometry.js", "physics/NativeWorldCollisionGeometry.js"],
  ["src/physics/RapierForkliftWorld.js", "physics/RapierForkliftWorld.js"],
  ["public/data/native-collisions/MFSY.json", "collisions/MFSY.json"],
  ["public/data/native-collisions/MA00.json", "collisions/MA00.json"],
  ["public/data/forklift-terrain/MFSY.bin", "terrain/MFSY.bin"],
  ["public/data/forklift-terrain/MA00.bin", "terrain/MA00.bin"],
];

for (const [srcRel, dstRel] of files) {
  const src = path.join(clientRoot, srcRel);
  const dst = path.join(targetRoot, dstRel);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
}

console.log(`Synced ${files.length} shared Lightyear/Rapier files to ${targetRoot}`);
