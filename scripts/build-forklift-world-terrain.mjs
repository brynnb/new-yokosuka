#!/usr/bin/env node
// Extracts canonical static 3D terrain + obstacle trimesh binaries for
// Lightyear + Rapier forklift worlds (`MFSY` for Harbor & Forklift Playground,
// `MA00` for Forklift Races) from the original Dreamcast MAP MT5 files.
//
// Matching `WorldCollision.js`: skips `mt5DepthOverlay` decals and
// `authoredWater` quads so open harbor water has NO solid floor, welds
// vertices on a 0.5mm grid, and drops degenerate or unreachable sky triangles.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine.js";
import * as BABYLON from "../src/rendering/babylonCore.js";
import { Mt5Loader } from "../src/Mt5Loader.js";
import { resolveSceneComposition } from "../src/SceneCompositions.js";
import { includeForkliftRaceMapFile } from "../src/WorldMapFiles.js";
import { encodeBinaryTerrainTrimesh } from "../src/physics/BinaryTerrainTrimesh.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientRoot = path.resolve(__dirname, "..");
const modelsDir = path.join(clientRoot, "public/models");
const outDir = path.join(clientRoot, "public/data/forklift-terrain");

const MIN_REACHABLE_Y = -12;
const MAX_REACHABLE_Y = 10;
const WELD_GRID_INV = 2000; // 0.5mm welding precision

function resolveLocalModelFile(filename) {
  const direct = path.join(modelsDir, filename);
  if (fs.existsSync(direct)) return direct;
  // Local repo stores S3_MFSY_MAP*.MT5 (identical harbor geometry to S2_MFSY).
  const s3Fallback = path.join(modelsDir, filename.replace(/^S2_/i, "S3_"));
  if (fs.existsSync(s3Fallback)) return s3Fallback;
  return null;
}

async function extractMapTrimesh(loader, filenames) {
  const posOut = [];
  const idxOut = [];
  const vertMap = new Map();
  let rawTris = 0;
  let keptTris = 0;

  const v0 = new BABYLON.Vector3();
  const v1 = new BABYLON.Vector3();
  const v2 = new BABYLON.Vector3();
  const e1 = new BABYLON.Vector3();
  const e2 = new BABYLON.Vector3();
  const cross = new BABYLON.Vector3();

  function internVertex(x, y, z) {
    const key = `${Math.round(x * WELD_GRID_INV)},${Math.round(y * WELD_GRID_INV)},${Math.round(z * WELD_GRID_INV)}`;
    let id = vertMap.get(key);
    if (id === undefined) {
      id = posOut.length / 3;
      posOut.push(x, y, z);
      vertMap.set(key, id);
    }
    return id;
  }

  for (const filename of [...filenames].sort()) {
    const fullPath = resolveLocalModelFile(filename);
    if (!fullPath) {
      throw new Error(`Missing map model file for terrain build: ${filename}`);
    }
    const buf = fs.readFileSync(fullPath);
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    const roots = await loader.load(ab, null);
    for (const root of roots) {
      for (const mesh of [root, ...root.getChildMeshes(false)]) {
        if (typeof mesh.getTotalVertices !== "function" || mesh.getTotalVertices() <= 0) {
          continue;
        }
        if (mesh.metadata?.mt5DepthOverlay || mesh.metadata?.authoredWater) {
          continue;
        }
        mesh.computeWorldMatrix(true);
        const wm = mesh.getWorldMatrix();
        const pos = mesh.getVerticesData(BABYLON.VertexBuffer.PositionKind);
        const idx = mesh.getIndices();
        if (!pos || !idx) continue;

        for (let i = 0; i < idx.length; i += 3) {
          rawTris += 1;
          const i0 = idx[i] * 3;
          const i1 = idx[i + 1] * 3;
          const i2 = idx[i + 2] * 3;
          BABYLON.Vector3.TransformCoordinatesFromFloatsToRef(pos[i0], pos[i0 + 1], pos[i0 + 2], wm, v0);
          BABYLON.Vector3.TransformCoordinatesFromFloatsToRef(pos[i1], pos[i1 + 1], pos[i1 + 2], wm, v1);
          BABYLON.Vector3.TransformCoordinatesFromFloatsToRef(pos[i2], pos[i2 + 1], pos[i2 + 2], wm, v2);

          if (
            Math.min(v0.y, v1.y, v2.y) > MAX_REACHABLE_Y ||
            Math.max(v0.y, v1.y, v2.y) < MIN_REACHABLE_Y
          ) {
            continue;
          }
          v1.subtractToRef(v0, e1);
          v2.subtractToRef(v0, e2);
          BABYLON.Vector3.CrossToRef(e1, e2, cross);
          if (cross.lengthSquared() < 1e-8) continue;

          const a = internVertex(v0.x, v0.y, v0.z);
          const b = internVertex(v1.x, v1.y, v1.z);
          const c = internVertex(v2.x, v2.y, v2.z);
          if (a === b || b === c || a === c) continue;
          idxOut.push(a, b, c);
          keptTris += 1;
        }
      }
      root.dispose(false, true);
    }
  }

  return {
    vertices: new Float32Array(posOut),
    indices: new Uint32Array(idxOut),
    rawTris,
    keptTris,
    vertexCount: posOut.length / 3,
  };
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  const engine = new NullEngine();
  const scene = new BABYLON.Scene(engine);
  const loader = new Mt5Loader(scene);
  try {
    const mfsyComp = resolveSceneComposition(
      "MFSY",
      { timeOfDayIndex: 0, seasonIndex: 0, weatherIndex: 0 },
      { includeInactiveVariants: false },
    );
    const mfsyGeo = await extractMapTrimesh(loader, mfsyComp.filenames);
    const mfsyBin = encodeBinaryTerrainTrimesh(mfsyGeo);
    fs.writeFileSync(path.join(outDir, "MFSY.bin"), mfsyBin);
    console.log(
      `Built MFSY.bin: ${mfsyGeo.vertexCount} verts, ${mfsyGeo.keptTris}/${mfsyGeo.rawTris} tris (${(mfsyBin.byteLength / 1024).toFixed(1)} KB)`,
    );

    const ma00Files = fs
      .readdirSync(modelsDir)
      .filter((fname) => includeForkliftRaceMapFile(fname));
    const ma00Geo = await extractMapTrimesh(loader, ma00Files);
    const ma00Bin = encodeBinaryTerrainTrimesh(ma00Geo);
    fs.writeFileSync(path.join(outDir, "MA00.bin"), ma00Bin);
    console.log(
      `Built MA00.bin: ${ma00Geo.vertexCount} verts, ${ma00Geo.keptTris}/${ma00Geo.rawTris} tris (${(ma00Bin.byteLength / 1024).toFixed(1)} KB)`,
    );
  } finally {
    scene.dispose();
    engine.dispose();
  }
}

await main();
