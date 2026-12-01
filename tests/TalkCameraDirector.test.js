import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import * as BABYLON from "@babylonjs/core";
import { Mt5Loader } from "../src/Mt5Loader.js";
import { RYO_YK_RENDER_MATRIX_ROUTES } from "../src/RuntimeMatrixRecording.js";
import { CharacterRuntime } from "../play/characters/CharacterRuntime.js";
import { ScheduledActorMotionRuntime } from "../play/characters/ScheduledActorMotionRuntime.js";
import { resolveActorHeadPose } from "../play/camera/ActorHeadPose.js";
import {
  browserFrameToNativePose,
  isStagedSceneTalkCameraEligible,
  nativePoseToBrowserFrame,
  planTalkCameraShot,
} from "../play/camera/TalkCameraFraming.js";
import { TalkCameraDirector } from "../play/camera/TalkCameraDirector.js";
import { AuthoredSceneStagingRuntime } from "../play/scripts/AuthoredSceneStagingRuntime.js";
import { createNativeAseqBabylonActors } from "../play/events/NativeAseqBabylonPresentation.js";
import authoredScenes from "../play/data/authored-story-scenes.json" with { type: "json" };

function fileArrayBuffer(filename) {
  const bytes = fs.readFileSync(filename);
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  );
}

test("resolveActorHeadPose tracks live -67 seated vs standing eye height on real MT5 models", async () => {
  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  try {
    const load = async (filename, modelCode) => {
      const loader = new Mt5Loader(scene, { characterRigMode: "baked" });
      const [renderRoot] = await loader.load(fileArrayBuffer(filename), null);
      const root = new BABYLON.TransformNode(modelCode, scene);
      renderRoot.parent = root;
      return { loader, renderRoot, root, modelCode };
    };
    const ref = await load("play/assets/characters/YEB_L.CHRM", "YEB_L");
    const echo = await load("play/assets/characters/QHB_L.CHRM", "QHB_L");
    const renderMatrixByKey = new Map(RYO_YK_RENDER_MATRIX_ROUTES);
    const characterRuntime = new CharacterRuntime({
      scene,
      renderMatrixByKey,
      fetchArrayBuffer() {},
    });
    characterRuntime.setReferenceBind(ref.loader, ref.renderRoot);
    const motionRuntime = new ScheduledActorMotionRuntime({
      renderMatrixByKey,
      characterRuntime,
      fetchArrayBuffer: async url => fileArrayBuffer(
        url === "MOTION.BIN"
          ? ".disc-work/runtime-motion/MOTION.BIN"
          : "play/assets/scheduled-actors/M_MOBJ.BIN",
      ),
      bankUrls: { free: "MOTION.BIN", mobj: "M_MOBJ.BIN" },
    });
    await motionRuntime.loadNamedSelections([
      { bank: "free", name: "AKI_AKI_STAND_LP" },
      { bank: "mobj", name: "OTH_MAN_TALK_SUSI_LP_F" },
    ]);

    motionRuntime.applyNamed(echo, { bank: "free", name: "AKI_AKI_STAND_LP", loop: true }, 0.2);
    const standing = resolveActorHeadPose({ tag: "ECHO", root: echo.root, model: echo });
    assert.equal(standing.source, "route-67");
    assert.equal(standing.visible, true);
    assert.ok(standing.eyeWorld[1] > 1.52 && standing.eyeWorld[1] < 1.72, `standing eyeY=${standing.eyeWorld[1]}`);

    motionRuntime.applyNamed(echo, { bank: "mobj", name: "OTH_MAN_TALK_SUSI_LP_F", loop: true }, 0.5);
    const seated = resolveActorHeadPose({ tag: "ECHO", root: echo.root, model: echo });
    assert.equal(seated.source, "route-67");
    assert.ok(seated.eyeWorld[1] > 1.05 && seated.eyeWorld[1] < 1.32, `seated eyeY=${seated.eyeWorld[1]}`);
    assert.ok(
      standing.eyeWorld[1] - seated.eyeWorld[1] > 0.35,
      `seated eye height must drop substantially below standing (${standing.eyeWorld[1]} -> ${seated.eyeWorld[1]})`,
    );
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test("s1.dbyo.yong-wu hidden speaker frames two-shot, then cuts distinctly between Yong and Wu", () => {
  const yongWuScene = authoredScenes.scenes.find(s => s.id === "s1.dbyo.yong-wu");
  assert.equal(isStagedSceneTalkCameraEligible(yongWuScene), true);

  const actors = [
    resolveActorHeadPose({
      tag: "AKIR",
      presented: false,
      headPose: { eyeWorld: [0, 1.6, 0], bodyForwardWorld: [0, 0, -1] },
    }),
    resolveActorHeadPose({
      tag: "ECHO",
      headPose: {
        rootWorld: [-0.4367, 0, -3.1768],
        eyeWorld: [-0.44, 1.20, -3.18],
        bodyForwardWorld: [-0.906, 0, 0.423],
      },
    }),
    resolveActorHeadPose({
      tag: "GRKN",
      headPose: {
        rootWorld: [-0.2616, 0, -2.251],
        eyeWorld: [-0.26, 1.21, -2.25],
        bodyForwardWorld: [-0.966, 0, 0.259],
      },
    }),
  ];
  const baseFrame = nativePoseToBrowserFrame(yongWuScene.camera);

  const line0 = planTalkCameraShot({
    sceneKey: "s1.dbyo.yong-wu",
    mode: "staged",
    lineIndex: 0,
    speakerCode: "AKIR",
    previousSpeakerCode: null,
    actors,
    baseFrame,
  });
  const line1 = planTalkCameraShot({
    sceneKey: "s1.dbyo.yong-wu",
    mode: "staged",
    lineIndex: 1,
    speakerCode: "ECHO",
    previousSpeakerCode: "AKIR",
    actors,
    baseFrame,
  });
  const line2 = planTalkCameraShot({
    sceneKey: "s1.dbyo.yong-wu",
    mode: "staged",
    lineIndex: 2,
    speakerCode: "GRKN",
    previousSpeakerCode: "ECHO",
    actors,
    baseFrame,
  });

  // Hidden AKIR yields an establishing two-shot centered between Yong and Wu at seated eye level.
  assert.equal(line0.kind, "establishing-two-shot");
  assert.ok(Math.abs(line0.target[1] - 1.15) < 0.12);

  // Yong and Wu get distinct speaker-targeted MCU cuts aimed at their respective seated faces.
  assert.match(line1.kind, /^mcu-/);
  assert.match(line2.kind, /^mcu-/);
  assert.ok(Math.hypot(line1.target[0] - (-0.44), line1.target[2] - (-3.18)) < 0.05);
  assert.ok(Math.hypot(line2.target[0] - (-0.26), line2.target[2] - (-2.25)) < 0.05);
  const camJump = Math.hypot(
    line1.position[0] - line2.position[0],
    line1.position[1] - line2.position[1],
    line1.position[2] - line2.position[2],
  );
  assert.ok(camJump > 0.35, `expected distinct camera cut between Yong and Wu, got ${camJump}`);

  // Deterministic scrubbing: re-evaluating line 1 after line 2 produces identical coordinates.
  const line1Rewound = planTalkCameraShot({
    sceneKey: "s1.dbyo.yong-wu",
    mode: "staged",
    lineIndex: 1,
    speakerCode: "ECHO",
    previousSpeakerCode: "AKIR",
    actors,
    baseFrame,
  });
  assert.deepEqual(line1Rewound, line1);
});

test("face-to-face OTS cuts preserve the 180-degree rule across alternating turns", () => {
  const actors = [
    resolveActorHeadPose({
      tag: "AKIR",
      headPose: {
        rootWorld: [0, 0, 0],
        eyeWorld: [0, 1.58, 0],
        bodyForwardWorld: [0, 0, 1],
      },
    }),
    resolveActorHeadPose({
      tag: "FUKU",
      headPose: {
        rootWorld: [0, 0, 1.8],
        eyeWorld: [0, 1.62, 1.8],
        bodyForwardWorld: [0, 0, -1],
      },
    }),
  ];
  const baseFrame = {
    position: [2.2, 1.65, 0.9],
    target: [0, 1.55, 0.9],
    perspective: 50,
    roll: 0,
  };
  const turnFuku = planTalkCameraShot({
    sceneKey: "fuku-home",
    mode: "staged",
    lineIndex: 1,
    speakerCode: "FUKU",
    previousSpeakerCode: "AKIR",
    actors,
    baseFrame,
  });
  const turnRyo = planTalkCameraShot({
    sceneKey: "fuku-home",
    mode: "staged",
    lineIndex: 2,
    speakerCode: "AKIR",
    previousSpeakerCode: "FUKU",
    actors,
    baseFrame,
  });
  assert.equal(turnFuku.kind, "ots-speaker");
  assert.equal(turnRyo.kind, "ots-speaker");
  // Both cameras must remain on the +X side of the 0->1.8 Z axis (same hemisphere as baseFrame.x = +2.2).
  assert.ok(turnFuku.position[0] > 0.2, `FUKU OTS crossed 180-degree line: x=${turnFuku.position[0]}`);
  assert.ok(turnRyo.position[0] > 0.2, `AKIR OTS crossed 180-degree line: x=${turnRyo.position[0]}`);
});

test("multi-ray room occlusion pulls back or switches to an unobstructed candidate", () => {
  const actors = [
    resolveActorHeadPose({
      tag: "ECHO",
      headPose: { eyeWorld: [0, 1.2, 0], bodyForwardWorld: [0, 0, 1] },
    }),
    resolveActorHeadPose({
      tag: "GRKN",
      headPose: { eyeWorld: [0.9, 1.2, 0], bodyForwardWorld: [0, 0, 1] },
    }),
  ];
  // Simulate a solid wall at x > 0.25 (blocks right-biased primary MCU at ~0.5m) while x <= 0 is open.
  const pickRay = (origin, dir, maxDist) => {
    if (dir[0] > 0.15) {
      const distToWall = (0.25 - origin[0]) / dir[0];
      if (distToWall > 0 && distToWall < maxDist) return distToWall;
    }
    return null;
  };
  const shot = planTalkCameraShot({
    sceneKey: "tight-booth",
    mode: "staged",
    lineIndex: 1,
    speakerCode: "ECHO",
    previousSpeakerCode: "GRKN",
    actors,
    pickRay,
  });
  assert.ok(shot, "must still produce a valid shot");
  assert.ok(shot.position[0] <= 0.25, `camera clipped behind wall at x=0.25: got x=${shot.position[0]}`);
  assert.equal(shot.occluded, false);
});

test("isStagedSceneTalkCameraEligible enforces strict guard rails for non-conversation scenes", () => {
  const baseScene = {
    id: "conv",
    actors: [
      { tag: "AKIR", motion: { bank: "free", name: "stand", loop: true } },
      { tag: "FUKU", motion: { bank: "free", name: "stand", loop: true } },
    ],
    camera: { positionX: 1, positionY: 1.5, positionZ: 2, targetX: 0, targetY: 1.5, targetZ: 0, roll: 0, perspective: 50 },
  };
  assert.equal(isStagedSceneTalkCameraEligible(baseScene), true);
  assert.equal(isStagedSceneTalkCameraEligible({ ...baseScene, talkCamera: false }), false);
  assert.equal(isStagedSceneTalkCameraEligible({ ...baseScene, cameraTrack: {} }), false);
  assert.equal(isStagedSceneTalkCameraEligible({ ...baseScene, cameraCuts: [{}] }), false);
  assert.equal(isStagedSceneTalkCameraEligible({ ...baseScene, cameraPool: {} }), false);
  assert.equal(isStagedSceneTalkCameraEligible({ ...baseScene, continueCamera: true }), false);
  assert.equal(isStagedSceneTalkCameraEligible({ ...baseScene, useGameplayCamera: true }), false);
  assert.equal(isStagedSceneTalkCameraEligible({ ...baseScene, durationSeconds: 2 }), false);
  assert.equal(isStagedSceneTalkCameraEligible({ ...baseScene, waitForMotions: true }), false);
  assert.equal(isStagedSceneTalkCameraEligible({ ...baseScene, attachedObjects: { A: {} } }), false);
  assert.equal(isStagedSceneTalkCameraEligible({ ...baseScene, objectTransforms: {} }), false);
  assert.equal(isStagedSceneTalkCameraEligible({ ...baseScene, telephoneReceiver: "JOMO_TEL_" }), false);
  assert.equal(
    isStagedSceneTalkCameraEligible({
      ...baseScene,
      actors: [{ tag: "AKIR", motion: { bank: "free", name: "stand", loop: true } }],
    }),
    false,
  );
  // Real catalog guard rails: solo inspection and timed warehouse scene must remain excluded.
  const inspectScene = authoredScenes.scenes.find(s => s.id === "s1.ydb1.stab-armor-inspect");
  const warehouseScene = authoredScenes.scenes.find(s => s.id === "s1.ms8s.warehouse-eight-office");
  assert.equal(isStagedSceneTalkCameraEligible(inspectScene), false);
  assert.equal(isStagedSceneTalkCameraEligible(warehouseScene), false);
});

test("TalkCameraDirector standalone mode borrows camera, reveals first-person avatar, yields to ECAM, and restores cleanly", () => {
  const events = [];
  let externalActive = false;
  let avatarVisible = false;
  const cameraAdapter = {
    owner: null,
    applied: [],
    currentPose: () => ({ positionX: 0, positionY: 1.6, positionZ: -2, targetX: 0, targetY: 1.5, targetZ: 1, roll: 0, perspective: 55 }),
    begin(owner) { this.owner = owner; events.push("begin"); return true; },
    apply(owner, pose) { if (this.owner !== owner) return false; this.applied.push(pose); return true; },
    end(owner) { if (this.owner !== owner) return false; this.owner = null; events.push("end"); return true; },
  };
  const director = new TalkCameraDirector({
    cameraAdapter,
    getController: () => ({ firstPerson: true }),
    setPlayerModelVisible: v => { avatarVisible = v; events.push(`avatar:${v}`); },
    isExternalCameraActive: () => externalActive,
    getPlayerActor: () => ({
      root: { isEnabled: () => true },
      headPose: { eyeWorld: [0, 1.58, 0], bodyForwardWorld: [0, 0, 1] },
    }),
    getScheduledActor: code => (code === "FUKU" ? {
      root: { isEnabled: () => true },
      headPose: { eyeWorld: [0, 1.62, 1.8], bodyForwardWorld: [0, 0, -1] },
    } : null),
  });

  // Solo inspection (no NPC resolved) must NOT hijack camera or reveal first-person avatar.
  director.onScriptLine({ speakerCode: "AKIR", lineIndex: 0 });
  assert.equal(director.ownsPlayerCamera, false);
  assert.equal(avatarVisible, false);

  // Free HUMANS.AFS dialogue with FUKU acquires camera and reveals first-person avatar.
  director.onNativeDialogueStart({ actorCode: "FUKU" });
  director.onNativeDialogueMessage({ speakerId: "FUKU" });
  assert.equal(director.ownsPlayerCamera, true);
  assert.equal(avatarVisible, true);
  assert.equal(cameraAdapter.applied.length, 1);

  // Next line cuts to Ryo without re-calling begin.
  director.onNativeDialogueMessage({ speakerId: "AKIR" });
  assert.equal(cameraAdapter.applied.length, 2);
  assert.notDeepEqual(cameraAdapter.applied[0], cameraAdapter.applied[1]);

  // If native ECAM activates mid-conversation, director yields immediately and restores avatar.
  externalActive = true;
  director.update();
  assert.equal(director.ownsPlayerCamera, false);
  assert.equal(avatarVisible, false);
  assert.deepEqual(events, ["avatar:true", "begin", "end", "avatar:false"]);
});

test("AuthoredSceneStagingRuntime applies TalkCameraDirector poses and updates lastCameraPose", async () => {
  const appliedPoses = [];
  const rootA = { enabled: true, setEnabled(v) { this.enabled = v; }, isEnabled() { return this.enabled; } };
  const rootB = { enabled: true, setEnabled(v) { this.enabled = v; }, isEnabled() { return this.enabled; } };
  const director = new TalkCameraDirector();
  const runtime = new AuthoredSceneStagingRuntime({
    actors: {
      prepare: async () => {},
      begin: () => {},
      applyTransform: () => true,
      activeActor: tag => tag === "AKIR"
        ? { root: rootA, model: null }
        : { root: rootB, model: null },
      end: () => true,
    },
    camera: {
      begin: () => true,
      apply: (_owner, pose) => { appliedPoses.push(pose); return true; },
      end: () => true,
    },
    motionRuntime: { loadNamedSelections: async () => {}, applyNamed: () => true },
    capturePlayerState: () => ({}),
    restorePlayerState: () => true,
    talkCamera: {
      resolveStagedPose: (owner, basePose) => {
        if (!director.dialogueLine) return null;
        return browserFrameToNativePose(planTalkCameraShot({
          sceneKey: owner.scene.id,
          mode: "staged",
          lineIndex: director.dialogueLine.lineIndex,
          speakerCode: director.dialogueLine.speakerCode,
          previousSpeakerCode: director.dialogueLine.previousSpeakerCode,
          actors: [
            resolveActorHeadPose({ tag: "AKIR", headPose: { eyeWorld: [0, 1.58, 0], bodyForwardWorld: [0, 0, 1] } }),
            resolveActorHeadPose({ tag: "FUKU", headPose: { eyeWorld: [0, 1.62, 1.8], bodyForwardWorld: [0, 0, -1] } }),
          ],
          baseFrame: nativePoseToBrowserFrame(basePose),
        }));
      },
      clearStagedCache: () => director.clearStagedCache(),
    },
  });
  const transaction = { area: "JOMO" };
  const scene = {
    id: "s1.jomo.test-talk",
    area: "JOMO",
    actors: [
      { tag: "AKIR", motion: { bank: "free", name: "stand", loop: true } },
      { tag: "FUKU", motion: { bank: "free", name: "stand", loop: true } },
    ],
    camera: { positionX: -2, positionY: 1.65, positionZ: 0.9, targetX: 0, targetY: 1.55, targetZ: 0.9, roll: 0, perspective: 50 },
  };
  await runtime.play({ kind: "scene-staging-start", scene }, transaction);
  // Before any dialogue line, base authored camera is applied verbatim.
  assert.deepEqual(runtime.active.lastCameraPose, scene.camera);

  // Line 1 (FUKU) cuts camera via refreshCamera even while paused (no delta tick needed).
  director.dialogueLine = { source: "script", speakerCode: "FUKU", lineIndex: 1, previousSpeakerCode: "AKIR" };
  assert.equal(runtime.refreshCamera(), true);
  const fukuPose = runtime.active.lastCameraPose;
  assert.notDeepEqual(fukuPose, scene.camera);

  // Line 2 (AKIR) cuts cleanly to a different reverse pose.
  director.dialogueLine = { source: "script", speakerCode: "AKIR", lineIndex: 2, previousSpeakerCode: "FUKU" };
  assert.equal(runtime.refreshCamera(), true);
  const ryoPose = runtime.active.lastCameraPose;
  assert.notDeepEqual(ryoPose, fukuPose);

  runtime.release(transaction);
  assert.equal(director.stagedCache, null);
});

test("NativeAseqBabylonActors restores player root enabled state after a hidden-player scene", () => {
  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  try {
    const actorRoot = new BABYLON.TransformNode("AKIR", scene);
    const renderRoot = new BABYLON.TransformNode("AKIR_render", scene);
    renderRoot.parent = actorRoot;
    const actors = createNativeAseqBabylonActors({
      getPlayerModel: () => ({ root: actorRoot, renderRoot, loader: {} }),
      syncPlayerTransform: () => {},
      scheduledActors: {
        beginActivityActors: () => [],
        activityActor: () => null,
        endActivityActors: () => true,
      },
      motionRuntime: { applyActivitySequence: () => true },
      preservePlayerOnComplete: false,
    });
    const owner = { id: "hidden-player-scene" };
    assert.equal(actorRoot.isEnabled(false), true);
    actors.begin(owner, ["AKIR"]);
    // Simulate AuthoredSceneStagingRuntime hiding AKIR for s1.dbyo.yong-wu (`presented: false`).
    actors.activeActor("AKIR").root.setEnabled(false);
    assert.equal(actorRoot.isEnabled(false), false);
    assert.equal(actors.end(owner, "stopped"), true);
    assert.equal(
      actorRoot.isEnabled(false),
      true,
      "player actorRoot must be re-enabled on scene release so subsequent scenes stay visible",
    );
  } finally {
    scene.dispose();
    engine.dispose();
  }
});
