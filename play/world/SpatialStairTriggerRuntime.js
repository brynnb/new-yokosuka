import { NATIVE_SPATIAL_STAIR_TRIGGERS } from "../data/spatial-stair-triggers.generated.js";
import { findMatchingStairTrigger } from "./SpatialActionTriggerRuntime.js";

const SECONDS_PER_STEP = 0.24;
const MIN_TRAVERSAL_SECONDS = 0.45;
const REENTRY_COOLDOWN_SECONDS = 0.65;
const MAX_PAIR_DISTANCE_METERS = 16;

function browserPoint(nativePosition) {
  return {
    x: -nativePosition[0],
    y: nativePosition[1],
    z: nativePosition[2],
  };
}

function pointDistance3D(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

/**
 * Pairs each native OP 0x0181 stair anchor with its matching opposite-direction
 * landing anchor in the same area (preferring identical stepCount and shortest
 * 3D distance).
 */
export function buildPairedStairCatalog(catalog = NATIVE_SPATIAL_STAIR_TRIGGERS) {
  const pairedByArea = new Map();
  for (const [area, triggers] of Object.entries(catalog || {})) {
    const entries = triggers.map((trigger, index) => {
      const opposite = trigger.direction === "up" ? "down" : "up";
      const start = browserPoint(trigger.position);
      let bestPartner = null;
      let bestScore = Infinity;

      for (let j = 0; j < triggers.length; j += 1) {
        if (j === index) continue;
        const candidate = triggers[j];
        if (candidate.direction !== opposite) continue;
        const end = browserPoint(candidate.position);
        const dist = pointDistance3D(start, end);
        if (dist > MAX_PAIR_DISTANCE_METERS || dist < 0.25) continue;
        const dy = end.y - start.y;
        if (trigger.direction === "up" && dy <= 0.05) continue;
        if (trigger.direction === "down" && dy >= -0.05) continue;
        const stepPenalty = candidate.stepCount === trigger.stepCount ? 0 : 100;
        const score = dist + stepPenalty;
        if (score < bestScore) {
          bestScore = score;
          bestPartner = candidate;
        }
      }

      const end = bestPartner ? browserPoint(bestPartner.position) : null;
      return {
        id: `${area}:${index}:${trigger.direction}`,
        area,
        trigger,
        partner: bestPartner,
        start,
        end,
        stepCount: Math.max(1, Number(trigger.stepCount) || 4),
        direction: trigger.direction,
        yawRadians: end
          ? Math.atan2(end.x - start.x, end.z - start.z)
          : (trigger.requiredFacingRaw * Math.PI * 2) / 65536,
      };
    });
    pairedByArea.set(area.toUpperCase(), entries);
  }
  return pairedByArea;
}

/**
 * Guided traversal runtime for all 62 native OP 0x0181 staircase anchors across
 * 9 areas. Detects proximity + facing while walking forward, smoothly moves Ryo
 * up/down the paired stair slope, and restores normal movement on arrival.
 */
export class SpatialStairTriggerRuntime {
  constructor({
    catalog = NATIVE_SPATIAL_STAIR_TRIGGERS,
    acquireMovementLock = null,
    applyPose = null,
  } = {}) {
    this.pairedByArea = buildPairedStairCatalog(catalog);
    this.acquireMovementLock = typeof acquireMovementLock === "function"
      ? acquireMovementLock
      : null;
    this.applyPose = typeof applyPose === "function" ? applyPose : null;
    this.active = null;
    this.releaseLock = null;
    this.cooldownSeconds = 0;
    this.activeArea = null;
  }

  get traversing() {
    return this.active !== null;
  }

  cancel() {
    this.active = null;
    if (this.releaseLock) {
      const release = this.releaseLock;
      this.releaseLock = null;
      release();
    }
  }

  reset(area = null) {
    this.cancel();
    this.activeArea = area ? String(area).toUpperCase() : null;
    this.cooldownSeconds = 0;
  }

  findPairedEntry(area, position, yawRadians) {
    const normalizedArea = String(area || "").toUpperCase();
    const matched = findMatchingStairTrigger(normalizedArea, position, yawRadians);
    if (!matched) return null;
    const entries = this.pairedByArea.get(normalizedArea) || [];
    return entries.find(entry => entry.trigger === matched && entry.end !== null) || null;
  }

  update({
    area,
    position,
    yawRadians,
    movingForward = false,
    deltaSeconds = 1 / 60,
  } = {}) {
    const normalizedArea = String(area || "").toUpperCase();
    if (!normalizedArea || !position) return null;
    if (this.activeArea !== normalizedArea) {
      this.reset(normalizedArea);
    }

    const dt = Number.isFinite(deltaSeconds) && deltaSeconds > 0
      ? Math.min(0.1, deltaSeconds)
      : 1 / 60;

    if (this.cooldownSeconds > 0) {
      this.cooldownSeconds = Math.max(0, this.cooldownSeconds - dt);
    }

    if (this.active) {
      this.active.elapsed += dt;
      const t = Math.min(1, this.active.elapsed / this.active.duration);
      const { start, end, yawRadians: stairYaw, id, direction } = this.active.entry;
      const pose = {
        x: start.x + (end.x - start.x) * t,
        y: start.y + (end.y - start.y) * t,
        z: start.z + (end.z - start.z) * t,
        yawRadians: stairYaw,
        progress: t,
        direction,
        stairId: id,
      };
      this.applyPose?.(pose);
      if (t >= 1) {
        this.cancel();
        this.cooldownSeconds = REENTRY_COOLDOWN_SECONDS;
        return { status: "completed", pose };
      }
      return { status: "traversing", pose };
    }

    if (!movingForward || this.cooldownSeconds > 0) return null;

    const entry = this.findPairedEntry(normalizedArea, position, yawRadians);
    if (!entry) return null;

    const duration = Math.max(
      MIN_TRAVERSAL_SECONDS,
      entry.stepCount * SECONDS_PER_STEP,
    );
    this.releaseLock = this.acquireMovementLock?.() || null;
    this.active = {
      entry,
      elapsed: 0,
      duration,
    };
    return {
      status: "started",
      stairId: entry.id,
      direction: entry.direction,
      stepCount: entry.stepCount,
      duration,
    };
  }
}

export function createSpatialStairTriggerRuntime(options) {
  return new SpatialStairTriggerRuntime(options);
}
