import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import * as BABYLON from "@babylonjs/core";
import { Mt5Loader } from "../src/Mt5Loader.js";
import {
  HAZUKI_WINTER_GROUND_MODEL,
  HAZUKI_WINTER_GROUND_Z_OFFSET,
  applyHazukiWinterGround,
  shouldLoadHazukiWinterGround,
} from "../src/rendering/HazukiWinterGroundRuntime.js";
import { updateModelVisibility } from "../src/variants.js";
import overlayManifest from "../play/data/mt5-overlay-manifest.json" with { type: "json" };

test("shouldLoadHazukiWinterGround activates only for exterior in winter", () => {
  assert.equal(shouldLoadHazukiWinterGround({ id: "exterior" }, 1), true);
  assert.equal(shouldLoadHazukiWinterGround({ id: "exterior" }, 0), false);
  assert.equal(shouldLoadHazukiWinterGround({ id: "dobuita" }, 1), false);
  assert.equal(shouldLoadHazukiWinterGround(null, 1), false);
});

test("applyHazukiWinterGround loads S3_BETD_MAP04 with depth bias, batching, and season visibility", async () => {
  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  try {
    const loader = new Mt5Loader(scene, {
      overlayManifest,
      textureAddressMode: "repeat",
    });
    const mt5Buf = fs.readFileSync(
      new URL(`../public/models/${HAZUKI_WINTER_GROUND_MODEL}`, import.meta.url),
    );
    const prefetchedBuffer = mt5Buf.buffer.slice(
      mt5Buf.byteOffset,
      mt5Buf.byteOffset + mt5Buf.byteLength,
    );
    const sceneState = {
      scene,
      loader,
      currentMeshes: [],
      currentZone: "JHD0",
      currentSeason: 1,
      currentTimeOfDay: 0,
      currentWeatherIndex: 0,
      singleModelMode: false,
    };

    const skipped = await applyHazukiWinterGround({
      scene,
      state: sceneState,
      world: { id: "exterior" },
      environment: { seasonIndex: 0 },
      prefetchedBuffer,
    });
    assert.equal(skipped, null);
    assert.equal(sceneState.currentMeshes.length, 0);

    const applied = await applyHazukiWinterGround({
      scene,
      state: sceneState,
      world: { id: "exterior" },
      environment: { seasonIndex: 1 },
      prefetchedBuffer,
    });
    assert.ok(applied);
    assert.equal(applied.roots.length, 1);
    assert.equal(sceneState.currentMeshes.length, 1);

    const [root] = applied.roots;
    assert.equal(root._filename, HAZUKI_WINTER_GROUND_MODEL);
    assert.equal(root.metadata?.hazukiWinterGround, true);

    const childMeshes = root.getChildMeshes(false).filter(
      (mesh) => mesh instanceof BABYLON.Mesh && mesh.getTotalVertices() > 0,
    );
    assert.ok(childMeshes.length > 0);
    // Static batching collapses the 400+ source submeshes into a compact set.
    assert.ok(childMeshes.length < 150, `expected batched meshes, got ${childMeshes.length}`);

    const zOffsets = new Set();
    for (const mesh of childMeshes) {
      assert.equal(mesh.isPickable, false);
      assert.equal(mesh.checkCollisions, false);
      assert.ok(mesh.material?.diffuseTexture, `missing diffuseTexture on ${mesh.name}`);
      assert.ok(mesh.material.zOffset <= HAZUKI_WINTER_GROUND_Z_OFFSET);
      assert.ok(mesh.material.zOffsetUnits <= HAZUKI_WINTER_GROUND_Z_OFFSET);
      zOffsets.add(mesh.material.zOffset);
    }
    // Base snow sits at -2 while internal rank-1 overlays remain one step ahead at -3.
    assert.equal(zOffsets.has(HAZUKI_WINTER_GROUND_Z_OFFSET), true);
    assert.equal(zOffsets.has(HAZUKI_WINTER_GROUND_Z_OFFSET - 1), true);

    sceneState.currentSeason = 0;
    updateModelVisibility(sceneState);
    assert.equal(root.isEnabled(), false);

    sceneState.currentSeason = 1;
    updateModelVisibility(sceneState);
    assert.equal(root.isEnabled(), true);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});
