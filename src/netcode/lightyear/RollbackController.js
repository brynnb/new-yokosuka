// Faithful 1:1 JavaScript port of Lightyear's RollbackPolicy, check_rollback,
// prepare_rollback, run_rollback (with snap_to_confirmed_during_rollback),
// and end_rollback.
// Reference: lightyear_prediction/src/rollback.rs,
//            lightyear_prediction/src/predicted_history.rs

import { HistoryBuffer } from "./HistoryBuffer.js";
import {
  AVIAN_3D_ROLLBACK_TOLERANCES,
  cloneBodyState,
  shouldRollbackBodyState,
} from "./Smoothing.js";

export const DEFAULT_MAX_ROLLBACK_TICKS = 20;

export function createRollbackPolicy(overrides = {}) {
  return {
    state: "check", // "check" | "always" | "disabled"
    input: "check", // "check" | "always" | "disabled"
    maxRollbackTicks: DEFAULT_MAX_ROLLBACK_TICKS,
    ...overrides,
  };
}

export class RollbackController {
  constructor({
    policy = createRollbackPolicy(),
    tolerances = AVIAN_3D_ROLLBACK_TOLERANCES,
  } = {}) {
    this.policy = createRollbackPolicy(policy);
    this.tolerances = tolerances;
    this.reset();
  }

  reset() {
    this.inRollback = false;
    this.currentTick = 0;
    this.lastProcessedConfirmedTick = null;
    this.predictionHistories = new Map(); // entityId -> HistoryBuffer<BodyState>
    this.confirmedHistories = new Map(); // entityId -> HistoryBuffer<BodyState>
    this.worldSnapshots = new Map(); // tick -> opaque deterministic snapshot
    this.rollbackCount = 0;
    this.lastRollbackTicks = 0;
  }

  predictionHistory(entityId) {
    let history = this.predictionHistories.get(entityId);
    if (!history) {
      history = new HistoryBuffer({ clone: cloneBodyState });
      this.predictionHistories.set(entityId, history);
    }
    return history;
  }

  confirmedHistory(entityId) {
    let history = this.confirmedHistories.get(entityId);
    if (!history) {
      history = new HistoryBuffer({ clone: cloneBodyState });
      this.confirmedHistories.set(entityId, history);
    }
    return history;
  }

  removeEntity(entityId) {
    this.predictionHistories.delete(entityId);
    this.confirmedHistories.delete(entityId);
  }

  // Records predicted state for `tick` after a fixed step (or rollback step)
  // and prunes old entries beyond `maxRollbackTicks`.
  recordPredictionTick(tick, bodiesMap, worldSnapshot = null) {
    const oldest = tick - this.policy.maxRollbackTicks - 2;
    for (const [id, state] of bodiesMap) {
      const history = this.predictionHistory(id);
      history.addUpdate(tick, state);
      history.clearUntilTick(oldest);
    }
    if (worldSnapshot !== null) {
      this.worldSnapshots.set(tick, worldSnapshot);
      for (const snapTick of this.worldSnapshots.keys()) {
        if (snapTick < oldest) {
          this.worldSnapshots.delete(snapTick);
        }
      }
    }
  }

  // Records authoritative confirmed states from a server checkpoint at `tick`.
  recordConfirmedCheckpoint(tick, confirmedBodiesMap) {
    for (const [id, state] of confirmedBodiesMap) {
      const history = this.confirmedHistory(id);
      history.addUpdate(tick, state);
    }
  }

  // Prunes confirmed history in PostUpdate (never past latest confirmed tick!).
  pruneConfirmedHistories(currentTick, latestConfirmedTick) {
    if (latestConfirmedTick === null || latestConfirmedTick === undefined) return;
    const oldest = currentTick - this.policy.maxRollbackTicks - 2;
    const cut = Math.min(oldest, latestConfirmedTick);
    for (const history of this.confirmedHistories.values()) {
      history.clearUntilTick(cut);
    }
  }

  // Shifts tick-indexed history on `LocalTimelineShift`.
  shiftTicks(delta) {
    if (!delta) return;
    this.currentTick += delta;
    if (this.lastProcessedConfirmedTick !== null) {
      this.lastProcessedConfirmedTick += delta;
    }
    for (const history of this.predictionHistories.values()) {
      history.updateTicks(delta);
    }
    for (const history of this.confirmedHistories.values()) {
      history.updateTicks(delta);
    }
    const shiftedSnapshots = new Map();
    for (const [tick, snap] of this.worldSnapshots.entries()) {
      shiftedSnapshots.set(tick + delta, snap);
    }
    this.worldSnapshots = shiftedSnapshots;
  }

  // Exact Lightyear `check_rollback`:
  // Determines whether state mismatch (at `confirmedTick`) or remote input
  // mismatch (at `inputMismatchTick`) requires rolling back.
  checkRollback({
    currentTick,
    confirmedTick = null,
    confirmedEntityIds = null,
    inputMismatchTick = null,
  }) {
    let stateRollbackTick = null;
    let inputRollbackTick = null;

    // 1. State rollback check at completed server checkpoint <= currentTick.
    if (
      this.policy.state !== "disabled" &&
      confirmedTick !== null &&
      confirmedTick !== undefined &&
      confirmedTick <= currentTick &&
      (this.lastProcessedConfirmedTick === null ||
        confirmedTick > this.lastProcessedConfirmedTick)
    ) {
      this.lastProcessedConfirmedTick = confirmedTick;
      if (this.policy.state === "always") {
        stateRollbackTick = confirmedTick;
      } else {
        const ids = confirmedEntityIds || [...this.confirmedHistories.keys()];
        for (const id of ids) {
          const confirmed = this.confirmedHistories.get(id)?.get(confirmedTick);
          if (!confirmed) continue;
          const predicted = this.predictionHistories.get(id)?.get(confirmedTick);
          if (
            !predicted ||
            shouldRollbackBodyState(predicted, confirmed, this.tolerances)
          ) {
            stateRollbackTick = confirmedTick;
            break;
          }
        }
      }
    }

    // 2. Input rollback check (remote input arrived and differed from prediction).
    if (
      this.policy.input !== "disabled" &&
      inputMismatchTick !== null &&
      inputMismatchTick !== undefined &&
      inputMismatchTick <= currentTick
    ) {
      // Replay starts from the state at `inputMismatchTick - 1` so the first
      // replayed tick is `inputMismatchTick`!
      inputRollbackTick = inputMismatchTick - 1;
    }

    if (stateRollbackTick === null && inputRollbackTick === null) {
      return null;
    }

    let rollbackTick;
    let kind;
    if (stateRollbackTick !== null && inputRollbackTick !== null) {
      rollbackTick = Math.min(stateRollbackTick, inputRollbackTick);
      kind = "fromBoth";
    } else if (stateRollbackTick !== null) {
      rollbackTick = stateRollbackTick;
      kind = "fromState";
    } else {
      rollbackTick = inputRollbackTick;
      kind = "fromInputs";
    }

    const delta = currentTick - rollbackTick;
    if (delta < 0 || delta > this.policy.maxRollbackTicks) {
      return {
        rejected: true,
        reason: delta < 0 ? "future_tick" : "exceeds_max_rollback_ticks",
        rollbackTick,
        delta,
        kind,
      };
    }

    return {
      rejected: false,
      rollbackTick,
      delta,
      kind,
    };
  }

  // Exact Lightyear `prepare_rollback` -> `run_rollback` -> `end_rollback`:
  // - `savePreviousVisuals()` runs BEFORE mutating simulation state.
  // - `restoreWorldAtTick(rollbackTick, worldSnapshot)` restores Rapier world.
  // - `applyConfirmedAtTick(tick, confirmedMap)` snaps bodies to confirmed values.
  // - `stepSimulationAtTick(tick)` applies buffered inputs for `tick` and steps physics.
  // - `captureBodies()` returns `Map<entityId, BodyState>` of current live physics.
  // - `captureWorldSnapshot()` returns deterministic world snapshot after each step.
  // - `repairFrameInterpolation(entityId, prevTickState, currTickState)` repairs
  //   FrameInterpolationHistory at `EndRollback`.
  executeRollback({
    rollbackTick,
    currentTick,
    kind = "fromState",
    savePreviousVisuals,
    restoreWorldAtTick,
    applyConfirmedAtTick,
    stepSimulationAtTick,
    captureBodies,
    captureWorldSnapshot = null,
    repairFrameInterpolation,
  }) {
    const numRollbackTicks = currentTick - rollbackTick;
    if (numRollbackTicks < 0) return { replayedTicks: 0 };

    // 1. Save PreviousVisual BEFORE mutating live state.
    savePreviousVisuals?.();

    // 2. PrepareRollback: truncate strictly after `rollbackTick` (preserving
    //    `<= rollbackTick` for consecutive deeper rollbacks!).
    for (const history of this.predictionHistories.values()) {
      history.clearAfterTick(rollbackTick);
    }
    for (const snapTick of this.worldSnapshots.keys()) {
      if (snapTick > rollbackTick) {
        this.worldSnapshots.delete(snapTick);
      }
    }

    // Restore world snapshot at `rollbackTick` (if available).
    const baseSnapshot = this.worldSnapshots.get(rollbackTick) ?? null;
    restoreWorldAtTick?.(rollbackTick, baseSnapshot);

    // Apply confirmed state at `rollbackTick` when rolling back from state.
    const confirmedAtStart = this.#confirmedMapAtTick(rollbackTick, kind !== "fromInputs");
    if (confirmedAtStart.size > 0) {
      applyConfirmedAtTick?.(rollbackTick, confirmedAtStart);
    }
    // Seed rollbackTick in PredictionHistory with the restored state.
    const restoredBodies = captureBodies();
    const restoredSnap = captureWorldSnapshot ? captureWorldSnapshot() : null;
    this.recordPredictionTick(rollbackTick, restoredBodies, restoredSnap);

    // 3. RunRollback: rewind LocalTimeline and replay `rollbackTick + 1 .. currentTick`.
    this.inRollback = true;
    const originalTick = this.currentTick;
    this.currentTick = rollbackTick;

    try {
      for (let i = 0; i < numRollbackTicks; i += 1) {
        const stepTick = rollbackTick + i + 1;
        // Lightyear `snap_to_confirmed_during_rollback`:
        // Before simulating `stepTick`, if we have a confirmed checkpoint at
        // `stepTick - 1` (after the initial `rollbackTick`), snap to it so
        // replay incorporates newer server checkpoints along the way!
        if (i > 0) {
          const midConfirmed = this.#confirmedMapAtExactTick(stepTick - 1);
          if (midConfirmed.size > 0) {
            applyConfirmedAtTick?.(stepTick - 1, midConfirmed);
          }
        }

        this.currentTick = stepTick;
        stepSimulationAtTick(stepTick);

        const bodies = captureBodies();
        const snap = captureWorldSnapshot ? captureWorldSnapshot() : null;
        this.recordPredictionTick(stepTick, bodies, snap);
      }
    } finally {
      this.currentTick = originalTick;
      this.inRollback = false;
    }

    // 4. EndRollback: manually repair FrameInterpolationHistory for every body
    //    using PredictionHistory[currentTick - 1] and the newly replayed live state.
    const finalBodies = captureBodies();
    for (const [id, currState] of finalBodies) {
      const prevState =
        this.predictionHistories.get(id)?.get(currentTick - 1) ?? currState;
      repairFrameInterpolation?.(id, prevState, currState);
    }

    this.rollbackCount += 1;
    this.lastRollbackTicks = numRollbackTicks;
    return { replayedTicks: numRollbackTicks, finalBodies };
  }

  #confirmedMapAtTick(tick, includeAtOrBefore = true) {
    const out = new Map();
    for (const [id, history] of this.confirmedHistories.entries()) {
      const entry = includeAtOrBefore
        ? history.getStateAtOrBefore(tick)
        : history.getExact(tick);
      if (entry && entry.kind === "updated") {
        out.set(id, entry.value);
      }
    }
    return out;
  }

  #confirmedMapAtExactTick(tick) {
    const out = new Map();
    for (const [id, history] of this.confirmedHistories.entries()) {
      const entry = history.getExact(tick);
      if (entry && entry.kind === "updated") {
        out.set(id, entry.value);
      }
    }
    return out;
  }
}
