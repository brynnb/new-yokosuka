import {
  NATIVE_SECONDARY_MOTION_MODEL_PROFILES,
} from "../data/native-secondary-motion-collision.web.js";
import { NATIVE_CONTROLLED_SURFACE_PROFILE,
  NATIVE_ANGULAR_MOTION_PARAMETERS } from "../data/native-articulated-surface.web.js";

const DEFAULT_CHAIN_PROFILE = Object.freeze({
  behavior: "chain",
  damping: 0.8,
  gravity: 1.1,
  restoring: 0.02,
  gravityStepByMode: null,
  maximumDeflectionRadians: 0.75,
  constraintIterations: 4,
  maximumStepDistance: 0.08,
  resetDistance: 0.75,
});

// FUN_0c132a58 dispatches MT5 render-node types 0x78..0x8d to native OSAG
// handlers. Type 0x78 is the articulated-chain handler used by KOK_M's
// fourteen-piece ponytail. Strands and angular surfaces have separate
// behaviors; uncharacterized types remain disabled. Treating every
// special node as hair would animate eyes, garment anchors, and attachments.
export const NATIVE_OSAG_CHAIN_NODE_TYPE = 0x78;
export const NATIVE_OSAG_STRAND_NODE_TYPE = 0x79;
// MGR_M and KOK_M have type-0x81 chains beneath their arm hierarchies.
// The executable routes them to the bounded-angular surface handler at
// 0x0c135bec. These are sleeves, not a second ponytail solver.
export const NATIVE_OSAG_ARTICULATED_SURFACE_NODE_TYPE = 0x81;
export const NATIVE_OSAG_RADIAL_SURFACE_NODE_TYPE = 0x83;
export const NATIVE_OSAG_SIMULATED_NODE_TYPES = Object.freeze([
  NATIVE_OSAG_CHAIN_NODE_TYPE,
  NATIVE_OSAG_STRAND_NODE_TYPE,
  ...Object.keys(NATIVE_ANGULAR_MOTION_PARAMETERS).map(Number),
  NATIVE_OSAG_ARTICULATED_SURFACE_NODE_TYPE,
  NATIVE_OSAG_RADIAL_SURFACE_NODE_TYPE,
]);

const MGR_OPENING_RUNTIME_MODE = 1;
// FUN_0c133b84 (0x79) branches these model identities to 0x0c133fce, clamping
// both primary and secondary angular amplitude to 1.2 deg (0x0c134018) with
// +20/-30 deg phase steps (0x0c133e94/0x0c133e98) and 0.2 deg/frame approach.
const NATIVE_STRAND_1P2_DEG_MODELS = new Set([
  "RFD", "JMF", "NZM", "HGR", "MGR", "HGS", "SEU", "HGY", "KHY",
]);

const NODE_TYPE_PROFILES = Object.freeze({
  [NATIVE_OSAG_ARTICULATED_SURFACE_NODE_TYPE]: Object.freeze({
    behavior: "articulated-surface",
    angularAmplitudeDegrees: 1.5,
    angularApproachDegrees: 0.19999998807907104,
    primaryPhaseStepDegrees: 10,
    secondaryPhaseStepDegrees: -15,
    primaryBiasDegrees: -1.5,
    secondaryBiasDegrees: -1.5,
    fixedTurnUnitsPer45Degrees: 8192,
  }),
});

const MODEL_PROFILES = Object.freeze({
  // FUN_0c132e14 has an explicit KOK branch. The constants surrounding that
  // branch retain 0.6 of the previous endpoint displacement. Its downward
  // step is 0.025 for modes 0/1 and 4+, 0.035 for mode 2, and 0.03 for mode 3.
  // None of those values is a positional spring. Keep the native model
  // identity here rather than leaking a
  // SORY/OP00 special case into presentation or cutscene configuration.
  KOK: Object.freeze({
    damping: NATIVE_SECONDARY_MOTION_MODEL_PROFILES.KOK.retainedDisplacement,
    gravity: 0,
    restoring: 0,
    gravityStepByMode:
      NATIVE_SECONDARY_MOTION_MODEL_PROFILES.KOK.downwardStepByMode,
    maximumDeflectionRadians: 0.6,
    constraintIterations: 5,
    maximumStepDistance: 0.08,
    resetDistance: 0.75,
  }),
});

export function nativeSecondaryMotionModelIdentity(modelCode) {
  const normalized = String(modelCode || "").trim().toUpperCase();
  if (!normalized) return null;
  return normalized.replace(/_[A-Z0-9]$/, "");
}

export function nativeSecondaryMotionProfile({
  modelCode,
  nodeType,
  runtimeMode = 0,
} = {}) {
  if (!NATIVE_OSAG_SIMULATED_NODE_TYPES.includes(nodeType)) return null;
  const identity = nativeSecondaryMotionModelIdentity(modelCode);
  // 0x79 (FUN_0c133b84) drives bounded angular oscillation via FUN_0c136a00 /
  // FUN_0c136a54 rather than a free-endpoint Verlet chain. KOK (0x0c133d8e ->
  // 0x0c133fe2) explicitly zeroes both primary and secondary amplitudes.
  if (identity === "KOK" && nodeType === NATIVE_OSAG_STRAND_NODE_TYPE) {
    return null;
  }
  const angularParameters = nodeType === NATIVE_OSAG_STRAND_NODE_TYPE
    ? (
        NATIVE_STRAND_1P2_DEG_MODELS.has(identity)
          ? {
              primaryPhaseStepDegrees: 20,
              secondaryPhaseStepDegrees: -30,
              angularApproachDegrees: 0.19999998807907104,
              maximumAmplitudeDegrees: 1.2,
              baselineAmplitudeDegrees:
                identity === "MGR" && runtimeMode === MGR_OPENING_RUNTIME_MODE
                  ? 1.2
                  : 0,
            }
          : NATIVE_ANGULAR_MOTION_PARAMETERS["0x7c"]
      )
    : NATIVE_ANGULAR_MOTION_PARAMETERS[`0x${nodeType.toString(16)}`];
  if (angularParameters) {
    // Native handlers agree on bounded X/Z angular output, not free cloth
    // endpoints. The input below is a shared velocity-based approximation of
    // their owner history; native per-model wind/contact branches are not
    // reconstructed. No invented character-specific amplitude or collider.
    return Object.freeze({ ...DEFAULT_CHAIN_PROFILE,
      behavior: "angular-inertia", primaryMotionScale: 1, secondaryMotionScale: 1,
      maximumAmplitudeDegrees: DEFAULT_CHAIN_PROFILE.maximumDeflectionRadians * 180 / Math.PI,
      angularApproachDegrees: NODE_TYPE_PROFILES[0x81].angularApproachDegrees,
      primaryBiasDegrees: 0, secondaryBiasDegrees: 0,
      fixedTurnUnitsPer45Degrees: NODE_TYPE_PROFILES[0x81].fixedTurnUnitsPer45Degrees,
      ...angularParameters });
  }
  if (nodeType === NATIVE_OSAG_RADIAL_SURFACE_NODE_TYPE) {
    return Object.freeze({ behavior: "vertex-radial-projection" });
  }
  // The same 0x81 handler has a KOK branch driven by operation 0x0164.
  // These are native model-family parameters, not a tattoo-shot override.
  if (identity === "KOK" && nodeType === NATIVE_OSAG_ARTICULATED_SURFACE_NODE_TYPE) {
    return Object.freeze({ behavior: "articulated-surface", controlled: true,
      ...NATIVE_CONTROLLED_SURFACE_PROFILE });
  }
  const nodeTypeProfile = NODE_TYPE_PROFILES[nodeType] || null;
  if (
    nodeType === NATIVE_OSAG_ARTICULATED_SURFACE_NODE_TYPE
    && identity !== "SIN"
    && (identity !== "MGR" || runtimeMode !== MGR_OPENING_RUNTIME_MODE)
  ) return null;
  return Object.freeze({
    ...DEFAULT_CHAIN_PROFILE,
    ...(nodeType === NATIVE_OSAG_CHAIN_NODE_TYPE && identity
      ? MODEL_PROFILES[identity]
      : null),
    ...nodeTypeProfile,
    turbulenceStep: 0,
  });
}

export function nativeSecondaryMotionNodeTypes({
  modelCode,
  runtimeMode = 0,
} = {}) {
  return Object.freeze(NATIVE_OSAG_SIMULATED_NODE_TYPES.filter(nodeType => (
    nativeSecondaryMotionProfile({ modelCode, nodeType, runtimeMode }) !== null
  )));
}
