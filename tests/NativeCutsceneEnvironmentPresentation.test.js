import assert from "node:assert/strict";
import test from "node:test";
import * as BABYLON from "@babylonjs/core";

import {
  createNativeCutsceneEnvironmentPresentation,
  defaultCutscenePostProcessPreset,
} from "../play/cutscenes/NativeCutsceneEnvironmentPresentation.js";
import { createNativeSceneGameplayState } from "../play/events/NativeSceneGameplayState.js";
import { createNativeAseqBabylonCamera } from "../play/events/NativeAseqBabylonPresentation.js";
import { LoadingScreen } from "../play/ui/LoadingScreen.js";

function f32Word(value) {
  const buf = new ArrayBuffer(4);
  new DataView(buf).setFloat32(0, value, true);
  return new DataView(buf).getUint32(0, true);
}

test("0x010f LGHT preset and 0x0049 FogTable project into Babylon scene and restore cleanly", () => {
  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  try {
    scene.ambientColor = new BABYLON.Color3(0.5, 0.5, 0.5);
    scene.fogMode = BABYLON.Scene.FOGMODE_NONE;
    const sun = new BABYLON.DirectionalLight("sun", new BABYLON.Vector3(0, -1, 0), scene);
    sun.intensity = 1.0;
    sun.diffuse = new BABYLON.Color3(1, 1, 1);

    const env = createNativeCutsceneEnvironmentPresentation({ scene, packageId: "test" });
    const sceneState = createNativeSceneGameplayState();

    // 0x010f LGHT preset selection
    sceneState.nativeLightPresetState.select(0);
    // 0x0049 FogTable write: near=5, far=40, density=1, color=0x00336699
    sceneState.writeNativeField({ offset: 0x0c20bc44, width: 4, value: f32Word(5) });
    sceneState.writeNativeField({ offset: 0x0c20bc48, width: 4, value: f32Word(40) });
    sceneState.writeNativeField({ offset: 0x0c20bc4c, width: 4, value: f32Word(1) });
    sceneState.writeNativeField({ offset: 0x0c20bc50, width: 4, value: 0x00336699 });
    sceneState.writeNativeField({ offset: 0x0c20bc54, width: 4, value: 1 });

    assert.equal(env.applyProgramState(sceneState, { areaCode: "JOMO" }), true);
    assert.equal(scene.fogMode, BABYLON.Scene.FOGMODE_LINEAR);
    assert.equal(scene.fogStart, 5);
    assert.equal(scene.fogEnd, 40);
    assert.ok(Math.abs(scene.fogColor.r - 0x33 / 255) < 1e-4);
    assert.ok(Math.abs(scene.fogColor.g - 0x66 / 255) < 1e-4);
    assert.ok(Math.abs(scene.fogColor.b - 0x99 / 255) < 1e-4);

    env.restore();
    assert.equal(scene.fogMode, BABYLON.Scene.FOGMODE_NONE);
    assert.equal(sun.intensity, 1.0);
    assert.ok(Math.abs(scene.ambientColor.r - 0.5) < 1e-5);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test("character contact shadows attach to active actors, track visibility, and dispose on restore", () => {
  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  try {
    const env = createNativeCutsceneEnvironmentPresentation({ scene, packageId: "test" });
    const root = new BABYLON.TransformNode("actor_AKIR", scene);
    const renderRoot = new BABYLON.TransformNode("render_AKIR", scene);
    const actors = new Map([["AKIR", { root, model: { renderRoot } }]]);

    env.syncActorContactShadows(actors);
    assert.equal(env.actorShadows.size, 1);
    const disc = env.actorShadows.get("AKIR");
    assert.equal(disc.parent, root);
    assert.equal(disc.isEnabled(), true);

    root.setEnabled(false);
    env.syncActorContactShadows(actors);
    assert.equal(disc.isEnabled(), false);

    env.restore();
    assert.equal(env.actorShadows.size, 0);
    assert.equal(disc.isDisposed(), true);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test("flashback/dream post-process presets attach and dispose cleanly", () => {
  assert.equal(defaultCutscenePostProcessPreset("cherry-memory"), "flashback");
  assert.equal(defaultCutscenePostProcessPreset("op00-dream"), "dream");
  assert.equal(defaultCutscenePostProcessPreset("bunkado-handguard"), null);

  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  const camera = new BABYLON.FreeCamera("cam", new BABYLON.Vector3(0, 1, -3), scene);
  try {
    const env = createNativeCutsceneEnvironmentPresentation({ scene, camera, packageId: "cherry-memory" });
    assert.equal(env.applyPostProcess("flashback"), true);
    assert.ok(env.postProcess);
    env.restore();
    assert.equal(env.postProcess, null);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test("0x00d8 camera shake offsets authored camera deterministically when active", () => {
  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  const rawCam = new BABYLON.FreeCamera("cam", new BABYLON.Vector3(0, 1, -3), scene);
  try {
    const sceneState = createNativeSceneGameplayState();
    const cam = createNativeAseqBabylonCamera(rawCam, {
      readCameraShake: () => sceneState.nativeCameraShakeState.read(),
    });
    const owner = {};
    const pose = {
      positionX: 0, positionY: 1.5, positionZ: 3,
      targetX: 0, targetY: 1.5, targetZ: 0,
      roll: 0, perspective: 45,
    };
    cam.begin(owner);
    cam.apply(owner, pose, { frame: 5 });
    const restPos = rawCam.position.clone();

    sceneState.nativeCameraShakeState.write({
      horizontalAmplitudeWord: f32Word(5),
      verticalAmplitudeWord: f32Word(4),
      retentionWord: f32Word(1),
    });
    cam.apply(owner, pose, { frame: 5 });
    assert.ok(BABYLON.Vector3.Distance(rawCam.position, restPos) > 1e-3, "active 0x00d8 shake offsets camera");

    // Zeroing retention clears shake cleanly
    sceneState.nativeCameraShakeState.write({
      horizontalAmplitudeWord: f32Word(5),
      verticalAmplitudeWord: f32Word(4),
      retentionWord: f32Word(0),
    });
    cam.apply(owner, pose, { frame: 5 });
    assert.ok(BABYLON.Vector3.Distance(rawCam.position, restPos) < 1e-6);
    cam.end(owner);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test("0x002e partial white flash uses screen blend mode while full cover and dark fades stay normal", () => {
  const style = { backgroundColor: "", opacity: "", mixBlendMode: "" };
  const fadeEl = { style, hidden: true };
  const screen = new LoadingScreen({
    dom: {
      loading: { getAnimations: () => [], classList: { toggle() {}, remove() {} }, style: { setProperty() {} } },
      storyScreenFade: fadeEl,
    },
    timers: {
      setTimeout,
      clearTimeout,
      requestAnimationFrame: fn => setTimeout(fn, 0),
      cancelAnimationFrame: clearTimeout,
    },
  });
  const owner = {};
  screen.setPhase("hidden");
  screen.presentStoryFade(owner, 180, [255, 255, 255]);
  assert.equal(style.mixBlendMode, "screen");
  screen.presentStoryFade(owner, 255, [255, 255, 255]);
  assert.equal(style.mixBlendMode, "");
  screen.presentStoryFade(owner, 180, [0, 0, 0]);
  assert.equal(style.mixBlendMode, "");
  screen.clearStoryOverlay(owner);
  assert.equal(style.mixBlendMode, "");
  assert.equal(fadeEl.hidden, true);
});
