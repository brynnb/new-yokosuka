import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import * as BABYLON from "@babylonjs/core";

import { Mt7Loader } from "../src/Mt7Loader.js";
import {
  SHENMUE2_MT7_LEFT_WRIST_NODE_ID,
  SHENMUE2_MT7_RIGHT_WRIST_NODE_ID,
  Shenmue2Mt7HandPresentation,
  createShenmue2Mt7HandPresentation,
} from "../play/cutscenes/Shenmue2Mt7HandPresentation.js";
import {
  NativeCutscenePackageRuntime,
} from "../play/cutscenes/NativeCutscenePackageRuntime.js";
import {
  NativeAseqHandPresentation,
} from "../play/events/NativeAseqHandPresentation.js";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const RYO_BODY_PATH = path.join(
  REPO_ROOT,
  ".disc-work/shenmue2-disc1-models/models/S2DC_D1_AK00_MFW0_RYO_M.MT7",
);
const RYO_LEFT_HAND_PATH = "play/assets/shenmue2/opening-arrival/hands/RYO_TL.MT7";
const RYO_RIGHT_HAND_PATH = "play/assets/shenmue2/opening-arrival/hands/RYO_TR.MT7";
const JOP_LEFT_HAND_PATH = "play/assets/shenmue2/bag-theft/hands/JOP_TL.MT7";
const JOP_RIGHT_HAND_PATH = "play/assets/shenmue2/bag-theft/hands/JOP_TR.MT7";
const JOP_TEXTURES_PATH = "play/assets/shenmue2/bag-theft/hands/JOP_hands_textures.bin";

function readArrayBuffer(relativeOrAbsolutePath) {
  const fullPath = path.isAbsolute(relativeOrAbsolutePath)
    ? relativeOrAbsolutePath
    : path.join(REPO_ROOT, relativeOrAbsolutePath);
  const bytes = fs.readFileSync(fullPath);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

function loadMt7Model(scene, filePath, { gpuRig = true, merge = true } = {}) {
  const loader = new Mt7Loader(scene, gpuRig ? { characterRigSeamMode: "weld" } : {});
  const [renderRoot] = loader.load(readArrayBuffer(filePath), null, {
    sourceFilename: path.basename(filePath),
  });
  if (gpuRig && merge) loader.mergeCharacterGpuRigMeshes(renderRoot);
  return { loader, renderRoot };
}

function findWristTransform(renderRoot, wristId) {
  return renderRoot._mt7Nodes.find(
    (entry) => (entry.sourceNode.id & 0xffff) === wristId,
  )?.transform || null;
}

function maxMatrixDelta(a, b) {
  let maxDelta = 0;
  for (let i = 0; i < 16; i += 1) {
    const delta = Math.abs(a.m[i] - b.m[i]);
    if (delta > maxDelta) maxDelta = delta;
  }
  return maxDelta;
}

test("Shenmue2Mt7HandPresentation loads real RYO_TL/RYO_TR MDC7 hands, attaches to Ryo wrists, tracks motion, and restores cleanly (GPU-rigged merged & hierarchical)", async () => {
  assert.ok(fs.existsSync(RYO_BODY_PATH), "Disc 1 RYO_M.MT7 fixture must exist");
  assert.ok(fs.existsSync(path.join(REPO_ROOT, RYO_LEFT_HAND_PATH)), "RYO_TL.MT7 must exist");
  assert.ok(fs.existsSync(path.join(REPO_ROOT, RYO_RIGHT_HAND_PATH)), "RYO_TR.MT7 must exist");

  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  try {
    for (const mode of [
      { label: "gpu-rigged-merged", gpuRig: true, merge: true },
      { label: "transform-hierarchical", gpuRig: false, merge: false },
    ]) {
      const model = loadMt7Model(scene, RYO_BODY_PATH, {
        gpuRig: mode.gpuRig,
        merge: mode.merge,
      });
      const leftWrist = findWristTransform(model.renderRoot, SHENMUE2_MT7_LEFT_WRIST_NODE_ID);
      const rightWrist = findWristTransform(model.renderRoot, SHENMUE2_MT7_RIGHT_WRIST_NODE_ID);
      assert.ok(leftWrist, `${mode.label}: Ryo left wrist (0xffbf / -65) must exist`);
      assert.ok(rightWrist, `${mode.label}: Ryo right wrist (0xffbe / -66) must exist`);

      const initialBodyHandMeshes = mode.gpuRig
        ? []
        : [
            ...leftWrist.getChildMeshes(false),
            ...rightWrist.getChildMeshes(false),
          ];
      if (!mode.gpuRig) {
        assert.ok(
          initialBodyHandMeshes.length > 0,
          "transform-hierarchical Ryo should have separate low-poly body hand sub-meshes",
        );
        assert.ok(initialBodyHandMeshes.every((m) => m.isEnabled()));
      }

      const actorRecord = {
        actorCode: "RYO_",
        root: model.renderRoot,
        model,
      };
      const actors = {
        activeActor: (tag) => (String(tag).toUpperCase() === "RYO_" ? actorRecord : null),
      };

      const hands = createShenmue2Mt7HandPresentation({
        scene,
        actors,
        definitions: {
          RYO_: {
            handCode: "RYO",
            assetFormat: "MT7",
            left: {
              browserFilename: "RYO_TL.MT7",
              assetPath: RYO_LEFT_HAND_PATH,
            },
            right: {
              browserFilename: "RYO_TR.MT7",
              assetPath: RYO_RIGHT_HAND_PATH,
            },
          },
        },
        loadAsset: async (assetPath) => readArrayBuffer(assetPath),
      });

      // 1. Prepare loads both detailed hands with non-zero meshes/vertices, disabled until begin().
      assert.equal(await hands.prepare({ actors: ["RYO_", "UNCONFIGURED_ACTOR"] }), true);
      const entry = hands.entries.get("RYO_");
      assert.ok(entry, `${mode.label}: RYO_ entry should be prepared`);
      assert.ok(entry.left.meshCount > 0 && entry.left.vertexCount > 0, "RYO_TL must have non-zero meshes and vertices");
      assert.ok(entry.right.meshCount > 0 && entry.right.vertexCount > 0, "RYO_TR must have non-zero meshes and vertices");
      assert.equal(entry.left.root.isEnabled(), false);
      assert.equal(entry.right.root.isEnabled(), false);

      // 2. begin() enables and attaches detailed hands to left/right wrist nodes and gracefully skips unconfigured actors.
      const owner = { kind: "test-cutscene" };
      assert.equal(hands.begin(owner, ["RYO_", "SIN_", "UNKNOWN"]), true);
      assert.equal(entry.left.root.isEnabled(), true);
      assert.equal(entry.right.root.isEnabled(), true);
      assert.equal(entry.left.root.parent, leftWrist);
      assert.equal(entry.right.root.parent, rightWrist);

      // Verify clean wrist alignment (matching world matrix and root scale without artifacts).
      assert.ok(
        maxMatrixDelta(entry.left.root.getWorldMatrix(), leftWrist.getWorldMatrix()) < 1e-5,
        `${mode.label}: left hand world matrix should match left wrist`,
      );
      assert.ok(
        maxMatrixDelta(entry.right.root.getWorldMatrix(), rightWrist.getWorldMatrix()) < 1e-5,
        `${mode.label}: right hand world matrix should match right wrist`,
      );

      // Verify separate body hand sub-meshes are hidden in hierarchical mode, while merged GPU body meshes remain visible.
      if (!mode.gpuRig) {
        assert.ok(
          initialBodyHandMeshes.every((m) => !m.isEnabled()),
          "hierarchical low-poly body hand meshes should be hidden during begin()",
        );
      } else {
        const mergedMeshes = model.renderRoot._mt7CharacterGpuRig.skinnedMeshes;
        assert.ok(
          mergedMeshes.every((m) => m.isEnabled()),
          "merged GPU body meshes must stay enabled",
        );
      }

      // 3. apply() tracks live wrist motion transforms accurately after body movement and joint rotation.
      model.renderRoot.position.set(1.25, 0.5, -2.0);
      leftWrist.position.addInPlaceFromFloats(0.03, 0.04, -0.02);
      leftWrist.rotationQuaternion = BABYLON.Quaternion.RotationYawPitchRoll(0.4, -0.3, 0.2);
      rightWrist.position.addInPlaceFromFloats(-0.02, 0.05, 0.03);
      rightWrist.rotationQuaternion = BABYLON.Quaternion.RotationYawPitchRoll(-0.5, 0.25, -0.15);
      if (mode.gpuRig) {
        model.loader.updateCharacterGpuRig(model.renderRoot);
      }

      assert.equal(hands.apply(owner, { frame: 10, timeSeconds: 10 / 30 }), true);
      assert.ok(
        maxMatrixDelta(entry.left.root.getWorldMatrix(), leftWrist.getWorldMatrix()) < 1e-5,
        `${mode.label}: left hand must track moved wrist world matrix`,
      );
      assert.ok(
        maxMatrixDelta(entry.right.root.getWorldMatrix(), rightWrist.getWorldMatrix()) < 1e-5,
        `${mode.label}: right hand must track moved wrist world matrix`,
      );

      // Wrong owner is rejected cleanly.
      assert.equal(hands.apply({ kind: "other" }), false);
      assert.equal(hands.end({ kind: "other" }), false);

      // 4. end() disables, detaches, and restores body state cleanly.
      assert.equal(hands.end(owner), true);
      assert.equal(hands.active, null);
      assert.equal(entry.left.root.isEnabled(), false);
      assert.equal(entry.right.root.isEnabled(), false);
      assert.equal(entry.left.root.parent, null);
      assert.equal(entry.right.root.parent, null);
      if (!mode.gpuRig) {
        assert.ok(
          initialBodyHandMeshes.every((m) => m.isEnabled()),
          "hierarchical low-poly body hand meshes should be restored on end()",
        );
      }

      // 5. clear() releases cached entries and disposes hand roots cleanly.
      assert.equal(hands.clear(), true);
      assert.equal(hands.entries.size, 0);
      assert.equal(entry.left.root.isDisposed(), true);
      assert.equal(entry.right.root.isDisposed(), true);

      model.renderRoot.dispose(false, true);
      model.loader.clearCaches();
    }
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test("Shenmue2Mt7HandPresentation loads JOP_TL/JOP_TR with external textureAssetPath (JOP_hands_textures.bin)", async () => {
  assert.ok(fs.existsSync(path.join(REPO_ROOT, JOP_LEFT_HAND_PATH)), "JOP_TL.MT7 must exist");
  assert.ok(fs.existsSync(path.join(REPO_ROOT, JOP_RIGHT_HAND_PATH)), "JOP_TR.MT7 must exist");
  assert.ok(fs.existsSync(path.join(REPO_ROOT, JOP_TEXTURES_PATH)), "JOP_hands_textures.bin must exist");

  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  try {
    const hands = createShenmue2Mt7HandPresentation({
      scene,
      actors: { activeActor: () => null },
      definitions: {
        JOP_: {
          handCode: "JOP",
          assetFormat: "MT7",
          textureAssetPath: JOP_TEXTURES_PATH,
          left: { browserFilename: "JOP_TL.MT7", assetPath: JOP_LEFT_HAND_PATH },
          right: { browserFilename: "JOP_TR.MT7", assetPath: JOP_RIGHT_HAND_PATH },
        },
      },
      loadAsset: async (assetPath) => readArrayBuffer(assetPath),
    });

    assert.equal(await hands.prepare({ actors: ["JOP_"] }), true);
    const entry = hands.entries.get("JOP_");
    assert.ok(entry);
    assert.ok(entry.left.meshCount > 0 && entry.left.vertexCount > 0);
    assert.ok(entry.right.meshCount > 0 && entry.right.vertexCount > 0);
    assert.ok(entry.left.loader.textures.size > 0, "external texture pack should decode textures for JOP_TL");
    assert.ok(entry.right.loader.textures.size > 0, "external texture pack should decode textures for JOP_TR");

    // begin() gracefully skips when JOP_ actor is not active in scene.
    const owner = { kind: "test-jop" };
    assert.equal(hands.begin(owner, ["JOP_", "MISSING_"]), true);
    assert.equal(hands.active.hands.size, 0);
    assert.equal(hands.clear(), true);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test("NativeCutscenePackageRuntime wires Shenmue2Mt7HandPresentation only when isShenmue2 and presentation.handAssets is non-empty", () => {
  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  const camera = new BABYLON.FreeCamera("cam", BABYLON.Vector3.Zero(), scene);
  const domNode = () => ({
    hidden: false,
    textContent: "",
    innerHTML: "",
    style: {},
    setAttribute() {},
    removeAttribute() {},
    classList: { add() {}, remove() {}, toggle() {} },
    replaceChildren() {},
  });
  try {
    const baseManifest = {
      schema: "new-yokosuka-s2-aseq-activity-pack-v1",
      game: "s2",
      motionFormat: "s2-mot",
      actorTags: ["RYO_"],
      outputs: [{ path: "dummy.pks" }],
      activities: [{
        slot: 0,
        activityId: "act0",
        assetPath: "dummy.pks",
        primaryPointer: 0,
        secondaryPointer: 0,
      }],
    };
    const s1Manifest = JSON.parse(
      fs.readFileSync(path.join(REPO_ROOT, "play/assets/dobuita/drauth/manifest.json"), "utf8"),
    );
    const commonDeps = {
      scene,
      camera,
      getPlayerModel: () => null,
      syncPlayerTransform: () => {},
      scheduledActors: {
        prepareActivityActors: async () => true,
        activityActor: () => null,
        beginActivityActors: () => [],
        endActivityActors: () => true,
      },
      motionRuntime: { applyActivitySequence: () => true },
      audioPreferences: {
        getState: () => ({ masterMuted: false, effectsMuted: false }),
        subscribe: () => () => {},
      },
      dialogueAudio: { attach: () => {}, detach: () => {} },
      dialogueDom: {
        root: domNode(),
        speaker: domNode(),
        sourceText: domNode(),
        japaneseText: domNode(),
        options: domNode(),
      },
      musicControls: {
        playTemporaryTrack: () => false,
        setPlaybackPaused: () => true,
        stopTemporaryTrack: () => true,
      },
      fetchArrayBuffer: async () => new ArrayBuffer(0),
      onComplete: () => {},
      onStopped: () => {},
    };

    const s2WithHands = new NativeCutscenePackageRuntime({
      ...commonDeps,
      definition: {
        id: "s2-hands-test",
        worldId: "s2ar01",
        game: "s2",
        motionFormat: "s2-mot",
        actorDefinitions: [],
        actorTags: ["RYO_"],
        actors: { playerActorCode: null, requirePlayer: false },
        assets: {
          "dummy.pks": "/dummy.pks",
          [RYO_LEFT_HAND_PATH]: `/${RYO_LEFT_HAND_PATH}`,
          [RYO_RIGHT_HAND_PATH]: `/${RYO_RIGHT_HAND_PATH}`,
        },
        presentation: {
          handAssets: {
            RYO_: {
              handCode: "RYO",
              left: { browserFilename: "RYO_TL.MT7", assetPath: RYO_LEFT_HAND_PATH },
              right: { browserFilename: "RYO_TR.MT7", assetPath: RYO_RIGHT_HAND_PATH },
            },
          },
        },
        playback: { game: "s2", motionFormat: "s2-mot", manifest: baseManifest },
      },
    });
    assert.ok(
      s2WithHands.hands instanceof Shenmue2Mt7HandPresentation,
      "S2 package with handAssets should wire Shenmue2Mt7HandPresentation",
    );
    s2WithHands.dispose();

    const s2WithoutHands = new NativeCutscenePackageRuntime({
      ...commonDeps,
      definition: {
        id: "s2-no-hands-test",
        worldId: "s2ar01",
        game: "s2",
        motionFormat: "s2-mot",
        actorDefinitions: [],
        actorTags: ["RYO_"],
        actors: { playerActorCode: null, requirePlayer: false },
        assets: { "dummy.pks": "/dummy.pks" },
        presentation: {},
        playback: { game: "s2", motionFormat: "s2-mot", manifest: baseManifest },
      },
    });
    assert.equal(s2WithoutHands.hands, null, "S2 package without handAssets should leave hands null");
    s2WithoutHands.dispose();

    const s1WithHands = new NativeCutscenePackageRuntime({
      ...commonDeps,
      definition: {
        id: "s1-hands-test",
        worldId: "dobuita",
        actorDefinitions: [],
        actorTags: ["AKIR"],
        actors: { playerActorCode: null, requirePlayer: false },
        assets: { "play/assets/test/SEQDATA0.AUTH": "/dummy.auth" },
        presentation: {
          handAssets: {
            AKIR: { mode: "body-only" },
          },
        },
        playback: { manifest: s1Manifest },
      },
    });
    assert.ok(
      s1WithHands.hands instanceof NativeAseqHandPresentation,
      "S1 package with handAssets must preserve NativeAseqHandPresentation",
    );
    s1WithHands.dispose();
  } finally {
    camera.dispose();
    scene.dispose();
    engine.dispose();
  }
});
