// Faithful 1:1 JavaScript port of Lightyear's sparse change-only HistoryBuffer
// used for both PredictionHistory and ConfirmedHistory.
// Reference: lightyear_core/src/history_buffer.rs,
//            lightyear_prediction/src/predicted_history.rs

function defaultClone(value) {
  if (value === null || value === undefined || typeof value !== "object") {
    return value;
  }
  return structuredClone(value);
}

export class HistoryBuffer {
  constructor({ clone = defaultClone } = {}) {
    this.clone = clone;
    // Sorted ascending by `tick`: `{ tick: number, kind: "updated" | "removed", value: any }`
    this.entries = [];
  }

  len() {
    return this.entries.length;
  }

  isEmpty() {
    return this.entries.length === 0;
  }

  clear() {
    this.entries.length = 0;
  }

  oldestTick() {
    return this.entries.length > 0 ? this.entries[0].tick : null;
  }

  latestTick() {
    return this.entries.length > 0
      ? this.entries[this.entries.length - 1].tick
      : null;
  }

  // Binary search: returns index of first entry with `entry.tick > tick`.
  #partitionPointAfter(tick) {
    let lo = 0;
    let hi = this.entries.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (this.entries[mid].tick <= tick) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    return lo;
  }

  addUpdate(tick, value) {
    this.#insert(tick, "updated", this.clone(value));
  }

  addRemove(tick) {
    this.#insert(tick, "removed", null);
  }

  add(tick, value) {
    if (value === null || value === undefined) {
      this.addRemove(tick);
    } else {
      this.addUpdate(tick, value);
    }
  }

  #insert(tick, kind, value) {
    const n = this.entries.length;
    if (n === 0 || tick > this.entries[n - 1].tick) {
      this.entries.push({ tick, kind, value });
      return;
    }
    if (tick === this.entries[n - 1].tick) {
      this.entries[n - 1] = { tick, kind, value };
      return;
    }
    // Insert or replace in sorted position (e.g. out-of-order confirmed sample).
    const idx = this.#partitionPointAfter(tick);
    if (idx > 0 && this.entries[idx - 1].tick === tick) {
      this.entries[idx - 1] = { tick, kind, value };
    } else {
      this.entries.splice(idx, 0, { tick, kind, value });
    }
  }

  // Returns the state entry at or immediately before `tick`, or null if none.
  getStateAtOrBefore(tick) {
    const idx = this.#partitionPointAfter(tick);
    if (idx === 0) return null;
    return this.entries[idx - 1];
  }

  // Returns the value at or immediately before `tick` (or null if removed/absent).
  get(tick) {
    const state = this.getStateAtOrBefore(tick);
    if (!state || state.kind === "removed") return null;
    return state.value;
  }

  // Exact tick lookup.
  getExact(tick) {
    const state = this.getStateAtOrBefore(tick);
    if (!state || state.tick !== tick) return null;
    return state;
  }

  // Exact Lightyear `HistoryBuffer::clear_until_tick`:
  // Drains entries strictly older than the newest entry <= `tick`, and
  // re-stamps that remaining front anchor to `tick`.
  clearUntilTick(tick) {
    const partition = this.#partitionPointAfter(tick);
    if (partition === 0) return;
    const keepIndex = partition - 1;
    if (keepIndex > 0) {
      this.entries.splice(0, keepIndex);
    }
    this.entries[0].tick = tick;
  }

  // Returns the state at `tick` (or null) while discarding strictly older ticks.
  popUntilTick(tick) {
    const partition = this.#partitionPointAfter(tick);
    if (partition === 0) return null;
    const targetIdx = partition - 1;
    const entry = this.entries[targetIdx];
    if (targetIdx > 0) {
      this.entries.splice(0, targetIdx);
    }
    this.entries[0].tick = tick;
    return entry.kind === "removed" ? null : entry.value;
  }

  // Exact Lightyear `HistoryBuffer::clear_after_tick`:
  // Truncates entries strictly greater than `tick`, preserving `<= tick`
  // so consecutive deeper rollbacks retain earlier history!
  clearAfterTick(tick) {
    const partition = this.#partitionPointAfter(tick);
    if (partition < this.entries.length) {
      this.entries.length = partition;
    }
  }

  // Keeps only the single entry at `tick` (if present).
  clearExceptTick(tick) {
    const exact = this.getExact(tick);
    if (!exact) {
      this.entries.length = 0;
    } else {
      this.entries = [exact];
    }
  }

  // Shifts every stored tick by `delta` on `LocalTimelineShift`.
  updateTicks(delta) {
    if (!delta) return;
    for (const entry of this.entries) {
      entry.tick += delta;
    }
  }
}
