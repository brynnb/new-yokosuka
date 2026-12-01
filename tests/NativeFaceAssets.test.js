import goroGuard from "../play/assets/harbor/goro-guard-distraction/manifest.json" with { type: "json" };
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import test from "node:test";
import * as BABYLON from "@babylonjs/core";

import {
  createNativeAseqFacialPresentation,
} from "../play/events/NativeAseqFacialPresentation.js";
import { Mt5Loader } from "../src/Mt5Loader.js";
import { loadNativeCharacterModel } from "../play/characters/NativeCharacterModelLoader.js";
import { integrateBodyFaceSurface, restoreBodyFaceSurface } from "../src/FaceSurfaceIntegration.js";
import { integrateDetailedSurface } from "../src/NativeSurfaceOwnership.js";
import {
  nativeTalkActorPoses,
  parseNativeTalkPoseAsset,
} from "../src/NativeTalkPoses.js";

const manifest = JSON.parse(fs.readFileSync(
  "play/assets/cutscenes/native-faces/manifest.generated.json",
  "utf8",
));
const audio = JSON.parse(fs.readFileSync(
  "public/audio/world/drauth/manifest.json",
  "utf8",
));
const ybhnAudio = JSON.parse(fs.readFileSync(
  "public/audio/world/ybhn/manifest.json",
  "utf8",
));
const bebfAudio = JSON.parse(fs.readFileSync(
  "public/audio/world/bebf/manifest.json",
  "utf8",
));
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");

function arrayBuffer(filename) {
  const value = fs.readFileSync(filename);
  return value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength);
}

test("every declared native face has exact presentation assets", () => {
  assert.equal(manifest.schema, "new-yokosuka-native-face-pack-v1");
  const voicedActors = [...new Set(
    [...audio.voices, ...ybhnAudio.voices].map(record => record.speakerId),
  )].sort();
  assert.deepEqual(
    voicedActors.filter(actorTag => !Object.hasOwn(manifest.facialAssets, actorTag)),
    [],
  );

  const posePaths = new Set();
  for (const [actorTag, face] of Object.entries(manifest.facialAssets)) {
    assert.equal(face.actorTag, actorTag);
    assert.equal(face.attachmentRenderKey, -67);
    assert.equal(face.faceRootRenderKey, 3);
    assert.deepEqual(face.eyeRenderKeys, [77, 78]);
    assert.equal(face.poses.actorTag, actorTag);
    for (const asset of [face.model, face.table, face.poses]) {
      const bytes = fs.readFileSync(asset.path);
      assert.equal(bytes.length, asset.byteLength);
      assert.equal(sha256(bytes), asset.sha256);
    }
    posePaths.add(face.poses.path);
  }
  for (const [actorTag, face] of Object.entries(manifest.facialAssets)) {
    const poseAsset = parseNativeTalkPoseAsset(
      fs.readFileSync(face.poses.path),
    );
    const poses = nativeTalkActorPoses(
      poseAsset,
      actorTag,
      face.table.sha256,
    );
    assert.equal(poses.upperPoses.length, 80);
    assert.equal(poses.mouthPoses.length, 80);
  }
  assert.equal(posePaths.size, 4);
});

test("Story faces fit their exact prepared bodies and restore the body on release", async () => {
  const engine = new BABYLON.NullEngine();
  try {
    for (const [tag, definition, body, audioPath] of [
      ["KISY", manifest.facialAssets.KISY, "play/assets/harbor/master-chen/KIS_M.CHRM", "public/audio/world/master-chen/manifest.json"],
      ["TAIJ", manifest.facialAssets.TAIJ, "play/assets/harbor/master-chen/SYU_M.CHRM", "public/audio/world/master-chen/manifest.json"],
      ["JIMY", manifest.facialAssets.JIMY, "play/assets/characters/JIM_M.CHRM", "public/audio/world/jimmy-caught/manifest.json"],
      ["HORS", manifest.facialAssets.HORS, "play/assets/characters/TAT_M.CHRM", "public/audio/world/tattoo-introduction/manifest.json"],
      ["HRSK", manifest.facialVariants.NZM_M, "play/assets/harbor/nozomi-home/NZM_M.CHRM", "public/audio/world/nozomi-home/manifest.json"],
      ["GORO", goroGuard.facialAssets.GORO, goroGuard.packageActors.GORO.assetPath, "public/audio/world/goro-guard-distraction/manifest.json"],
    ]) {
      const scene = new BABYLON.Scene(engine);
      try {
        const model = await loadNativeCharacterModel({ scene,
          modelBuffer: arrayBuffer(body), sourceFilename: body });
        const root = new BABYLON.TransformNode(`actor_${tag}`, scene);
        model.renderRoot.parent = root;
        const originalIndices = new Map(model.renderRoot.getChildMeshes(false)
          .filter(mesh => mesh.getTotalIndices()).map(mesh => [mesh, Array.from(mesh.getIndices())]));
        const faces = createNativeAseqFacialPresentation({ scene,
          actors: { activeActor: actor => actor === tag ? { actorCode: tag, root, model } : null,
            componentWorldPosition: () => null },
          definitions: { [tag]: definition }, loadAsset: arrayBuffer });
        await faces.prepare({ actors: [tag] });
        const owner = {};
        assert.equal(faces.begin(owner, [tag]), true);
        const active = faces.active.faces.get(tag);
        assert.ok(active.surfaceIntegration.boundExternalParentVertexCount > 0, `${tag}: authored neck seam`);
        assert.ok(active.surfaceIntegration.removedTriangleCount > 0, `${tag}: replace coarse face`);
        const voice = JSON.parse(fs.readFileSync(audioPath)).voices.find(v => v.speakerId === tag && v.lipSync);
        assert.ok(voice, `${tag}: original SRF voice cues`);
        const states = new Set();
        for (let frame = 0; frame < 60; frame++) {
          faces.apply(owner, { frame, voiceCues: new Map([[tag, {
            command: { name: "voice", audio: voice }, positionSeconds: frame / 30,
          }]]) });
          states.add(JSON.stringify(active.entry.primaryMeshes.flatMap(mesh => Array.from(mesh.getVerticesData("position")))));
        }
        assert.ok(states.size > 1, `${tag}: speech deforms its own face`);
        assert.equal(faces.end(owner), true);
        for (const [mesh, indices] of originalIndices) assert.deepEqual(Array.from(mesh.getIndices()), indices, `${tag}: cleanup restores body`);
        assert.equal(faces.begin(owner, [tag]), true, `${tag}: reacquire after release`);
        assert.equal(faces.end(owner), true);
        faces.clear();
      } finally { scene.dispose(); }
    }
  } finally { engine.dispose(); }
});

test("named native face variants preserve authored actor identity", () => {
  const face = manifest.facialVariants.JKB;
  assert.equal(face.actorTag, "JAKR");
  assert.equal(face.bodyModelCode, "JKB_M");
  assert.equal(face.faceCode, "JKB");
  for (const asset of [face.model, face.table, face.poses]) {
    const bytes = fs.readFileSync(asset.path);
    assert.equal(bytes.length, asset.byteLength);
    assert.equal(sha256(bytes), asset.sha256);
  }
  const poseAsset = parseNativeTalkPoseAsset(fs.readFileSync(face.poses.path));
  const poses = nativeTalkActorPoses(poseAsset, "JAKR", face.table.sha256);
  assert.equal(poses.upperPoses.length, 80);
  assert.equal(poses.mouthPoses.length, 80);
  assert.notEqual(face.model.sha256, manifest.facialAssets.JAKR.model.sha256);
});

test("packaged Dobuita detailed faces apply each actor's authored speech poses", async () => {
  const engine = new BABYLON.NullEngine({
    renderWidth: 64,
    renderHeight: 64,
    textureSize: 64,
  });
  const scene = new BABYLON.Scene(engine);
  try {
    for (const [actorTag, bodyModelCode] of [
      ["SMTH", "GIB_M"],
      ["TONY", "GIJ_M"],
    ]) {
      const bodyLoader = new Mt5Loader(scene, {
        backFaceCulling: false,
        mirrorCharacterX: true,
        nativeTwiddledRectUV: true,
        textureAddressMode: "clamp",
        characterRigMode: "gpu",
        characterRigSeamMode: "weld",
        materialSideOrientation: null,
      });
      const [renderRoot] = await bodyLoader.load(
        arrayBuffer(`play/assets/characters/${bodyModelCode}.CHRM`),
        null,
        { sourceFilename: `${bodyModelCode}.CHRM` },
      );
      bodyLoader.invalidateCharacterRigSourceBounds(renderRoot);
      bodyLoader.mergeCharacterGpuRigMeshes(renderRoot, {
        preserveRenderKeySubtrees: [-0x43, -0x42, -0x41],
      });
      bodyLoader.applyCharacterRigWorldMatrices(renderRoot, null);

      const root = new BABYLON.TransformNode(`actor_${actorTag}`, scene);
      renderRoot.parent = root;
      const model = {
        loader: bodyLoader,
        root,
        renderRoot,
        modelCode: bodyModelCode,
      };
      const faces = createNativeAseqFacialPresentation({
        scene,
        actors: {
          activeActor: value => value === actorTag
            ? { actorCode: actorTag, root, model }
            : null,
          componentWorldPosition: () => null,
        },
        definitions: { [actorTag]: manifest.facialAssets[actorTag] },
        loadAsset: filename => arrayBuffer(filename),
      });
      await faces.prepare({ actors: [actorTag] });

      const owner = {};
      assert.equal(faces.begin(owner, [actorTag]), true);
      assert.equal(faces.apply(owner, { frame: 0 }), true);
      const primaryMesh = faces.entries.get(actorTag).primaryMeshes[0];
      const neutral = Array.from(primaryMesh.getVerticesData(
        BABYLON.VertexBuffer.PositionKind,
      ));
      const voice = audio.voices.find(record => (
        record.speakerId === actorTag
      ));
      assert.ok(voice?.lipSync, actorTag);
      const voiceCues = new Map([[actorTag, {
        command: { name: "voice", audio: voice }, positionSeconds: 4 / 30,
      }]]);
      assert.equal(faces.apply(owner, { frame: 4, voiceCues }), true);
      const speaking = Array.from(primaryMesh.getVerticesData(
        BABYLON.VertexBuffer.PositionKind,
      ));
      assert.notDeepEqual(speaking, neutral, actorTag);
      const integration = faces.active.faces.get(actorTag).surfaceIntegration;
      assert.ok(integration.removedTriangleCount > 0, actorTag);
      assert.equal(integration.removedTriangleCount, 294, actorTag);
      assert.equal(integration.retainedTriangleCount, 0, actorTag);
      assert.equal(integration.boundExternalParentVertexCount, 10, actorTag);
      assert.equal(faces.end(owner), true);
    }
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test("signed FACE replacement removes coarse Yamagishi skin and mouth, not hair or parent neck", async () => {
  const engine = new BABYLON.NullEngine();
  try {
    for (const characterRigMode of ["gpu", "baked"]) {
      const scene = new BABYLON.Scene(engine);
      try {
        const definition = manifest.facialAssets.YAMA;
        const bodyLoader = new Mt5Loader(scene, { characterRigMode, mirrorCharacterX: true });
        const faceLoader = new Mt5Loader(scene, {
          characterRigMode: "gpu", mirrorCharacterX: true, respectStripWindingSign: true,
        });
        const [bodyRoot] = await bodyLoader.load(arrayBuffer("play/assets/characters/YMG_L.CHRM"), null);
        const [faceRoot] = await faceLoader.load(arrayBuffer(definition.model.path), null);
        const key = node => (node.flag << 16) >> 16;
        const bodyFaceNode = bodyRoot._mt5Nodes.find(n => key(n) === -67 && n.model);
        const nodes = new Map(bodyRoot._mt5Nodes.map(n => [n.addr, n]));
        const originals = new Map(bodyRoot.getChildMeshes(false)
          .filter(m => m.getTotalIndices()).map(m => [m, Array.from(m.getIndices())]));
        const integration = integrateBodyFaceSurface({
          bodyModelRoot: bodyRoot, bodyFaceNode, bodyLoader, faceRoot, faceLoader,
          faceAttachmentNode: faceRoot._mt5Nodes.find(n => key(n) === 3 && n.model),
          faceEyeNodes: faceRoot._mt5Nodes.filter(n => [77, 78].includes(key(n))),
        });
        assert.equal(integration.boundExternalParentVertexCount, 8);
        assert.equal(integration.removedTriangleCount, 214);
        assert.equal(integration.retainedTriangleCount, 112);
        let replaced = 0;
        let parentMeshes = 0;
        for (const [mesh, original] of originals) {
          const node = nodes.get(mesh._mt5NodeAddress);
          if (node === bodyFaceNode || (key(node) === -68 && node.parentAddr === bodyFaceNode.addr)) {
            assert.equal(mesh.getTotalIndices(), 0, `${characterRigMode}: old face/mouth`);
            replaced++;
          } else {
            // Includes hair, the parent/neck, and detached native mouth poses.
            assert.deepEqual(Array.from(mesh.getIndices()), original, `${characterRigMode}: unrelated surface`);
            if (node.addr === bodyFaceNode.parentAddr) parentMeshes++;
          }
        }
        assert.equal(replaced, 3);
        assert.ok(parentMeshes > 0, "the actual parent seam geometry was checked");
        restoreBodyFaceSurface(integration);
        for (const [mesh, original] of originals) {
          assert.deepEqual(Array.from(mesh.getIndices()), original, "cancel/end restores exact topology");
        }
      } finally { scene.dispose(); }
    }
  } finally { engine.dispose(); }
});

test("BEBF Shenhua FACE integrates with the exact canonical JOMO body", async () => {
  const engine = new BABYLON.NullEngine({
    renderWidth: 64,
    renderHeight: 64,
    textureSize: 64,
  });
  const scene = new BABYLON.Scene(engine);
  try {
    const bodyLoader = new Mt5Loader(scene, {
      backFaceCulling: false,
      mirrorCharacterX: true,
      nativeTwiddledRectUV: true,
      textureAddressMode: "clamp",
      characterRigMode: "gpu",
      characterRigSeamMode: "weld",
      materialSideOrientation: null,
    });
    const [renderRoot] = await bodyLoader.load(
      arrayBuffer("public/models/S3_JOMO_SIN_M.MT5"),
      null,
      { sourceFilename: "S3_JOMO_SIN_M.MT5" },
    );
    bodyLoader.invalidateCharacterRigSourceBounds(renderRoot);
    bodyLoader.mergeCharacterGpuRigMeshes(renderRoot, {
      preserveRenderKeySubtrees: [-0x43, -0x42, -0x41],
    });
    bodyLoader.applyCharacterRigWorldMatrices(renderRoot, null);
    const root = new BABYLON.TransformNode("actor_SINF", scene);
    renderRoot.parent = root;
    const model = {
      loader: bodyLoader,
      root,
      renderRoot,
      modelCode: "SIN_M",
    };
    const faces = createNativeAseqFacialPresentation({
      scene,
      actors: {
        activeActor: actorTag => actorTag === "SINF"
          ? { actorCode: "SINF", root, model }
          : null,
        componentWorldPosition: () => null,
      },
      definitions: { SINF: manifest.facialAssets.SINF },
      loadAsset: filename => arrayBuffer(filename),
    });
    await faces.prepare({ actors: ["SINF"] });
    const owner = {};
    assert.equal(faces.begin(owner, ["SINF"]), true);
    const voice = bebfAudio.voices.find(value => value.speakerId === "SINF");
    assert.ok(voice?.lipSync);
    const voiceCues = new Map([["SINF", {
      command: { name: "voice", audio: voice }, positionSeconds: 4 / 30,
    }]]);
    assert.equal(faces.apply(owner, { frame: 4, voiceCues }), true);
    const integration = faces.active.faces.get("SINF").surfaceIntegration;
    assert.ok(integration.removedTriangleCount > 0);
    assert.ok(integration.retainedTriangleCount > 0);
    assert.equal(faces.end(owner), true);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test("SAKR young-Ryo FACE integrates with the exact JKB body variant", async () => {
  const engine = new BABYLON.NullEngine({
    renderWidth: 64,
    renderHeight: 64,
    textureSize: 64,
  });
  const scene = new BABYLON.Scene(engine);
  try {
    const bodyLoader = new Mt5Loader(scene, {
      backFaceCulling: false,
      mirrorCharacterX: true,
      nativeTwiddledRectUV: true,
      textureAddressMode: "clamp",
      characterRigMode: "gpu",
      characterRigSeamMode: "weld",
      materialSideOrientation: null,
    });
    const [renderRoot] = await bodyLoader.load(
      arrayBuffer("extracted_files/data/SCENE/01/MODEL/CHARA/JKB_M.MT5"),
      null,
      { sourceFilename: "S1_YD01_JKB_M.MT5" },
    );
    bodyLoader.invalidateCharacterRigSourceBounds(renderRoot);
    bodyLoader.mergeCharacterGpuRigMeshes(renderRoot, {
      preserveRenderKeySubtrees: [-0x43, -0x42, -0x41],
    });
    bodyLoader.applyCharacterRigWorldMatrices(renderRoot, null);
    const root = new BABYLON.TransformNode("actor_JAKR", scene);
    renderRoot.parent = root;
    const model = { loader: bodyLoader, root, renderRoot, modelCode: "JKB_M" };
    const faces = createNativeAseqFacialPresentation({
      scene,
      actors: {
        activeActor: actorTag => actorTag === "JAKR"
          ? { actorCode: "JAKR", root, model }
          : null,
        componentWorldPosition: () => null,
      },
      definitions: { JAKR: manifest.facialVariants.JKB },
      loadAsset: filename => arrayBuffer(filename),
    });
    await faces.prepare({ actors: ["JAKR"] });
    const owner = {};
    assert.equal(faces.begin(owner, ["JAKR"]), true);
    const voice = JSON.parse(fs.readFileSync(
      "public/audio/world/sakr/manifest.json",
    )).voices.find(value => value.speakerId === "JAKR");
    assert.ok(voice?.lipSync);
    const voiceCues = new Map([["JAKR", {
      command: { name: "voice", audio: voice }, positionSeconds: 4 / 30,
    }]]);
    assert.equal(faces.apply(owner, { frame: 4, voiceCues }), true);
    const integration = faces.active.faces.get("JAKR").surfaceIntegration;
    // JKB's body attachment is only the replaceable low-detail face surface,
    // so unlike the adult bodies no body-side triangles remain at this node.
    assert.ok(integration.removedTriangleCount > 0);
    assert.equal(integration.retainedTriangleCount, 0);
    assert.equal(faces.end(owner), true);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test("signed FACE replacement preserves all -1 hair, backing, and braid descendants across Ryo and Shenhua", async () => {
  const engine = new BABYLON.NullEngine();
  const key = node => (node.flag << 16) >> 16;
  const cases = [
    ["YKC_M", "public/models/S2_YDB1_YKC_M.MT5", "play/assets/introduction/op00/faces/YKC_F.MT5"],
    ["YKB_M", "public/models/S3_DGCT_YKB_M.MT5", "play/assets/introduction/op00/faces/YKC_F.MT5"],
    ["YKD_M", "public/models/S3_JOMO_YKD_M.MT5", "play/assets/hazuki/chai-home-recovery/YKD_F.MT5"],
    ["SIN_M", "public/models/S3_JOMO_SIN_M.MT5", "play/assets/cutscenes/native-faces/SIN_F.MT5"],
  ];
  try {
    for (const [label, bodyPath, facePath] of cases) {
      const scene = new BABYLON.Scene(engine);
      try {
        const bodyLoader = new Mt5Loader(scene, {
          characterRigMode: "gpu", mirrorCharacterX: true, respectStripWindingSign: true,
        });
        const faceLoader = new Mt5Loader(scene, {
          characterRigMode: "gpu", mirrorCharacterX: true, respectStripWindingSign: true,
        });
        const [bodyRoot] = await bodyLoader.load(arrayBuffer(bodyPath), null);
        const [faceRoot] = await faceLoader.load(arrayBuffer(facePath), null);
        const bodyFaceNode = bodyRoot._mt5Nodes.find(n => key(n) === -67 && n.model);
        const nodesByAddr = new Map(bodyRoot._mt5Nodes.map(n => [n.addr, n]));
        const hairChildMeshes = bodyRoot.getChildMeshes(false)
          .filter(mesh => {
            const node = nodesByAddr.get(mesh._mt5NodeAddress);
            if (!node || node.addr === bodyFaceNode.addr || key(node) === -68) return false;
            let cur = nodesByAddr.get(node.parentAddr);
            while (cur) {
              if (cur.addr === bodyFaceNode.addr) return true;
              cur = nodesByAddr.get(cur.parentAddr);
            }
            return false;
          })
          .map(mesh => ({ mesh, indices: Array.from(mesh.getIndices()) }));
        assert.ok(hairChildMeshes.length > 0, `${label}: expected hair/braid descendant meshes`);
        const integration = integrateBodyFaceSurface({
          bodyModelRoot: bodyRoot,
          bodyFaceNode,
          bodyLoader,
          faceRoot,
          faceAttachmentNode: faceRoot._mt5Nodes.find(n => key(n) === 3 && n.model),
          faceEyeNodes: faceRoot._mt5Nodes.filter(n => [77, 78].includes(key(n))),
          faceLoader,
        });
        for (const { mesh, indices } of hairChildMeshes) {
          assert.deepEqual(
            Array.from(mesh.getIndices()),
            indices,
            `${label}: descendant hair/backing mesh ${mesh.name} at 0x${mesh._mt5NodeAddress.toString(16)} must not lose triangles`,
          );
        }
        restoreBodyFaceSurface(integration);
      } finally { scene.dispose(); }
    }
  } finally { engine.dispose(); }
});

test("geometric surface ownership rejects hole-bridging and opposite-facing backing triangles", async () => {
  const engine = new BABYLON.NullEngine();
  try {
    const scene = new BABYLON.Scene(engine);
    try {
      const bodyLoader = new Mt5Loader(scene, {
        characterRigMode: "gpu", mirrorCharacterX: true, respectStripWindingSign: true,
      });
      const faceLoader = new Mt5Loader(scene, {
        characterRigMode: "gpu", mirrorCharacterX: true, respectStripWindingSign: true,
      });
      const [bodyRoot] = await bodyLoader.load(arrayBuffer("public/models/S2_YDB1_YKC_M.MT5"), null);
      const [faceRoot] = await faceLoader.load(arrayBuffer("play/assets/introduction/op00/faces/YKC_F.MT5"), null);
      const key = node => (node.flag << 16) >> 16;
      const bodyFaceNode = bodyRoot._mt5Nodes.find(n => key(n) === -67 && n.model);
      const faceAttachmentNode = faceRoot._mt5Nodes.find(n => key(n) === 3 && n.model);
      const d6c8Mesh = bodyRoot._mt5Nodes.find(n => n.addr === 0xd6c8).mesh.getChildren()[0];
      const d688Mesh = bodyRoot._mt5Nodes.find(n => n.addr === 0xd688).mesh.getChildren()
        .find(m => m.metadata?.mt5TextureId === "a64b425f4b414a5f");
      const origD6c8 = Array.from(d6c8Mesh.getIndices());
      const origD688 = Array.from(d688Mesh.getIndices());

      // Exercise geometric fallback directly (without bodyMeshFilter).
      integrateDetailedSurface({
        bodyModelRoot: bodyRoot,
        bodyAttachmentNode: bodyFaceNode,
        bodyLoader,
        detailedRoot: faceRoot,
        detailedAttachmentNode: faceAttachmentNode,
        detailedLoader: faceLoader,
        surfacesMatch: (a, b) => a === b,
        maximumSeparation: 0.003,
      });
      assert.deepEqual(
        Array.from(d6c8Mesh.getIndices()),
        origD6c8,
        "inward-facing hair backing 0xd6c8 must never be removed by an outward face shell",
      );
      // Triangles 74 and 89 bridge the open ear seams (centroid > 12mm from YKC_F).
      const kept = new Set();
      const idx = d688Mesh.getIndices();
      for (let i = 0; i < idx.length; i += 3) kept.add(`${idx[i]},${idx[i + 1]},${idx[i + 2]}`);
      for (const bridgeTri of [4, 8, 73, 74, 89]) {
        const keyTri = `${origD688[bridgeTri * 3]},${origD688[bridgeTri * 3 + 1]},${origD688[bridgeTri * 3 + 2]}`;
        assert.ok(kept.has(keyTri), `0xd688 bridge triangle ${bridgeTri} must survive geometric coverage`);
      }
    } finally { scene.dispose(); }
  } finally { engine.dispose(); }
});
