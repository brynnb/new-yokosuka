// Faithful 1:1 JavaScript port of Lightyear's 64-slot materialized InputBuffer
// and redundant compressed wire input codec.
// Reference: lightyear_inputs/src/input_buffer.rs,
//            lightyear_inputs/src/input_message.rs

export const INPUT_BUFFER_CAPACITY = 64;
export const DEFAULT_INPUT_REDUNDANCY = 5;

function defaultClone(value) {
  if (value === null || value === undefined || typeof value !== "object") {
    return value;
  }
  return { ...value };
}

function defaultEquals(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (a[key] !== b[key]) return false;
  }
  return true;
}

export class InputBuffer {
  constructor({
    capacity = INPUT_BUFFER_CAPACITY,
    clone = defaultClone,
    equals = defaultEquals,
  } = {}) {
    this.capacity = Math.max(2, Math.floor(capacity));
    this.clone = clone;
    this.equals = equals;
    this.reset();
  }

  reset() {
    this.slots = new Array(this.capacity).fill(null);
    this.startTick = null;
    this.head = 0;
    this.len = 0;
    this.lastRemoteTick = null;
  }

  isEmpty() {
    return this.len === 0;
  }

  endTick() {
    if (this.startTick === null || this.len === 0) return null;
    return this.startTick + (this.len - 1);
  }

  #index(tick) {
    if (this.startTick === null || this.len === 0) return -1;
    const offset = tick - this.startTick;
    if (offset < 0 || offset >= this.len) return -1;
    return (this.head + offset) % this.capacity;
  }

  #pushBack(value) {
    if (this.len === this.capacity) {
      this.head = (this.head + 1) % this.capacity;
      if (this.startTick !== null) {
        this.startTick += 1;
      }
      const tail = (this.head + this.len - 1) % this.capacity;
      this.slots[tail] = value;
    } else {
      const tail = (this.head + this.len) % this.capacity;
      this.slots[tail] = value;
      this.len += 1;
    }
  }

  // Remove all elements strictly after `tick` (keeps `tick`).
  clipAfter(tick) {
    const end = this.endTick();
    if (end === null) return;
    if (tick < this.startTick) {
      this.startTick = null;
      this.len = 0;
      this.head = 0;
      return;
    }
    if (tick >= end) return;
    const nextLen = tick - this.startTick + 1;
    for (let i = nextLen; i < this.len; i += 1) {
      this.slots[(this.head + i) % this.capacity] = null;
    }
    this.len = nextLen;
  }

  set(tick, value) {
    this.setRaw(tick, value === null || value === undefined ? null : this.clone(value));
  }

  setEmpty(tick) {
    this.setRaw(tick, null);
  }

  // Write one materialized tick. Gaps between `endTick` and `tick` repeat the
  // last stored value (hold-last); ticks below `startTick` are ignored.
  setRaw(tick, value) {
    if (this.startTick === null || this.len === 0) {
      this.startTick = tick;
      this.head = 0;
      this.len = 0;
      this.#pushBack(value === null ? null : this.clone(value));
      return;
    }
    if (tick < this.startTick) {
      return;
    }
    const end = this.startTick + (this.len - 1);
    if (tick > end) {
      const fill = this.get(end);
      for (let t = end + 1; t < tick; t += 1) {
        this.#pushBack(fill === null ? null : this.clone(fill));
      }
      this.#pushBack(null);
    }
    const idx = this.#index(tick);
    if (idx >= 0) {
      this.slots[idx] = value === null ? null : this.clone(value);
    }
  }

  // Like `pop`, but preserves the most recent entry so it remains available as
  // a `predict` fallback on the server.
  popKeepingLast(tick) {
    const last = this.getLastWithTick();
    if (!last) return this.pop(tick);
    const clamped = tick >= last.tick ? last.tick - 1 : tick;
    return this.pop(clamped);
  }

  // Remove all inputs <= `tick`, returning the value at `tick` (or null).
  pop(tick) {
    if (this.startTick === null || this.len === 0) return null;
    if (tick < this.startTick) return null;
    const end = this.startTick + (this.len - 1);
    if (tick > end) {
      for (let i = 0; i < this.len; i += 1) {
        this.slots[(this.head + i) % this.capacity] = null;
      }
      this.len = 0;
      this.startTick = tick + 1;
      return null;
    }
    let popped = null;
    const count = tick - this.startTick + 1;
    for (let i = 0; i < count; i += 1) {
      popped = this.slots[this.head];
      this.slots[this.head] = null;
      this.head = (this.head + 1) % this.capacity;
      this.len -= 1;
    }
    this.startTick = tick + 1;
    return popped;
  }

  // Exact lookup with no prediction.
  get(tick) {
    const idx = this.#index(tick);
    if (idx < 0) return null;
    return this.slots[idx];
  }

  getLast() {
    if (this.startTick === null || this.len === 0) return null;
    return this.get(this.startTick + (this.len - 1));
  }

  getLastWithTick() {
    if (this.startTick === null || this.len === 0) return null;
    const end = this.startTick + (this.len - 1);
    const value = this.get(end);
    if (value === null) return null;
    return { tick: end, value };
  }

  // Read-time prediction: NEVER mutates the buffer.
  // Ticks <= lastTick resolve exactly; ticks > lastTick clone the last stored
  // anchor and optionally call `decayTick(predicted, tickDurationSecs)` once per
  // tick past `lastTick`.
  predict(tick, tickDurationSecs = 1 / 60, decayTick = null) {
    const last = this.getLastWithTick();
    if (!last) return null;
    if (tick <= last.tick) {
      const exact = this.get(tick);
      return exact === null ? null : this.clone(exact);
    }
    const predicted = this.clone(last.value);
    if (typeof decayTick === "function") {
      const steps = tick - last.tick;
      for (let i = 0; i < steps; i += 1) {
        decayTick(predicted, tickDurationSecs);
      }
    }
    return predicted;
  }

  // Shift all stored tick labels on a discontinuous `LocalTimelineShift`.
  shiftTicks(delta) {
    if (!delta) return;
    if (this.startTick !== null) {
      this.startTick += delta;
    }
    if (this.lastRemoteTick !== null) {
      this.lastRemoteTick += delta;
    }
  }
}

// Encodes up to `redundancy` ticks ending at `endTick` using Lightyear's
// `Compressed` encoding:
//   "a" -> Absent (no input recorded at that tick)
//   "s" -> SameAsPrecedent (identical to previous encoded tick)
//   { v: snapshot } -> Input(snapshot)
export function encodeInputMessage(
  buffer,
  endTick,
  { redundancy = DEFAULT_INPUT_REDUNDANCY } = {},
) {
  const count = Math.max(1, Math.floor(redundancy));
  const startTick = endTick - count + 1;
  const items = [];
  let prev = undefined;

  for (let i = 0; i < count; i += 1) {
    const tick = startTick + i;
    const val = buffer.get(tick);
    if (val === null) {
      items.push("a");
      prev = null;
    } else if (prev !== undefined && prev !== null && buffer.equals(prev, val)) {
      items.push("s");
    } else {
      const cloned = buffer.clone(val);
      items.push({ v: cloned });
      prev = cloned;
    }
  }

  return {
    endTick,
    items,
  };
}

// Decodes a compressed input message into `[{ tick, value }]` (oldest first).
export function decodeInputMessage(message, { clone = defaultClone } = {}) {
  if (
    !message ||
    !Number.isInteger(message.endTick) ||
    !Array.isArray(message.items) ||
    message.items.length === 0
  ) {
    return [];
  }
  const count = message.items.length;
  const startTick = message.endTick - count + 1;
  const out = [];
  let prev = null;

  for (let i = 0; i < count; i += 1) {
    const tick = startTick + i;
    const item = message.items[i];
    if (item === "a" || item === null || item === undefined) {
      prev = null;
      out.push({ tick, value: null });
    } else if (item === "s") {
      out.push({ tick, value: prev === null ? null : clone(prev) });
    } else if (typeof item === "object" && "v" in item) {
      prev = item.v === null || item.v === undefined ? null : clone(item.v);
      out.push({ tick, value: prev === null ? null : clone(prev) });
    } else {
      prev = clone(item);
      out.push({ tick, value: clone(prev) });
    }
  }
  return out;
}

// Applies a received `InputMessage` to `buffer`, implementing Lightyear's
// `update_buffer` semantics:
// - Ignores ticks already received (`tick <= lastRemoteTick`) if `skipOlder` is true.
// - Compares each new tick against what `buffer.predict(tick)` would have produced.
// - On the first mismatch, clips stale future entries (`clipAfter(tick - 1)`)
//   and records `earliestMismatchTick`.
// - Updates `lastRemoteTick = max(lastRemoteTick, endTick)` so out-of-order
//   packets never move the confirmed frontier backwards.
export function applyInputMessage(
  buffer,
  message,
  {
    tickDurationSecs = 1 / 60,
    decayTick = null,
    skipAlreadyConfirmed = true,
    defaultValue = null,
  } = {},
) {
  const decoded = decodeInputMessage(message, { clone: buffer.clone });
  if (decoded.length === 0) {
    return { earliestMismatchTick: null, appliedCount: 0 };
  }

  let earliestMismatchTick = null;
  let appliedCount = 0;
  const prevLastRemote = buffer.lastRemoteTick;

  for (const { tick, value } of decoded) {
    if (
      skipAlreadyConfirmed &&
      prevLastRemote !== null &&
      tick <= prevLastRemote
    ) {
      continue;
    }

    const rawPredicted = buffer.predict(tick, tickDurationSecs, decayTick);
    const predicted = rawPredicted === null ? defaultValue : rawPredicted;
    const effectiveValue = value === null ? defaultValue : value;
    const matches =
      (predicted === null && effectiveValue === null) ||
      (predicted !== null &&
        effectiveValue !== null &&
        buffer.equals(predicted, effectiveValue));

    if (!matches && earliestMismatchTick === null) {
      earliestMismatchTick = tick;
      buffer.clipAfter(tick - 1);
    }

    buffer.setRaw(tick, value);
    appliedCount += 1;
  }

  const msgEndTick = message.endTick;
  if (buffer.lastRemoteTick === null || msgEndTick > buffer.lastRemoteTick) {
    buffer.lastRemoteTick = msgEndTick;
  }

  return { earliestMismatchTick, appliedCount };
}
