import { Axis, Quaternion, Vector3 } from "../../src/rendering/babylonCore.js";
import { markWorldMeshDynamic } from "../../src/rendering/SceneSpatialIndex.js";

// Native JOMO shoe placement (LKUT / RKUT) has toes pointing in source -Z (into
// the house) with RKUT at X=-14.94 (right foot when facing -Z) and LKUT at
// X=-14.73 (left foot when facing -Z). Rotating the pair by PI around their
// midpoint faces both toes +Z (toward the front door, aligned with Fuku-san's
// shoes) with LKUT on Ryo's left (-14.94) and RKUT on Ryo's right (-14.73).
//
// In JHD0, LKUT / RKUT use the same native shoe geometry (heel near local Z=0,
// toe extending -0.264 m along -Z, sole flush at local Y=0). Placing them on
// dojo Step 3 centered at (0.32, 0.774, -22.45):
// - inwardAngle = -PI/2 -> toes point +X (into the dojo), LKUT at Z=-22.345, RKUT at Z=-22.555
// - outwardAngle = +PI/2 -> toes point -X (out toward stairs/yard), LKUT at Z=-22.555, RKUT at Z=-22.345
export const GENKAN_SHOE_ANGLE_INWARD = 0;
export const GENKAN_SHOE_ANGLE_DOORWARD = Math.PI;

export const SHOE_AREA_PROFILES = Object.freeze({
  JOMO: Object.freeze({
    area: "JOMO",
    inwardAngle: GENKAN_SHOE_ANGLE_INWARD,
    outwardAngle: GENKAN_SHOE_ANGLE_DOORWARD,
    placement: null,
  }),
  JHD0: Object.freeze({
    area: "JHD0",
    inwardAngle: -Math.PI / 2,
    outwardAngle: Math.PI / 2,
    placement: Object.freeze({
      centerX: 0.335,
      y: 0.778,
      centerZ: -22.45,
      halfSpacing: 0.105,
      heelOffsetZ: 0.12,
    }),
  }),
});

export function shoeAreaProfileForArea(area) {
  return SHOE_AREA_PROFILES[String(area || "").toUpperCase()] || null;
}

// Per-foot swap cues derived directly from Dreamcast MOTN kinematics (verified
// against rendered left=[23,24] / right=[18,19] anatomy):
// - AKI_NUGU_KUTU_225D_F (72 ticks, stepping up +0.225 m):
//     tick 39 -> right foot (18,19) lifts out of RKUT onto upper wooden floor
//     tick 52 -> left foot (23,24) lifts out of LKUT onto upper wooden floor
// - AKI_HAKU_KUTU_225D_F (83 ticks, stepping down -0.225 m):
//     tick 25 -> left foot (23,24) lands inside LKUT on lower surface
//     tick 40 -> right foot (18,19) lands inside RKUT on lower surface
// - AKI_HAKU_L_HUUTOU_ETC_OKODUKAI_F (150 ticks, JOMO allowance):
//     tick 82 -> left foot lands inside LKUT
//     tick 104 -> right foot lands inside RKUT
export const GENKAN_SHOE_CUE_TABLE = Object.freeze({
  genkanTakeOffShoes: Object.freeze({
    orientation: "inward",
    angle: GENKAN_SHOE_ANGLE_INWARD,
    initial: Object.freeze({
      ryo: Object.freeze({ left: true, right: true }),
      floor: Object.freeze({ left: false, right: false }),
    }),
    steps: Object.freeze([
      Object.freeze({
        tick: 39,
        ryo: Object.freeze({ left: true, right: false }),
        floor: Object.freeze({ left: false, right: true }),
      }),
      Object.freeze({
        tick: 52,
        ryo: Object.freeze({ left: false, right: false }),
        floor: Object.freeze({ left: true, right: true }),
      }),
    ]),
    final: Object.freeze({
      ryo: Object.freeze({ left: false, right: false }),
      floor: Object.freeze({ left: true, right: true }),
    }),
  }),
  genkanPutOnShoes: Object.freeze({
    orientation: "outward",
    angle: GENKAN_SHOE_ANGLE_DOORWARD,
    initial: Object.freeze({
      ryo: Object.freeze({ left: false, right: false }),
      floor: Object.freeze({ left: true, right: true }),
    }),
    steps: Object.freeze([
      Object.freeze({
        tick: 25,
        ryo: Object.freeze({ left: true, right: false }),
        floor: Object.freeze({ left: false, right: true }),
      }),
      Object.freeze({
        tick: 40,
        ryo: Object.freeze({ left: true, right: true }),
        floor: Object.freeze({ left: false, right: false }),
      }),
    ]),
    final: Object.freeze({
      ryo: Object.freeze({ left: true, right: true }),
      floor: Object.freeze({ left: false, right: false }),
    }),
  }),
  genkanPutOnShoesAllowance: Object.freeze({
    orientation: "outward",
    angle: GENKAN_SHOE_ANGLE_DOORWARD,
    initial: Object.freeze({
      ryo: Object.freeze({ left: false, right: false }),
      floor: Object.freeze({ left: true, right: true }),
    }),
    steps: Object.freeze([
      Object.freeze({
        tick: 82,
        ryo: Object.freeze({ left: true, right: false }),
        floor: Object.freeze({ left: false, right: true }),
      }),
      Object.freeze({
        tick: 104,
        ryo: Object.freeze({ left: true, right: true }),
        floor: Object.freeze({ left: false, right: false }),
      }),
    ]),
    final: Object.freeze({
      ryo: Object.freeze({ left: true, right: true }),
      floor: Object.freeze({ left: false, right: false }),
    }),
  }),
});

export function easeInOutCubic(t) {
  const u = Math.max(0, Math.min(1, t));
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
}

export function resolveGenkanShoeStage(animationState, tick = 0, area = "JOMO") {
  if (typeof animationState !== "string") return null;
  const separator = animationState.indexOf(":");
  if (separator < 0) return null;
  const emoteId = animationState.slice(0, separator);
  const phase = animationState.slice(separator + 1);
  const cue = GENKAN_SHOE_CUE_TABLE[emoteId];
  if (!cue) return null;
  const profile = shoeAreaProfileForArea(area) || SHOE_AREA_PROFILES.JOMO;
  const angle = cue.orientation === "inward" ? profile.inwardAngle : profile.outwardAngle;
  if (phase === "blendIn" || phase === "entry") {
    return {
      key: `${profile.area}:${emoteId}:initial`,
      emoteId,
      angle,
      ryo: cue.initial.ryo,
      floor: cue.initial.floor,
    };
  }
  if (phase === "blendOut" || phase === "exit") {
    return {
      key: `${profile.area}:${emoteId}:final`,
      emoteId,
      angle,
      ryo: cue.final.ryo,
      floor: cue.final.floor,
    };
  }
  if (phase !== "loop") return null;
  let stage = cue.initial;
  let stageIndex = -1;
  for (let i = 0; i < cue.steps.length; i += 1) {
    if (tick >= cue.steps[i].tick) {
      stage = cue.steps[i];
      stageIndex = i;
    }
  }
  return {
    key: `${profile.area}:${emoteId}:step:${stageIndex}`,
    emoteId,
    angle,
    ryo: stage.ryo,
    floor: stage.floor,
  };
}

function markShoeSubtreeDynamic(root) {
  if (!root) return;
  markWorldMeshDynamic(root);
  for (const child of root.getDescendants?.(false) || []) {
    if (child) markWorldMeshDynamic(child);
  }
}

function refreshSubtreeWorldMatrix(root) {
  root?.computeWorldMatrix?.(true);
  for (const child of root?.getDescendants?.(false) || []) {
    child?.computeWorldMatrix?.(true);
  }
}

function captureShoeRest(root, overridePos = null) {
  markShoeSubtreeDynamic(root);
  if (overridePos) {
    return {
      root,
      restPos: new Vector3(overridePos[0], overridePos[1], overridePos[2]),
      restQuat: Quaternion.Identity(),
    };
  }
  const restPos = root.position?.clone?.()
    || new Vector3(root.position?.x || 0, root.position?.y || 0, root.position?.z || 0);
  const restQuat = root.rotationQuaternion?.clone?.()
    || Quaternion.FromEulerAngles(
      root.rotation?.x || 0,
      root.rotation?.y || 0,
      root.rotation?.z || 0,
    );
  return { root, restPos, restQuat };
}

export class GenkanShoeChoreography {
  constructor({
    getWorld = () => null,
    getMeshes = () => [],
    setFootwearState = null,
    isOutdoorFootwear = null,
    turnDurationSeconds = 1.0,
  } = {}) {
    this.getWorld = getWorld;
    this.getMeshes = getMeshes;
    this.setFootwearState = typeof setFootwearState === "function" ? setFootwearState : null;
    this.isOutdoorFootwear = typeof isOutdoorFootwear === "function" ? isOutdoorFootwear : null;
    this.turnDurationSeconds = turnDurationSeconds;
    this.pair = null;
    this.lastStageKey = null;
    this.turnAnimation = null;
  }

  #resolvePair({ initializeOutward = false } = {}) {
    const world = this.getWorld();
    const profile = shoeAreaProfileForArea(world?.nativeArea);
    if (!profile) {
      this.pair = null;
      this.turnAnimation = null;
      return null;
    }
    const meshes = this.getMeshes() || [];
    let lkut = null;
    let rkut = null;
    for (const root of meshes) {
      const tag = root?.metadata?.runtimeObject?.objectTag;
      if (tag === "LKUT") lkut = root;
      else if (tag === "RKUT") rkut = root;
    }
    if (!lkut || !rkut) {
      this.pair = null;
      return null;
    }
    if (
      this.pair
      && this.pair.profile === profile
      && this.pair.left.root === lkut
      && this.pair.right.root === rkut
    ) {
      return this.pair;
    }
    const placement = profile.placement;
    const left = captureShoeRest(
      lkut,
      placement
        ? [placement.centerX + placement.halfSpacing, placement.y, placement.centerZ + placement.heelOffsetZ]
        : null,
    );
    const right = captureShoeRest(
      rkut,
      placement
        ? [placement.centerX - placement.halfSpacing, placement.y, placement.centerZ + placement.heelOffsetZ]
        : null,
    );
    this.pair = {
      profile,
      left,
      right,
      centerX: placement ? placement.centerX : (left.restPos.x + right.restPos.x) * 0.5,
      centerZ: placement ? placement.centerZ : (left.restPos.z + right.restPos.z) * 0.5,
    };
    if (initializeOutward) {
      this.applyOrbitAngle(profile.outwardAngle);
      if (this.isOutdoorFootwear) {
        const visible = !Boolean(this.isOutdoorFootwear());
        this.pair.left.root.setEnabled(visible);
        this.pair.right.root.setEnabled(visible);
      }
    }
    return this.pair;
  }

  applyOrbitAngle(angleRadians) {
    const pair = this.#resolvePair();
    if (!pair) return false;
    const isNative = Math.abs(angleRadians) < 1e-6;
    const cos = Math.cos(angleRadians);
    const sin = Math.sin(angleRadians);
    const yRot = isNative ? null : Quaternion.RotationAxis(Axis.Y, angleRadians);

    for (const shoe of [pair.left, pair.right]) {
      markShoeSubtreeDynamic(shoe.root);
      if (isNative) {
        shoe.root.position.copyFrom(shoe.restPos);
        if (shoe.root.rotationQuaternion) {
          shoe.root.rotationQuaternion.copyFrom(shoe.restQuat);
        } else {
          shoe.root.rotationQuaternion = shoe.restQuat.clone();
        }
      } else {
        const dx = shoe.restPos.x - pair.centerX;
        const dz = shoe.restPos.z - pair.centerZ;
        // Babylon left-handed Y rotation: x' = x*cos + z*sin, z' = -x*sin + z*cos.
        shoe.root.position.set(
          pair.centerX + dx * cos + dz * sin,
          shoe.restPos.y,
          pair.centerZ - dx * sin + dz * cos,
        );
        const rotated = yRot.multiply(shoe.restQuat);
        if (shoe.root.rotationQuaternion) {
          shoe.root.rotationQuaternion.copyFrom(rotated);
        } else {
          shoe.root.rotationQuaternion = rotated;
        }
      }
      refreshSubtreeWorldMatrix(shoe.root);
    }
    return true;
  }

  prepareForSequence(motionId) {
    this.lastStageKey = null;
    const pair = this.#resolvePair();
    if (!pair) return;
    if (motionId === "genkanPutOnShoes" || motionId === "genkanPutOnShoesAllowance") {
      // If the 1s turnaround from a recent take-off is still in progress, settle
      // the floor shoes into their outward orientation before Ryo steps in.
      this.turnAnimation = null;
      this.applyOrbitAngle(pair.profile.outwardAngle);
    }
  }

  syncFloorShoes(outdoorFootwear, { animateShoeTurn = false } = {}) {
    const pair = this.#resolvePair();
    this.lastStageKey = null;
    if (!pair) {
      this.turnAnimation = null;
      return false;
    }
    const { inwardAngle, outwardAngle } = pair.profile;
    const visible = !outdoorFootwear;
    pair.left.root.setEnabled(visible);
    pair.right.root.setEnabled(visible);
    if (!visible) {
      this.turnAnimation = null;
      this.applyOrbitAngle(outwardAngle);
      return true;
    }
    if (animateShoeTurn && this.turnDurationSeconds > 0) {
      // Shoes start facing inward (as Ryo stepped out of them) and rotate smoothly
      // 180 deg over 1s to face outward ready for Ryo to step back into them.
      this.applyOrbitAngle(inwardAngle);
      this.turnAnimation = {
        elapsed: 0,
        duration: this.turnDurationSeconds,
        startAngle: inwardAngle,
        endAngle: outwardAngle,
      };
    } else {
      this.turnAnimation = null;
      this.applyOrbitAngle(outwardAngle);
    }
    return true;
  }

  updatePose({ state, tick = 0 } = {}) {
    const area = this.getWorld()?.nativeArea || "JOMO";
    const stage = resolveGenkanShoeStage(state, tick, area);
    if (!stage) {
      this.lastStageKey = null;
      return false;
    }
    if (stage.key === this.lastStageKey) return false;
    this.lastStageKey = stage.key;
    this.turnAnimation = null;

    this.setFootwearState?.(stage.ryo);
    const pair = this.#resolvePair();
    if (pair) {
      this.applyOrbitAngle(stage.angle);
      pair.left.root.setEnabled(stage.floor.left);
      pair.right.root.setEnabled(stage.floor.right);
    }
    return true;
  }

  update(deltaSeconds) {
    // Ensure newly loaded JOMO/JHD0 floor shoes are placed, oriented outward,
    // and matched to Ryo's current footwear state.
    this.#resolvePair({ initializeOutward: true });
    const anim = this.turnAnimation;
    if (!anim) return false;
    const dt = Number.isFinite(deltaSeconds) ? Math.max(0, Math.min(0.1, deltaSeconds)) : 0;
    anim.elapsed += dt;
    const progress = anim.duration > 0 ? Math.min(1, anim.elapsed / anim.duration) : 1;
    const eased = easeInOutCubic(progress);
    const angle = anim.startAngle + (anim.endAngle - anim.startAngle) * eased;
    this.applyOrbitAngle(angle);
    if (progress >= 1) {
      this.turnAnimation = null;
      this.applyOrbitAngle(anim.endAngle);
    }
    return true;
  }

  reset() {
    this.lastStageKey = null;
    this.turnAnimation = null;
    if (this.pair) {
      this.applyOrbitAngle(this.pair.profile.outwardAngle);
    }
    this.pair = null;
  }
}
