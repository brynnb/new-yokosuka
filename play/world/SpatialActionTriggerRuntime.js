import { INTERACTION_EMOTES } from "../config/animations.js";

const EMOTE_BY_ID = new Map(INTERACTION_EMOTES.map(emote => [emote.id, emote]));
const DEFAULT_RETRIGGER_COOLDOWN_MS = 900;
const FALLBACK_LOCK_TIMEOUT_MS = 8000;
const REARM_INTENT_FACING_DOT = 0.65;
const REARM_INTENT_MOVEMENT_DOT = 0.45;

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
// - JHD0 Dojo top step -> wooden veranda (0x3a000..0x3a3e8 enter, 0x39850..0x39d2c exit):
//   Step 3 (X = 0.16..0.47, Y = 0.774) rises +0.226 m to the wooden dojo veranda
//   (X = 0.47..2.28, Y = 1.000) before the open dojo doors DDO1/DDO2 at X = 2.28.
//   Native JHD0 MAPINFO uses the exact same 225D clips (0x0537 / 0x0536) and LKUT/RKUT:
//   * Take off shoes (AKI_NUGU_KUTU_225D_F): approach Step 3 (0.27, 0.774, -22.45)
//     facing +X (yaw = PI/2), leave LKUT/RKUT on Step 3, step up onto veranda (0.76, 1.00).
//   * Put on shoes (AKI_HAKU_KUTU_225D_F): approach veranda lip (0.68, 1.00, -22.45)
//     facing -X (yaw = -PI/2), step down into LKUT/RKUT on Step 3 (0.29, 0.774).
export const FOOTWEAR_THRESHOLDS = Object.freeze([
  Object.freeze({
    id: "jhd0-dojo-footwear-threshold",
    area: "JHD0",
    worldId: "exterior",
    kind: "staged-step",
    indoorBounds: Object.freeze({
      minX: 0.47,
      maxX: 12.5,
      minY: 0.45,
      maxY: 3.0,
      minZ: -28.0,
      maxZ: -16.5,
    }),
    takeOff: Object.freeze({
      triggerBounds: Object.freeze({
        minX: 0.12,
        maxX: 0.90,
        minY: 0.55,
        maxY: 2.0,
        minZ: -23.6,
        maxZ: -21.3,
      }),
      // Facing +X (into the dojo), or already stepped onto veranda X >= 0.52.
      facingVector: Object.freeze([1, 0]),
      minFacingDot: 0.45,
      requireMoving: true,
      forceTriggerMinX: 0.52,
      approachPose: Object.freeze({
        position: Object.freeze([0.27, 0.774, -22.45]),
        yaw: Math.PI / 2,
      }),
      motionId: "genkanTakeOffShoes",
      fallbackDurationMs: 3200,
    }),
    putOn: Object.freeze({
      triggerBounds: Object.freeze({
        minX: 0.12,
        maxX: 0.90,
        minY: 0.55,
        maxY: 2.0,
        minZ: -23.6,
        maxZ: -21.3,
      }),
      // Facing -X (out toward stairs/yard), or already stepped off veranda X <= 0.45.
      facingVector: Object.freeze([-1, 0]),
      minFacingDot: 0.45,
      requireMoving: true,
      forceTriggerMaxX: 0.45,
      approachPose: Object.freeze({
        position: Object.freeze([0.68, 1.0, -22.45]),
        yaw: -Math.PI / 2,
      }),
      motionId: "genkanPutOnShoes",
      fallbackDurationMs: 4000,
    }),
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

function movementDirectionDot(movementVector, [fx, fz]) {
  if (!movementVector) return null;
  const mx = Number(movementVector.x);
  const mz = Number(movementVector.z);
  if (!Number.isFinite(mx) || !Number.isFinite(mz)) return null;
  const length = Math.hypot(mx, mz);
  if (length < 1e-4) return null;
  return (mx / length) * fx + (mz / length) * fz;
}

function isForcedByDepth(stage, position) {
  return Boolean(
    (Number.isFinite(stage.forceTriggerMinZ) && position.z >= stage.forceTriggerMinZ)
    || (Number.isFinite(stage.forceTriggerMaxZ) && position.z <= stage.forceTriggerMaxZ)
    || (Number.isFinite(stage.forceTriggerMinX) && position.x >= stage.forceTriggerMinX)
    || (Number.isFinite(stage.forceTriggerMaxX) && position.x <= stage.forceTriggerMaxX),
  );
}

/**
 * Returns whether Ryo should default to outdoor shoes at the given world pose
 * (used on world load, cutscene pose restore, reload, and /stuck resets).
 * JOMO always defaults to indoor socks (front-door arrival explicitly sets
 * outdoor shoes via TransitionVignetteRuntime.runPostArrival); exterior areas
 * default to outdoor shoes everywhere outside indoor footwear thresholds such
 * as the JHD0 dojo veranda/floor.
 */
export function expectedOutdoorFootwearForWorldPosition(world, position = null) {
  if (!world) return true;
  const worldId = world.id;
  const nativeArea = String(world.nativeArea || "").toUpperCase();
  if (worldId === "interior" || nativeArea === "JOMO") {
    return false;
  }
  if (!position) return true;
  for (const threshold of FOOTWEAR_THRESHOLDS) {
    if (threshold.worldId !== worldId && threshold.area !== nativeArea) {
      continue;
    }
    if (threshold.indoorBounds && insideBox(position, threshold.indoorBounds)) {
      return false;
    }
  }
  return true;
}

export class SpatialActionTriggerRuntime {
  constructor({
    playEmote = null,
    approach = null,
    setOutdoorFootwear = null,
    isOutdoorFootwear = null,
    supportsOutdoorFootwear = null,
    isDailyAllowanceAvailable = null,
    acquireMovementLock = null,
    acquireThirdPersonView = null,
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
    this.supportsOutdoorFootwear = typeof supportsOutdoorFootwear === "function"
      ? supportsOutdoorFootwear
      : null;
    this.isDailyAllowanceAvailable = typeof isDailyAllowanceAvailable === "function"
      ? isDailyAllowanceAvailable
      : null;
    this.acquireMovementLock = typeof acquireMovementLock === "function"
      ? acquireMovementLock
      : null;
    this.acquireThirdPersonView = typeof acquireThirdPersonView === "function"
      ? acquireThirdPersonView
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
    this.pendingRearmById = new Map();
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
    if (seq.releaseThirdPersonView) {
      const releaseView = seq.releaseThirdPersonView;
      seq.releaseThirdPersonView = null;
      releaseView();
    }
  }

  reset(worldId = null, position = null) {
    this.generation += 1;
    this.cancelActiveSequence();
    this.activeWorldId = worldId;
    this.insideThresholdById.clear();
    this.pendingRearmById.clear();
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
    const releaseThirdPersonView = this.acquireThirdPersonView?.() || null;
    this.onSequenceStart?.({ world, threshold, motionId, outdoorFootwear });
    const sequence = {
      generation,
      thresholdId: threshold.id,
      phase: approachPose && this.approach ? "approaching" : "animating",
      abortController,
      releaseLock: typeof releaseLock === "function" ? releaseLock : null,
      releaseThirdPersonView: typeof releaseThirdPersonView === "function"
        ? releaseThirdPersonView
        : null,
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
          this.pendingRearmById.set(threshold.id, {
            completedOutdoorFootwear: outdoorFootwear,
            finishedAtMs: this.now(),
          });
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
          this.pendingRearmById.set(threshold.id, {
            completedOutdoorFootwear: initialOutdoorFootwear,
            finishedAtMs: this.now(),
          });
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
      if (sequence.releaseThirdPersonView) {
        const releaseView = sequence.releaseThirdPersonView;
        sequence.releaseThirdPersonView = null;
        releaseView();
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

  #stageTriggered(threshold, stage, position, { yawRadians = null, moving = true, movementVector = null } = {}) {
    const hasYaw = Number.isFinite(yawRadians);
    const dot = facingDot(yawRadians, stage.facingVector);
    const moveDot = movementDirectionDot(movementVector, stage.facingVector);
    const pendingRearm = this.pendingRearmById.get(threshold.id) || null;

    if (pendingRearm) {
      // After a footwear swap completes, never auto-force the opposite swap
      // (which can spin Ryo 180° back onto the stairs/veranda). Only re-arm
      // once the player either leaves the trigger box or deliberately turns
      // toward the threshold and moves into it.
      const deliberateReentry = Boolean(
        moving
        && hasYaw
        && dot >= REARM_INTENT_FACING_DOT
        && (moveDot === null || moveDot >= REARM_INTENT_MOVEMENT_DOT),
      );
      if (!deliberateReentry) {
        return false;
      }
      this.pendingRearmById.delete(threshold.id);
      return true;
    }

    const forcedByDepth = isForcedByDepth(stage, position);
    if (forcedByDepth) {
      // Even when past the step lip, never yank a player who is actively
      // walking or facing away from the threshold.
      if (moveDot !== null && moveDot < -0.15) return false;
      if (hasYaw && dot < -0.35) return false;
      return true;
    }

    if (!hasYaw) return false;
    if (dot < stage.minFacingDot) return false;
    if (stage.requireMoving && !moving) return false;
    if (moveDot !== null && moveDot < 0.2) return false;
    return true;
  }

  #evaluateStagedStep(threshold, world, position, options = {}) {
    const currentlyOutdoor = this.isOutdoorFootwear
      ? Boolean(this.isOutdoorFootwear())
      : !(this.insideThresholdById.get(threshold.id) ?? thresholdIsIndoor(threshold, position));

    if (!currentlyOutdoor) {
      const stage = threshold.putOn;
      if (!insideBox(position, stage.triggerBounds)) {
        this.pendingRearmById.delete(threshold.id);
        return null;
      }
      if (!this.#stageTriggered(threshold, stage, position, options)) return null;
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
    if (!insideBox(position, stage.triggerBounds)) {
      this.pendingRearmById.delete(threshold.id);
      if (threshold.indoorBounds && insideBox(position, threshold.indoorBounds)) {
        this.insideThresholdById.set(threshold.id, true);
        this.setOutdoorFootwear?.(false);
        this.onFootwearChanged?.({ thresholdId: threshold.id, outdoorFootwear: false });
        return { thresholdId: threshold.id, enteredIndoor: true, outdoorFootwear: false, motionId: null, approaching: false };
      }
      return null;
    }
    if (!this.#stageTriggered(threshold, stage, position, options)) return null;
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
    if (this.supportsOutdoorFootwear && !this.supportsOutdoorFootwear()) {
      return null;
    }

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
