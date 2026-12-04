import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import * as BABYLON from "@babylonjs/core";

import { Mt5Loader } from "../src/Mt5Loader.js";
import { parseNativeHandRig, NATIVE_HAND_BONE_COUNT } from "../src/NativeHandRig.js";
import { scheduledBrowserAttachedObjectMatrix } from "../src/ScheduledActorLocalObjects.js";
import {
  NATIVE_BODY_FINGER_RENDER_KEYS,
  NATIVE_BODY_HAND_RENDER_KEYS,
  NATIVE_DETAILED_HAND_FINGER_BONES,
  NATIVE_HAND_CONTROLLER_IDS,
  NATIVE_TELM_HAND_CORRECTION,
  composeNativePropAttachmentMatrix,
  nativeBodyRenderKeyForHandSide,
  nativeControllerIdForHandSide,
  nativeHandSideForControllerId,
  resolveNativeDetailedHandBoneMatrix,
} from "../src/NativePropAttachmentBindings.js";
import { NativeAseqAttachedObjectRuntime } from "../play/events/NativeAseqAttachedObjectRuntime.js";
import { createTelephoneReceiverBabylonAdapter } from "../play/scripts/TelephoneReceiverBabylonAdapter.js";
import {
  compileNativeAseqAttachedObjects,
  resolveSameFrameAttachmentSwitches,
} from "../tools/lib/NativeAseqActivityPack.mjs";
import { extractNativePropAttachmentTracks } from "../tools/lib/NativeAseqCallbackObjectPresentation.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");

function approxArray(actual, expected, eps = 1e-5) {
  assert.equal(actual.length, expected.length);
  for (let i = 0; i < actual.length; i += 1) {
    assert.ok(
      Math.abs(actual[i] - expected[i]) <= eps,
      `index ${i}: ${actual[i]} != ${expected[i]}`,
    );
  }
}

test("native hand and finger bone constants match Dreamcast 1ST_READ.BIN layout", () => {
  assert.equal(NATIVE_HAND_CONTROLLER_IDS.leftWrist, 12);
  assert.equal(NATIVE_HAND_CONTROLLER_IDS.rightWrist, 18);
  assert.equal(NATIVE_BODY_HAND_RENDER_KEYS.left, -66);
  assert.equal(NATIVE_BODY_HAND_RENDER_KEYS.right, -65);
  assert.equal(nativeControllerIdForHandSide("left"), 12);
  assert.equal(nativeControllerIdForHandSide("right"), 18);
  assert.equal(nativeBodyRenderKeyForHandSide("left"), -66);
  assert.equal(nativeBodyRenderKeyForHandSide("right"), -65);
  assert.equal(nativeHandSideForControllerId(12), "left");
  assert.equal(nativeHandSideForControllerId(18), "right");
  assert.equal(nativeHandSideForControllerId(0), null);

  assert.deepEqual(NATIVE_BODY_FINGER_RENDER_KEYS.right.thumb, [25, 26]);
  assert.deepEqual(NATIVE_BODY_FINGER_RENDER_KEYS.right.index, [28, 29]);
  assert.deepEqual(NATIVE_BODY_FINGER_RENDER_KEYS.right.fingers, [31, 32]);
  assert.deepEqual(NATIVE_BODY_FINGER_RENDER_KEYS.left.thumb, [40, 41]);
  assert.deepEqual(NATIVE_BODY_FINGER_RENDER_KEYS.left.index, [43, 44]);
  assert.deepEqual(NATIVE_BODY_FINGER_RENDER_KEYS.left.fingers, [46, 47]);

  assert.equal(NATIVE_DETAILED_HAND_FINGER_BONES.slotOrder.length, 19);
  assert.deepEqual(NATIVE_DETAILED_HAND_FINGER_BONES.thumb, [31, 30, 29]);
  assert.deepEqual(NATIVE_DETAILED_HAND_FINGER_BONES.index, [35, 34, 33, 32]);
  assert.deepEqual(NATIVE_DETAILED_HAND_FINGER_BONES.middle, [39, 38, 37, 36]);
  assert.deepEqual(NATIVE_DETAILED_HAND_FINGER_BONES.ring, [43, 42, 41, 40]);
  assert.deepEqual(NATIVE_DETAILED_HAND_FINGER_BONES.pinky, [47, 46, 45, 44]);
});

test("same-frame attachment switches collapse deterministically in source order", () => {
  const compiled = compileNativeAseqAttachedObjects({
    MALS: {
      browserFilename: "MALS509G.CHRM",
      attachments: [
        { activitySlot: 3, frame: 580, parentActorTag: "AKIR", controlId: 18, translation: [0.0871, 0.0302, -0.0924], rotationRaw: [29527, 43165, 51901], callFileOffset: "0x895ae" },
        { activitySlot: 3, frame: 700, action: "detach", callFileOffset: "0x89690" },
        { activitySlot: 3, frame: 700, parentActorTag: "AKIR", controlId: 12, translation: [0.1491, 0.0812, -0.0234], rotationRaw: [10434, 36796, 925], callFileOffset: "0x896ba" },
        { activitySlot: 3, frame: 1160, action: "detach", callFileOffset: "0x89800" },
      ],
    },
  }, [{ slot: 3, activityId: "DJHN/SEQDATA3.AUTH" }]);

  const cues = compiled.MALS.attachments;
  assert.equal(cues.length, 3);
  assert.equal(cues[0].frame, 580);
  assert.equal(cues[0].controlId, 18);
  assert.equal(cues[1].frame, 700);
  assert.equal(cues[1].controlId, 12);
  assert.deepEqual(cues[1].switchedFrom, [{ action: "detach", callFileOffset: "0x89690" }]);
  assert.equal(cues[2].frame, 1160);
  assert.equal(cues[2].action, "detach");

  const collapsed = resolveSameFrameAttachmentSwitches([
    { activityId: "shot", frame: 10, parentActorTag: "AKIR", controlId: 18 },
    { activityId: "shot", frame: 10, action: "detach" },
  ]);
  assert.equal(collapsed.length, 1);
  assert.equal(collapsed[0].action, "detach");
  assert.equal(collapsed[0].switchedFrom[0].controlId, 18);
});

test("extractNativePropAttachmentTracks recovers CATA1 kitten-food hand switches from disc data", (t) => {
  const mapPath = path.join(ROOT, "extracted_files/data/SCENE/01/JU00/MAPINFO.BIN");
  const irPath = path.join(ROOT, "tools/evidence/cata1-seqdata1-native-callback-ir.json");
  if (!fs.existsSync(mapPath) || !fs.existsSync(irPath)) {
    t.skip("extracted Disc 1 JU00 MAPINFO.BIN or CATA1 IR not present");
    return;
  }
  const bytes = fs.readFileSync(mapPath);
  const ir = JSON.parse(fs.readFileSync(irPath, "utf8"));
  const tracks = extractNativePropAttachmentTracks({
    bytes,
    callbackFunction: Number.parseInt(ir.function.id, 16),
    nativeFunction: ir.function,
    durationFrames: 300,
    activitySlot: 0,
  });

  for (const [tag, rightZ, leftZ] of [["NBO1", -0.03, 0.03], ["NBO2", -0.02, -0.02], ["NBO3", -0.01, -0.01]]) {
    const track = tracks[tag];
    assert.ok(track, `missing ${tag} track`);
    assert.equal(track.attachments.length, 3);
    assert.equal(track.attachments[0].frame, 1);
    assert.equal(track.attachments[0].controlId, 18);
    assert.equal(track.attachments[0].handSide, "right");
    assert.ok(Math.abs(track.attachments[0].translation[2] - rightZ) < 1e-4);

    assert.equal(track.attachments[1].frame, 140);
    assert.equal(track.attachments[1].controlId, 12);
    assert.equal(track.attachments[1].handSide, "left");
    assert.ok(Math.abs(track.attachments[1].translation[2] - leftZ) < 1e-4);

    assert.equal(track.attachments[2].frame, 270);
    assert.equal(track.attachments[2].action, "detach");

    assert.deepEqual(track.switchFrames, [{
      frame: 140,
      fromParent: "AKIR",
      fromControlId: 18,
      toParent: "AKIR",
      toControlId: 12,
    }]);
  }
});

test("extractNativePropAttachmentTracks collapses DJHN letter same-frame switches from disc data", (t) => {
  const mapPath = path.join(ROOT, "extracted_files/data/SCENE/01/D000/MAPINFO.BIN");
  const irPath = path.join(ROOT, "tools/evidence/djhn-seqdata3-native-callback-ir.json");
  if (!fs.existsSync(mapPath) || !fs.existsSync(irPath)) {
    t.skip("extracted Disc 1 D000 MAPINFO.BIN or DJHN IR not present");
    return;
  }
  const bytes = fs.readFileSync(mapPath);
  const ir = JSON.parse(fs.readFileSync(irPath, "utf8"));
  const tracks = extractNativePropAttachmentTracks({
    bytes,
    callbackFunction: Number.parseInt(ir.function.id, 16),
    nativeFunction: ir.function,
    durationFrames: 1200,
    activitySlot: 3,
    objectTags: ["MALS"],
  });

  assert.ok(tracks.MALS);
  const frames = tracks.MALS.attachments.map(cue => cue.frame);
  assert.equal(new Set(frames).size, frames.length, "same-frame transitions must be collapsed");
  assert.equal(tracks.MALS.attachments[0].controlId, 18);
  assert.equal(tracks.MALS.attachments[0].handSide, "right");
});

test("runtime binds props by renderKey, handCorrection, and detailed HM bone, and restores on detach/cancel", async () => {
  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  try {
    const parentRoot = new BABYLON.TransformNode("actor-render-root", scene);
    const propWorld = new BABYLON.TransformNode("world-parent", scene);
    const prop = new BABYLON.TransformNode("bento-prop", scene);
    prop._filename = "BENTO.MT5";
    prop.parent = propWorld;
    prop.position.set(4, 5, 6);

    const fingerMatrix = Mt5Loader.rowTranslation(0.25, 1.1, -0.15);
    const wristMatrix = Mt5Loader.rowTranslation(0.1, 1.0, 0.2);

    const runtime = new NativeAseqAttachedObjectRuntime({
      definitions: {
        BNT1: {
          browserFilename: "BENTO.MT5",
          attachments: [
            {
              activityId: "act-1",
              frame: 0,
              parentActorTag: "AKIR",
              renderKey: 28,
              translation: [0.092, 0.013, -0.005],
              rotationRaw: [59528, 11829, 7462],
              handCorrection: NATIVE_TELM_HAND_CORRECTION,
            },
            {
              activityId: "act-1",
              frame: 50,
              parentActorTag: "AKIR",
              controlId: 12,
              translation: [0.084, 0.035, 0.001],
              rotationRaw: [0, 50972, 14377],
            },
            {
              activityId: "act-1",
              frame: 100,
              action: "detach",
            },
          ],
        },
      },
      resolveActor: () => ({
        root: parentRoot,
        model: {
          renderRoot: parentRoot,
          latestControllerFamily: { nodes: [{ index: 0, type: 12 }] },
          latestControllerMatrices: [wristMatrix],
          latestRetargetedRoutes: new Map([[28, fingerMatrix]]),
        },
      }),
    });

    await runtime.load([prop]);
    assert.equal(runtime.beginActivity({ activityId: "act-1" }), 3);

    // Frame 0: bound to body finger renderKey 28 with handCorrection
    assert.equal(runtime.update(0), true);
    assert.equal(prop.isEnabled(), true);
    assert.equal(prop.parent, parentRoot);
    const expectedFrame0 = scheduledBrowserAttachedObjectMatrix(
      composeNativePropAttachmentMatrix({
        parentMatrix: fingerMatrix,
        translation: [0.092, 0.013, -0.005],
        rotationRaw: [59528, 11829, 7462],
        handCorrection: NATIVE_TELM_HAND_CORRECTION,
      }),
    );
    approxArray(Array.from(prop.computeWorldMatrix(true).asArray()), expectedFrame0, 1e-4);

    // Frame 50: switched to left wrist MOMT controller 12
    assert.equal(runtime.update(50), true);
    const expectedFrame50 = scheduledBrowserAttachedObjectMatrix(
      composeNativePropAttachmentMatrix({
        parentMatrix: wristMatrix,
        translation: [0.084, 0.035, 0.001],
        rotationRaw: [0, 50972, 14377],
      }),
    );
    approxArray(Array.from(prop.computeWorldMatrix(true).asArray()), expectedFrame50, 1e-4);

    // Frame 100: mid-activity detach restores standalone prop parent and disables it
    assert.equal(runtime.update(100), true);
    assert.equal(prop.isEnabled(), false);
    assert.equal(prop.parent, propWorld);

    // Seek back to attached frame then cancel via endActivity(): exact pre-cutscene state restored
    assert.equal(runtime.update(50), true);
    assert.equal(prop.parent, parentRoot);
    assert.equal(runtime.endActivity(), true);
    assert.equal(prop.parent, propWorld);
    assert.equal(prop.isEnabled(), false);
    assert.deepEqual(prop.position.asArray(), [4, 5, 6]);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test("runtime binds props to detailed 71-bone HM rig finger bone and cleans up on cancel", async (t) => {
  const candidates = [
    path.join(ROOT, "play/assets/introduction/op00/hands/YKB_HM.BIN"),
    path.join(ROOT, "extracted_files/data/SCENE/01/MODEL/HAND/YKB_HM.BIN"),
  ];
  const rigPath = candidates.find(candidate => fs.existsSync(candidate));
  if (!rigPath) {
    t.skip("YKB_HM.BIN not present");
    return;
  }
  const rig = parseNativeHandRig(fs.readFileSync(rigPath));
  const pose = new Int32Array(NATIVE_HAND_BONE_COUNT * 3);
  pose[35 * 3 + 2] = 4096; // curl index bone 35

  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  try {
    const parentRoot = new BABYLON.TransformNode("ryo-render-root", scene);
    const letter = new BABYLON.TransformNode("letter", scene);
    letter._filename = "LETTER.MT5";
    const wristMatrix = Mt5Loader.rowTranslation(0.2, 1.2, 0.1);
    const componentRotationRaw = [0, 2048, 0];

    const runtime = new NativeAseqAttachedObjectRuntime({
      definitions: {
        TEGS: {
          browserFilename: "LETTER.MT5",
          attachments: [{
            activityId: "letter-shot",
            frame: 0,
            parentActorTag: "AKIR",
            handSide: "right",
            handBoneId: 35,
            translation: [0.02, 0, -0.01],
            rotationRaw: [0, 0, 0],
          }],
        },
      },
      resolveActor: () => ({
        root: parentRoot,
        detailedHands: {
          right: { rig, pose: { current: pose }, componentRotationRaw },
        },
        model: {
          renderRoot: parentRoot,
          latestControllerFamily: { nodes: [{ index: 0, type: 18 }] },
          latestControllerMatrices: [wristMatrix],
        },
      }),
    });

    await runtime.load([letter]);
    runtime.beginActivity({ activityId: "letter-shot" });
    assert.equal(runtime.update(0), true);
    assert.equal(letter.isEnabled(), true);
    assert.equal(letter.parent, parentRoot);

    const expectedBone = resolveNativeDetailedHandBoneMatrix({
      rig,
      pose,
      handSide: "right",
      boneId: 35,
      wristMatrix,
      componentRotationRaw,
    });
    const expectedWorld = scheduledBrowserAttachedObjectMatrix(
      composeNativePropAttachmentMatrix({
        parentMatrix: expectedBone,
        translation: [0.02, 0, -0.01],
        rotationRaw: [0, 0, 0],
      }),
    );
    approxArray(Array.from(letter.computeWorldMatrix(true).asArray()), expectedWorld, 1e-4);

    runtime.clear();
    assert.equal(letter.parent, null);
    assert.equal(letter.isEnabled(), false);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test("TELM adapter supports TEL0 payphone receivers alongside TEL_ and restores on cancel", () => {
  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  try {
    const actor = new BABYLON.TransformNode("ryo-render-root", scene);
    const payphone = new BABYLON.TransformNode("payphone", scene);
    const handset = new BABYLON.TransformNode("payphone-handset", scene);
    handset.parent = payphone;
    handset.position.set(0.1, 0.2, 0.3);
    payphone._mt5Nodes = [{ flag: 3, mesh: handset }];

    const adapter = createTelephoneReceiverBabylonAdapter({
      resolveObjectRoot: tag => tag === "TEL0" ? payphone : null,
      resolveActorControl: request => {
        assert.deepEqual(request, { actorCode: "AKIR", renderKey: -66 });
        return { root: actor, matrix: Mt5Loader.rowTranslation(0.5, 1.0, 0.2) };
      },
    });
    const binding = {
      objectTag: "TEL0",
      actorCode: "AKIR",
      bindingIndex: 3,
      objectRenderKey: 3,
      actorRenderKey: -66,
      handCorrection: NATIVE_TELM_HAND_CORRECTION,
      controllerTranslation: [-0.04, -0.01, 0.02],
      controllerRotationWords: [0x0000c000, 0x000004f6, 0x0000ec16],
    };
    const owner = { event: "payphone" };
    assert.equal(adapter.attach(binding, owner), true);
    assert.equal(handset.parent, actor);
    assert.equal(adapter.restoreActive(), true);
    assert.equal(handset.parent, payphone);
    assert.deepEqual(handset.position.asArray(), [0.1, 0.2, 0.3]);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});
