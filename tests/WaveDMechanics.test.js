import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import * as BABYLON from "@babylonjs/core";

import { loadNativeCharacterModel } from "../play/characters/NativeCharacterModelLoader.js";
import { createNativeAseqFacialPresentation } from "../play/events/NativeAseqFacialPresentation.js";
import { createNativeAseqHandPresentation } from "../play/events/NativeAseqHandPresentation.js";
import {
  NATIVE_OSAG_ARTICULATED_SURFACE_NODE_TYPE,
  nativeSecondaryMotionProfile,
} from "../play/characters/NativeSecondaryMotionProfiles.js";
import {
  applyNpcControllerFamily,
  npcControllerFamilyForMotion,
} from "../play/characters/NpcControllerFamilies.js";
import { parseNativeHandMotionArchive } from "../src/NativeHandMotion.js";
import { Mt5Loader } from "../src/Mt5Loader.js";

const buf = p => {
  const b = fs.readFileSync(p);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};

test("facial presentation accepts selector === -1 reset and 0x0075 face-record-param", async () => {
  const manifest = JSON.parse(fs.readFileSync("play/assets/cutscenes/native-faces/manifest.generated.json", "utf8"));
  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  try {
    const body = "play/assets/characters/KOT_L.CHRM";
    const model = await loadNativeCharacterModel({ scene, modelBuffer: buf(body), sourceFilename: body });
    const root = new BABYLON.TransformNode("actor_OISI", scene);
    model.renderRoot.parent = root;
    const faces = createNativeAseqFacialPresentation({
      scene,
      actors: { activeActor: () => ({ actorCode: "OISI", model, root }), componentWorldPosition: () => null },
      definitions: { OISI: manifest.facialAssets.OISI },
      loadAsset: buf,
    });
    await faces.prepare({ actors: ["OISI"] });
    const owner = {};
    assert.equal(faces.begin(owner, ["OISI"]), true);
    assert.equal(faces.play(owner, {
      name: "face-clip",
      actorTag: "OISI",
      clipGroup: 0,
      selector: -1,
      durationNativeTicks: 4,
    }), true);
    assert.equal(faces.play(owner, {
      name: "face-record-param",
      actorTag: "OISI",
      poseGroup: 1,
      durationNativeTicks: 4,
    }), true);
    assert.equal(faces.apply(owner, { frame: 4 }), true);
    assert.equal(faces.end(owner), true);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test("HNDM 0x00e9 controls support pause, resume, loop, reverse, speed, and blend", async () => {
  const inventory = JSON.parse(fs.readFileSync("play/assets/introduction/op00/asset-inventory.generated.json", "utf8"));
  const bunkado = JSON.parse(fs.readFileSync("play/assets/dobuita/bunkado-handguard/manifest.json", "utf8"));
  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  try {
    const loader = new Mt5Loader(scene, { characterRigMode: "gpu", characterRigSeamMode: "weld", mirrorCharacterX: true });
    const [renderRoot] = await loader.load(buf("play/assets/characters/KOT_L.CHRM"));
    loader.mergeCharacterGpuRigMeshes(renderRoot, { preserveRenderKeySubtrees: [-66, -65] });
    loader.applyCharacterRigWorldMatrices(renderRoot, null);
    const actorModel = { renderRoot, loader, modelCode: "KOT_L" };
    const hands = createNativeAseqHandPresentation({
      scene,
      actors: { activeActor: () => ({ model: actorModel }) },
      definitions: bunkado.handAssets,
      handMotionArchives: bunkado.handMotionArchives,
      loadAsset: buf,
    });
    await hands.prepare({ actors: ["OISI"] });
    const owner = {};
    assert.equal(hands.begin(owner, ["OISI"]), true);
    assert.equal(hands.play(owner, {
      name: "hand-motion",
      actorTag: "OISI",
      side: "left",
      motionSelector: 10002,
      startFrame: 0,
      endFrame: 20,
      speed: 2,
      flags: 0x01, // loop
      transitionDuration: 4,
    }), true);
    const leftSide = hands.active.hands.get("OISI").sides.left.side;
    assert.equal(leftSide.motion.loop, true);
    assert.equal(leftSide.motion.blendTotal, 4);
    assert.equal(hands.apply(owner), true);
    assert.equal(leftSide.motion.frame, 2);
    // Pause via 0x00e9 mode 0
    assert.equal(hands.play(owner, { name: "hand-motion-control", actorTag: "OISI", side: "left", mode: 0, paused: true }), true);
    assert.equal(hands.apply(owner), true);
    assert.equal(leftSide.motion.frame, 2);
    // Resume + reverse + speed change via 0x00e9
    assert.equal(hands.play(owner, { name: "hand-motion-control", actorTag: "OISI", side: "left", mode: 0, paused: false, reverse: true }), true);
    assert.equal(hands.play(owner, { name: "hand-motion-control", actorTag: "OISI", side: "left", mode: 1, speed: 3 }), true);
    assert.equal(hands.apply(owner), true);
    assert.equal(leftSide.motion.frame, 19); // wrapped in reverse from 2 - 3 = -1 + 20 = 19
    assert.equal(hands.end(owner), true);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test("Shenhua SIN_M enables OSAG 0x81 and controller families 17 & 20 map non-humanoid routes", () => {
  const sinProfile = nativeSecondaryMotionProfile({
    modelCode: "SIN_M",
    nodeType: NATIVE_OSAG_ARTICULATED_SURFACE_NODE_TYPE,
  });
  assert.ok(sinProfile, "SIN_M should resolve a non-null 0x81 OSAG profile");

  for (const familyIndex of [17, 20]) {
    const family = npcControllerFamilyForMotion(null, { controllerFamilyIndex: familyIndex });
    assert.ok(family, `controller family ${familyIndex} exists`);
    const canonical = family.nodes.map((node, index) => ({ index, type: node.type }));
    const result = applyNpcControllerFamily(canonical, new Map(), family);
    assert.ok(result.renderMatrixByKey.size > 0, `family ${familyIndex} populates non-humanoid render routes`);
  }
});
