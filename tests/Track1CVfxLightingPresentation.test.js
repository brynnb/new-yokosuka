import assert from "node:assert/strict";
import test from "node:test";
import * as BABYLON from "@babylonjs/core";

import { createNativeEfptControllerState } from "../play/events/NativeEfptControllerRuntime.js";
import { createNativeEfptBabylonPresentation } from "../play/events/NativeEfptBabylonPresentation.js";
import { NativeProceduralModelControllerState } from "../play/events/NativeProceduralModelControllerRuntime.js";
import {
  createNativeProceduralModelBabylonPresentation,
} from "../play/events/NativeProceduralModelBabylonPresentation.js";
import {
  createNativeIndexedLightingPresentation,
} from "../play/events/NativeIndexedLightingPresentation.js";
import { nativeFloat32Word } from "../play/events/NativeEventNumericRuntime.js";

test("NativeEfptBabylonPresentation syncs and disposes particle slots cleanly", () => {
  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  const state = createNativeEfptControllerState();
  const presentation = createNativeEfptBabylonPresentation({
    scene,
    readState: () => state,
  });

  const { handle } = state.create({
    firstVectorWords: [
      nativeFloat32Word(2),
      nativeFloat32Word(1),
      nativeFloat32Word(-3),
    ],
    secondVectorWords: [
      nativeFloat32Word(0),
      nativeFloat32Word(0.5),
      nativeFloat32Word(0),
    ],
    countWord: 16,
    scalarWord: nativeFloat32Word(0.3),
    controlWord: 1,
  });
  assert.equal(presentation.sync(), true);
  assert.equal(presentation.emitters.size, 1);
  assert.equal(presentation.emitters.get(handle).system.emitter.x, -2);

  state.command(3, handle, []);
  assert.equal(presentation.sync(), true);
  assert.equal(presentation.emitters.size, 0);

  presentation.dispose();
  scene.dispose();
  engine.dispose();
});

test("NativeProceduralModelBabylonPresentation syncs origin, visibility, and packedColor", () => {
  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  const state = new NativeProceduralModelControllerState();
  const presentation = createNativeProceduralModelBabylonPresentation({
    scene,
    readState: () => state,
  });

  const { handle } = state.allocate({
    flagsWord: 0,
    originWords: [
      nativeFloat32Word(1.5),
      nativeFloat32Word(0.25),
      nativeFloat32Word(4),
    ],
    resourcePath: "test/ripple.pvr",
    texture: null,
    modelPath: "test/ripple.mt5",
    model: null,
    scaleWord: nativeFloat32Word(2),
  });
  state.writePackedColor(handle, 128, 255, 64, 0);

  assert.equal(presentation.sync(), true);
  const entry = presentation.meshes.get(handle);
  assert.ok(entry);
  assert.equal(entry.mesh.position.x, -1.5);
  assert.equal(entry.mesh.scaling.x, 2);
  assert.equal(entry.mesh.isVisible, true);
  assert.ok(entry.material.alpha > 0.45 && entry.material.alpha < 0.55);

  state.setFlagBit2(handle, false);
  presentation.sync();
  assert.equal(entry.mesh.isVisible, false);

  state.release(handle);
  presentation.sync();
  assert.equal(presentation.meshes.size, 0);

  presentation.dispose();
  scene.dispose();
  engine.dispose();
});

test("NativeIndexedLightingPresentation applies float4 tint and restores snapshot on reset", () => {
  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  scene.ambientColor = new BABYLON.Color3(0.2, 0.2, 0.2);
  const light = new BABYLON.HemisphericLight("hemi", new BABYLON.Vector3(0, 1, 0), scene);
  light.diffuse = new BABYLON.Color3(1, 1, 1);
  light.intensity = 1.0;

  const lighting = createNativeIndexedLightingPresentation({ scene });
  assert.equal(lighting.present({
    words: [
      nativeFloat32Word(0.5),
      nativeFloat32Word(0.4),
      nativeFloat32Word(0.8),
      nativeFloat32Word(0.6),
    ],
  }), true);
  assert.ok(Math.abs(light.diffuse.r - 0.5) < 1e-4);
  assert.ok(Math.abs(light.intensity - 0.6) < 1e-4);

  assert.equal(lighting.present({ kind: "reset" }), true);
  assert.ok(Math.abs(light.diffuse.r - 1.0) < 1e-4);
  assert.ok(Math.abs(light.intensity - 1.0) < 1e-4);

  scene.dispose();
  engine.dispose();
});
