import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import * as BABYLON from "@babylonjs/core";
import { Mt5Loader } from "../src/Mt5Loader.js";
import { SceneStandardMaterial } from "../src/rendering/SceneStandardMaterial.js";
import { SceneryTextureArrayMaterial } from "../src/rendering/SceneryTextureArrayMaterial.js";
import {
  HAZUKI_LAMP_HASHES,
  HAZUKI_NIGHT_LIGHT_SPECS,
  HAZUKI_PERIMETER_TREELINE_HASHES,
  HAZUKI_WINDOW_HASHES,
  applyHazukiNightLighting,
  nightFactorForTimeBlend,
} from "../src/rendering/HazukiNightLightingRuntime.js";
import overlayManifest from "../play/data/mt5-overlay-manifest.json" with { type: "json" };

test("nightFactorForTimeBlend maps time presets and interpolates smoothly", () => {
  assert.equal(nightFactorForTimeBlend({ fromIndex: 0, toIndex: 0, progress: 0 }), 0);
  assert.equal(nightFactorForTimeBlend({ fromIndex: 1, toIndex: 1, progress: 0 }), 0);
  assert.equal(nightFactorForTimeBlend({ fromIndex: 2, toIndex: 2, progress: 0 }), 0.45);
  assert.equal(nightFactorForTimeBlend({ fromIndex: 3, toIndex: 3, progress: 0 }), 1);
  assert.ok(
    Math.abs(nightFactorForTimeBlend({ fromIndex: 1, toIndex: 2, progress: 0.5 }) - 0.225) < 1e-6,
  );
  assert.ok(
    Math.abs(nightFactorForTimeBlend({ fromIndex: 2, toIndex: 3, progress: 0.5 }) - 0.725) < 1e-6,
  );
});

test("applyHazukiNightLighting skips non-exterior worlds", async () => {
  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  try {
    const dummy = BABYLON.MeshBuilder.CreateBox("dummy", { size: 1 }, scene);
    const state = { currentMeshes: [dummy], currentTimeOfDay: 3 };
    const result = await applyHazukiNightLighting({
      scene,
      state,
      world: { id: "dobuita" },
    });
    assert.equal(result, null);
    assert.equal(state.hazukiNightLighting, undefined);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test("applyHazukiNightLighting builds overlays, lights, and halos for JHD0 and toggles by time of day", async () => {
  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  try {
    const loader = new Mt5Loader(scene, {
      overlayManifest,
      textureAddressMode: "repeat",
    });
    const mt5Buf = fs.readFileSync(
      new URL("../public/models/S3_JHD0_MAP01.MT5", import.meta.url),
    );
    const ab = mt5Buf.buffer.slice(mt5Buf.byteOffset, mt5Buf.byteOffset + mt5Buf.byteLength);
    const roots = await loader.load(ab, null, { sourceFilename: "S3_JHD0_MAP01.MT5" });
    assert.ok(roots.length > 0);

    const state = {
      scene,
      loader,
      currentMeshes: roots,
      currentZone: "JHD0",
      currentTimeOfDay: 1, // Day
    };

    const controller = await applyHazukiNightLighting({
      scene,
      state,
      world: { id: "exterior" },
    });
    assert.ok(controller);
    assert.equal(state.hazukiNightLighting, controller);
    assert.equal(controller.halos.length, 6);
    assert.ok(controller.lights.length > 0 && controller.lights.length <= HAZUKI_NIGHT_LIGHT_SPECS.length);
    assert.ok(controller.overlays.length > 0, "expected JHD0 lamp/window glow overlays");

    const kinds = new Set();
    for (const overlay of controller.overlays) {
      assert.equal(overlay.isPickable, false);
      assert.equal(overlay.checkCollisions, false);
      assert.equal(overlay.material.disableLighting, true);
      assert.equal(overlay.material.linkEmissiveWithDiffuse, true);
      assert.ok(overlay.material.zOffset <= -1);
      kinds.add(overlay.material.metadata?.hazukiNightGlow);
      // Day: overlays start disabled.
      assert.equal(overlay.isEnabled(), false);
    }
    assert.equal(kinds.has("lamp"), true, "expected porch bulb / gate lantern glow overlay");
    assert.equal(kinds.has("window"), true, "expected house window glow overlay");

    // Perimeter treeline backdrop materials are clamped on both axes (transposed UVs) and have a tighter alpha cutout.
    let perimeterFixedCount = 0;
    for (const mat of scene.materials) {
      const hash = mat?.diffuseTexture?._shenmuePixelHash;
      if (hash && HAZUKI_PERIMETER_TREELINE_HASHES.has(hash)) {
        assert.equal(mat.diffuseTexture.wrapU, BABYLON.Texture.CLAMP_ADDRESSMODE);
        assert.equal(mat.diffuseTexture.wrapV, BABYLON.Texture.CLAMP_ADDRESSMODE);
        assert.ok(mat.alphaCutOff >= 0.85);
        perimeterFixedCount += 1;
      }
    }
    assert.ok(perimeterFixedCount >= 3, `expected all 3 perimeter treeline materials clamped, got ${perimeterFixedCount}`);

    // Day: lights and halos off.
    for (const light of controller.lights) {
      assert.equal(light.intensity, 0);
    }
    for (const { mesh } of controller.halos) {
      assert.equal(mesh.isEnabled(), false);
      assert.equal(mesh.visibility, 0);
    }

    // Dusk: soft warm glow (~45%).
    controller.update({ fromIndex: 2, toIndex: 2, progress: 0 });
    for (const light of controller.lights) {
      assert.ok(light.intensity > 0);
      assert.ok(Math.abs(light.intensity - light.metadata.baseIntensity * 0.45) < 1e-4);
    }
    for (const overlay of controller.overlays) {
      assert.equal(overlay.isEnabled(), true);
      assert.ok(overlay.material.alpha > 0 && overlay.material.alpha < 0.8);
    }
    for (const { mesh, baseAlpha } of controller.halos) {
      assert.equal(mesh.isEnabled(), true);
      assert.ok(Math.abs(mesh.visibility - baseAlpha * 0.45) < 1e-4);
    }

    // Night: full warm glow (100%).
    controller.update({ fromIndex: 3, toIndex: 3, progress: 0 });
    for (const light of controller.lights) {
      assert.ok(Math.abs(light.intensity - light.metadata.baseIntensity) < 1e-4);
    }
    for (const { mesh, baseAlpha } of controller.halos) {
      assert.ok(Math.abs(mesh.visibility - baseAlpha) < 1e-4);
    }

    // Disposing the root node cleans up the controller cleanly.
    controller.root.dispose();
    assert.equal(state.hazukiNightLighting, null);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test("applyHazukiNightLighting extracts only matching window/lamp triangles from texture-array scenery meshes", async () => {
  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  try {
    const mesh = new BABYLON.Mesh("prepared_cell", scene);
    const vertexData = new BABYLON.VertexData();
    // 3 triangles (9 vertices): layer 0 = unrelated, layer 1 = window, layer 2 = lamp.
    vertexData.positions = [
      0, 0, 0, 1, 0, 0, 0, 1, 0,
      2, 0, 0, 3, 0, 0, 2, 1, 0,
      4, 0, 0, 5, 0, 0, 4, 1, 0,
    ];
    vertexData.normals = new Array(27).fill(0).map((_, i) => (i % 3 === 2 ? 1 : 0));
    vertexData.uvs = [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1];
    vertexData.uvs2 = [
      0, 0, 0, 0, 0, 0,
      1, 0, 1, 0, 1, 0,
      2, 0, 2, 0, 2, 0,
    ];
    vertexData.indices = [0, 1, 2, 3, 4, 5, 6, 7, 8];
    vertexData.applyToMesh(mesh);

    const mat = new SceneStandardMaterial("prepared_array_mat", scene);
    const dummyTex = new BABYLON.RawTexture(
      new Uint8Array(16),
      2,
      2,
      BABYLON.Engine.TEXTUREFORMAT_RGBA,
      scene,
    );
    const windowHash = Array.from(HAZUKI_WINDOW_HASHES)[0];
    const lampHash = Array.from(HAZUKI_LAMP_HASHES)[0];
    new SceneryTextureArrayMaterial(mat, dummyTex, {
      layerHashes: ["000000000000", windowHash, lampHash],
    });
    mesh.material = mat;

    const state = {
      scene,
      currentMeshes: [mesh],
      currentTimeOfDay: 3, // Night
    };

    const controller = await applyHazukiNightLighting({
      scene,
      state,
      world: { id: "exterior" },
    });
    assert.ok(controller);
    assert.equal(controller.overlays.length, 2);

    const windowOverlay = controller.overlays.find(
      (o) => o.material.metadata?.hazukiNightGlow === "window",
    );
    const lampOverlay = controller.overlays.find(
      (o) => o.material.metadata?.hazukiNightGlow === "lamp",
    );
    assert.ok(windowOverlay);
    assert.ok(lampOverlay);
    assert.deepEqual(Array.from(windowOverlay.getIndices()), [3, 4, 5]);
    assert.deepEqual(Array.from(lampOverlay.getIndices()), [6, 7, 8]);
    assert.equal(windowOverlay.isEnabled(), true);
    assert.equal(lampOverlay.isEnabled(), true);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});
