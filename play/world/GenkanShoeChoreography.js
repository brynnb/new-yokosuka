import { Axis, Quaternion, Vector3 } from "@babylonjs/core";

// Native JOMO shoe placement (LKUT / RKUT) has toes pointing in source -Z (into
// the house) with RKUT at X=-14.94 (right foot when facing -Z) and LKUT at
// X=-14.73 (left foot when facing -Z). Rotating the pair by PI around their
// midpoint faces both toes +Z (toward the front door, aligned with Fuku-san's
// shoes) with LKUT on Ryo's left (-14.94) and RKUT on Ryo's right (-14.73).
export const GENKAN_SHOE_ANGLE_INWARD = 0;
export const GENKAN_SHOE_ANGLE_DOORWARD = Math.PI;

// Per-foot swap cues derived directly from Dreamcast MOTN kinematics (verified
// against rendered left=[23,24] / right=[18,19] anatomy):
// - AKI_NUGU_KUTU_225D_F (72 ticks, facing -Z into house):
//     tick 39 -> right foot (18,19) lifts out of RKUT onto wooden doormat
//     tick 52 -> left foot (23,24) lifts out of LKUT onto wooden doormat
// - AKI_HAKU_KUTU_225D_F (83 ticks, facing +Z toward door):
//     tick 25 -> left foot (23,24) lands inside LKUT on stone floor
//     tick 40 -> right foot (18,19) lands inside RKUT on stone floor
// - AKI_HAKU_L_HUUTOU_ETC_OKODUKAI_F (150 ticks, facing +Z toward door):
//     tick 82 -> left foot lands inside LKUT
//     tick 104 -> right foot lands inside RKUT
export const GENKAN_SHOE_CUE_TABLE = Object.freeze({
  genkanTakeOffShoes: Object.freeze({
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

export function resolveGenkanShoeStage(animationState, tick = 0) {
  if (typeof animationState !== "string") return null;
  const separator = animationState.indexOf(":");
  if (separator < 0) return null;
  const emoteId = animationState.slice(0, separator);
  const phase = animationState.slice(separator + 1);
  const cue = GENKAN_SHOE_CUE_TABLE[emoteId];
  if (!cue) return null;
  if (phase === "blendIn" || phase === "entry") {
    return {
      key: `${emoteId}:initial`,
      emoteId,
      angle: cue.angle,
      ryo: cue.initial.ryo,
      floor: cue.initial.floor,
    };
  }
  if (phase === "blendOut" || phase === "exit") {
    return {
      key: `${emoteId}:final`,
      emoteId,
      angle: cue.angle,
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
    key: `${emoteId}:step:${stageIndex}`,
    emoteId,
    angle: cue.angle,
    ryo: stage.ryo,
    floor: stage.floor,
  };
}

function captureShoeRest(root) {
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
    turnDurationSeconds = 1.0,
  } = {}) {
    this.getWorld = getWorld;
    this.getMeshes = getMeshes;
    this.setFootwearState = typeof setFootwearState === "function" ? setFootwearState : null;
    this.turnDurationSeconds = turnDurationSeconds;
    this.pair = null;
    this.lastStageKey = null;
    this.turnAnimation = null;
  }

  #resolvePair({ initializeDoorward = false } = {}) {
    const world = this.getWorld();
    if (world?.nativeArea !== "JOMO") {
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
    if (this.pair && this.pair.left.root === lkut && this.pair.right.root === rkut) {
      return this.pair;
    }
    const left = captureShoeRest(lkut);
    const right = captureShoeRest(rkut);
    this.pair = {
      left,
      right,
      centerX: (left.restPos.x + right.restPos.x) * 0.5,
      centerZ: (left.restPos.z + right.restPos.z) * 0.5,
    };
    if (initializeDoorward) {
      this.applyOrbitAngle(GENKAN_SHOE_ANGLE_DOORWARD);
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
    }
    return true;
  }

  prepareForSequence(motionId) {
    this.lastStageKey = null;
    if (motionId === "genkanPutOnShoes" || motionId === "genkanPutOnShoesAllowance") {
      // If the 1s turnaround from a recent take-off is still in progress, settle
      // the floor shoes into their door-facing (+Z) orientation before Ryo steps in.
      this.turnAnimation = null;
      this.applyOrbitAngle(GENKAN_SHOE_ANGLE_DOORWARD);
    }
  }

  syncFloorShoes(outdoorFootwear, { animateShoeTurn = false } = {}) {
    const pair = this.#resolvePair();
    this.lastStageKey = null;
    if (!pair) {
      this.turnAnimation = null;
      return false;
    }
    const visible = !outdoorFootwear;
    pair.left.root.setEnabled(visible);
    pair.right.root.setEnabled(visible);
    if (!visible) {
      this.turnAnimation = null;
      this.applyOrbitAngle(GENKAN_SHOE_ANGLE_DOORWARD);
      return true;
    }
    if (animateShoeTurn && this.turnDurationSeconds > 0) {
      // Shoes start facing -Z (as Ryo stepped out of them) and rotate smoothly
      // 180 deg over 1s to face +Z toward the front door alongside Fuku-san's shoes.
      this.applyOrbitAngle(GENKAN_SHOE_ANGLE_INWARD);
      this.turnAnimation = {
        elapsed: 0,
        duration: this.turnDurationSeconds,
      };
    } else {
      this.turnAnimation = null;
      this.applyOrbitAngle(GENKAN_SHOE_ANGLE_DOORWARD);
    }
    return true;
  }

  updatePose({ state, tick = 0 } = {}) {
    const stage = resolveGenkanShoeStage(state, tick);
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
    // Ensure newly loaded JOMO floor shoes start turned neatly toward the door (+Z).
    this.#resolvePair({ initializeDoorward: true });
    const anim = this.turnAnimation;
    if (!anim) return false;
    const dt = Number.isFinite(deltaSeconds) ? Math.max(0, Math.min(0.1, deltaSeconds)) : 0;
    anim.elapsed += dt;
    const progress = anim.duration > 0 ? Math.min(1, anim.elapsed / anim.duration) : 1;
    const eased = easeInOutCubic(progress);
    const angle = GENKAN_SHOE_ANGLE_INWARD
      + (GENKAN_SHOE_ANGLE_DOORWARD - GENKAN_SHOE_ANGLE_INWARD) * eased;
    this.applyOrbitAngle(angle);
    if (progress >= 1) {
      this.turnAnimation = null;
      this.applyOrbitAngle(GENKAN_SHOE_ANGLE_DOORWARD);
    }
    return true;
  }

  reset() {
    this.lastStageKey = null;
    this.turnAnimation = null;
    if (this.pair) {
      this.applyOrbitAngle(GENKAN_SHOE_ANGLE_DOORWARD);
    }
    this.pair = null;
  }
}
