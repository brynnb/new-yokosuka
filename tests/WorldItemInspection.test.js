import assert from "node:assert/strict";
import test from "node:test";
import * as BABYLON from "@babylonjs/core";
import {
  ITEM_INSPECTION_STATES,
  WorldItemInspection,
  resolveItemMetadata,
} from "../play/interactions/WorldItemInspection.js";
import { InspectableInteractions } from "../play/interactions/InspectableInteractions.js";
import { WorldInteractionDispatcher } from "../play/interactions/WorldInteractionDispatcher.js";

function makeEvent(type, data = {}) {
  return Object.assign(new Event(type, { cancelable: true }), data);
}

function createInspectionFixture(t, { firstPerson = false, inDrawer = false } = {}) {
  const engine = new BABYLON.NullEngine({ renderWidth: 800, renderHeight: 600 });
  const scene = new BABYLON.Scene(engine);
  const mainCamera = new BABYLON.FreeCamera("main", new BABYLON.Vector3(0, 2.2, -3.5), scene);
  mainCamera.setTarget(new BABYLON.Vector3(0, 1.2, 0));
  mainCamera.fov = 0.85;
  scene.activeCamera = mainCamera;

  const actorRoot = new BABYLON.TransformNode("actor", scene);
  actorRoot.position.set(0, 0, -1.2);
  actorRoot.rotation.y = 0;

  let drawerRoot = null;
  if (inDrawer) {
    drawerRoot = new BABYLON.TransformNode("drawer", scene);
    drawerRoot.position.set(0.2, 0.8, 0.3);
  }

  const itemRoot = new BABYLON.TransformNode("item-root", scene);
  if (drawerRoot) itemRoot.parent = drawerRoot;
  itemRoot.position.set(0.15, 0.05, 0.1);
  itemRoot.rotation.set(0.1, 0.25, 0);
  itemRoot.scaling.set(1, 1, 1);

  const mesh = BABYLON.MeshBuilder.CreateBox("item-mesh", { size: 0.22 }, scene);
  mesh.parent = itemRoot;
  mesh.isPickable = true;
  mesh.checkCollisions = true;
  mesh.freezeWorldMatrix();

  let capturedPointer = null;
  const canvas = Object.assign(new EventTarget(), {
    setPointerCapture(id) { capturedPointer = id; },
    hasPointerCapture(id) { return capturedPointer === id; },
    releasePointerCapture() { capturedPointer = null; },
  });
  const input = new EventTarget();
  const dom = {
    canvas,
    itemInspectionHud: Object.assign(new EventTarget(), { hidden: true }),
    itemInspectionTitle: { textContent: "" },
    itemInspectionDescription: { textContent: "", hidden: true },
    itemInspectionReset: new EventTarget(),
    itemInspectionTake: Object.assign(new EventTarget(), { hidden: true }),
    itemInspectionClose: new EventTarget(),
    itemInspectionCloseKey: { textContent: "" },
  };

  let cameraUpdates = 0;
  const movementLocks = [];
  const modelVisibility = [];
  const activeChanges = [];

  const controller = {
    actorRoot,
    cameraYaw: 1.15,
    cameraPitch: 0.28,
    cameraDistance: 3.8,
    thirdPersonCameraDistance: 3.8,
    firstPerson,
    movementLocked: false,
    keys: new Set(["KeyW"]),
    options: { firstPersonHeadHeight: 1.56 },
    setMovementLocked(locked) {
      this.movementLocked = Boolean(locked);
      movementLocks.push(this.movementLocked);
    },
    updateCamera() {
      cameraUpdates += 1;
    },
  };

  const inspection = new WorldItemInspection({
    scene,
    dom,
    input,
    getController: () => controller,
    getCamera: () => mainCamera,
    getActorRoot: () => actorRoot,
    setPlayerModelVisible: visible => modelVisibility.push(visible),
    getBinding: () => "KeyX",
    onActiveChanged: active => activeChanges.push(active),
  });

  t.after(() => {
    inspection.clear();
    scene.dispose();
    engine.dispose();
  });

  return {
    scene,
    mainCamera,
    actorRoot,
    drawerRoot,
    itemRoot,
    mesh,
    canvas,
    input,
    dom,
    controller,
    inspection,
    movementLocks,
    modelVisibility,
    activeChanges,
    cameraUpdates: () => cameraUpdates,
    capturedPointer: () => capturedPointer,
  };
}

test("pickup smoothly transitions to first-person close-up, lights item, locks movement, and updates HUD", t => {
  const f = createInspectionFixture(t, { firstPerson: false, inDrawer: true });
  const initialLightCount = f.scene.lights.length;
  const inspectable = { root: f.itemRoot, label: "Cassette player", objectTag: "RRAD" };

  assert.equal(f.inspection.open(inspectable), true);
  assert.equal(f.inspection.active, true);
  assert.equal(f.inspection.state, ITEM_INSPECTION_STATES.ENTERING);
  assert.equal(f.inspection.ownsPlayerCamera, true);
  assert.equal(f.controller.movementLocked, true);
  assert.equal(f.controller.keys.size, 0);
  assert.equal(f.dom.itemInspectionHud.hidden, false);
  assert.equal(f.dom.itemInspectionTitle.textContent, "Cassette player");
  assert.match(f.dom.itemInspectionDescription.textContent, /cassette player/i);
  assert.equal(f.dom.itemInspectionTake.hidden, true);
  assert.notEqual(f.scene.activeCamera, f.mainCamera);
  assert.equal(f.scene.lights.length, initialLightCount + 2);
  assert.equal(f.mesh.isPickable, false);
  assert.equal(f.mesh.checkCollisions, false);

  // Advance smooth entering transition
  for (let i = 0; i < 6; i += 1) f.inspection.update(0.06);
  assert.equal(f.inspection.state, ITEM_INSPECTION_STATES.INSPECTING);
  assert.equal(f.modelVisibility.includes(false), true);
  // Camera should be at eye height (1.56)
  assert.ok(Math.abs(f.scene.activeCamera.position.y - 1.56) < 1e-3);
});

test("supports smooth 360-degree 3D rotation via pointer drag, Arrow keys, WASD, zoom, and reset", t => {
  const f = createInspectionFixture(t);
  f.inspection.open({ root: f.itemRoot, label: "Photograph", objectTag: "PTPM" });
  for (let i = 0; i < 6; i += 1) f.inspection.update(0.06);
  assert.equal(f.inspection.state, ITEM_INSPECTION_STATES.INSPECTING);

  const initialQuat = f.inspection.session.pivot.rotationQuaternion.clone();

  // Pointer drag rotation
  f.canvas.dispatchEvent(makeEvent("pointerdown", { button: 0, pointerId: 11, clientX: 100, clientY: 100 }));
  assert.equal(f.capturedPointer(), 11);
  f.canvas.dispatchEvent(makeEvent("pointermove", { pointerId: 11, clientX: 180, clientY: 140 }));
  f.canvas.dispatchEvent(makeEvent("pointerup", { pointerId: 11, clientX: 180, clientY: 140 }));
  assert.equal(f.capturedPointer(), null);

  const afterDragQuat = f.inspection.session.pivot.rotationQuaternion.clone();
  assert.ok(
    Math.abs(BABYLON.Quaternion.Dot(initialQuat, afterDragQuat)) < 0.99,
    "pointer drag must rotate the 3D item",
  );

  // Arrow keys rotation
  const arrowRight = makeEvent("keydown", { code: "ArrowRight" });
  f.input.dispatchEvent(arrowRight);
  assert.equal(arrowRight.defaultPrevented, true);
  f.inspection.update(0.1);
  f.input.dispatchEvent(makeEvent("keyup", { code: "ArrowRight" }));

  const afterArrowQuat = f.inspection.session.pivot.rotationQuaternion.clone();
  assert.ok(
    Math.abs(BABYLON.Quaternion.Dot(afterDragQuat, afterArrowQuat)) < 0.999,
    "ArrowRight must rotate the 3D item",
  );

  // WASD rotation
  const keyW = makeEvent("keydown", { code: "KeyW" });
  f.input.dispatchEvent(keyW);
  assert.equal(keyW.defaultPrevented, true);
  f.inspection.update(0.1);
  f.input.dispatchEvent(makeEvent("keyup", { code: "KeyW" }));

  const afterWasdQuat = f.inspection.session.pivot.rotationQuaternion.clone();
  assert.ok(
    Math.abs(BABYLON.Quaternion.Dot(afterArrowQuat, afterWasdQuat)) < 0.999,
    "KeyW must pitch the 3D item",
  );

  // Zoom via wheel
  const baseZoom = f.inspection.session.targetZoomFactor;
  f.canvas.dispatchEvent(makeEvent("wheel", { deltaY: -120 }));
  assert.ok(f.inspection.session.targetZoomFactor < baseZoom);

  // Reset via KeyR
  f.input.dispatchEvent(makeEvent("keydown", { code: "KeyR" }));
  for (let i = 0; i < 6; i += 1) f.inspection.update(0.06);
  assert.ok(Math.abs(f.inspection.session.zoomFactor - 1) < 1e-3);
  assert.ok(
    Math.abs(BABYLON.Quaternion.Dot(
      f.inspection.session.pivot.rotationQuaternion,
      f.inspection.session.framing.baseRotation,
    )) > 0.999,
  );
});

for (const exitMethod of ["escape", "right-click", "button", "world-change"]) {
  test(`cleanly restores item transform, drawer parent, camera mode, controls, and zero leaks on ${exitMethod}`, t => {
    const startInFirstPerson = exitMethod === "right-click";
    const f = createInspectionFixture(t, { firstPerson: startInFirstPerson, inDrawer: true });
    const initialLightCount = f.scene.lights.length;
    const initialCameraCount = f.scene.cameras.length;
    const initialTransformCount = f.scene.transformNodes.length;

    const origPos = f.itemRoot.position.clone();
    const origRot = f.itemRoot.rotation.clone();
    const origScale = f.itemRoot.scaling.clone();

    f.inspection.open({ root: f.itemRoot, label: "Key", objectTag: "KAGI" });
    for (let i = 0; i < 6; i += 1) f.inspection.update(0.06);

    if (exitMethod === "escape") {
      const esc = makeEvent("keydown", { key: "Escape", code: "Escape" });
      f.input.dispatchEvent(esc);
      assert.equal(esc.defaultPrevented, true);
      assert.equal(f.inspection.state, ITEM_INSPECTION_STATES.EXITING);
      for (let i = 0; i < 6; i += 1) f.inspection.update(0.06);
    } else if (exitMethod === "right-click") {
      f.canvas.dispatchEvent(makeEvent("pointerdown", { button: 2, pointerId: 3, clientX: 50, clientY: 50 }));
      f.canvas.dispatchEvent(makeEvent("pointerup", { button: 2, pointerId: 3, clientX: 51, clientY: 50 }));
      for (let i = 0; i < 6; i += 1) f.inspection.update(0.06);
    } else if (exitMethod === "button") {
      f.dom.itemInspectionClose.dispatchEvent(new Event("click"));
      for (let i = 0; i < 6; i += 1) f.inspection.update(0.06);
    } else {
      f.inspection.clear();
    }

    assert.equal(f.inspection.active, false);
    assert.equal(f.inspection.state, ITEM_INSPECTION_STATES.IDLE);
    assert.equal(f.dom.itemInspectionHud.hidden, true);
    assert.equal(f.scene.activeCamera, f.mainCamera);
    assert.equal(f.controller.firstPerson, startInFirstPerson);
    assert.equal(f.controller.cameraYaw, 1.15);
    assert.equal(f.controller.cameraPitch, 0.28);
    assert.equal(f.controller.cameraDistance, 3.8);
    assert.equal(f.controller.movementLocked, false);
    assert.equal(f.cameraUpdates(), 1);
    assert.equal(f.modelVisibility.at(-1), !startInFirstPerson);

    // Exact item & drawer parent restoration
    assert.equal(f.itemRoot.parent, f.drawerRoot);
    assert.ok(BABYLON.Vector3.Distance(f.itemRoot.position, origPos) < 1e-5);
    assert.ok(BABYLON.Vector3.Distance(f.itemRoot.rotation, origRot) < 1e-5);
    assert.ok(BABYLON.Vector3.Distance(f.itemRoot.scaling, origScale) < 1e-5);
    assert.equal(f.mesh.isPickable, true);
    assert.equal(f.mesh.checkCollisions, true);
    assert.equal(f.mesh.isWorldMatrixFrozen, true);

    // Zero leaked lights, cameras, transform nodes, or listeners
    assert.equal(f.scene.lights.length, initialLightCount);
    assert.equal(f.scene.cameras.length, initialCameraCount);
    assert.equal(f.scene.transformNodes.length, initialTransformCount);
    assert.equal(f.inspection.listeners.length, 0);

    // Keys after close are not swallowed
    const afterKey = makeEvent("keydown", { code: "ArrowLeft" });
    f.input.dispatchEvent(afterKey);
    assert.equal(afterKey.defaultPrevented, false);
  });
}

test("Take/Keep collects collectible item and disables world mesh instead of restoring it", async t => {
  const f = createInspectionFixture(t);
  let takenItem = null;
  const inspectable = {
    root: f.itemRoot,
    label: "Mysterious Key",
    description: "Fits an old drawer in the dojo.",
    collectible: true,
    onTake: item => {
      takenItem = item;
      return true;
    },
  };

  assert.equal(f.inspection.open(inspectable), true);
  assert.equal(f.dom.itemInspectionTake.hidden, false);
  for (let i = 0; i < 6; i += 1) f.inspection.update(0.06);

  assert.equal(await f.inspection.take(), true);
  assert.equal(takenItem, inspectable);
  assert.equal(f.inspection.active, false);
  assert.equal(f.itemRoot.isEnabled(), false);
  assert.equal(f.scene.activeCamera, f.mainCamera);
  assert.equal(f.controller.movementLocked, false);
});

test("InspectableInteractions and WorldInteractionDispatcher route pickupable items into 3D inspection", async t => {
  const f = createInspectionFixture(t);
  const inspectables = new InspectableInteractions({
    dom: { inspectHint: {} },
    runtimeEmotes: [],
    fallbackEmotes: [{ id: "thinking" }],
    playEmote: () => true,
    setMetadata() {},
    itemInspection: f.inspection,
  });

  const item = { root: f.itemRoot, label: "Cassette player", objectTag: "RRAD" };
  let vignettePlayed = false;
  const dispatcher = new WorldInteractionDispatcher({
    arcade: { getGames: () => null, cabinetView: { focusOnly: false } },
    camera: f.mainCamera,
    debug: { collisionPicker: { active: false }, trianglePicker: { active: false }, enabled: false, showLights: () => false },
    forklift: { mode: {}, network: {} },
    getActorPosition: () => ({ x: 0, y: 0, z: 0 }),
    getReady: () => true,
    getWorld: () => ({ id: "interior", nativeArea: "JOMO" }),
    interactions: { inspectable: inspectables },
    openPoolChooser: () => false,
    playUi: {},
    poolRuntime: { active: false },
    scene: f.scene,
    scriptedInteractions: {
      canStart: () => true,
      startObject: ({ fallback }) => fallback(),
      startNativeObject: () => false,
    },
    travelTransitions: { pending: false },
    worldActionVignettes: {
      resolve: () => ({ id: "jomo-pickup-low" }),
      triggerForTarget: () => { vignettePlayed = true; return { played: true }; },
    },
    worldMapLayerState: { activeLayerForMesh: () => null },
  });

  dispatcher.activateInspectable(item);
  assert.equal(vignettePlayed, false, "jomo-pickup-low should hand off to 3D item inspection");
  assert.equal(f.inspection.active, true);
  assert.equal(inspectables.busy, true);
  assert.equal(inspectables.ownsPlayerCamera, true);

  inspectables.clear();
  assert.equal(f.inspection.active, false);
  assert.equal(inspectables.busy, false);
});

test("resolveItemMetadata produces clean title and description fallbacks", () => {
  assert.deepEqual(
    resolveItemMetadata({ label: "Examine", objectTag: "KAGI" }),
    {
      title: "Item · KAGI",
      description: "A small key kept inside the Hazuki Residence.",
      tag: "KAGI",
      collectible: false,
    },
  );
});
