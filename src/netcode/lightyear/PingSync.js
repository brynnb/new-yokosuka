// Faithful 1:1 JavaScript port of Lightyear's ping, RTT/jitter EWMA,
// RemoteTimeline, SyncConfig/SyncContext, LocalTimelineSync, InputDelayConfig,
// and PredictionWindowWait.
// Reference: lightyear_sync/src/ping/, lightyear_sync/src/timeline/sync.rs,
//            lightyear_sync/src/timeline/input.rs

export const RTT_EWMA_ALPHA = 1 / 12;
export const RTT_DEV_EWMA_BETA = 1 / 6;
export const OUTLIER_STDDEV_FACTOR = 3.0;
export const MAX_RTT_RELATIVE_INCREASE_FACTOR = 3.0;
export const MAX_RTT_ABSOLUTE_INCREASE_SECS = 0.5;
export const DEFAULT_PING_INTERVAL_SECS = 0.1;
export const PREDICTION_WINDOW_HYSTERESIS_TICKS = 2;

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export class RttEstimatorEwma {
  constructor() {
    this.reset();
  }

  reset() {
    this.srttSecs = 0;
    this.rttAbsDevSecs = 0;
    this.samplesProcessed = 0;
  }

  update(sampleSecs) {
    let sample = Math.max(0, Number(sampleSecs) || 0);
    if (this.samplesProcessed === 0) {
      this.srttSecs = sample;
      this.rttAbsDevSecs = sample / 2;
      this.samplesProcessed = 1;
      return;
    }

    if (this.samplesProcessed > 2) {
      const stddevUpper = this.srttSecs + OUTLIER_STDDEV_FACTOR * this.rttAbsDevSecs;
      const relativeUpper = this.srttSecs * MAX_RTT_RELATIVE_INCREASE_FACTOR;
      const absoluteUpper = this.srttSecs + MAX_RTT_ABSOLUTE_INCREASE_SECS;
      const clampUpper = Math.max(
        Math.min(stddevUpper, relativeUpper, absoluteUpper),
        this.srttSecs * 1.2,
      );
      sample = Math.min(sample, clampUpper);
    }

    const prevSrtt = this.srttSecs;
    this.srttSecs = (1 - RTT_EWMA_ALPHA) * prevSrtt + RTT_EWMA_ALPHA * sample;
    this.rttAbsDevSecs =
      (1 - RTT_DEV_EWMA_BETA) * this.rttAbsDevSecs +
      RTT_DEV_EWMA_BETA * Math.abs(sample - prevSrtt);
    this.samplesProcessed += 1;
  }

  rttSecs() {
    return this.srttSecs;
  }

  jitterSecs() {
    return this.rttAbsDevSecs / 2;
  }
}

export class PingManager {
  constructor({ pingIntervalSecs = DEFAULT_PING_INTERVAL_SECS } = {}) {
    this.pingIntervalSecs = pingIntervalSecs;
    this.estimator = new RttEstimatorEwma();
    this.reset();
  }

  reset() {
    this.estimator.reset();
    this.nextPingId = 1;
    this.mostRecentReceivedPingId = 0;
    this.sentPings = new Map();
    this.timeSinceLastPingSecs = this.pingIntervalSecs;
    this.latencySamplesRecv = 0;
  }

  // Returns a ping payload `{ pingId, clientSentMs }` when the interval elapses.
  maybeCreatePing(dtSecs, nowSecs) {
    this.timeSinceLastPingSecs += Math.max(0, Number(dtSecs) || 0);
    if (this.timeSinceLastPingSecs < this.pingIntervalSecs) {
      return null;
    }
    this.timeSinceLastPingSecs = 0;
    const pingId = this.nextPingId;
    this.nextPingId += 1;
    this.sentPings.set(pingId, nowSecs);
    // Keep in-flight ping map bounded (discard very old lost pings).
    if (this.sentPings.size > 64) {
      const oldestKey = this.sentPings.keys().next().value;
      if (oldestKey !== undefined) this.sentPings.delete(oldestKey);
    }
    return {
      pingId,
      clientSentMs: nowSecs * 1000,
    };
  }

  // Processes a pong `{ pingId, serverProcessSecs }` (or `serverProcessMs`).
  // Ignores out-of-order pongs (`pingId <= mostRecentReceivedPingId`).
  receivePong({ pingId, serverProcessSecs = 0, serverProcessMs = 0 }, nowSecs) {
    const id = Number(pingId);
    if (!Number.isInteger(id) || id <= this.mostRecentReceivedPingId) {
      return false;
    }
    const sentAtSecs = this.sentPings.get(id);
    if (sentAtSecs === undefined) {
      return false;
    }
    this.mostRecentReceivedPingId = id;
    // Prune this and any older unanswered pings.
    for (const key of this.sentPings.keys()) {
      if (key <= id) this.sentPings.delete(key);
    }
    const processSecs = Number.isFinite(serverProcessSecs) && serverProcessSecs > 0
      ? serverProcessSecs
      : Math.max(0, (Number(serverProcessMs) || 0) / 1000);
    const roundTripDelay = Math.max(0, (nowSecs - sentAtSecs) - processSecs);
    this.estimator.update(roundTripDelay);
    this.latencySamplesRecv += 1;
    return true;
  }

  rttSecs() {
    return this.estimator.rttSecs();
  }

  jitterSecs() {
    return this.estimator.jitterSecs();
  }
}

// Tracks a continuous estimate of the remote (server) timeline in fractional ticks.
export class RemoteTimeline {
  constructor() {
    this.reset();
  }

  reset() {
    this.nowTicks = 0;
    this.offsetTicks = 0;
    this.initialized = false;
    this.lastReceivedTick = null;
    this.receivedPacketThisFrame = false;
  }

  // Advance continuous local reference clock every non-rollback frame.
  advance(dtSecs, tickDurationSecs) {
    if (tickDurationSecs <= 0) return;
    this.nowTicks += Math.max(0, Number(dtSecs) || 0) / tickDurationSecs;
  }

  clearPacketFlag() {
    this.receivedPacketThisFrame = false;
  }

  currentEstimate() {
    return this.nowTicks + this.offsetTicks;
  }

  // Applies an authoritative packet stamped with `remoteTick`.
  // Requires at least `minLatencySamples` (3 in Lightyear) before initializing.
  receiveRemoteTick(
    remoteTick,
    rttSecs,
    jitterSecs,
    tickDurationSecs,
    latencySamplesRecv,
    minLatencySamples = 3,
  ) {
    if (!Number.isInteger(remoteTick) || tickDurationSecs <= 0) return false;
    if (latencySamplesRecv < minLatencySamples) return false;
    if (this.lastReceivedTick !== null && remoteTick < this.lastReceivedTick) {
      return false;
    }
    this.lastReceivedTick = remoteTick;
    this.receivedPacketThisFrame = true;

    const newEstimate = remoteTick + (Math.max(0, rttSecs) * 0.5) / tickDurationSecs;
    const rawOffset = newEstimate - this.nowTicks;
    if (!this.initialized) {
      this.offsetTicks = rawOffset;
      this.initialized = true;
    } else {
      const jitterMs = Math.max(0, jitterSecs) * 1000;
      const t = clamp((jitterMs - 1.0) / 9.0, 0.0, 1.0);
      const alpha = 0.10 - t * 0.08;
      this.offsetTicks = this.offsetTicks * (1 - alpha) + rawOffset * alpha;
    }
    return true;
  }
}

export function createSyncConfig(overrides = {}) {
  return {
    jitterMultiple: 4,
    jitterMargin: 1.0,
    handshakePings: 3,
    errorMargin: 1.0,
    maxErrorMargin: 10.0,
    consecutiveErrorsThreshold: 3,
    speedupFactor: 1.05,
    ...overrides,
  };
}

export function syncConfigJitterMarginSecs(config, jitterSecs, tickDurationSecs) {
  return jitterSecs * config.jitterMultiple + tickDurationSecs * config.jitterMargin;
}

export class SyncContext {
  constructor() {
    this.reset();
  }

  reset() {
    this.consecutiveErrors = 0;
    this.previousErrorSign = true;
  }

  // Exact port of Lightyear's `SyncContext::speed_adjustment`.
  // Note: preserves Lightyear's intentional detail where a sign flip skips
  // speed adjustment for that sample without resetting `consecutiveErrors`.
  speedAdjustment(config, offsetTicks) {
    const currentErrorSign = offsetTicks >= 0;
    const previousErrorSign = this.previousErrorSign;
    this.previousErrorSign = currentErrorSign;

    const absOffset = Math.abs(offsetTicks);
    if (absOffset > config.maxErrorMargin) {
      this.consecutiveErrors = 0;
      return { kind: "resync" };
    }
    if (absOffset > config.errorMargin) {
      this.consecutiveErrors = Math.min(255, this.consecutiveErrors + 1);
      if (
        currentErrorSign !== previousErrorSign ||
        this.consecutiveErrors < config.consecutiveErrorsThreshold
      ) {
        this.previousErrorSign = currentErrorSign;
        return { kind: "doNothing" };
      }
      const baseFactor = config.speedupFactor - 1.0;
      const errorRatio = clamp(absOffset / config.maxErrorMargin, 0.0, 1.0);
      const adjustment = 1.0 + baseFactor * errorRatio * 2.0;
      const ratio = offsetTicks > 0.0 ? 1.0 / adjustment : adjustment;
      return { kind: "speedAdjust", ratio };
    }
    this.consecutiveErrors = 0;
    return { kind: "doNothing" };
  }
}

export class InputDelayConfig {
  constructor({
    minimumInputDelayTicks = 0,
    maximumInputDelayBeforePrediction = 0,
    maximumPredictedTicks = 100,
  } = {}) {
    this.minimumInputDelayTicks = Math.max(0, Math.floor(minimumInputDelayTicks));
    this.maximumInputDelayBeforePrediction = Math.max(
      0,
      Math.floor(maximumInputDelayBeforePrediction),
    );
    this.maximumPredictedTicks = Math.max(0, Math.floor(maximumPredictedTicks));
  }

  static noInputDelay() {
    return new InputDelayConfig({
      minimumInputDelayTicks: 0,
      maximumInputDelayBeforePrediction: 0,
      maximumPredictedTicks: 100,
    });
  }

  static balanced() {
    return new InputDelayConfig({
      minimumInputDelayTicks: 0,
      maximumInputDelayBeforePrediction: 3,
      maximumPredictedTicks: 7,
    });
  }

  static fixedInputDelay(ticks) {
    return new InputDelayConfig({
      minimumInputDelayTicks: ticks,
      maximumInputDelayBeforePrediction: ticks,
      maximumPredictedTicks: 100,
    });
  }

  isLockstep() {
    return this.maximumPredictedTicks === 0;
  }

  // Exact Lightyear input delay computation from one-way RTT + jitter margin.
  computeInputDelayTicks(rttSecs, tickDurationSecs) {
    if (tickDurationSecs <= 0) return this.minimumInputDelayTicks;
    const rttTicks = Math.ceil(Math.max(0, rttSecs) / tickDurationSecs);
    const delayBeforePred = Math.min(rttTicks, this.maximumInputDelayBeforePrediction);
    const extraForPredictionCap = Math.max(
      0,
      rttTicks - delayBeforePred - this.maximumPredictedTicks,
    );
    return Math.max(
      this.minimumInputDelayTicks,
      delayBeforePred + extraForPredictionCap,
    );
  }
}

export class PredictionWindowWait {
  constructor() {
    this.reset();
  }

  reset() {
    this.waiting = false;
    this.originTick = null;
    this.currentTick = 0;
    this.confirmedTick = null;
    this.predictionDepth = 0;
    this.maximumPredictedTicks = 0;
  }

  isWaiting() {
    return this.waiting;
  }

  update(currentTick, confirmedTick, maximumPredictedTicks) {
    if (this.originTick === null) {
      this.originTick = currentTick;
    }
    const frontier = confirmedTick !== null && confirmedTick !== undefined
      ? confirmedTick
      : this.originTick;
    const predictionDepth = currentTick - frontier;
    const maxPred = Math.max(0, Math.floor(maximumPredictedTicks));
    const resumeAt = Math.max(0, maxPred - PREDICTION_WINDOW_HYSTERESIS_TICKS);

    let waiting;
    if (confirmedTick == null && currentTick === this.originTick) {
      waiting = false;
    } else if (this.waiting) {
      waiting = predictionDepth > resumeAt;
    } else {
      waiting = predictionDepth >= maxPred;
    }

    const changed = waiting !== this.waiting;
    this.waiting = waiting;
    this.currentTick = currentTick;
    this.confirmedTick = confirmedTick ?? null;
    this.predictionDepth = predictionDepth;
    this.maximumPredictedTicks = maxPred;
    return changed;
  }
}

export class LocalTimelineSync {
  constructor({
    syncConfig = createSyncConfig(),
    inputDelayConfig = InputDelayConfig.noInputDelay(),
  } = {}) {
    this.syncConfig = createSyncConfig(syncConfig);
    this.inputDelayConfig = inputDelayConfig instanceof InputDelayConfig
      ? inputDelayConfig
      : new InputDelayConfig(inputDelayConfig);
    this.context = new SyncContext();
    this.reset();
  }

  reset() {
    this.context.reset();
    this.inputDelayTicks = this.inputDelayConfig.minimumInputDelayTicks;
    this.relativeSpeed = 1.0;
    this.synced = false;
  }

  isSynced() {
    return this.synced;
  }

  inputDelay() {
    return this.inputDelayTicks;
  }

  // Exact Lightyear `LocalTimelineSync::sync_objective`:
  // objective = remote.currentEstimate() + (rtt/2)/tickDuration
  //           + (jitter * jitterMultiple + tickDuration * jitterMargin)/tickDuration
  //           + 1.0 + errorMargin - inputDelayTicks
  syncObjective(remoteTimeline, pingManager, tickDurationSecs) {
    const rttSecs = pingManager.rttSecs();
    const jitterSecs = pingManager.jitterSecs();
    const halfRttTicks = (rttSecs * 0.5) / tickDurationSecs;
    const jitterMarginTicks =
      syncConfigJitterMarginSecs(this.syncConfig, jitterSecs, tickDurationSecs) /
      tickDurationSecs;
    return (
      remoteTimeline.currentEstimate() +
      halfRttTicks +
      jitterMarginTicks +
      1.0 +
      this.syncConfig.errorMargin -
      this.inputDelayTicks
    );
  }

  recomputeInputDelay(pingManager, tickDurationSecs) {
    const next = this.inputDelayConfig.computeInputDelayTicks(
      pingManager.rttSecs(),
      tickDurationSecs,
    );
    const changed = next !== this.inputDelayTicks;
    this.inputDelayTicks = next;
    return changed;
  }

  // Runs one sync cycle given the local fractional instant `localNowTicks`
  // (`localTick + overstep`).
  sync(localNowTicks, remoteTimeline, pingManager, tickDurationSecs) {
    if (
      pingManager.latencySamplesRecv < this.syncConfig.handshakePings ||
      !remoteTimeline.initialized
    ) {
      return {
        action: "waiting",
        tickDelta: 0,
        relativeSpeed: this.relativeSpeed,
        objective: null,
        offset: 0,
      };
    }

    const objective = this.syncObjective(
      remoteTimeline,
      pingManager,
      tickDurationSecs,
    );
    const offset = localNowTicks - objective;
    let adjustment;
    if (!this.synced) {
      adjustment = { kind: "resync" };
    } else {
      adjustment = this.context.speedAdjustment(this.syncConfig, offset);
      if (adjustment.kind === "speedAdjust") {
        this.relativeSpeed = adjustment.ratio;
      } else if (adjustment.kind === "doNothing") {
        if (Math.abs(this.relativeSpeed - 1.0) > 0.001) {
          this.relativeSpeed += (1.0 - this.relativeSpeed) * 0.1;
        }
      }
    }

    this.synced = true;

    if (adjustment.kind === "resync") {
      // Whole-tick discontinuous shift: `Math.trunc(objective - localNowTicks)`
      // (rounding toward zero, matching Lightyear's `TickDelta` integer shift).
      const tickDelta = Math.trunc(objective - localNowTicks);
      this.relativeSpeed = 1.0;
      this.recomputeInputDelay(pingManager, tickDurationSecs);
      return {
        action: "resync",
        tickDelta,
        relativeSpeed: this.relativeSpeed,
        objective,
        offset,
      };
    }

    return {
      action: adjustment.kind,
      tickDelta: 0,
      relativeSpeed: this.relativeSpeed,
      objective,
      offset,
    };
  }
}
