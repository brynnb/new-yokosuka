import { NATIVE_SPATIAL_STAIR_TRIGGERS } from "../data/spatial-stair-triggers.generated.js";
import { INTERACTION_EMOTES } from "../config/animations.js";

const EMOTE_BY_ID = new Map(INTERACTION_EMOTES.map(emote => [emote.id, emote]));
const FIXED_TURN_TO_RADIANS = (Math.PI * 2) / 65536;

// Data-driven footwear-swap thresholds recovered from Dreamcast SCN3 MAPINFOs:
// - JHD0 Dojo steps (0x039f5e enter -> YKC_M + AKI_NUGU_KUTU_225D_F;
//   0x03985a exit -> YKB_M + AKI_HAKU_KUTU_225D_F), anchored at the exact
//   0x0181 dojo stair pair [0.4, 0, -22.5] <-> [-0.55, 1.0, -22.5] (mirrored X
//   in browser coordinates: dojo interior floor sits at X >= 1.0, Y >= 0.6).
// - JOMO Genkan step (0x40474 -> 0x40610 -> 0x571b6 -> 0x57dec / 0x573dc),
//   anchored at Dreamcast MAPINFO event volumes 19 (Z 3.11..3.61) and 17
//   (Z 3.61..7.48): walking toward front door dor0 stops Ryo to put on shoes
//   (AKI_HAKU_KUTU_225D_F / allowance variant, YKC -> YKB, hide LKUT/RKUT);
//   stepping back onto the hallway removes shoes (AKI_NUGU_KUTU_225D_F).
export const FOOTWEAR_THRESHOLDS = Object.freeze([
  Object.freeze({
    id: "jhd0-dojo-footwear-threshold",
    area: "JHD0",
    worldId: "exterior",
    indoorBounds: Object.freeze({
      minX: 0.8,
      maxX: 9.0,
      minY: 0.45,
      maxY: 3.0,
      minZ: -27.0,
      maxZ: -17.5,
    }),
    enterMotionId: "genkanTakeOffShoes",
    exitMotionId: "genkanPutOnShoes",
    enterLockDurationMs: 2400,
    exitLockDurationMs: 2800,
  }),
  Object.freeze({
    id: "jomo-genkan-footwear-threshold",
    area: "JOMO",
    worldId: "interior",
    outdoorBounds: Object.freeze({
      minX: -16.3,
      maxX: -12.4,
      minY: -0.6,
      maxY: 1.5,
      minZ: 3.11,
      maxZ: 7.5,
    }),
    enterMotionId: "genkanTakeOffShoes",
    exitMotionId: "genkanPutOnShoes",
    exitAllowanceMotionId: "genkanPutOnShoesAllowance",
    enterLockDurationMs: 2400,
    exitLockDurationMs: 2800,
  }),
]);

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
    setOutdoorFootwear = null,
    isOutdoorFootwear = null,
    isDailyAllowanceAvailable = null,
    acquireMovementLock = null,
    onFootwearChanged = null,
  } = {}) {
    this.playEmote = typeof playEmote === "function" ? playEmote : null;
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
    this.activeWorldId = null;
    this.insideThresholdById = new Map();
    this.activeLockRelease = null;
    this.activeLockTimer = null;
  }

  releaseActiveLock() {
    if (this.activeLockTimer !== null) {
      clearTimeout(this.activeLockTimer);
      this.activeLockTimer = null;
    }
    if (this.activeLockRelease) {
      const release = this.activeLockRelease;
      this.activeLockRelease = null;
      release();
    }
  }

  reset(worldId = null, position = null) {
    this.releaseActiveLock();
    this.activeWorldId = worldId;
    this.insideThresholdById.clear();
    if (!worldId || !position) return;
    for (const threshold of FOOTWEAR_THRESHOLDS) {
      if (threshold.worldId !== worldId) continue;
      this.insideThresholdById.set(
        threshold.id,
        thresholdIsIndoor(threshold, position),
      );
    }
  }

  update(world, position) {
    if (!world || !position) return null;
    if (this.activeWorldId !== world.id) {
      this.reset(world.id, position);
      return null;
    }
    for (const threshold of FOOTWEAR_THRESHOLDS) {
      if (threshold.worldId !== world.id && threshold.area !== world.nativeArea) {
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
      // Avoid replaying the vignette if a world-arrival transition already put
      // the player into the target footwear state (e.g. entering JOMO via dor0
      // and stepping up out of the genkan).
      if (
        this.isOutdoorFootwear
        && Boolean(this.isOutdoorFootwear()) === outdoorFootwear
      ) {
        this.onFootwearChanged?.(outdoorFootwear, { world, threshold });
        continue;
      }
      this.setOutdoorFootwear?.(outdoorFootwear);
      this.onFootwearChanged?.(outdoorFootwear, { world, threshold });
      const motionId = nowInside
        ? threshold.enterMotionId
        : (
          threshold.exitAllowanceMotionId
          && this.isDailyAllowanceAvailable?.(threshold)
        )
          ? threshold.exitAllowanceMotionId
          : threshold.exitMotionId;
      const emote = EMOTE_BY_ID.get(motionId);
      let played = false;
      if (emote && this.playEmote) {
        played = Boolean(
          this.playEmote(emote, null, { spatialThreshold: threshold.id }),
        );
      }
      const lockDurationMs = nowInside
        ? threshold.enterLockDurationMs
        : threshold.exitLockDurationMs;
      if (played && this.acquireMovementLock && lockDurationMs > 0) {
        this.releaseActiveLock();
        const release = this.acquireMovementLock();
        if (typeof release === "function") {
          this.activeLockRelease = release;
          this.activeLockTimer = setTimeout(() => {
            this.activeLockTimer = null;
            this.releaseActiveLock();
          }, lockDurationMs);
        }
      }
      return {
        thresholdId: threshold.id,
        enteredIndoor: nowInside,
        outdoorFootwear,
        motionId,
      };
    }
    return null;
  }
}
