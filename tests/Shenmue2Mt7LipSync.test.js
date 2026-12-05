import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import * as BABYLON from "@babylonjs/core";

import { Mt7Loader } from "../src/Mt7Loader.js";
import {
  NATIVE_LIP_SYNC_FORMAT,
  NATIVE_LIP_SYNC_TICK_RATE,
  nativeLipSyncDescriptor,
} from "../src/NativeLipSync.js";
import {
  MT7_MOUTH_SHAPES_BY_POSE,
  resolveShenmue2Mt7LipSync,
  Shenmue2Mt7FaceSpeech,
} from "../play/cutscenes/Shenmue2Mt7LipSync.js";
import {
  createNativeAseqAudioPresentation,
} from "../play/events/NativeAseqAudioPresentation.js";
import {
  createNativeAseqFacialPresentation,
} from "../play/events/NativeAseqFacialPresentation.js";
import {
  createShenmue2CutscenePresentationRuntime,
} from "../play/cutscenes/Shenmue2CutscenePlaybackAdapter.js";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const MT7_FIXTURES = Object.freeze({
  RYO: path.join(REPO_ROOT, ".disc-work/shenmue2-disc1-models/models/S2DC_D1_AK00_MFW0_RYO_M.MT7"),
  YAN: path.join(REPO_ROOT, ".disc-work/shenmue2-disc1-models/models/S2DC_D1_PACK_SUISYO_YAN_L.MT7"),
  MM2: path.join(REPO_ROOT, ".disc-work/shenmue2-disc1-models/models/S2DC_D1_PACK_GACHA_GACH_912_MM2_L.MT7"),
});

function readArrayBuffer(filePath) {
  const bytes = fs.readFileSync(filePath);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

function loadMt7Model(scene, filePath, { gpuRig = true } = {}) {
  const loader = new Mt7Loader(scene, gpuRig ? { characterRigSeamMode: "weld" } : {});
  const [renderRoot] = loader.load(readArrayBuffer(filePath), null, {
    sourceFilename: path.basename(filePath),
  });
  if (gpuRig) loader.mergeCharacterGpuRigMeshes(renderRoot);
  return { loader, renderRoot };
}

function snapshotTargetPositions(binding) {
  return binding.meshTargets.map((target) => (
    Float32Array.from(target.mesh.getVerticesData(BABYLON.VertexBuffer.PositionKind))
  ));
}

function maxVertexDelta(beforeList, afterList) {
  let maxDelta = 0;
  let movedVertices = 0;
  for (let m = 0; m < beforeList.length; m += 1) {
    const before = beforeList[m];
    const after = afterList[m];
    for (let i = 0; i < before.length; i += 3) {
      const dist = Math.hypot(
        after[i] - before[i],
        after[i + 1] - before[i + 1],
        after[i + 2] - before[i + 2],
      );
      if (dist > 1e-7) movedVertices += 1;
      if (dist > maxDelta) maxDelta = dist;
    }
  }
  return { maxDelta, movedVertices };
}

test("resolveShenmue2Mt7LipSync binds real Disc 1 MT7 characters (story 0x46, dual 0xffbd+0x46, NPC 0xffbd)", () => {
  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  try {
    for (const [label, filePath] of Object.entries(MT7_FIXTURES)) {
      if (!fs.existsSync(filePath)) continue;
      const model = loadMt7Model(scene, filePath, { gpuRig: true });
      const binding = resolveShenmue2Mt7LipSync(model);
      assert.ok(binding, `${label} should resolve an MT7 lip-sync binding`);
      assert.ok(binding.headNodes.length >= 1, `${label} should have at least one head node`);
      assert.ok(binding.meshTargets.length >= 1, `${label} should have at least one target mesh`);
      assert.ok(binding.totalInfluencedVertices > 10, `${label} should influence mouth/jaw vertices`);

      // Repeated resolution reuses the immutable cached rest binding.
      assert.equal(resolveShenmue2Mt7LipSync(model), binding);

      model.renderRoot.dispose(false, true);
      model.loader.clearCaches();
    }

    // Non-MT7 or empty models return null cleanly.
    assert.equal(resolveShenmue2Mt7LipSync(null), null);
    assert.equal(resolveShenmue2Mt7LipSync({ renderRoot: {} }), null);
    assert.equal(resolveShenmue2Mt7LipSync({ renderRoot: { _mt7Nodes: [] } }), null);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test("Shenmue2Mt7FaceSpeech animates real SRF mouth cues across GPU-rigged and unmerged MT7 models and restores exact rest pose", () => {
  const ryoPath = MT7_FIXTURES.RYO;
  assert.ok(fs.existsSync(ryoPath), "RYO_M.MT7 fixture must exist");

  const evidencePath = path.join(REPO_ROOT, "tools/evidence/shenmue2-opening-dialogue.json");
  const evidence = JSON.parse(fs.readFileSync(evidencePath, "utf8"));
  const realVoice = evidence.voices.find((voice) => (
    voice.dreamcast?.lipSync?.format === NATIVE_LIP_SYNC_FORMAT
    && voice.dreamcast.lipSync.cues.some((cue) => cue.shape !== 0)
  ));
  assert.ok(realVoice, "should find a real Shenmue II SRF voice with non-zero mouth cues");

  const multiShapeCue = nativeLipSyncDescriptor([
    { shape: 1, durationTicks: 24 }, // wide open (pose 3), 12 frames at 30 Hz
    { shape: 4, durationTicks: 24 }, // rounded (pose 4), 12 frames at 30 Hz
    { shape: 5, durationTicks: 16 }, // narrow (pose 1), 8 frames at 30 Hz
    { shape: 0, durationTicks: 16 }, // closed (pose 0), 8 frames at 30 Hz
  ]);

  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  try {
    for (const gpuRig of [true, false]) {
      const model = loadMt7Model(scene, ryoPath, { gpuRig });
      const binding = resolveShenmue2Mt7LipSync(model);
      assert.ok(binding, `binding should succeed with gpuRig=${gpuRig}`);

      const rest = snapshotTargetPositions(binding);
      const speech = new Shenmue2Mt7FaceSpeech(binding);

      // Starts at exact rest pose.
      assert.equal(maxVertexDelta(rest, snapshotTargetPositions(binding)).maxDelta, 0);

      // Drive real SRF evidence cue.
      assert.equal(speech.start(realVoice.dreamcast.lipSync), true);
      speech.advance(4);
      const afterRealCue = snapshotTargetPositions(binding);
      const realDelta = maxVertexDelta(rest, afterRealCue);
      assert.ok(realDelta.maxDelta > 1e-4, `real SRF cue should visibly move mouth (gpuRig=${gpuRig})`);
      assert.ok(realDelta.movedVertices > 10);

      // Stop restores bit-exact rest pose.
      speech.stop();
      assert.equal(maxVertexDelta(rest, snapshotTargetPositions(binding)).maxDelta, 0);
      assert.equal(speech.snapshot().isAtRest, true);

      // Multi-shape SRF cue produces distinct poses for wide vs rounded shapes and closes cleanly.
      speech.start(multiShapeCue);
      speech.seekFrame(4); // pose 3 (wide open)
      const wideSnapshot = speech.snapshot();
      const widePositions = snapshotTargetPositions(binding);
      assert.equal(wideSnapshot.pose, 3);
      assert.equal(wideSnapshot.open, MT7_MOUTH_SHAPES_BY_POSE[3].open);

      speech.seekFrame(14); // pose 4 (rounded)
      const roundSnapshot = speech.snapshot();
      const roundPositions = snapshotTargetPositions(binding);
      assert.equal(roundSnapshot.pose, 4);
      assert.ok(
        maxVertexDelta(widePositions, roundPositions).maxDelta > 1e-4,
        "distinct SRF vowel shapes should produce distinct mouth geometry",
      );

      // Backward seek reconstructs earlier pose accurately.
      speech.seekFrame(4);
      assert.equal(maxVertexDelta(widePositions, snapshotTargetPositions(binding)).maxDelta, 0);

      // Natural completion closes mouth back to exact rest pose.
      speech.seekFrame(60);
      assert.equal(speech.snapshot().active, false);
      assert.equal(speech.snapshot().isAtRest, true);
      assert.equal(maxVertexDelta(rest, snapshotTargetPositions(binding)).maxDelta, 0);

      // Explicit finish() closes over 8 ticks to exact rest pose.
      speech.start(multiShapeCue);
      speech.advance(4);
      assert.ok(maxVertexDelta(rest, snapshotTargetPositions(binding)).maxDelta > 1e-4);
      speech.finish();
      speech.advance(8);
      assert.equal(speech.snapshot().isAtRest, true);
      assert.equal(maxVertexDelta(rest, snapshotTargetPositions(binding)).maxDelta, 0);

      model.renderRoot.dispose(false, true);
      model.loader.clearCaches();
    }
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test("Shenmue2CutscenePresentationRuntime wires S2 voice lipSync cues into NativeAseqFacialPresentation for MT7 actors", () => {
  const ryoPath = MT7_FIXTURES.RYO;
  assert.ok(fs.existsSync(ryoPath), "RYO_M.MT7 fixture must exist");

  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  try {
    const model = loadMt7Model(scene, ryoPath, { gpuRig: true });
    const binding = resolveShenmue2Mt7LipSync(model);
    const rest = snapshotTargetPositions(binding);

    const actorRecord = {
      actorCode: "RYO_",
      root: model.renderRoot,
      model,
    };
    const actors = {
      begin: () => true,
      activeActor: (tag) => (String(tag).toUpperCase() === "RYO_" ? actorRecord : null),
      componentWorldPosition: () => null,
      applyTransform: () => true,
      applyMotion: () => true,
      end: () => true,
    };
    const camera = {
      begin: () => true,
      apply: () => true,
      end: () => true,
    };
    const audio = createNativeAseqAudioPresentation({
      preferences: { getState: () => ({ masterMuted: false, effectsMuted: false }) },
      dialogueAudio: { attach: () => {}, detach: () => {} },
      subscribeRecovery: () => () => {},
    });
    const faces = createNativeAseqFacialPresentation({
      scene,
      actors,
      definitions: {},
      loadAsset: () => {
        throw new Error("no S1 FACE assets should be loaded for MT7 actors");
      },
    });
    const presentation = createShenmue2CutscenePresentationRuntime({
      actors,
      camera,
      audio,
      faces,
    });

    const lipSync = {
      format: NATIVE_LIP_SYNC_FORMAT,
      tickRate: NATIVE_LIP_SYNC_TICK_RATE,
      cues: [
        { shape: 1, durationTicks: 24 },
        { shape: 4, durationTicks: 20 },
        { shape: 0, durationTicks: 16 },
      ],
    };

    const owner = presentation.beginActivity({
      activityId: "s2_lip_sync_test",
      slot: 0,
      actors: ["RYO_"],
      initialFrames: [{ frame: 0, commands: [] }],
      primedFrames: [],
    });

    // Frame 0: silent, mouth stays at rest.
    assert.equal(maxVertexDelta(rest, snapshotTargetPositions(binding)).maxDelta, 0);

    // Frame 1: S2 voice cue begins on RYO_.
    assert.equal(
      presentation.advanceActivity({
        owner,
        previousFrame: 0,
        currentFrame: 1,
        frames: [{
          frame: 1,
          commands: [{
            name: "voice",
            actorTag: "RYO_",
            durationSeconds: 1.0,
            audio: {
              kind: "voice",
              silent: true,
              speakerId: "RYO_",
              lipSync,
            },
          }],
        }],
      }),
      true,
    );

    // Advance 4 frames so lip-sync opens Ryo's mouth visibly.
    for (let f = 2; f <= 5; f += 1) {
      assert.equal(
        presentation.advanceActivity({
          owner,
          previousFrame: f - 1,
          currentFrame: f,
          frames: [],
        }),
        true,
      );
    }
    const speakingDelta = maxVertexDelta(rest, snapshotTargetPositions(binding));
    assert.ok(speakingDelta.maxDelta > 1e-4, "MT7 actor mouth should animate during S2 voice cue");

    // Advance past the 1.0s voice duration + 8 closing ticks so the mouth closes cleanly.
    for (let f = 6; f <= 42; f += 1) {
      assert.equal(
        presentation.advanceActivity({
          owner,
          previousFrame: f - 1,
          currentFrame: f,
          frames: [],
        }),
        true,
      );
    }
    const closedDelta = maxVertexDelta(rest, snapshotTargetPositions(binding));
    assert.equal(closedDelta.maxDelta, 0, "MT7 actor mouth should return to exact rest pose after voice cue ends");

    // Ending the activity leaves rest pose intact.
    assert.equal(presentation.endActivity({ owner, reason: "complete" }), true);
    assert.equal(maxVertexDelta(rest, snapshotTargetPositions(binding)).maxDelta, 0);

    model.renderRoot.dispose(false, true);
    model.loader.clearCaches();
    audio.dispose();
  } finally {
    scene.dispose();
    engine.dispose();
  }
});
