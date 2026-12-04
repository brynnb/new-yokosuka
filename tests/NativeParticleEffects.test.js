import assert from "node:assert/strict";
import test from "node:test";
import * as BABYLON from "@babylonjs/core";

import {
  classifyNativeEfptEffect,
  decodeNativeEfptRecord,
  extractNativeParticleCuesFromOperations,
  nativeVector3FromWords,
} from "../play/effects/NativeParticleCues.js";
import {
  createNativeParticleEffectsRuntime,
} from "../play/effects/NativeParticleEffects.js";
import {
  createNativeEfptBabylonPresentation,
} from "../play/events/NativeEfptBabylonPresentation.js";
import {
  createNativeEfptControllerState,
} from "../play/events/NativeEfptControllerRuntime.js";
import {
  createNativeEfptPrimaryControllerState,
} from "../play/events/NativeEfptPrimaryControllerRuntime.js";
import {
  createNativeSceneGameplayState,
} from "../play/events/NativeSceneGameplayState.js";
import { CombatEncounterRuntime } from "../play/combat/CombatEncounterRuntime.js";

function f32Word(value) {
  const buf = new ArrayBuffer(4);
  const view = new DataView(buf);
  view.setFloat32(0, value, true);
  return view.getUint32(0, true);
}

function createMockScene() {
  const observers = new Set();
  const createdSystems = [];
  const createdTextures = [];
  const scene = {
    isDisposed: false,
    onBeforeRenderObservable: {
      add(fn) {
        observers.add(fn);
        return fn;
      },
      remove(fn) {
        observers.delete(fn);
      },
    },
    getEngine() {
      return { getDeltaTime: () => 16.6667 };
    },
  };
  const createParticleSystem = (name, capacity) => {
    const sys = {
      name,
      capacity,
      started: false,
      stopped: false,
      disposed: false,
      startCount: 0,
      stopCount: 0,
      disposeCount: 0,
      start() {
        this.started = true;
        this.stopped = false;
        this.startCount += 1;
      },
      stop() {
        this.started = false;
        this.stopped = true;
        this.stopCount += 1;
      },
      dispose() {
        this.disposed = true;
        this.started = false;
        this.disposeCount += 1;
      },
    };
    createdSystems.push(sys);
    return sys;
  };
  const createTexture = (_scene, kind) => {
    const tex = {
      name: `mock-tex-${kind}`,
      disposed: false,
      dispose() {
        this.disposed = true;
      },
    };
    createdTextures.push(tex);
    return tex;
  };
  return { scene, observers, createdSystems, createdTextures, createParticleSystem, createTexture };
}

test("decodeNativeEfptRecord decodes YD01 primary dust parameters accurately", () => {
  const state = createNativeEfptPrimaryControllerState();
  state.create({
    firstVectorWords: [f32Word(2.5), f32Word(0.2), f32Word(-4.0)],
    secondVectorWords: [f32Word(0.1), f32Word(0.5), f32Word(0.0)],
    countWord: 60,
    scalarWord: 0x3ccccccd, // 0.025f
    controlWord: 0,
    variantWord: 0,
  });
  state.command(9, 0, [91, 72, 25]); // YD01 dusty brown RGB
  state.command(8, 0, [0x3f800000, 0x3f800000]); // 1.0f, 1.0f
  state.command(11, 0, [114]); // alpha
  state.command(12, 0, [17]); // 17 frames @ 30fps
  state.command(1, 0, []);

  const cue = decodeNativeEfptRecord(state.slots[0], { bank: "primary", handle: 0 });
  assert.equal(cue.active, true);
  assert.equal(cue.effectType, "dust");
  assert.equal(cue.capacity, 60);
  assert.ok(Math.abs(cue.position.x - -2.5) < 1e-5, "Dreamcast X is negated for Babylon");
  assert.ok(Math.abs(cue.position.y - 0.2) < 1e-5);
  assert.ok(Math.abs(cue.position.z - -4.0) < 1e-5);
  assert.ok(Math.abs(cue.color.r - 91 / 255) < 1e-5);
  assert.ok(Math.abs(cue.color.g - 72 / 255) < 1e-5);
  assert.ok(Math.abs(cue.color.b - 25 / 255) < 1e-5);
  assert.ok(Math.abs(cue.alpha - 114 / 255) < 1e-5);
  assert.equal(cue.lifetimeFrames, 17);
  assert.ok(Math.abs(cue.lifetimeSeconds - 17 / 30) < 1e-5);
});

test("decodeNativeEfptRecord replays secondary 0x0047 commands including mode 6 transform and mode 2 pause", () => {
  const state = createNativeEfptControllerState();
  state.create({
    firstVectorWords: [f32Word(1), f32Word(2), f32Word(3)],
    secondVectorWords: [f32Word(0), f32Word(0.2), f32Word(0)],
    countWord: 40,
    scalarWord: f32Word(0.05),
    controlWord: 0,
  });
  state.command(6, 0, [
    f32Word(-3.0), f32Word(1.5), f32Word(6.0),
    f32Word(0.0), f32Word(1.0), f32Word(0.0),
  ]);
  state.command(2, 0, []);

  const cue = decodeNativeEfptRecord(state.slots[0], { bank: "secondary", handle: 0 });
  assert.equal(cue.active, false);
  assert.ok(Math.abs(cue.position.x - 3.0) < 1e-5);
  assert.ok(Math.abs(cue.position.y - 1.5) < 1e-5);
  assert.ok(Math.abs(cue.position.z - 6.0) < 1e-5);
  assert.ok(Math.abs(cue.velocity.y - 1.0) < 1e-5);
});

test("classifyNativeEfptEffect distinguishes dust, steam, smoke, splash, and variant-3 debris", () => {
  assert.equal(classifyNativeEfptEffect({ variant: 3, color: { r: 0.5, g: 0.5, b: 0.5 } }), "debris");
  assert.equal(classifyNativeEfptEffect({ color: { r: 255 / 255, g: 253 / 255, b: 250 / 255 } }), "steam");
  assert.equal(classifyNativeEfptEffect({ color: { r: 64 / 255, g: 62 / 255, b: 60 / 255 } }), "smoke");
  assert.equal(classifyNativeEfptEffect({ color: { r: 178 / 255, g: 172 / 255, b: 212 / 255 } }), "splash");
  assert.equal(classifyNativeEfptEffect({ color: { r: 91 / 255, g: 72 / 255, b: 25 / 255 } }), "dust");
  assert.deepEqual(nativeVector3FromWords([f32Word(4), f32Word(5), f32Word(6)]), { x: -4, y: 5, z: 6 });
});

test("extractNativeParticleCuesFromOperations extracts structured cues from 0x0100 and 0x0047 streams", () => {
  const cues = extractNativeParticleCuesFromOperations([
    {
      semanticId: "native-efpt-primary-controller",
      frame: 12,
      arguments: [
        { kind: "constant", value: 0 },
        { kind: "static-pointer", staticWords: [f32Word(1), f32Word(0), f32Word(2)] },
        { kind: "static-pointer", staticWords: [f32Word(0), f32Word(0.5), f32Word(0)] },
        { kind: "constant", value: 60 },
        { kind: "constant", value: 0x3ccccccd },
        { kind: "constant", value: 0 },
        { kind: "constant", value: 3 },
      ],
    },
    {
      operationHex: "0x0100",
      frame: 12,
      arguments: [
        { kind: "constant", value: 9 },
        { kind: "frame-field", value: 0 },
        { kind: "constant", value: 91 },
        { kind: "constant", value: 72 },
        { kind: "constant", value: 25 },
      ],
    },
    {
      operationHex: "0x0100",
      frame: 12,
      arguments: [
        { kind: "constant", value: 12 },
        { kind: "frame-field", value: 0 },
        { kind: "constant", value: 17 },
      ],
    },
    {
      operationHex: "0x0047",
      frame: 40,
      arguments: [{ kind: "constant", value: 15 }],
    },
  ]);

  assert.equal(cues.length, 4);
  assert.equal(cues[0].kind, "create");
  assert.equal(cues[0].bank, "primary");
  assert.equal(cues[0].effectType, "debris");
  assert.equal(cues[0].frame, 12);
  assert.equal(cues[1].kind, "color");
  assert.deepEqual(cues[1].rgbBytes, [91, 72, 25]);
  assert.equal(cues[2].kind, "lifetime");
  assert.equal(cues[2].lifetimeFrames, 17);
  assert.equal(cues[3].kind, "reset");
  assert.equal(cues[3].bank, "secondary");
});

test("NativeParticleEffectsRuntime spawns one-shots, stops emission, and auto-disposes with zero leaks", () => {
  const mock = createMockScene();
  const runtime = createNativeParticleEffectsRuntime({
    scene: mock.scene,
    autoUpdate: false,
    createParticleSystem: mock.createParticleSystem,
    createTexture: mock.createTexture,
  });

  const spark = runtime.spawnImpactSpark({ x: 1, y: 1.2, z: -2 });
  const splash = runtime.spawnSplash({ x: 0, y: 0.1, z: 0 }, { scope: "cutscene" });
  assert.ok(spark);
  assert.ok(splash);
  assert.equal(runtime.activeCount, 2);
  assert.equal(runtime.activeCountForScope("combat"), 1);
  assert.equal(runtime.activeCountForScope("cutscene"), 1);
  assert.equal(mock.createdSystems[0].started, true);

  // Advance past spark's emit duration (0.1s) but before total lifetime (~0.43s)
  runtime.update(0.15);
  assert.equal(mock.createdSystems[0].stopped, true);
  assert.equal(mock.createdSystems[0].disposed, false);

  // Advance past both effects' total lifetimes
  runtime.update(1.2);
  assert.equal(runtime.activeCount, 0);
  assert.equal(mock.createdSystems[0].disposed, true);
  assert.equal(mock.createdSystems[1].disposed, true);

  runtime.dispose();
  assert.ok(mock.createdTextures.every(tex => tex.disposed));
});

test("NativeParticleEffectsRuntime enforces maxActiveEffects and supports scoped cleanup and dispose", () => {
  const mock = createMockScene();
  const runtime = createNativeParticleEffectsRuntime({
    scene: mock.scene,
    maxActiveEffects: 2,
    autoUpdate: true,
    createParticleSystem: mock.createParticleSystem,
    createTexture: mock.createTexture,
  });

  assert.equal(mock.observers.size, 1);
  runtime.spawnDust({ x: 0, y: 0, z: 0 }, { scope: "cutscene", loop: true });
  runtime.spawnRainSplash({ x: 1, y: 0, z: 1 }, { scope: "weather", loop: true });
  // Third spawn evicts oldest (cutscene dust)
  runtime.spawnGuardSpark({ x: 2, y: 1, z: 0 }, { scope: "combat", loop: true });

  assert.equal(runtime.activeCount, 2);
  assert.equal(mock.createdSystems[0].disposed, true);
  assert.equal(runtime.activeCountForScope("weather"), 1);
  assert.equal(runtime.activeCountForScope("combat"), 1);

  assert.equal(runtime.clearScope("combat"), 1);
  assert.equal(runtime.activeCount, 1);
  assert.equal(mock.createdSystems[2].disposed, true);

  runtime.dispose();
  assert.equal(runtime.activeCount, 0);
  assert.equal(mock.observers.size, 0);
  assert.ok(mock.createdSystems.every(sys => sys.disposed));
  assert.ok(mock.createdTextures.every(tex => tex.disposed));
  assert.equal(runtime.spawnDust({ x: 0, y: 0, z: 0 }), null);
});

test("NativeEfptBabylonPresentation syncs both primary and secondary EFPT banks and disposes cleanly", () => {
  const mock = createMockScene();
  const sceneState = createNativeSceneGameplayState();
  const primary = sceneState.nativeEfptPrimaryControllerState;
  const secondary = sceneState.nativeEfptControllerState;

  const presentation = createNativeEfptBabylonPresentation({
    scene: mock.scene,
    readState: () => secondary,
    readPrimaryState: () => primary,
    createParticleSystem: mock.createParticleSystem,
    createTexture: mock.createTexture,
  });

  primary.create({
    firstVectorWords: [f32Word(3), f32Word(0.5), f32Word(-1)],
    secondVectorWords: [f32Word(0), f32Word(0.3), f32Word(0)],
    countWord: 60,
    scalarWord: 0x3ccccccd,
    controlWord: 0,
    variantWord: 0,
  });
  primary.command(9, 0, [91, 72, 25]);
  primary.command(1, 0, []);

  secondary.create({
    firstVectorWords: [f32Word(-2), f32Word(1), f32Word(4)],
    secondVectorWords: [f32Word(0), f32Word(0.1), f32Word(0)],
    countWord: 32,
    scalarWord: f32Word(0.05),
    controlWord: 0,
  });

  assert.equal(presentation.sync(), true);
  assert.equal(presentation.activeCount, 2);
  assert.equal(mock.createdSystems.length, 2);
  assert.equal(mock.createdSystems[0].started, true);
  assert.equal(mock.createdSystems[1].started, true);

  // Mode 2 pauses primary without disposing
  primary.command(2, 0, []);
  presentation.sync();
  assert.equal(presentation.activeCount, 2);
  assert.equal(mock.createdSystems[1].stopped, true);
  assert.equal(mock.createdSystems[1].disposed, false);

  // Mode 3 releases primary and disposes its ParticleSystem
  primary.command(3, 0, []);
  presentation.sync();
  assert.equal(presentation.activeCount, 1);
  assert.equal(mock.createdSystems[1].disposed, true);

  // Mode 15 global reset flushes and recreates active slots cleanly
  secondary.resetGlobals();
  presentation.sync();
  assert.equal(mock.createdSystems[0].disposed, true);
  assert.equal(presentation.activeCount, 1);

  // Cutscene skip/end/world change dispose leaves zero GPU leaks
  presentation.dispose();
  assert.equal(presentation.activeCount, 0);
  assert.ok(mock.createdSystems.every(sys => sys.disposed));
  assert.ok(mock.createdTextures.every(tex => tex.disposed));
});

test("CombatEncounterRuntime triggers impact sparks, guard sparks, knockdown dust, and cleans up on deactivate", () => {
  const calls = [];
  const effects = {
    spawnImpactSpark(pos, opts) { calls.push(["impact-spark", pos, opts]); },
    spawnGuardSpark(pos, opts) { calls.push(["guard-spark", pos, opts]); },
    spawnKnockdownDust(pos, opts) { calls.push(["knockdown-dust", pos, opts]); },
    clearScope(scope) { calls.push(["clearScope", scope]); },
  };
  const makeActor = (x, z) => ({
    position: () => new BABYLON.Vector3(x, 0, z),
    yaw: () => 0,
    setYaw: () => {},
    setEnabled: () => {},
    placeRelativeTo: () => {},
    playReaction: () => {},
    releaseReaction: () => {},
    targetHeight: 1.7,
  });
  const input = {
    consumeToggle: () => false,
    consumeCommands: () => [],
    consumeControlsToggle: () => false,
    consumeTargetChanges: () => [],
    discardCommands: () => {},
    dispose: () => {},
  };

  const encounter = new CombatEncounterRuntime({
    input,
    playerActor: makeActor(0, 0),
    enemyActor: makeActor(0, 1.5),
    effects,
  });
  encounter.setActive(true);
  encounter.processEvent({ type: "hit", defenderId: "enemy", moveId: "elbowAssault", knockdown: false, defeated: false });
  encounter.processEvent({ type: "guarded", defenderId: "enemy", moveId: "elbowAssault" });
  encounter.processEvent({ type: "hit", defenderId: "enemy", moveId: "elbowAssault", knockdown: true, defeated: false });
  encounter.setActive(false);

  assert.deepEqual(
    calls.map(entry => entry[0]),
    ["impact-spark", "guard-spark", "impact-spark", "knockdown-dust", "clearScope"],
  );
  assert.equal(calls[4][1], "combat");
});
