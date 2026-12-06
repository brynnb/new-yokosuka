import * as BABYLON from "../../src/rendering/babylonCore.js";

const DEFAULT_STANDING_EYE_HEIGHT = 1.54;
const HEAD_RENDER_KEY = -67;
const EYE_UP_OFFSET = 0.08;
const EYE_FORWARD_OFFSET = 0.05;
const CHEST_DROP_OFFSET = 0.28;

function finiteVec3(values) {
  return Array.isArray(values)
    && values.length === 3
    && values.every(Number.isFinite);
}

function normalizedHorizontal(vec, fallback = [0, 0, -1]) {
  const length = Math.hypot(vec[0], vec[2]);
  if (length > 1e-5) {
    return [vec[0] / length, 0, vec[2] / length];
  }
  return [...fallback];
}

function normalizedVec3(vec, fallback) {
  const length = Math.hypot(vec[0], vec[1], vec[2]);
  if (length > 1e-5) {
    return [vec[0] / length, vec[1] / length, vec[2] / length];
  }
  return [...fallback];
}

function actorIsVisible(actor) {
  if (!actor) return false;
  if (actor.visible === true) return true;
  if (actor.visible === false || actor.presented === false) return false;
  if (typeof actor.root?.isEnabled === "function" && !actor.root.isEnabled()) {
    return false;
  }
  if (
    typeof actor.model?.renderRoot?.isEnabled === "function"
    && !actor.model.renderRoot.isEnabled()
  ) {
    return false;
  }
  return true;
}

function resolveRawHeadMatrix(model) {
  if (!model) return null;
  const routed = model.latestRetargetedRoutes?.get?.(HEAD_RENDER_KEY);
  if (routed?.length === 16) {
    return { matrix: routed, source: "route-67" };
  }
  const familyNodes = model.latestControllerFamily?.nodes;
  const matrices = model.latestControllerMatrices;
  if (Array.isArray(familyNodes) && Array.isArray(matrices)) {
    const headNode = (
      familyNodes.find(node => node?.type === 5)
      || familyNodes.find(node => node?.type === 4)
    );
    const matrix = headNode ? matrices[headNode.index] : null;
    if (matrix?.length === 16) {
      return { matrix, source: "controller-head" };
    }
  }
  const bindMatrices = model.renderRoot?._mt5CharacterWorldMatrices;
  if (bindMatrices instanceof Map) {
    const bindHead = bindMatrices.get(HEAD_RENDER_KEY);
    if (bindHead?.length === 16) {
      return { matrix: bindHead, source: "bind-67" };
    }
  }
  return null;
}

function contentWorldMatrix(actor) {
  const model = actor?.model;
  const contentRoot = (
    model?.loader?.characterContentRoot?.(model.renderRoot)
    || model?.renderRoot
    || actor?.root
    || null
  );
  if (!contentRoot || typeof contentRoot.computeWorldMatrix !== "function") {
    return null;
  }
  return contentRoot.computeWorldMatrix(true);
}

function rootWorldPosition(actor) {
  const root = actor?.root || actor?.model?.renderRoot || null;
  if (!root) return null;
  if (typeof root.computeWorldMatrix === "function") {
    root.computeWorldMatrix(true);
  }
  if (typeof root.getAbsolutePosition === "function") {
    const pos = root.getAbsolutePosition();
    if (Number.isFinite(pos?.x) && Number.isFinite(pos?.y) && Number.isFinite(pos?.z)) {
      return [pos.x, pos.y, pos.z];
    }
  }
  if (root.position && Number.isFinite(root.position.x)) {
    return [root.position.x, root.position.y, root.position.z];
  }
  return null;
}

function resolveHierarchyBounds(actor) {
  const target = actor?.model?.renderRoot || actor?.root;
  if (!target || typeof target.getHierarchyBoundingVectors !== "function") {
    return null;
  }
  try {
    const bounds = target.getHierarchyBoundingVectors(true);
    const min = bounds?.min;
    const max = bounds?.max;
    if (
      !min || !max
      || ![min.x, min.y, min.z, max.x, max.y, max.z].every(Number.isFinite)
      || max.y <= min.y + 0.1
    ) {
      return null;
    }
    return { min, max };
  } catch {
    return null;
  }
}

// Resolves a live character actor into world-space head/eye/facing coordinates
// in Babylon space. Reads the live animated MT5 -67 FACE route first so seated,
// crouching, and standing eye heights are tracked accurately without guessing.
export function resolveActorHeadPose(actor) {
  if (!actor) return null;
  const tag = String(actor.tag || actor.actorCode || "").toUpperCase();
  if (!tag) return null;
  const visible = actorIsVisible(actor);

  // Synthetic test fixtures may provide a pre-resolved Babylon-space headPose.
  if (actor.headPose && finiteVec3(actor.headPose.eyeWorld)) {
    const eyeWorld = [...actor.headPose.eyeWorld];
    const rootWorld = finiteVec3(actor.headPose.rootWorld)
      ? [...actor.headPose.rootWorld]
      : [eyeWorld[0], Math.max(0, eyeWorld[1] - DEFAULT_STANDING_EYE_HEIGHT), eyeWorld[2]];
    const headForwardWorld = normalizedVec3(
      actor.headPose.headForwardWorld || actor.headPose.bodyForwardWorld || [0, 0, -1],
      [0, 0, -1],
    );
    const bodyForwardWorld = normalizedHorizontal(
      actor.headPose.bodyForwardWorld || headForwardWorld,
      [0, 0, -1],
    );
    const headUpWorld = normalizedVec3(actor.headPose.headUpWorld || [0, 1, 0], [0, 1, 0]);
    const headPivotWorld = finiteVec3(actor.headPose.headPivotWorld)
      ? [...actor.headPose.headPivotWorld]
      : [eyeWorld[0], eyeWorld[1] - EYE_UP_OFFSET, eyeWorld[2]];
    return {
      tag,
      visible,
      rootWorld,
      headPivotWorld,
      eyeWorld,
      chestWorld: [eyeWorld[0], eyeWorld[1] - CHEST_DROP_OFFSET, eyeWorld[2]],
      headForwardWorld,
      bodyForwardWorld,
      headUpWorld,
      eyeHeightAboveRoot: eyeWorld[1] - rootWorld[1],
      source: actor.headPose.source || "explicit",
      root: actor.root || null,
    };
  }

  const rootWorld = rootWorldPosition(actor);
  const contentWorld = contentWorldMatrix(actor);

  // In MT5/MOTN character space, -Z is body forward (verified against real
  // ECHO/GRKN/YKC models where -67 rowX aligns with local (0, 0, -1)).
  const bodyForwardRaw = contentWorld
    ? BABYLON.Vector3.TransformNormal(new BABYLON.Vector3(0, 0, -1), contentWorld)
    : (actor.root?.forward || new BABYLON.Vector3(0, 0, -1));
  const bodyForwardWorld = normalizedHorizontal(
    [bodyForwardRaw.x, bodyForwardRaw.y, bodyForwardRaw.z],
    [0, 0, -1],
  );

  const headEntry = resolveRawHeadMatrix(actor.model);
  if (headEntry && contentWorld) {
    const m = headEntry.matrix;
    const pivotVec = BABYLON.Vector3.TransformCoordinates(
      new BABYLON.Vector3(m[12], m[13], m[14]),
      contentWorld,
    );
    // In Shenmue -67 FACE local basis: rowX (m[0..2]) is face forward,
    // rowZ (m[8..10]) is head up (verified against live MOTN poses).
    const rowX = BABYLON.Vector3.TransformNormal(
      new BABYLON.Vector3(m[0], m[1], m[2]),
      contentWorld,
    );
    const rowZ = BABYLON.Vector3.TransformNormal(
      new BABYLON.Vector3(m[8], m[9], m[10]),
      contentWorld,
    );
    const headPivotWorld = [pivotVec.x, pivotVec.y, pivotVec.z];
    const headForwardWorld = normalizedVec3([rowX.x, rowX.y, rowX.z], bodyForwardWorld);
    const headUpWorld = normalizedVec3([rowZ.x, rowZ.y, rowZ.z], [0, 1, 0]);
    const eyeWorld = [
      headPivotWorld[0] + headUpWorld[0] * EYE_UP_OFFSET + headForwardWorld[0] * EYE_FORWARD_OFFSET,
      headPivotWorld[1] + headUpWorld[1] * EYE_UP_OFFSET + headForwardWorld[1] * EYE_FORWARD_OFFSET,
      headPivotWorld[2] + headUpWorld[2] * EYE_UP_OFFSET + headForwardWorld[2] * EYE_FORWARD_OFFSET,
    ];
    const baseRoot = rootWorld || [headPivotWorld[0], 0, headPivotWorld[2]];
    return {
      tag,
      visible,
      rootWorld: baseRoot,
      headPivotWorld,
      eyeWorld,
      chestWorld: [eyeWorld[0], eyeWorld[1] - CHEST_DROP_OFFSET, eyeWorld[2]],
      headForwardWorld,
      bodyForwardWorld,
      headUpWorld,
      eyeHeightAboveRoot: eyeWorld[1] - baseRoot[1],
      source: headEntry.source,
      root: actor.root || null,
    };
  }

  const bounds = resolveHierarchyBounds(actor);
  if (bounds) {
    const height = bounds.max.y - bounds.min.y;
    const centerX = (bounds.min.x + bounds.max.x) * 0.5;
    const centerZ = (bounds.min.z + bounds.max.z) * 0.5;
    const eyeY = bounds.max.y - height * 0.14;
    const baseRoot = rootWorld || [centerX, bounds.min.y, centerZ];
    const eyeWorld = [
      centerX + bodyForwardWorld[0] * EYE_FORWARD_OFFSET,
      eyeY,
      centerZ + bodyForwardWorld[2] * EYE_FORWARD_OFFSET,
    ];
    return {
      tag,
      visible,
      rootWorld: baseRoot,
      headPivotWorld: [centerX, eyeY - EYE_UP_OFFSET, centerZ],
      eyeWorld,
      chestWorld: [centerX, eyeY - CHEST_DROP_OFFSET, centerZ],
      headForwardWorld: bodyForwardWorld,
      bodyForwardWorld,
      headUpWorld: [0, 1, 0],
      eyeHeightAboveRoot: eyeY - baseRoot[1],
      source: "bounds",
      root: actor.root || null,
    };
  }

  if (!rootWorld) return null;
  const eyeWorld = [
    rootWorld[0] + bodyForwardWorld[0] * EYE_FORWARD_OFFSET,
    rootWorld[1] + DEFAULT_STANDING_EYE_HEIGHT,
    rootWorld[2] + bodyForwardWorld[2] * EYE_FORWARD_OFFSET,
  ];
  return {
    tag,
    visible,
    rootWorld,
    headPivotWorld: [rootWorld[0], rootWorld[1] + DEFAULT_STANDING_EYE_HEIGHT - EYE_UP_OFFSET, rootWorld[2]],
    eyeWorld,
    chestWorld: [rootWorld[0], rootWorld[1] + DEFAULT_STANDING_EYE_HEIGHT - CHEST_DROP_OFFSET, rootWorld[2]],
    headForwardWorld: bodyForwardWorld,
    bodyForwardWorld,
    headUpWorld: [0, 1, 0],
    eyeHeightAboveRoot: DEFAULT_STANDING_EYE_HEIGHT,
    source: "root-fallback",
    root: actor.root || null,
  };
}
