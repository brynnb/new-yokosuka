import { NATIVE_SPATIAL_STAIR_TRIGGERS } from "../data/spatial-stair-triggers.generated.js";
import { INTERACTION_EMOTES } from "../config/animations.js";

const EMOTE_BY_ID = new Map(INTERACTION_EMOTES.map(emote => [emote.id, emote]));
const FIXED_TURN_TO_RADIANS = (Math.PI * 2) / 65536;
const DEFAULT_RETRIGGER_COOLDOWN_MS = 600;
const FALLBACK_LOCK_TIMEOUT_MS = 8000;

// Data-driven footwear-swap thresholds recovered from Dreamcast SCN3 MAPINFOs:
// - JOMO Genkan step (0x40474 -> 0x40610 -> 0x571b6 -> 0x57dec / 0x58464):
//   S3_JOMO_MAP06 upper wooden floor / doormat ends at Z = 3.00 (Y = 0.00),
//   dropping -0.225 m to the stone genkan floor at Z >= 3.05 (Y = -0.225).
//   Placed shoes LKUT/RKUT sit centered at (-14.84, -0.245, 3.27).
//   * Put on shoes (AKI_HAKU_KUTU_225D_F, dY=-0.220, dZ=+0.386):
//     Approach upper wooden lip (-14.84, 0.00, 2.86) facing +Z (yaw = 0),
//     then step down into shoes at (-14.84, -0.225, 3.25).
//   * Take off shoes (AKI_NUGU_KUTU_225D_F, dY=+0.216, dZ=-0.486):
//     Approach lower stone genkan (-14.84, -0.225, 3.35) facing -Z (yaw = PI),
//     then step up onto the hallway doormat at (-14.84, 0.00, 2.86).
// - JHD0 Dojo porch (0x039f5e enter / 0x03985a exit):
//   Flat floor at Y = 1.0 (X >= 0.8), so use the flat MOTION.BIN shoe clips
//   (AKI_AKI_NUGU_KUTU / AKI_HAKU_KUTU_F) instead of the 225D genkan-riser clips.
export const FOOTWEAR_THRESHOLDS = Object.freeze([
  Object.freeze({
    id: "jhd0-dojo-footwear-threshold",
    area: "JHD0",
    worldId: "exterior",
    kind: "box-crossing",
    indoorBounds: Object.freeze({
      minX: 0.8,
      maxX: 9.0,
      minY: 0.45,
      maxY: 3.0,
      minZ: -27.0,
      maxZ: -17.5,
    }),
    enterMotionId: "dojoTakeOffShoes",
    exitMotionId: "dojoPutOnShoes",
    fallbackDurationMs: 3200,
  }),
  Object.freeze({
    id: "jomo-genkan-footwear-threshold",
    area: "JOMO",
    worldId: "interior",
    kind: "staged-step",
    outdoorBounds: Object.freeze({
      minX: -16.3,
      maxX: -12.4,
      minY: -0.6,
      maxY: 1.5,
      minZ: 3.02,
      maxZ: 7.5,
    }),
    putOn: Object.freeze({
      triggerBounds: Object.freeze({
        minX: -16.25,
        maxX: -12.47,
        minY: -0.5,
        maxY: 1.5,
        minZ: 2.68,
        maxZ: 3.65,
      }),
      // Facing +Z (toward front door dor0), or already past the Z=3.02 riser.
      facingVector: Object.freeze([0, 1]),
      minFacingDot: 0.15,
      requireMoving: true,
      forceTriggerMinZ: 3.02,
      approachPose: Object.freeze({
        position: Object.freeze([-14.84, 0.0, 2.86]),
        yaw: 0,
      }),
      motionId: "genkanPutOnShoes",
      allowanceMotionId: "genkanPutOnShoesAllowance",
      fallbackDurationMs: 6200,
    }),
    takeOff: Object.freeze({
      triggerBounds: Object.freeze({
        minX: -16.25,
        maxX: -12.47,
        minY: -0.5,
        maxY: 1.5,
        minZ: 2.6,
        maxZ: 3.48,
      }),
      // Facing -Z (into the house), or already stepped back onto upper floor Z<=2.98.
      facingVector: Object.freeze([0, -1]),
      minFacingDot: 0.25,
      requireMoving: true,
      forceTriggerMaxZ: 2.98,
      approachPose: Object.freeze({
        position: Object.freeze([-14.84, -0.225, 3.35]),
        yaw: Math.PI,
      }),
      motionId: "genkanTakeOffShoes",
      fallbackDurationMs: 3200,
    }),
  }),
]);

export const JOMO_GENKAN_PUT_ON_STAGE = FOOTWEAR_THRESHOLDS.find(
  threshold => threshold.id === "jomo-genkan-footwear-threshold",
).putOn;

function insideBox(position, box) {
  if (!position || !box) return false;
  return (
    position.x >= box.minX && position.x <= box.maxX
    && position.y >= box.minY && position.y <= box.maxY
    && position.z >= box.minZ && position.z <= box.maxZ
  );
}

function thresholdIsIndoor(threshold, position) {
  if (threshold.outdoorBounds) {
    return !insideBox(position, threshold.outdoorBounds);
  }
  return insideBox(position, threshold.indoorBounds);
}

function facingDot(yawRadians, [fx, fz]) {
  if (!Number.isFinite(yawRadians)) return null;
  // Browser controller forward vector for yaw is (sin(yaw), cos(yaw)).
  return Math.sin(yawRadians) * fx + Math.cos(yawRadians) * fz;
}

function angularDifference(a, b) {
  return Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
}

export function spatialStairTriggersForArea(area) {
  return NATIVE_SPATIAL_STAIR_TRIGGERS[String(area || "").toUpperCase()] || [];
}

export function findMatchingStairTrigger(
  area,
  position,
  yawRadians = null,
  { maxDistance = 1.1, maxFacingRadians = Math.PI / 3 } = {},
) {
  if (!position) return null;
  const triggers = spatialStairTriggersForArea(area);
  let best = null;
  let bestDist = Infinity;
  for (const trigger of triggers) {
    // Native X is mirrored into browser space (-x).
    const bx = -trigger.position[0];
    const by = trigger.position[1];
    const bz = trigger.position[2];
    const distXZ = Math.hypot(position.x - bx, position.z - bz);
    const distY = Math.abs(position.y - by);
    const radius = Math.max(maxDistance, trigger.lateralHalfWidth);
    if (distXZ > radius || distY > 0.75) continue;
    if (Number.isFinite(yawRadians)) {
      const requiredYaw = trigger.requiredFacingRaw * FIXED_TURN_TO_RADIANS;
      if (angularDifference(yawRadians, requiredYaw) > maxFacingRadians) continue;
    }
    if (distXZ < bestDist) {
      bestDist = distXZ;
      best = trigger;
    }
  }
  return best;
}

export class SpatialActionTriggerRuntime {
  constructor({
    playEmote = null,
    approach = null,
    setOutdoorFootwear = null,
    isOutdoorFootwear = null,
    isDailyAllowanceAvailable = null,
    acquireMovementLock = null,
    onFootwearChanged = null,
    onSequenceStart = null,
    now = Date.now,
    retriggerCooldownMs = DEFAULT_RETRIGGER_COOLDOWN_MS,
  } = {}) {
    this.playEmote = typeof playEmote === "function" ? playEmote : null;
    this.approach = typeof approach === "function" ? approach : null;
    this.setOutdoorFootwear = typeof setOutdoorFootwear === "function"
      ? setOutdoorFootwear
      : null;
    this.isOutdoorFootwear = typeof isOutdoorFootwear === "function"
      ? isOutdoorFootwear
      : null;
    this.isDailyAllowanceAvailable = typeof isDailyAllowanceAvailable === "function"
      ? isDailyAllowanceAvailable
      : null;
    this.acquireMovementLock = typeof acquireMovementLock === "function"
      ? acquireMovementLock
      : null;
    this.onFootwearChanged = typeof onFootwearChanged === "function"
      ? onFootwearChanged
      : null;
    this.onSequenceStart = typeof onSequenceStart === "function"
      ? onSequenceStart
      : null;
    this.now = now;
    this.retriggerCooldownMs = retriggerCooldownMs;
    this.activeWorldId = null;
    this.insideThresholdById = new Map();
    this.activeSequence = null;
    this.generation = 0;
    this.cooldownUntilMs = 0;
  }

  get active() {
    return this.activeSequence !== null;
  }

  get approaching() {
    return this.activeSequence?.phase === "approaching";
  }

  cancelActiveSequence() {
    const seq = this.activeSequence;
    if (!seq) return;
    seq.finished = true;
    this.activeSequence = null;
    if (seq.fallbackTimer !== null) {
      clearTimeout(seq.fallbackTimer);
      seq.fallbackTimer = null;
    }
    seq.abortController?.abort();
    if (seq.releaseLock) {
      const release = seq.releaseLock;
      seq.releaseLock = null;
      release();
    }
  }

  reset(worldId = null, position = null) {
    this.generation += 1;
    this.cancelActiveSequence();
    this.activeWorldId = worldId;
    this.insideThresholdById.clear();
    this.cooldownUntilMs = 0;
    if (!worldId || !position) return;
    for (const threshold of FOOTWEAR_THRESHOLDS) {
      if (threshold.worldId !== worldId) continue;
      this.insideThresholdById.set(
        threshold.id,
        thresholdIsIndoor(threshold, position),
      );
    }
  }

  #startSequence({
    world,
    threshold,
    enteredIndoor,
    outdoorFootwear,
    motionId,
    approachPose = null,
    fallbackDurationMs = FALLBACK_LOCK_TIMEOUT_MS,
  }) {
    const emote = EMOTE_BY_ID.get(motionId);
    const generation = ++this.generation;
    const initialOutdoorFootwear = !outdoorFootwear;
    const abortController = new AbortController();
    const releaseLock = this.acquireMovementLock?.() || null;
    this.onSequenceStart?.({ world, threshold, motionId, outdoorFootwear });
    const sequence = {
      generation,
      thresholdId: threshold.id,
      phase: approachPose && this.approach ? "approaching" : "animating",
      abortController,
      releaseLock: typeof releaseLock === "function" ? releaseLock : null,
      fallbackTimer: null,
      finished: false,
    };
    this.activeSequence = sequence;

    const finish = ({ applyFootwear = true, cooldownMs = this.retriggerCooldownMs } = {}) => {
      if (sequence.finished) return;
      sequence.finished = true;
      if (sequence.fallbackTimer !== null) {
        clearTimeout(sequence.fallbackTimer);
        sequence.fallbackTimer = null;
      }
      if (this.activeSequence === sequence) {
        this.activeSequence = null;
      }
      if (this.generation === generation) {
        if (applyFootwear) {
          this.insideThresholdById.set(threshold.id, enteredIndoor);
          this.setOutdoorFootwear?.(outdoorFootwear);
          this.onFootwearChanged?.(outdoorFootwear, {
            world,
            threshold,
            motionId,
            animateShoeTurn: motionId === "genkanTakeOffShoes",
          });
        } else {
          // Restore initial footwear so mid-animation cancellation never leaves
          // one shoe on and one shoe off.
          this.setOutdoorFootwear?.(initialOutdoorFootwear);
          this.onFootwearChanged?.(initialOutdoorFootwear, {
            world,
            threshold,
            motionId,
            animateShoeTurn: false,
          });
        }
      }
      if (sequence.releaseLock) {
        const release = sequence.releaseLock;
        sequence.releaseLock = null;
        release();
      }
      if (cooldownMs > 0) {
        this.cooldownUntilMs = Math.max(this.cooldownUntilMs, this.now() + cooldownMs);
      }
    };

    const startEmote = () => {
      if (sequence.finished || this.generation !== generation) return false;
      sequence.phase = "animating";
      if (!emote || !this.playEmote) {
        finish({ applyFootwear: true });
        return false;
      }
      let completedSync = false;
      const onComplete = ({ completed = true } = {}) => {
        completedSync = true;
        finish({ applyFootwear: Boolean(completed) });
      };
      const played = Boolean(
        this.playEmote(emote, null, {
          spatialThreshold: threshold.id,
          onComplete,
        }),
      );
      if (!played) {
        finish({ applyFootwear: true });
        return false;
      }
      if (!completedSync && !sequence.finished) {
        // Safety net if a test double or non-animating runtime never fires onComplete.
        sequence.fallbackTimer = setTimeout(() => {
          sequence.fallbackTimer = null;
          finish({ applyFootwear: true });
        }, Math.max(500, fallbackDurationMs));
      }
      return true;
    };

    if (approachPose && this.approach) {
      void Promise.resolve()
        .then(() => this.approach(approachPose, abortController.signal))
        .then(() => {
          if (sequence.finished || this.generation !== generation || abortController.signal.aborted) {
            return;
          }
          startEmote();
        })
        .catch(() => {
          finish({ applyFootwear: false, cooldownMs: 1000 });
        });
    } else {
      startEmote();
    }

    return {
      thresholdId: threshold.id,
      enteredIndoor,
      outdoorFootwear,
      motionId,
      approaching: sequence.phase === "approaching",
    };
  }

  #evaluateStagedStep(threshold, world, position, { yawRadians = null, moving = true } = {}) {
    const currentlyOutdoor = this.isOutdoorFootwear
      ? Boolean(this.isOutdoorFootwear())
      : !(this.insideThresholdById.get(threshold.id) ?? thresholdIsIndoor(threshold, position));

    const hasYaw = Number.isFinite(yawRadians);
    if (!currentlyOutdoor) {
      const stage = threshold.putOn;
      if (!insideBox(position, stage.triggerBounds)) return null;
      const dot = facingDot(yawRadians, stage.facingVector);
      const forcedByDepth = Number.isFinite(stage.forceTriggerMinZ)
        && position.z >= stage.forceTriggerMinZ;
      if (hasYaw && !forcedByDepth) {
        if (dot < stage.minFacingDot) return null;
        if (stage.requireMoving && !moving) return null;
      }
      const motionId = (
        stage.allowanceMotionId && this.isDailyAllowanceAvailable?.(threshold)
      )
        ? stage.allowanceMotionId
        : stage.motionId;
      return this.#startSequence({
        world,
        threshold,
        enteredIndoor: false,
        outdoorFootwear: true,
        motionId,
        approachPose: stage.approachPose,
        fallbackDurationMs: stage.fallbackDurationMs,
      });
    }

    const stage = threshold.takeOff;
    if (!insideBox(position, stage.triggerBounds)) return null;
    const dot = facingDot(yawRadians, stage.facingVector);
    const forcedByDepth = Number.isFinite(stage.forceTriggerMaxZ)
      && position.z <= stage.forceTriggerMaxZ;
    if (hasYaw && !forcedByDepth) {
      if (dot < stage.minFacingDot) return null;
      if (stage.requireMoving && !moving) return null;
    } else if (!hasYaw && !forcedByDepth) {
      // Headless call without yaw: only trigger once crossing onto upper floor.
      return null;
    }
    return this.#startSequence({
      world,
      threshold,
      enteredIndoor: true,
      outdoorFootwear: false,
      motionId: stage.motionId,
      approachPose: stage.approachPose,
      fallbackDurationMs: stage.fallbackDurationMs,
    });
  }

  update(world, position, options = {}) {
    if (!world || !position) return null;
    if (this.activeWorldId !== world.id) {
      this.reset(world.id, position);
      return null;
    }
    if (this.activeSequence) return null;
    if (this.now() < this.cooldownUntilMs) return null;

    for (const threshold of FOOTWEAR_THRESHOLDS) {
      if (threshold.worldId !== world.id && threshold.area !== world.nativeArea) {
        continue;
      }
      if (threshold.kind === "staged-step") {
        const result = this.#evaluateStagedStep(threshold, world, position, options);
        if (result) return result;
        continue;
      }
      const nowInside = thresholdIsIndoor(threshold, position);
      const wasInside = this.insideThresholdById.get(threshold.id);
      if (wasInside === undefined) {
        this.insideThresholdById.set(threshold.id, nowInside);
        continue;
      }
      if (nowInside === wasInside) continue;
      this.insideThresholdById.set(threshold.id, nowInside);
      const outdoorFootwear = !nowInside;
      if (
        this.isOutdoorFootwear
        && Boolean(this.isOutdoorFootwear()) === outdoorFootwear
      ) {
        this.onFootwearChanged?.(outdoorFootwear, { world, threshold });
        continue;
      }
      const motionId = nowInside ? threshold.enterMotionId : threshold.exitMotionId;
      return this.#startSequence({
        world,
        threshold,
        enteredIndoor: nowInside,
        outdoorFootwear,
        motionId,
        fallbackDurationMs: threshold.fallbackDurationMs,
      });
    }
    return null;
  }
}
