import assert from "node:assert/strict";
import test from "node:test";
import * as BABYLON from "../src/rendering/babylonCore.js";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine.js";
import {
  ActiveMeshCandidateCache,
  getActiveMeshCandidateCache,
  invalidateStaticActiveMeshCandidates,
  setDynamicMeshesExcluded,
} from "../src/rendering/ActiveMeshCandidateCache.js";
import {
  DeferredMaterialFreezer,
  areMaterialTexturesReady,
} from "../src/rendering/SceneResources.js";
import { SceneStandardMaterial } from "../src/rendering/SceneStandardMaterial.js";
import { WorldRaycastIndex, markWorldMeshDynamic } from "../src/rendering/SceneSpatialIndex.js";

function createTestScene() {
  const engine = new NullEngine();
  const scene = new BABYLON.Scene(engine);
  const camera = new BABYLON.FreeCamera("main", new BABYLON.Vector3(0, 2, 0), scene);
  camera.setTarget(new BABYLON.Vector3(0, 2, 10));
  camera.minZ = 0.1;
  camera.maxZ = 200;
  scene.activeCamera = camera;
  camera.getViewMatrix(true);
  camera.getProjectionMatrix(true);
  scene.setTransformMatrix(camera.getViewMatrix(), camera.getProjectionMatrix());
  return { engine, scene, camera };
}

function makeBox(name, scene, pos, { frozen = true, metadata = {} } = {}) {
  const mesh = BABYLON.MeshBuilder.CreateBox(name, { size: 2 }, scene);
  mesh.position.copyFrom(pos);
  mesh.metadata = metadata;
  mesh.computeWorldMatrix(true);
  if (frozen) {
    mesh.freezeWorldMatrix();
    mesh.doNotSyncBoundingInfo = true;
  }
  return mesh;
}

test("ActiveMeshCandidateCache partitions excluded/static/dynamic pools, culls far behind camera, and caches across small moves", () => {
  const { engine, scene, camera } = createTestScene();
  try {
    const frontStatic = makeBox("frontStatic", scene, new BABYLON.Vector3(0, 2, 50));
    const behindFarStatic = makeBox("behindFarStatic", scene, new BABYLON.Vector3(0, 2, -80));
    const behindNearStatic = makeBox("behindNearStatic", scene, new BABYLON.Vector3(0, 2, -10));
    const hiddenColi = makeBox("hiddenColi", scene, new BABYLON.Vector3(0, 2, 10), {
      metadata: { nativeCollision: true },
    });
    const dynamicActor = makeBox("dynamicActor", scene, new BABYLON.Vector3(0, 2, 15), {
      frozen: false,
    });

    const cache = new ActiveMeshCandidateCache(scene, { mainCamera: camera });
    assert.equal(getActiveMeshCandidateCache(scene), cache);

    const first = scene.getActiveMeshCandidates();
    const firstList = first.data.slice(0, first.length);
    assert.equal(firstList.includes(frontStatic), true);
    assert.equal(firstList.includes(behindNearStatic), true, "near-radius static mesh kept");
    assert.equal(firstList.includes(behindFarStatic), false, "far-behind static mesh culled");
    assert.equal(firstList.includes(hiddenColi), false, "native collision hull excluded");
    assert.equal(firstList.includes(dynamicActor), true, "dynamic mesh appended live");
    assert.equal(cache.debugStats().staticRebuildCount, 1);

    // Small camera nudge below 2.5m threshold reuses cached static slice without rebuilding.
    camera.position.z += 0.5;
    camera.getViewMatrix(true);
    scene.setTransformMatrix(camera.getViewMatrix(), camera.getProjectionMatrix());
    scene.getActiveMeshCandidates();
    assert.equal(cache.debugStats().staticRebuildCount, 1);

    // Moving past 2.5m threshold triggers a static rebuild.
    camera.position.z += 3.0;
    camera.getViewMatrix(true);
    scene.setTransformMatrix(camera.getViewMatrix(), camera.getProjectionMatrix());
    scene.getActiveMeshCandidates();
    assert.equal(cache.debugStats().staticRebuildCount, 2);

    // Turning camera around brings behindFarStatic into view immediately on rebuild.
    camera.setTarget(new BABYLON.Vector3(0, 2, -50));
    camera.getViewMatrix(true);
    scene.setTransformMatrix(camera.getViewMatrix(), camera.getProjectionMatrix());
    const turned = scene.getActiveMeshCandidates();
    const turnedList = turned.data.slice(0, turned.length);
    assert.equal(turnedList.includes(behindFarStatic), true);
    assert.equal(cache.debugStats().staticRebuildCount, 3);

    // Non-main camera falls back to default Babylon mesh candidates.
    const rttCam = new BABYLON.FreeCamera("rtt", new BABYLON.Vector3(0, 5, 0), scene);
    scene.activeCamera = rttCam;
    const fallback = scene.getActiveMeshCandidates();
    assert.equal(fallback.length, scene.meshes.length);
    scene.activeCamera = camera;

    // Invalidating static and disabling a static mesh drops it from cached slice.
    frontStatic.setEnabled(false);
    invalidateStaticActiveMeshCandidates(scene);
    const afterDisable = scene.getActiveMeshCandidates();
    assert.equal(afterDisable.data.slice(0, afterDisable.length).includes(frontStatic), false);

    // O(1) subtree exclusion moves occluded dynamic actor pieces out of dynamicPool and back cleanly.
    setDynamicMeshesExcluded(scene, [dynamicActor], true);
    assert.equal(cache.debugStats().dynamicPoolCount, 0);
    assert.equal(scene.getActiveMeshCandidates().data.slice(0, scene.getActiveMeshCandidates().length).includes(dynamicActor), false);
    setDynamicMeshesExcluded(scene, [dynamicActor], false);
    assert.equal(cache.debugStats().dynamicPoolCount, 1);
    assert.equal(scene.getActiveMeshCandidates().data.slice(0, scene.getActiveMeshCandidates().length).includes(dynamicActor), true);

    // O(1) disposal removes from pools cleanly and restores hook on cache.dispose().
    dynamicActor.dispose();
    assert.equal(cache.debugStats().dynamicPoolCount, 0);
    cache.dispose();
    assert.equal(getActiveMeshCandidateCache(scene), null);
    assert.equal(scene.getActiveMeshCandidates().length, scene.meshes.length);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test("WorldRaycastIndex integrates ActiveMeshCandidateCache and promotes dynamic conversions cleanly", () => {
  const { engine, scene, camera } = createTestScene();
  try {
    const floor = makeBox("floor", scene, new BABYLON.Vector3(0, 0, 10));
    const prop = makeBox("prop", scene, new BABYLON.Vector3(0, 2, 10));
    const index = new WorldRaycastIndex(scene, [floor, prop], { accelerateRendering: true });
    assert.ok(index.candidateCache);
    assert.equal(index.candidateCache.debugStats().staticPoolCount, 2);

    markWorldMeshDynamic(prop);
    assert.equal(index.candidateCache.debugStats().staticPoolCount, 1);
    assert.equal(index.candidateCache.debugStats().dynamicPoolCount, 1);

    // Late-added static mesh starts dynamic (via O(1) pending sync) and promotes on sweepDynamicPromotions().
    const lateStatic = makeBox("lateStatic", scene, new BABYLON.Vector3(2, 2, 10), { frozen: false });
    index.candidateCache.syncPendingSceneMeshes();
    assert.equal(index.candidateCache.debugStats().dynamicPoolCount, 2);
    lateStatic.freezeWorldMatrix();
    index.candidateCache.sweepDynamicPromotions();
    assert.equal(index.candidateCache.debugStats().staticPoolCount, 2);
    assert.equal(index.candidateCache.debugStats().dynamicPoolCount, 1);

    index.dispose();
    assert.equal(getActiveMeshCandidateCache(scene), null);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test("ActiveMeshCandidateCache never admits TransformNodes passed to markWorldMeshDynamic during scene.render()", () => {
  const { engine, scene } = createTestScene();
  try {
    const floor = makeBox("floor", scene, new BABYLON.Vector3(0, 0, 10));
    const index = new WorldRaycastIndex(scene, [floor], { accelerateRendering: true });
    const rootNode = new BABYLON.TransformNode("storyDoorRoot", scene);
    // Mimic callers that set visibility flags on TransformNode roots and pass
    // `[root, ...root.getDescendants(false)]` into markWorldMeshDynamic().
    rootNode.isVisible = true;
    markWorldMeshDynamic(rootNode);
    index.candidateCache.markDynamic(rootNode);
    setDynamicMeshesExcluded(scene, [rootNode], false);

    const candidates = scene.getActiveMeshCandidates();
    assert.equal(
      candidates.data.slice(0, candidates.length).includes(rootNode),
      false,
      "TransformNode must never enter getActiveMeshCandidates",
    );
    // Babylon's real _evaluateActiveMeshes must run cleanly without throwing on _internalAbstractMeshDataInfo.
    assert.doesNotThrow(() => scene.render());

    index.dispose();
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test("DeferredMaterialFreezer waits until active textures report isReady() before freezing", () => {
  const { engine, scene } = createTestScene();
  try {
    const mesh = makeBox("textured", scene, new BABYLON.Vector3(0, 2, 10));
    const mat = new SceneStandardMaterial("deferredMat", scene);
    let ready = false;
    mat.getActiveTextures = () => [{ isRenderTarget: false, isReady: () => ready }];
    mesh.material = mat;

    assert.equal(areMaterialTexturesReady(mat), false);
    const freezer = new DeferredMaterialFreezer(scene, { pollIntervalMs: 5000 });
    assert.equal(freezer.enqueue([mat]), 0);
    assert.equal(mat.isFrozen, false);
    assert.equal(freezer.pending.size, 1);

    ready = true;
    assert.equal(freezer.flush(), 1);
    assert.equal(mat.isFrozen, true);
    assert.equal(freezer.pending.size, 0);
    assert.equal(freezer.timerId, null, "poll timer stops automatically once pending queue empties");

    freezer.dispose();
  } finally {
    scene.dispose();
    engine.dispose();
  }
});
