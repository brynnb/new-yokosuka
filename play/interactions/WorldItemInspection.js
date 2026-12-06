import * as BABYLON from "../../src/rendering/babylonCore.js";
import { formatControlBinding } from "../settings/GeneralPreferences.js";

export const ITEM_INSPECTION_STATES = Object.freeze({
  IDLE: "idle",
  ENTERING: "entering",
  INSPECTING: "inspecting",
  EXITING: "exiting",
});

const ENTER_DURATION_SECONDS = 0.28;
const EXIT_DURATION_SECONDS = 0.22;
const RESET_DURATION_SECONDS = 0.22;
const MIN_ZOOM_FACTOR = 0.55;
const MAX_ZOOM_FACTOR = 1.65;
const POINTER_ROTATE_SENSITIVITY = 0.01;
const KEYBOARD_ROTATE_SPEED = 2.1; // rad/s
const INSPECTION_FOV = 0.78;
const MAX_PICKUP_DIAGONAL = 2.4;

const ITEM_DESCRIPTIONS_BY_TAG = Object.freeze({
  KAGI: "A small key kept inside the Hazuki Residence.",
  RRAD: "Ryo's portable cassette player.",
  PTPM: "A framed family photograph.",
  PTPF: "A cherished photograph.",
  TEGA: "A handwritten letter.",
  TRNE: "A mirror reflecting the room.",
  HANA: "Freshly arranged flowers.",
  kclk: "A household clock.",
  lclk: "A wall clock.",
  gclk: "A classic clock.",
});

function easeOutCubic(t) {
  const clamped = Math.max(0, Math.min(1, t));
  return 1 - ((1 - clamped) ** 3);
}

function easeInOutCubic(t) {
  const clamped = Math.max(0, Math.min(1, t));
  return clamped < 0.5
    ? 4 * clamped * clamped * clamped
    : 1 - (((-2 * clamped + 2) ** 3) / 2);
}

export function resolveItemMetadata(inspectable) {
  const rawLabel = String(inspectable?.label || "").trim();
  const tag = String(
    inspectable?.objectTag
    || inspectable?.root?._runtimePlacementRecord?.runtime?.objectTag
    || "",
  ).trim();
  const title = (rawLabel && rawLabel !== "Examine")
    ? rawLabel
    : (tag ? `Item · ${tag}` : "Examine Item");
  const description = String(
    inspectable?.description
    || (tag ? (ITEM_DESCRIPTIONS_BY_TAG[tag] || ITEM_DESCRIPTIONS_BY_TAG[tag.toUpperCase()]) : "")
    || "",
  ).trim();
  const collectible = Boolean(
    inspectable?.collectible || typeof inspectable?.onTake === "function",
  );
  return { title, description, tag, collectible };
}

export function computeNodeBounds(root) {
  if (!root || root.isDisposed?.()) return null;
  root.computeWorldMatrix?.(true);
  const descendants = root.getDescendants?.(false) || [];
  for (const node of descendants) {
    node.computeWorldMatrix?.(true);
  }
  if (typeof root.getHierarchyBoundingVectors === "function") {
    const bounds = root.getHierarchyBoundingVectors(true);
    if (
      bounds?.min && bounds?.max
      && Number.isFinite(bounds.min.x) && Number.isFinite(bounds.max.x)
      && Number.isFinite(bounds.min.y) && Number.isFinite(bounds.max.y)
      && Number.isFinite(bounds.min.z) && Number.isFinite(bounds.max.z)
      && bounds.max.x >= bounds.min.x
      && bounds.max.y >= bounds.min.y
      && bounds.max.z >= bounds.min.z
    ) {
      const center = bounds.min.add(bounds.max).scale(0.5);
      const size = bounds.max.subtract(bounds.min);
      const diagonal = size.length();
      if (Number.isFinite(diagonal) && diagonal > 1e-5) {
        return { min: bounds.min, max: bounds.max, center, size, diagonal };
      }
    }
  }
  const pos = root.getAbsolutePosition?.() || root.position || BABYLON.Vector3.Zero();
  const half = new BABYLON.Vector3(0.12, 0.12, 0.12);
  return {
    min: pos.subtract(half),
    max: pos.add(half),
    center: pos.clone(),
    size: half.scale(2),
    diagonal: half.scale(2).length(),
  };
}

export function isPickupableInspectable(inspectable) {
  if (!inspectable?.root || inspectable.root.isDisposed?.()) return false;
  if (inspectable.pickupable === false) return false;
  const bounds = computeNodeBounds(inspectable.root);
  if (!bounds) return false;
  if (inspectable.pickupable === true) return true;
  return bounds.diagonal <= MAX_PICKUP_DIAGONAL;
}

export function computeInspectionFraming({
  actorPosition,
  actorYaw,
  headHeight = 1.56,
  itemCenter,
  itemDiagonal = 0.25,
}) {
  const eye = new BABYLON.Vector3(
    actorPosition.x,
    actorPosition.y + headHeight,
    actorPosition.z,
  );
  const toItem = itemCenter ? itemCenter.subtract(eye) : null;
  const horizDist = toItem ? Math.hypot(toItem.x, toItem.z) : 0;
  let forward;
  if (toItem && horizDist > 0.05) {
    forward = new BABYLON.Vector3(toItem.x / horizDist, -0.08, toItem.z / horizDist).normalize();
  } else {
    forward = new BABYLON.Vector3(Math.sin(actorYaw), -0.08, Math.cos(actorYaw)).normalize();
  }
  const baseDistance = Math.max(0.32, Math.min(1.45, Math.max(0.12, itemDiagonal) * 1.65));
  const presentPosition = eye.add(forward.scale(baseDistance));
  const facingYaw = Math.atan2(-forward.x, -forward.z);
  const baseRotation = BABYLON.Quaternion.RotationYawPitchRoll(facingYaw, 0.12, 0);
  return {
    eye,
    forward,
    baseDistance,
    presentPosition,
    baseRotation,
  };
}

export function rotateInspectionPivot(pivot, camera, yawDelta, pitchDelta) {
  if (!pivot || !camera) return;
  if (!pivot.rotationQuaternion) {
    pivot.rotationQuaternion = BABYLON.Quaternion.Identity();
  }
  const upAxis = typeof camera.getDirection === "function"
    ? camera.getDirection(BABYLON.Axis.Y)
    : BABYLON.Axis.Y;
  const rightAxis = typeof camera.getDirection === "function"
    ? camera.getDirection(BABYLON.Axis.X)
    : BABYLON.Axis.X;
  const turn = BABYLON.Quaternion.RotationAxis(upAxis, yawDelta);
  const tilt = BABYLON.Quaternion.RotationAxis(rightAxis, pitchDelta);
  pivot.rotationQuaternion = tilt
    .multiply(turn)
    .multiply(pivot.rotationQuaternion)
    .normalize();
}

function captureNodeTransform(root) {
  const meshStates = [];
  const allNodes = [root, ...(root.getDescendants?.(false) || [])];
  for (const node of allNodes) {
    meshStates.push({
      node,
      isPickable: "isPickable" in node ? node.isPickable : undefined,
      checkCollisions: "checkCollisions" in node ? node.checkCollisions : undefined,
      doNotSyncBoundingInfo: "doNotSyncBoundingInfo" in node ? node.doNotSyncBoundingInfo : undefined,
      wasFrozen: Boolean(node.isWorldMatrixFrozen),
    });
  }
  return {
    parent: root.parent || null,
    position: root.position?.clone?.() || BABYLON.Vector3.Zero(),
    rotation: root.rotation?.clone?.() || BABYLON.Vector3.Zero(),
    rotationQuaternion: root.rotationQuaternion?.clone?.() || null,
    scaling: root.scaling?.clone?.() || BABYLON.Vector3.One(),
    enabled: typeof root.isEnabled === "function" ? root.isEnabled() : true,
    meshStates,
  };
}

function restoreNodeTransform(root, saved, { collected = false } = {}) {
  if (!root || root.isDisposed?.() || !saved) return;
  if (typeof root.setParent === "function") {
    root.setParent(null);
  }
  root.parent = saved.parent && !saved.parent.isDisposed?.() ? saved.parent : null;
  if (root.position && saved.position) root.position.copyFrom(saved.position);
  if (root.rotation && saved.rotation) root.rotation.copyFrom(saved.rotation);
  root.rotationQuaternion = saved.rotationQuaternion
    ? saved.rotationQuaternion.clone()
    : null;
  if (root.scaling && saved.scaling) root.scaling.copyFrom(saved.scaling);
  if (typeof root.setEnabled === "function") {
    root.setEnabled(collected ? false : saved.enabled);
  }
  for (const state of saved.meshStates) {
    const { node } = state;
    if (!node || node.isDisposed?.()) continue;
    if (state.isPickable !== undefined) node.isPickable = collected ? false : state.isPickable;
    if (state.checkCollisions !== undefined) node.checkCollisions = collected ? false : state.checkCollisions;
    if (state.doNotSyncBoundingInfo !== undefined) {
      node.doNotSyncBoundingInfo = state.doNotSyncBoundingInfo;
    }
    node.computeWorldMatrix?.(true);
    if (!collected && state.wasFrozen && typeof node.freezeWorldMatrix === "function") {
      node.freezeWorldMatrix();
    }
  }
}

export class WorldItemInspection {
  constructor({
    scene,
    dom = null,
    input = typeof window !== "undefined" ? window : null,
    getController = () => null,
    getCamera = () => null,
    getActorRoot = () => null,
    setPlayerModelVisible = () => {},
    getBinding = () => "KeyX",
    onActiveChanged = () => {},
  } = {}) {
    this.scene = scene;
    this.dom = dom;
    this.input = input;
    this.getController = getController;
    this.getCamera = getCamera;
    this.getActorRoot = getActorRoot;
    this.setPlayerModelVisible = setPlayerModelVisible;
    this.getBinding = getBinding;
    this.onActiveChanged = onActiveChanged;
    this.session = null;
    this.listeners = [];
    this.keys = new Set();
    this.drag = null;
    this.rightClickDown = null;
  }

  get active() {
    return this.session !== null;
  }

  get state() {
    return this.session?.state || ITEM_INSPECTION_STATES.IDLE;
  }

  get ownsPlayerCamera() {
    return this.session !== null;
  }

  canInspect(inspectable) {
    return isPickupableInspectable(inspectable);
  }

  open(inspectable, options = {}) {
    if (!this.canInspect(inspectable)) return false;
    if (this.session) {
      this.close({ immediate: true });
    }

    const root = inspectable.root;
    const controller = this.getController?.() || null;
    const mainCamera = this.getCamera?.() || this.scene?.activeCamera || null;
    const actorRoot = this.getActorRoot?.() || controller?.actorRoot || null;
    const actorPosition = actorRoot?.position?.clone?.() || BABYLON.Vector3.Zero();
    const actorYaw = actorRoot?.rotation?.y ?? 0;
    const headHeight = controller?.options?.firstPersonHeadHeight ?? 1.56;

    const savedTransform = captureNodeTransform(root);
    const bounds = computeNodeBounds(root);
    const metadata = resolveItemMetadata(inspectable);

    const framing = computeInspectionFraming({
      actorPosition,
      actorYaw,
      headHeight,
      itemCenter: bounds.center,
      itemDiagonal: bounds.diagonal,
    });

    // Unfreeze & detach the item onto a centered rotation pivot so 360-degree
    // tumbling rotates cleanly around the object's visual center.
    for (const entry of savedTransform.meshStates) {
      entry.node.unfreezeWorldMatrix?.();
      if ("doNotSyncBoundingInfo" in entry.node) entry.node.doNotSyncBoundingInfo = false;
      if ("isPickable" in entry.node) entry.node.isPickable = false;
      if ("checkCollisions" in entry.node) entry.node.checkCollisions = false;
    }

    const pivot = new BABYLON.TransformNode("world-item-inspection-pivot", this.scene);
    pivot.position.copyFrom(bounds.center);
    pivot.rotationQuaternion = BABYLON.Quaternion.Identity();
    if (typeof root.setParent === "function") {
      root.setParent(pivot);
    } else {
      root.parent = pivot;
    }

    const startCameraPos = mainCamera?.position?.clone?.() || framing.eye.clone();
    const startCameraTarget = typeof mainCamera?.getTarget === "function"
      ? mainCamera.getTarget().clone()
      : framing.presentPosition.clone();
    const startFov = Number.isFinite(mainCamera?.fov) ? mainCamera.fov : 0.8;

    const inspectionCamera = new BABYLON.FreeCamera(
      "world-item-inspection-camera",
      startCameraPos.clone(),
      this.scene,
    );
    inspectionCamera.inputs?.clear?.();
    inspectionCamera.minZ = 0.01;
    inspectionCamera.fov = startFov;
    inspectionCamera.setTarget(startCameraTarget);

    // Balanced inspection lighting scoped strictly to the held item's meshes
    // so dark rooms or shadows never obscure fine details.
    const itemMeshes = savedTransform.meshStates
      .map(entry => entry.node)
      .filter(node => node && typeof node.getTotalVertices === "function");
    const lights = this.#createInspectionLights(framing, itemMeshes);

    const previousCameraState = controller ? {
      cameraYaw: controller.cameraYaw,
      cameraPitch: controller.cameraPitch,
      cameraDistance: controller.cameraDistance,
      thirdPersonCameraDistance: controller.thirdPersonCameraDistance,
      firstPerson: Boolean(controller.firstPerson),
    } : null;

    const session = {
      inspectable,
      root,
      metadata,
      options,
      controller,
      previousActiveCamera: this.scene?.activeCamera || mainCamera,
      previousCameraState,
      previousMovementLocked: Boolean(controller?.movementLocked),
      savedTransform,
      pivot,
      inspectionCamera,
      lights,
      framing,
      startCameraPos,
      startCameraTarget,
      startFov,
      startPivotPos: bounds.center.clone(),
      startPivotQuat: BABYLON.Quaternion.Identity(),
      zoomFactor: 1,
      targetZoomFactor: 1,
      state: ITEM_INSPECTION_STATES.ENTERING,
      transitionElapsed: 0,
      resetting: null,
      collected: false,
      exitStartPivotPos: null,
      exitStartPivotQuat: null,
      exitStartCameraPos: null,
      exitStartCameraTarget: null,
      exitStartFov: INSPECTION_FOV,
      playerHidden: false,
    };

    this.session = session;
    if (this.scene) {
      this.scene.activeCamera = inspectionCamera;
    }
    controller?.keys?.clear?.();
    controller?.setMovementLocked?.(true);
    if (previousCameraState?.firstPerson) {
      this.setPlayerModelVisible(false);
      session.playerHidden = true;
    }

    this.#bindControls(session);
    this.#updateHud(session, true);
    this.onActiveChanged(true, session);
    return true;
  }

  rotate(yawDelta, pitchDelta) {
    const session = this.session;
    if (!session || session.state === ITEM_INSPECTION_STATES.EXITING) return false;
    if (!Number.isFinite(yawDelta) || !Number.isFinite(pitchDelta)) return false;
    if (Math.abs(yawDelta) < 1e-8 && Math.abs(pitchDelta) < 1e-8) return false;
    session.resetting = null;
    rotateInspectionPivot(session.pivot, session.inspectionCamera, yawDelta, pitchDelta);
    return true;
  }

  zoom(delta) {
    const session = this.session;
    if (!session || session.state === ITEM_INSPECTION_STATES.EXITING) return false;
    if (!Number.isFinite(delta) || delta === 0) return false;
    session.targetZoomFactor = Math.max(
      MIN_ZOOM_FACTOR,
      Math.min(MAX_ZOOM_FACTOR, session.targetZoomFactor + delta),
    );
    return true;
  }

  resetView() {
    const session = this.session;
    if (!session || session.state === ITEM_INSPECTION_STATES.EXITING) return false;
    session.resetting = {
      elapsed: 0,
      fromQuat: session.pivot.rotationQuaternion?.clone?.() || BABYLON.Quaternion.Identity(),
      fromZoom: session.zoomFactor,
    };
    session.targetZoomFactor = 1;
    return true;
  }

  async take() {
    const session = this.session;
    if (!session || !session.metadata.collectible || session.state === ITEM_INSPECTION_STATES.EXITING) {
      return false;
    }
    const handler = session.inspectable?.onTake || session.options?.onTake;
    let accepted = true;
    if (typeof handler === "function") {
      accepted = (await handler(session.inspectable)) !== false;
    }
    if (!accepted || this.session !== session) return false;
    session.collected = true;
    this.close({ immediate: true, collected: true });
    return true;
  }

  update(deltaSeconds = 0) {
    const session = this.session;
    if (!session || !Number.isFinite(deltaSeconds) || deltaSeconds < 0) return false;
    const dt = Math.min(0.1, deltaSeconds);

    if (session.state === ITEM_INSPECTION_STATES.ENTERING) {
      session.transitionElapsed += dt;
      const t = Math.min(1, session.transitionElapsed / ENTER_DURATION_SECONDS);
      const eased = easeOutCubic(t);

      BABYLON.Vector3.LerpToRef(
        session.startCameraPos,
        session.framing.eye,
        eased,
        session.inspectionCamera.position,
      );
      const lookTarget = BABYLON.Vector3.Lerp(
        session.startCameraTarget,
        session.framing.presentPosition,
        eased,
      );
      session.inspectionCamera.setTarget(lookTarget);
      session.inspectionCamera.fov = session.startFov + (INSPECTION_FOV - session.startFov) * eased;

      BABYLON.Vector3.LerpToRef(
        session.startPivotPos,
        session.framing.presentPosition,
        eased,
        session.pivot.position,
      );
      BABYLON.Quaternion.SlerpToRef(
        session.startPivotQuat,
        session.framing.baseRotation,
        eased,
        session.pivot.rotationQuaternion,
      );

      if (!session.playerHidden && t >= 0.35) {
        this.setPlayerModelVisible(false);
        session.playerHidden = true;
      }

      this.#syncLightPositions(session);

      if (t >= 1) {
        session.state = ITEM_INSPECTION_STATES.INSPECTING;
        session.transitionElapsed = 0;
      }
      return true;
    }

    if (session.state === ITEM_INSPECTION_STATES.INSPECTING) {
      // Keyboard 360-degree rotation (Arrows + WASD)
      const yawDir = (Number(this.keys.has("ArrowRight") || this.keys.has("KeyD"))
        - Number(this.keys.has("ArrowLeft") || this.keys.has("KeyA")));
      const pitchDir = (Number(this.keys.has("ArrowDown") || this.keys.has("KeyS"))
        - Number(this.keys.has("ArrowUp") || this.keys.has("KeyW")));
      if (yawDir !== 0 || pitchDir !== 0) {
        this.rotate(
          yawDir * KEYBOARD_ROTATE_SPEED * dt,
          pitchDir * KEYBOARD_ROTATE_SPEED * dt,
        );
      }

      if (session.resetting) {
        session.resetting.elapsed += dt;
        const rt = Math.min(1, session.resetting.elapsed / RESET_DURATION_SECONDS);
        const eased = easeOutCubic(rt);
        BABYLON.Quaternion.SlerpToRef(
          session.resetting.fromQuat,
          session.framing.baseRotation,
          eased,
          session.pivot.rotationQuaternion,
        );
        session.zoomFactor = session.resetting.fromZoom + (1 - session.resetting.fromZoom) * eased;
        if (rt >= 1) session.resetting = null;
      } else if (Math.abs(session.targetZoomFactor - session.zoomFactor) > 1e-4) {
        const blend = Math.min(1, dt * 12);
        session.zoomFactor += (session.targetZoomFactor - session.zoomFactor) * blend;
      }

      const distance = session.framing.baseDistance * session.zoomFactor;
      session.pivot.position.copyFrom(
        session.framing.eye.add(session.framing.forward.scale(distance)),
      );
      session.inspectionCamera.position.copyFrom(session.framing.eye);
      session.inspectionCamera.setTarget(session.pivot.position);
      this.#syncLightPositions(session);
      return true;
    }

    if (session.state === ITEM_INSPECTION_STATES.EXITING) {
      session.transitionElapsed += dt;
      const t = Math.min(1, session.transitionElapsed / EXIT_DURATION_SECONDS);
      const eased = easeInOutCubic(t);

      BABYLON.Vector3.LerpToRef(
        session.exitStartCameraPos,
        session.startCameraPos,
        eased,
        session.inspectionCamera.position,
      );
      const lookTarget = BABYLON.Vector3.Lerp(
        session.exitStartCameraTarget,
        session.startCameraTarget,
        eased,
      );
      session.inspectionCamera.setTarget(lookTarget);
      session.inspectionCamera.fov = session.exitStartFov
        + (session.startFov - session.exitStartFov) * eased;

      BABYLON.Vector3.LerpToRef(
        session.exitStartPivotPos,
        session.startPivotPos,
        eased,
        session.pivot.position,
      );
      BABYLON.Quaternion.SlerpToRef(
        session.exitStartPivotQuat,
        session.startPivotQuat,
        eased,
        session.pivot.rotationQuaternion,
      );

      this.#syncLightPositions(session);

      if (t >= 1) {
        this.#finalize(session);
      }
      return true;
    }

    return true;
  }

  close({ immediate = false, collected = false } = {}) {
    const session = this.session;
    if (!session) return false;
    if (collected) session.collected = true;

    if (immediate || session.collected || session.state === ITEM_INSPECTION_STATES.EXITING) {
      this.#finalize(session);
      return true;
    }

    session.state = ITEM_INSPECTION_STATES.EXITING;
    session.transitionElapsed = 0;
    session.resetting = null;
    session.exitStartPivotPos = session.pivot.position.clone();
    session.exitStartPivotQuat = session.pivot.rotationQuaternion?.clone?.()
      || BABYLON.Quaternion.Identity();
    session.exitStartCameraPos = session.inspectionCamera.position.clone();
    session.exitStartCameraTarget = typeof session.inspectionCamera.getTarget === "function"
      ? session.inspectionCamera.getTarget().clone()
      : session.pivot.position.clone();
    session.exitStartFov = session.inspectionCamera.fov;
    this.#unbindControls();
    this.#updateHud(session, false);
    return true;
  }

  clear() {
    this.close({ immediate: true });
  }

  #createInspectionLights(framing, itemMeshes) {
    if (!this.scene) return [];
    const lights = [];
    const keyLight = new BABYLON.PointLight(
      "world-item-inspection-key-light",
      framing.eye.add(new BABYLON.Vector3(0.25, 0.3, 0.15)),
      this.scene,
    );
    keyLight.intensity = 0.95;
    keyLight.diffuse = new BABYLON.Color3(1.0, 0.97, 0.92);
    keyLight.specular = new BABYLON.Color3(0.35, 0.35, 0.35);
    keyLight.range = 6;
    if (itemMeshes.length > 0) keyLight.includedOnlyMeshes = itemMeshes;
    lights.push(keyLight);

    const fillLight = new BABYLON.HemisphericLight(
      "world-item-inspection-fill-light",
      new BABYLON.Vector3(0, 1, 0),
      this.scene,
    );
    fillLight.intensity = 0.45;
    fillLight.diffuse = new BABYLON.Color3(0.88, 0.92, 1.0);
    fillLight.groundColor = new BABYLON.Color3(0.45, 0.42, 0.38);
    if (itemMeshes.length > 0) fillLight.includedOnlyMeshes = itemMeshes;
    lights.push(fillLight);

    return lights;
  }

  #syncLightPositions(session) {
    const keyLight = session.lights[0];
    if (!keyLight || keyLight.isDisposed?.()) return;
    const camPos = session.inspectionCamera.position;
    const right = typeof session.inspectionCamera.getDirection === "function"
      ? session.inspectionCamera.getDirection(BABYLON.Axis.X)
      : BABYLON.Axis.X;
    const up = typeof session.inspectionCamera.getDirection === "function"
      ? session.inspectionCamera.getDirection(BABYLON.Axis.Y)
      : BABYLON.Axis.Y;
    keyLight.position.copyFrom(
      camPos.add(right.scale(0.28)).add(up.scale(0.24)),
    );
  }

  #bindControls(session) {
    this.#unbindControls();
    const canvas = this.dom?.canvas || null;
    const listen = (target, type, handler, options = { capture: true }) => {
      if (!target?.addEventListener) return;
      target.addEventListener(type, handler, options);
      this.listeners.push(() => target.removeEventListener(type, handler, options));
    };
    const stop = event => {
      event.preventDefault?.();
      event.stopImmediatePropagation?.();
    };
    const isEditable = event => Boolean(
      event.target?.isContentEditable
      || ["INPUT", "TEXTAREA", "SELECT"].includes(event.target?.tagName),
    );

    listen(this.dom?.itemInspectionClose, "click", () => this.close(), false);
    listen(this.dom?.itemInspectionReset, "click", () => this.resetView(), false);
    listen(this.dom?.itemInspectionTake, "click", () => { void this.take(); }, false);

    const cancelCode = this.getBinding("cancel") || "KeyX";
    const rotateCodes = new Set([
      "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown",
      "KeyA", "KeyD", "KeyW", "KeyS",
    ]);

    listen(this.input, "keydown", event => {
      if (isEditable(event) || event.ctrlKey || event.metaKey || event.altKey) return;
      const code = event.code || "";
      if (event.key === "Escape" || code === "Escape" || code === cancelCode) {
        stop(event);
        if (!event.repeat) this.close();
        return;
      }
      if (rotateCodes.has(code)) {
        stop(event);
        this.keys.add(code);
        return;
      }
      if (code === "KeyR") {
        stop(event);
        if (!event.repeat) this.resetView();
        return;
      }
      if (code === "Equal" || code === "NumpadAdd") {
        stop(event);
        this.zoom(-0.12);
        return;
      }
      if (code === "Minus" || code === "NumpadSubtract") {
        stop(event);
        this.zoom(0.12);
        return;
      }
      if ((code === "Enter" || code === "Space") && session.metadata.collectible) {
        stop(event);
        if (!event.repeat) void this.take();
      }
    });

    listen(this.input, "keyup", event => {
      if (this.keys.delete(event.code)) {
        stop(event);
      }
    });

    listen(this.input, "blur", () => {
      this.keys.clear();
      this.#releaseDrag(canvas);
      this.rightClickDown = null;
    });

    listen(canvas, "pointerdown", event => {
      if (event.button === 2) {
        stop(event);
        this.rightClickDown = { id: event.pointerId, x: event.clientX, y: event.clientY };
        return;
      }
      if (this.drag || event.button !== 0) return;
      stop(event);
      this.drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
      canvas?.setPointerCapture?.(event.pointerId);
    });

    listen(canvas, "pointermove", event => {
      if (event.pointerId === this.drag?.id) {
        stop(event);
        const dx = event.clientX - this.drag.x;
        const dy = event.clientY - this.drag.y;
        this.rotate(dx * POINTER_ROTATE_SENSITIVITY, dy * POINTER_ROTATE_SENSITIVITY);
        this.drag.x = event.clientX;
        this.drag.y = event.clientY;
      }
    });

    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
      listen(canvas, type, event => {
        if (event.pointerId === this.rightClickDown?.id) {
          stop(event);
          const start = this.rightClickDown;
          this.rightClickDown = null;
          if (type === "pointerup") {
            const dist = Math.hypot(event.clientX - start.x, event.clientY - start.y);
            if (dist <= 8) this.close();
          }
          return;
        }
        if (event.pointerId !== this.drag?.id) return;
        stop(event);
        this.#releaseDrag(canvas);
      });
    }

    listen(canvas, "wheel", event => {
      stop(event);
      const direction = Math.sign(event.deltaY || 0);
      if (direction !== 0) this.zoom(direction * 0.1);
    });

    listen(canvas, "contextmenu", event => {
      stop(event);
    });

    for (const type of ["mousedown", "mouseup", "mousemove", "click", "dblclick"]) {
      listen(canvas, type, stop);
    }
  }

  #releaseDrag(canvas) {
    const id = this.drag?.id;
    this.drag = null;
    if (id !== undefined && canvas?.hasPointerCapture?.(id)) {
      canvas.releasePointerCapture(id);
    }
  }

  #unbindControls() {
    for (const remove of this.listeners) remove();
    this.listeners.length = 0;
    this.keys.clear();
    this.#releaseDrag(this.dom?.canvas);
    this.rightClickDown = null;
  }

  #updateHud(session, visible) {
    const hud = this.dom?.itemInspectionHud;
    if (!hud) return;
    if (!visible) {
      hud.hidden = true;
      return;
    }
    if (this.dom.itemInspectionTitle) {
      this.dom.itemInspectionTitle.textContent = session.metadata.title;
    }
    if (this.dom.itemInspectionDescription) {
      this.dom.itemInspectionDescription.textContent = session.metadata.description;
      this.dom.itemInspectionDescription.hidden = !session.metadata.description;
    }
    if (this.dom.itemInspectionCloseKey) {
      const cancelCode = this.getBinding("cancel");
      this.dom.itemInspectionCloseKey.textContent = cancelCode && cancelCode !== "Escape"
        ? `Esc / ${formatControlBinding(cancelCode)}`
        : "Esc";
    }
    if (this.dom.itemInspectionTake) {
      this.dom.itemInspectionTake.hidden = !session.metadata.collectible;
    }
    hud.hidden = false;
  }

  #finalize(session) {
    if (this.session !== session) return;
    this.session = null;
    this.#unbindControls();
    this.#updateHud(session, false);

    restoreNodeTransform(session.root, session.savedTransform, {
      collected: session.collected,
    });

    if (session.pivot && !session.pivot.isDisposed?.()) {
      session.pivot.dispose();
    }

    for (const light of session.lights) {
      if (light && !light.isDisposed?.()) {
        light.dispose();
      }
    }
    session.lights.length = 0;

    if (session.inspectionCamera) {
      if (this.scene && this.scene.activeCamera === session.inspectionCamera) {
        this.scene.activeCamera = session.previousActiveCamera;
      }
      if (!session.inspectionCamera.isDisposed?.()) {
        session.inspectionCamera.dispose();
      }
    }

    const controller = this.getController?.();
    if (controller && controller === session.controller && session.previousCameraState) {
      Object.assign(controller, session.previousCameraState);
      controller.setMovementLocked?.(session.previousMovementLocked);
      controller.updateCamera?.(1);
    } else if (session.controller) {
      session.controller.setMovementLocked?.(session.previousMovementLocked);
    }

    if (session.previousCameraState) {
      this.setPlayerModelVisible(!session.previousCameraState.firstPerson);
    }

    this.onActiveChanged(false, session);
  }
}
