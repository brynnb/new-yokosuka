import { GAME_DAY_MS, DEFAULT_DAY_LENGTH_MS } from "../../src/WorldTime.js";

const DEFAULT_TICK_MS = 100;
const MIN_INTERPOLATION_MS = 60;
const MAX_INTERPOLATION_MS = 600;
const TELEPORT_SNAP_DISTANCE = 4.0;
const SPEED_EMA_ALPHA = 0.35;
const ARRIVAL_EMA_ALPHA = 0.25;

function validState(state) {
  return Boolean(
    state?.id
    && state.worldId
    && Number.isSafeInteger(state.revision)
    && [
      state.x,
      state.y,
      state.z,
      state.yaw,
      state.updatedAt,
    ].every(Number.isFinite),
  );
}

function lerp(start, end, t) {
  return start + (end - start) * t;
}

function lerpAngle(start, end, t) {
  let delta = (end - start) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return start + delta * t;
}

function isMovingState(state) {
  return state.mode === "walking"
    || state.avoidancePhase === "sidestep"
    || state.avoidancePhase === "returning";
}

export class ScheduledActorNetworkState {
  constructor({
    getServerWallTimeMs,
    getDayLengthMs,
  } = {}) {
    this.getServerWallTimeMs = getServerWallTimeMs;
    this.getDayLengthMs = getDayLengthMs;
    this.states = new Map();
    this.tracks = new Map();
    this.walkingSpeedMultiplier = 1;
    this.lastNowMs = -Infinity;
  }

  nowMs() {
    const serverTime = this.getServerWallTimeMs?.();
    const rawNow = Number.isFinite(serverTime)
      ? serverTime
      : (typeof performance !== "undefined" ? performance.now() : Date.now());
    if (rawNow > this.lastNowMs) {
      this.lastNowMs = rawNow;
    }
    return this.lastNowMs;
  }

  // Retained for caller compatibility; routes are simulated exclusively on the server.
  configure() {}

  replaceSnapshot(worldId, states) {
    for (const [id, state] of this.states) {
      if (state.worldId === worldId) {
        this.states.delete(id);
        this.tracks.delete(id);
      }
    }
    for (const state of states || []) this.upsert(state);
  }

  upsert(state) {
    if (!validState(state)) return false;
    const previous = this.states.get(state.id);
    if (previous && previous.revision >= state.revision) return false;

    const frozen = Object.freeze({ ...state });
    const receivedAt = this.nowMs();
    const existingTrack = this.tracks.get(state.id);

    const isTeleport = !previous
      || !existingTrack
      || previous.worldId !== frozen.worldId
      || frozen.transitionKind === "teleport"
      || frozen.transitionKind === "authored-schedule-discontinuity"
      || Math.hypot(
        frozen.x - previous.x,
        frozen.z - previous.z,
      ) > TELEPORT_SNAP_DISTANCE;

    if (isTeleport) {
      const dayLengthMs = Number(this.getDayLengthMs?.()) || DEFAULT_DAY_LENGTH_MS;
      const nominalSpeed = Math.max(
        0,
        (Number(frozen.speedPerGameSecond) || 0) * (GAME_DAY_MS / dayLengthMs),
      );
      this.tracks.set(state.id, {
        fromX: frozen.x,
        fromY: frozen.y,
        fromZ: frozen.z,
        fromYaw: frozen.yaw,
        fromRouteDistance: Number(frozen.routeDistance) || 0,
        toX: frozen.x,
        toY: frozen.y,
        toZ: frozen.z,
        toYaw: frozen.yaw,
        toRouteDistance: Number(frozen.routeDistance) || 0,
        segmentStartMs: receivedAt,
        segmentDurationMs: DEFAULT_TICK_MS,
        avgArrivalMs: DEFAULT_TICK_MS,
        maxRenderedT: 0,
        observedSpeed: nominalSpeed,
        movementElapsedRealSeconds: frozen.avoidancePhase === "sidestep"
          ? (Number(frozen.avoidanceMotionTime) || 0)
          : 0,
        lastSampleMs: receivedAt,
      });
    } else {
      // Start the next interpolation segment from the current rendered pose so
      // back-to-back server ticks transition smoothly without velocity kinks.
      const prevT = Math.max(
        existingTrack.maxRenderedT || 0,
        Math.min(
          1,
          (receivedAt - existingTrack.segmentStartMs)
            / Math.max(1, existingTrack.segmentDurationMs),
        ),
      );
      const curX = lerp(existingTrack.fromX, existingTrack.toX, prevT);
      const curY = lerp(existingTrack.fromY, existingTrack.toY, prevT);
      const curZ = lerp(existingTrack.fromZ, existingTrack.toZ, prevT);
      const curYaw = lerpAngle(existingTrack.fromYaw, existingTrack.toYaw, prevT);
      const curRouteDistance = lerp(
        existingTrack.fromRouteDistance,
        existingTrack.toRouteDistance,
        prevT,
      );

      const serverDtMs = frozen.updatedAt - previous.updatedAt;
      const arrivalDtMs = Math.max(0, receivedAt - existingTrack.lastSampleMs);
      const prevAvgArrival = existingTrack.avgArrivalMs || DEFAULT_TICK_MS;
      const clampedArrival = Math.max(MIN_INTERPOLATION_MS, Math.min(MAX_INTERPOLATION_MS, arrivalDtMs || DEFAULT_TICK_MS));
      const nextAvgArrival = arrivalDtMs > 0
        ? lerp(prevAvgArrival, clampedArrival, ARRIVAL_EMA_ALPHA)
        : prevAvgArrival;
      const baseDurationMs = serverDtMs > 0 ? serverDtMs : DEFAULT_TICK_MS;
      const targetDurationMs = Math.max(baseDurationMs, nextAvgArrival);
      const durationMs = Math.max(MIN_INTERPOLATION_MS, Math.min(MAX_INTERPOLATION_MS, targetDurationMs));

      const dtSec = Math.max(0.02, (serverDtMs > 0 ? serverDtMs : durationMs) / 1000);
      const displacement = Math.hypot(
        frozen.x - previous.x,
        frozen.z - previous.z,
      );
      const instantSpeed = displacement / dtSec;
      const smoothedSpeed = isMovingState(frozen)
        ? (
          existingTrack.observedSpeed > 0
            ? lerp(existingTrack.observedSpeed, instantSpeed, SPEED_EMA_ALPHA)
            : instantSpeed
        )
        : 0;

      const elapsedSinceLast = Math.max(0, arrivalDtMs / 1000);
      const nextMovementElapsed = isMovingState(frozen)
        ? existingTrack.movementElapsedRealSeconds + elapsedSinceLast
        : existingTrack.movementElapsedRealSeconds;

      this.tracks.set(state.id, {
        fromX: curX,
        fromY: curY,
        fromZ: curZ,
        fromYaw: curYaw,
        fromRouteDistance: curRouteDistance,
        toX: frozen.x,
        toY: frozen.y,
        toZ: frozen.z,
        toYaw: frozen.yaw,
        toRouteDistance: Number(frozen.routeDistance) || 0,
        segmentStartMs: receivedAt,
        segmentDurationMs: durationMs,
        avgArrivalMs: nextAvgArrival,
        maxRenderedT: 0,
        observedSpeed: smoothedSpeed,
        movementElapsedRealSeconds: nextMovementElapsed,
        lastSampleMs: receivedAt,
      });
    }

    this.states.set(state.id, frozen);
    return true;
  }

  remove(id, worldId, revision) {
    const previous = this.states.get(id);
    if (
      !previous
      || previous.worldId !== worldId
      || (Number.isSafeInteger(revision) && previous.revision > revision)
    ) {
      return false;
    }
    this.states.delete(id);
    this.tracks.delete(id);
    return true;
  }

  clear() {
    this.states.clear();
    this.tracks.clear();
  }

  // Retained for debug panel compatibility; server controls authoritative walk speed.
  setWalkingSpeedMultiplier(multiplier) {
    if (!Number.isFinite(multiplier) || multiplier < 0.5 || multiplier > 2) {
      return false;
    }
    this.walkingSpeedMultiplier = multiplier;
    return true;
  }

  stateFor(id) {
    const source = this.states.get(id);
    if (!source) return null;
    const track = this.tracks.get(id);
    if (!track) return { ...source };

    const currentMs = this.nowMs();
    const rawT = Math.max(
      0,
      Math.min(
        1,
        (currentMs - track.segmentStartMs) / Math.max(1, track.segmentDurationMs),
      ),
    );
    const t = Math.max(track.maxRenderedT || 0, rawT);
    track.maxRenderedT = t;
    const extraMoveSec = isMovingState(source)
      ? Math.min(0.25, Math.max(0, (currentMs - track.lastSampleMs) / 1000))
      : 0;

    return {
      ...source,
      x: lerp(track.fromX, track.toX, t),
      y: lerp(track.fromY, track.toY, t),
      z: lerp(track.fromZ, track.toZ, t),
      yaw: lerpAngle(track.fromYaw, track.toYaw, t),
      routeDistance: lerp(track.fromRouteDistance, track.toRouteDistance, t),
      movementElapsedRealSeconds: track.movementElapsedRealSeconds + extraMoveSec,
      movementSpeedMetersPerRealSecond: track.observedSpeed,
      walkingSpeedMultiplier: this.walkingSpeedMultiplier,
    };
  }

  actorQueryStateForActorCode(actorCode, worldId = null) {
    if (typeof actorCode !== "string" || actorCode.length !== 4) {
      return null;
    }
    const values = new Set();
    for (const state of this.states.values()) {
      if (
        state.actorCode !== actorCode
        || (worldId && state.worldId !== worldId)
      ) {
        continue;
      }
      const value = state.visual?.actorQueryState;
      if (Number.isInteger(value)) values.add(value);
    }
    return values.size === 1 ? values.values().next().value : null;
  }
}
