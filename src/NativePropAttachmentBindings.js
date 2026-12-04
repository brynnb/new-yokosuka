import { Mt5Loader } from "./Mt5Loader.js";
import {
  buildNativeHandPalette,
  NATIVE_HAND_BONE_COUNT,
  NATIVE_HAND_POSE_SLOT_ORDER,
  nativeHandAttachmentMatrix,
} from "./NativeHandRig.js";
import { scheduledLocalObjectTurnRadians } from "./ScheduledActorLocalObjects.js";

const FULL_TURN = Math.PI * 2;

/**
 * Exact Shenmue I Dreamcast MOMT controller node types from 1ST_READ.BIN
 * (controller family table at 0x0c293ea4, consumed by FIXO 0x00e6 and HAND 0x0c0de682).
 */
export const NATIVE_HAND_CONTROLLER_IDS = Object.freeze({
  root: 0,
  spine: 2,
  head: 5,
  leftForearm: 11,
  leftWrist: 12,
  rightWrist: 18,
  hips: 20,
});

/**
 * Signed HRCM render keys for low-detail body hand roots (-66 left, -65 right)
 * used by TELM (0x00f1) and MHND (0x0081).
 */
export const NATIVE_BODY_HAND_RENDER_KEYS = Object.freeze({
  left: -66,
  right: -65,
});

/**
 * Exact MHND (0x0081) body-hand finger render keys driven by FUN_0c0d8f30/0c0d9044.
 */
export const NATIVE_BODY_FINGER_RENDER_KEYS = Object.freeze({
  right: Object.freeze({
    root: -65,
    thumb: Object.freeze([25, 26]),
    index: Object.freeze([28, 29]),
    fingers: Object.freeze([31, 32]),
  }),
  left: Object.freeze({
    root: -66,
    thumb: Object.freeze([40, 41]),
    index: Object.freeze([43, 44]),
    fingers: Object.freeze([46, 47]),
  }),
});

/**
 * Exact 71-bone detailed hand rig (*_HM.BIN) finger bone IDs matching
 * NATIVE_HAND_POSE_SLOT_ORDER (19 vectors installed by 0x005e).
 */
export const NATIVE_DETAILED_HAND_FINGER_BONES = Object.freeze({
  slotOrder: NATIVE_HAND_POSE_SLOT_ORDER,
  thumb: Object.freeze([31, 30, 29]),
  index: Object.freeze([35, 34, 33, 32]),
  middle: Object.freeze([39, 38, 37, 36]),
  ring: Object.freeze([43, 42, 41, 40]),
  pinky: Object.freeze([47, 46, 45, 44]),
});

/**
 * Exact TELM (0x00f1) hand-to-receiver correction from 1ST_READ.BIN consumer 0x0c16bb8c.
 */
export const NATIVE_TELM_HAND_CORRECTION = Object.freeze({
  translation: Object.freeze([0.07499999552965164, 0.02499999850988388, 0]),
  rotationAxis: "z",
  rotationFixedTurnRaw: 0x4000,
});

export function nativeControllerIdForHandSide(side) {
  if (side === "left") return NATIVE_HAND_CONTROLLER_IDS.leftWrist;
  if (side === "right") return NATIVE_HAND_CONTROLLER_IDS.rightWrist;
  return null;
}

export function nativeBodyRenderKeyForHandSide(side) {
  if (side === "left") return NATIVE_BODY_HAND_RENDER_KEYS.left;
  if (side === "right") return NATIVE_BODY_HAND_RENDER_KEYS.right;
  return null;
}

export function nativeHandSideForControllerId(controlId) {
  if (controlId === NATIVE_HAND_CONTROLLER_IDS.leftWrist) return "left";
  if (controlId === NATIVE_HAND_CONTROLLER_IDS.rightWrist) return "right";
  return null;
}

function isFiniteMatrix16(value) {
  return (
    (Array.isArray(value) || ArrayBuffer.isView(value))
    && value.length === 16
    && Array.from(value).every(Number.isFinite)
  );
}

function signedRenderKey(node) {
  if (Number.isInteger(node?.renderKey)) return node.renderKey;
  const low16 = Number(node?.flag) & 0xffff;
  return low16 >= 0x8000 ? low16 - 0x10000 : low16;
}

/**
 * Build a source-space correction matrix from either a TELM-style single-axis
 * correction ({ translation, rotationAxis, rotationFixedTurnRaw }) or a general
 * three-axis fixed-turn correction ({ translation, rotationRaw }).
 */
export function nativeHandCorrectionMatrix(correction) {
  if (!correction) return null;
  const [x, y, z] = correction.translation || [0, 0, 0];
  if (![x, y, z].every(Number.isFinite)) {
    throw new TypeError("native hand correction translation must be finite");
  }
  let rx = 0;
  let ry = 0;
  let rz = 0;
  if (Array.isArray(correction.rotationRaw)) {
    if (correction.rotationRaw.length !== 3 || !correction.rotationRaw.every(Number.isInteger)) {
      throw new TypeError("native hand correction rotationRaw must contain three integers");
    }
    rx = scheduledLocalObjectTurnRadians(correction.rotationRaw[0]);
    ry = scheduledLocalObjectTurnRadians(correction.rotationRaw[1]);
    rz = scheduledLocalObjectTurnRadians(correction.rotationRaw[2]);
  } else if (correction.rotationAxis) {
    const angle = (correction.rotationFixedTurnRaw / 0x10000) * FULL_TURN;
    if (!Number.isFinite(angle)) {
      throw new TypeError("native hand correction rotationFixedTurnRaw must be finite");
    }
    if (correction.rotationAxis === "x") rx = angle;
    else if (correction.rotationAxis === "y") ry = angle;
    else if (correction.rotationAxis === "z") rz = angle;
    else throw new TypeError(`unsupported native hand correction axis ${correction.rotationAxis}`);
  }
  return Mt5Loader.sourceTransformMatrix({
    scl: { x: 1, y: 1, z: 1 },
    rot: { x: rx, y: ry, z: rz },
    pos: { x, y, z },
  });
}

/**
 * Compose a Dreamcast row-vector prop attachment transform:
 *   local(translation, rotationRaw) * [handCorrection] * parentMatrix
 */
export function composeNativePropAttachmentMatrix({
  parentMatrix,
  translation,
  rotationRaw,
  handCorrection = null,
}) {
  if (!isFiniteMatrix16(parentMatrix)) return null;
  const local = Mt5Loader.sourceTransformMatrix({
    scl: { x: 1, y: 1, z: 1 },
    rot: {
      x: scheduledLocalObjectTurnRadians(rotationRaw[0]),
      y: scheduledLocalObjectTurnRadians(rotationRaw[1]),
      z: scheduledLocalObjectTurnRadians(rotationRaw[2]),
    },
    pos: {
      x: translation[0],
      y: translation[1],
      z: translation[2],
    },
  });
  const parent = Array.from(parentMatrix);
  const correctedParent = handCorrection
    ? Mt5Loader.rowMultiply(nativeHandCorrectionMatrix(handCorrection), parent)
    : parent;
  return Mt5Loader.rowMultiply(local, correctedParent);
}

/**
 * Convert an HM bone matrix from internal HM hand coordinates into MT5 wrist space
 * (matching deformNativeHandVertices' exact axis swap and left-hand Z flip),
 * then compose with the live wrist attachment matrix and optional 0x00eb rotation.
 */
export function resolveNativeDetailedHandBoneMatrix({
  rig,
  pose = null,
  handSide,
  boneId,
  wristMatrix,
  componentRotationRaw = null,
}) {
  if (rig?.boneCount !== NATIVE_HAND_BONE_COUNT || !isFiniteMatrix16(wristMatrix)) {
    return null;
  }
  if (!Number.isInteger(boneId) || boneId < 0 || boneId >= NATIVE_HAND_BONE_COUNT) {
    return null;
  }
  if (handSide !== "left" && handSide !== "right") return null;
  const paletteIndex = rig.records.findIndex(record => record.boneId === boneId);
  if (paletteIndex < 0) return null;

  const palette = buildNativeHandPalette(rig, pose);
  const offset = paletteIndex * 16;
  const hmMatrix = Array.from(palette.subarray(offset, offset + 16));
  const flipZ = handSide === "left" ? -1 : 1;
  // HM space maps MT5 (x, y, z) -> (y, -x, flipZ * z) and back via (-py, px, flipZ * pz).
  const mt5ToHm = [
    0, -1, 0, 0,
    1, 0, 0, 0,
    0, 0, flipZ, 0,
    0, 0, 0, 1,
  ];
  const hmToMt5 = [
    0, 1, 0, 0,
    -1, 0, 0, 0,
    0, 0, flipZ, 0,
    0, 0, 0, 1,
  ];
  const wristLocalBone = Mt5Loader.rowMultiply(
    Mt5Loader.rowMultiply(mt5ToHm, hmMatrix),
    hmToMt5,
  );
  const effectiveWrist = Array.isArray(componentRotationRaw) && componentRotationRaw.length === 3
    ? nativeHandAttachmentMatrix(Array.from(wristMatrix), componentRotationRaw)
    : Array.from(wristMatrix);
  return Mt5Loader.rowMultiply(wristLocalBone, effectiveWrist);
}

/**
 * Resolve the parent source-space matrix for an attachment binding on an actor.
 * Supports:
 *   1. Detailed 71-bone HM rig bone (`handBoneId` + `handSide`)
 *   2. MOMT controller node (`controlId`, standard FIXO 0x00e6)
 *   3. Body HRCM render key (`renderKey`, e.g. -66/-65 or MHND finger keys)
 */
export function resolveActorAttachmentParentMatrix(actor, binding) {
  const model = actor?.model;
  if (!model) return null;

  if (Number.isInteger(binding.handBoneId)) {
    const side = binding.handSide || nativeHandSideForControllerId(binding.controlId);
    const controlId = binding.controlId ?? nativeControllerIdForHandSide(side);
    const nodes = model.latestControllerFamily?.nodes?.filter(node => node.type === controlId) || [];
    const wristMatrix = nodes.length === 1 ? model.latestControllerMatrices?.[nodes[0].index] : null;
    const detailedHand = actor.detailedHands?.[side] || model.detailedHands?.[side] || null;
    if (!wristMatrix || !detailedHand?.rig) return null;
    return resolveNativeDetailedHandBoneMatrix({
      rig: detailedHand.rig,
      pose: detailedHand.pose?.current || detailedHand.pose || null,
      handSide: side,
      boneId: binding.handBoneId,
      wristMatrix,
      componentRotationRaw: detailedHand.componentRotationRaw || null,
    });
  }

  if (Number.isInteger(binding.controlId)) {
    const nodes = model.latestControllerFamily?.nodes?.filter(
      node => node.type === binding.controlId,
    ) || [];
    const matrix = nodes.length === 1
      ? model.latestControllerMatrices?.[nodes[0].index]
      : null;
    if (isFiniteMatrix16(matrix)) return matrix;
  }

  if (Number.isInteger(binding.renderKey)) {
    const routed = model.latestRetargetedRoutes?.get(binding.renderKey);
    if (isFiniteMatrix16(routed)) return routed;
    const renderRoot = model.renderRoot;
    const node = (renderRoot?._mt5Nodes || []).find(
      candidate => signedRenderKey(candidate) === binding.renderKey,
    );
    if (node) {
      const worldMatrices = renderRoot?._mt5CharacterWorldMatrices
        || renderRoot?._mt5CharacterGpuRig?.worldMatrices;
      const world = worldMatrices?.get(node.addr)
        || model.loader?.sourceWorldMatrixForNode?.(node);
      if (isFiniteMatrix16(world)) return world;
    }
  }

  return null;
}
