import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import * as BABYLON from "@babylonjs/core";

import {
  createNativeCutsceneEnvironmentPresentation,
  evaluateLightingTrack,
} from "../play/cutscenes/NativeCutsceneEnvironmentPresentation.js";
import { createNativeSceneGameplayState } from "../play/events/NativeSceneGameplayState.js";
import {
  findShenmue1FogTables,
  parseShenmue1FogTable,
} from "../tools/lib/shenmue1_fog.js";

function buildFogTableFixture() {
  const totalSize = 8 + 80 * 2;
  const buf = Buffer.alloc(totalSize);
  buf.write("FOG ", 0, "ascii");
  buf.writeUInt32LE(totalSize, 4);

  // Record 0: enabled linear fog + valid BACK clear color
  let off = 8;
  buf.write("DEMO", off, "ascii");
  buf.writeUInt32LE(12, off + 4);
  buf.writeUInt32LE(1, off + 8);
  buf.write("FOG ", off + 12, "ascii");
  buf.writeUInt32LE(28, off + 16);
  buf.writeFloatLE(5.0, off + 20);
  buf.writeFloatLE(460.0, off + 24);
  buf.writeFloatLE(0.25, off + 28);
  buf.writeUInt32LE(0xff112233, off + 32);
  buf.writeUInt32LE(1, off + 36);
  buf.write("BACK", off + 40, "ascii");
  buf.writeUInt32LE(40, off + 44);
  buf.writeFloatLE(0.1, off + 48);
  buf.writeFloatLE(0.2, off + 52);
  buf.writeFloatLE(0.3, off + 56);
  buf.writeFloatLE(1.0, off + 60);

  // Record 1: enabled fog + sentinel BACK (-1.7e38 => valid: false)
  off = 88;
  buf.write("DEMO", off, "ascii");
  buf.writeUInt32LE(12, off + 4);
  buf.writeUInt32LE(1, off + 8);
  buf.write("FOG ", off + 12, "ascii");
  buf.writeUInt32LE(28, off + 16);
  buf.writeFloatLE(15.0, off + 20);
  buf.writeFloatLE(80.0, off + 24);
  buf.writeFloatLE(0.8, off + 28);
  buf.writeUInt32LE(0xff445566, off + 32);
  buf.writeUInt32LE(1, off + 36);
  buf.write("BACK", off + 40, "ascii");
  buf.writeUInt32LE(40, off + 44);
  for (let i = 0; i < 4; i += 1) {
    buf.writeUInt32LE(0xff000000, off + 48 + i * 4);
  }
  return buf;
}

test("parseShenmue1FogTable decodes nested DEMO/FOG/BACK environment presets and rejects malformed sizes", () => {
  const fixture = buildFogTableFixture();
  const parsed = parseShenmue1FogTable(fixture);
  assert.equal(parsed.presets.length, 2);

  assert.equal(parsed.presets[0].fog.near, 5.0);
  assert.equal(parsed.presets[0].fog.far, 460.0);
  assert.ok(Math.abs(parsed.presets[0].fog.density - 0.25) < 1e-6);
  assert.equal(parsed.presets[0].fog.enabled, true);
  assert.ok(Math.abs(parsed.presets[0].fog.color[0] - 0x11 / 255) < 1e-5);
  assert.ok(Math.abs(parsed.presets[0].fog.color[1] - 0x22 / 255) < 1e-5);
  assert.ok(Math.abs(parsed.presets[0].fog.color[2] - 0x33 / 255) < 1e-5);
  assert.equal(parsed.presets[0].background.valid, true);
  assert.ok(Math.abs(parsed.presets[0].background.color[0] - 0.1) < 1e-6);

  assert.equal(parsed.presets[1].fog.near, 15.0);
  assert.equal(parsed.presets[1].fog.far, 80.0);
  assert.equal(parsed.presets[1].background.valid, false);
  assert.equal(parsed.presets[1].background.color, null);

  // Embedded discovery inside a larger MAPINFO stream
  const embedded = Buffer.concat([Buffer.from("NOOP\x08\x00\x00\x00", "binary"), fixture]);
  const found = findShenmue1FogTables(embedded);
  assert.equal(found.length, 1);
  assert.equal(found[0].offset, 8);

  // Rejects invalid payload size
  const bad = Buffer.alloc(16);
  bad.write("FOG ", 0, "ascii");
  bad.writeUInt32LE(16, 4);
  assert.throws(() => parseShenmue1FogTable(bad), /invalid payload size/);
});

test("findShenmue1FogTables decodes real extracted Dreamcast MAPINFO FOG/BACK tables when present", () => {
  const mksgPath = resolve("extracted_disc2_v2/data/SCENE/02/MKSG/MAPINFO.BIN");
  if (!existsSync(mksgPath)) return;
  const bytes = readFileSync(mksgPath);
  const tables = findShenmue1FogTables(bytes);
  assert.equal(tables.length, 1);
  assert.equal(tables[0].table.presets.length, 2);
  assert.equal(tables[0].table.presets[0].fog.near, 5);
  assert.equal(tables[0].table.presets[0].fog.far, 460);
  assert.equal(tables[0].table.presets[0].fog.packedColor, 0xff0b0b21);
});

test("LGHT preset applies ambient, directional direction/color, and cutscene point lights while suppressing and fully restoring resident lights", () => {
  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  try {
    scene.ambientColor = new BABYLON.Color3(0.4, 0.45, 0.5);
    scene.clearColor = new BABYLON.Color4(0.1, 0.2, 0.3, 1);
    const sun = new BABYLON.DirectionalLight("sun", new BABYLON.Vector3(0, -1, 0), scene);
    sun.intensity = 1.0;
    sun.diffuse = new BABYLON.Color3(1, 0.95, 0.9);
    sun.specular = new BABYLON.Color3(0.2, 0.2, 0.2);

    const residentPoint = new BABYLON.PointLight("jomo_native_light_1", new BABYLON.Vector3(2, 2, 2), scene);
    residentPoint.intensity = 0.85;
    residentPoint.diffuse = new BABYLON.Color3(1, 0.8, 0.6);
    residentPoint.range = 7;
    residentPoint.metadata = { nativeSceneLight: true };
    const initialLightCount = scene.lights.length;

    const lightingOverrides = {
      lightPresets: [
        {
          childIndex: 0,
          mode: 2,
          scalar: 1.2,
          globalValues: [0.2, 0.15, 0.25, 0.2],
          ambientColor: [0.2, 0.15, 0.25],
          records: [
            {
              slot: 1,
              enabled: 1,
              nativeType: 2,
              lightKind: "directional",
              color: [0.9, 0.7, 0.5],
              intensity: 1.1,
              scalarA: 2.0,
              scalarB: 0.25,
              position: [0, 2, 0],
              direction: [0.6, -0.8, 0],
              angularParameter: 1820,
            },
            {
              slot: 2,
              enabled: 1,
              nativeType: 11,
              lightKind: "point",
              color: [1.0, 0.5, 0.2],
              intensity: 1.5,
              scalarA: 5.0,
              scalarB: 0.6,
              position: [3, 2, -1],
              direction: [0, -1, 0],
              angularParameter: 1820,
            },
          ],
        },
        {
          childIndex: 1,
          mode: 2,
          scalar: 1.0,
          globalValues: [0.05, 0.05, 0.12, 0.1],
          ambientColor: [0.05, 0.05, 0.12],
          records: [
            {
              slot: 1,
              enabled: 1,
              nativeType: 10,
              lightKind: "directional",
              color: [0.3, 0.4, 0.8],
              intensity: 0.7,
              scalarA: 2.0,
              scalarB: 0.25,
              position: [0, 2, 0],
              direction: [-1, 0, 0],
              angularParameter: 1820,
            },
          ],
        },
      ],
      environmentPresets: [
        {
          index: 0,
          fog: { near: 6, far: 120, density: 0.4, color: [0.05, 0.08, 0.16], enabled: true },
          background: { valid: true, color: [0.02, 0.03, 0.08, 1] },
        },
      ],
    };

    const env = createNativeCutsceneEnvironmentPresentation({ scene, packageId: "test-lght" });
    const sceneState = createNativeSceneGameplayState();

    // Select preset 0 (0x010f) and environment preset 0 (0x0128)
    sceneState.nativeLightPresetState.select(0);
    sceneState.nativeEnvironmentPresetState.select(0);
    assert.equal(env.applyProgramState(sceneState, { areaCode: "JOMO", lightingOverrides }), true);

    // Ambient reflects globalValues * scalar
    assert.ok(Math.abs(scene.ambientColor.r - 0.24) < 1e-4);
    assert.ok(Math.abs(scene.ambientColor.g - 0.18) < 1e-4);
    assert.ok(Math.abs(scene.ambientColor.b - 0.30) < 1e-4);
    // Directional light flipped X from Dreamcast (+0.6 -> -0.6) and normalized
    assert.ok(Math.abs(sun.direction.x - -0.6) < 1e-4);
    assert.ok(Math.abs(sun.direction.y - -0.8) < 1e-4);
    assert.ok(Math.abs(sun.diffuse.r - 0.9) < 1e-4);
    assert.ok(Math.abs(sun.intensity - 1.32) < 1e-4);
    // Resident native point light suppressed; cutscene dynamic point light spawned
    assert.equal(residentPoint.isEnabled(), false);
    assert.equal(env.cutsceneDynamicLights.length, 1);
    assert.equal(env.cutsceneDynamicLights[0].position.x, -3);
    assert.equal(env.cutsceneDynamicLights[0].position.y, 2);
    assert.equal(env.cutsceneDynamicLights[0].position.z, -1);
    // 0x0128 FOG + BACK applied
    assert.equal(scene.fogMode, BABYLON.Scene.FOGMODE_LINEAR);
    assert.equal(scene.fogStart, 6);
    assert.equal(scene.fogEnd, 120);
    assert.ok(Math.abs(scene.clearColor.b - 0.08) < 1e-4);

    // Switching to preset 1 disposes old cutscene point lights without leaking
    sceneState.nativeLightPresetState.select(1);
    assert.equal(env.applyProgramState(sceneState, { areaCode: "JOMO", lightingOverrides }), true);
    assert.equal(env.cutsceneDynamicLights.length, 0);
    assert.equal(residentPoint.isEnabled(), true);
    assert.ok(Math.abs(sun.direction.x - 1.0) < 1e-4);

    // Restore on cutscene completion / skip / cancellation
    env.restore();
    env.restore(); // idempotent second restore

    assert.equal(scene.lights.length, initialLightCount);
    assert.equal(residentPoint.isEnabled(), true);
    assert.equal(residentPoint.intensity, 0.85);
    assert.equal(sun.intensity, 1.0);
    assert.ok(Math.abs(sun.direction.y - -1.0) < 1e-5);
    assert.ok(Math.abs(sun.diffuse.g - 0.95) < 1e-5);
    assert.ok(Math.abs(scene.ambientColor.r - 0.4) < 1e-5);
    assert.ok(Math.abs(scene.clearColor.b - 0.3) < 1e-5);
    assert.equal(scene.fogMode, BABYLON.Scene.FOGMODE_NONE);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test("keyframed lighting tracks interpolate smoothly across frames and restore 100% on cancel", () => {
  const track = {
    keyframes: [
      {
        frame: 0,
        ambientColor: [0.2, 0.2, 0.2],
        directionalColor: [1.0, 0.8, 0.6],
        directionalDirection: [1, -1, 0],
        directionalIntensity: 1.0,
        fogColor: [0.1, 0.1, 0.2],
        fogStart: 10,
        fogEnd: 100,
        exposure: 1.0,
        tintColor: [1.0, 1.0, 1.0],
      },
      {
        frame: 60,
        ambientColor: [0.6, 0.4, 0.2],
        directionalColor: [0.4, 0.6, 1.0],
        directionalDirection: [-1, -1, 0],
        directionalIntensity: 2.0,
        fogColor: [0.3, 0.3, 0.4],
        fogStart: 20,
        fogEnd: 200,
        exposure: 1.4,
        tintColor: [1.0, 0.8, 0.8],
      },
    ],
  };

  const mid = evaluateLightingTrack(track, 30);
  assert.ok(Math.abs(mid.ambientColor[0] - 0.4) < 1e-6);
  assert.ok(Math.abs(mid.directionalIntensity - 1.5) < 1e-6);
  assert.ok(Math.abs(mid.directionalDirection[0]) < 1e-6);
  assert.ok(Math.abs(mid.directionalDirection[1] - -1) < 1e-6);
  assert.ok(Math.abs(mid.fogStart - 15) < 1e-6);
  assert.ok(Math.abs(mid.fogEnd - 150) < 1e-6);
  assert.ok(Math.abs(mid.exposure - 1.2) < 1e-6);

  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  try {
    scene.ambientColor = new BABYLON.Color3(0.5, 0.5, 0.5);
    const sun = new BABYLON.DirectionalLight("sun", new BABYLON.Vector3(0, -1, 0), scene);
    sun.intensity = 0.9;
    sun.diffuse = new BABYLON.Color3(1, 1, 1);

    const env = createNativeCutsceneEnvironmentPresentation({ scene, packageId: "track-test" });
    assert.equal(env.applyLightingTrackFrame(track, 30), true);
    assert.ok(Math.abs(sun.intensity - 1.5 * 1.2) < 1e-4);
    assert.equal(scene.fogMode, BABYLON.Scene.FOGMODE_LINEAR);
    assert.ok(Math.abs(scene.fogStart - 15) < 1e-4);

    // Mid-cutscene cancellation restores exact original lighting
    env.restore();
    assert.ok(Math.abs(scene.ambientColor.r - 0.5) < 1e-5);
    assert.equal(sun.intensity, 0.9);
    assert.equal(scene.fogMode, BABYLON.Scene.FOGMODE_NONE);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});
