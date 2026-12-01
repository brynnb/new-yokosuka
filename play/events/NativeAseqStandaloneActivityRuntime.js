import { createNativeAseqFrameClock } from "./NativeAseqFrameClock.js";

export class NativeAseqStandaloneActivityRuntime {
  constructor({
    activityRuntime,
    frameRate = 30,
    onStarted = null,
    beforeComplete = null,
    onComplete = null,
    onStopped = null,
  } = {}) {
    if (!activityRuntime) throw new TypeError("AUTH activity runtime is required");
    if (!Number.isFinite(frameRate) || frameRate <= 0) {
      throw new RangeError("AUTH standalone frame rate must be positive");
    }
    this.activityRuntime = activityRuntime;
    this.clock = createNativeAseqFrameClock({ frameRate });
    this.onStarted = onStarted;
    this.beforeComplete = beforeComplete;
    this.onComplete = onComplete;
    this.onStopped = onStopped;
    this.active = null;
    this.pendingStart = null;
    this.seeking = false;
  }

  async start({ id, activity } = {}, { signal } = {}) {
    if (!id || !activity) throw new TypeError("AUTH standalone scene is required");
    if (this.active || this.pendingStart) this.stop("restarted");
    const controller = new AbortController();
    const startSignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
    this.pendingStart = controller;
    let started;
    try {
      startSignal.throwIfAborted();
      started = await this.activityRuntime.startActivity(activity, { signal: startSignal });
      // Even an adapter which cannot cancel its underlying work must release
      // the exact late result rather than publishing a stopped scene as active.
      if (startSignal.aborted) {
        this.activityRuntime.stopActivity({ reason: "start-cancelled", activity: started });
        startSignal.throwIfAborted();
      }
    } finally {
      if (this.pendingStart === controller) this.pendingStart = null;
    }
    this.active = {
      id,
      activity: { ...started, slot: activity.slot },
      frame: 0,
    };
    this.clock.reset();
    if (this.onStarted?.(this.active.activity) === false) {
      this.#finish("start-rejected");
      throw new Error(`AUTH standalone scene ${id} start was rejected`);
    }
    return true;
  }

  update(deltaSeconds) {
    const active = this.active;
    if (!active || active.paused || active.completing || !Number.isFinite(deltaSeconds) || deltaSeconds <= 0) {
      return false;
    }
    return this.#advanceFrames(this.clock.consume(deltaSeconds));
  }

  transportState() {
    const active = this.active;
    if (!active) return Object.freeze({ active: false, paused: false, seeking: false });
    const enabled = !active.completing && !this.seeking;
    return Object.freeze({
      active: true, paused: Boolean(active.paused), seeking: this.seeking,
      elapsedSeconds: active.frame / this.clock.frameRate,
      durationSeconds: active.activity.durationFrames / this.clock.frameRate,
      canPause: enabled, canSeekForward: enabled, canSeekBackward: false,
    });
  }

  setPaused(paused) {
    const active = this.active;
    if (!active || active.completing) return false;
    const next = Boolean(paused);
    if (active.paused === next) return true;
    if (this.activityRuntime.setPaused?.(next) === false) return false;
    active.paused = next;
    return true;
  }

  seekBySeconds(seconds) {
    const active = this.active;
    if (!active || active.completing || this.seeking || !Number.isFinite(seconds) || seconds <= 0) return false;
    // Render deltas are intentionally clamped. An explicit skip must instead
    // run every intervening command exactly once, including the terminal
    // cleanup boundary; jumping the cursor loses grips, props and callbacks.
    const frames = Math.min(Math.floor(seconds * this.clock.frameRate), active.activity.durationFrames - active.frame + 1);
    if (frames < 1) return false;
    this.seeking = true;
    try {
      this.#advanceFrames(frames);
      return true;
    } finally {
      this.seeking = false;
    }
  }

  #advanceFrames(nativeFrames) {
    const active = this.active;
    if (!active || active.completing) return false;
    for (
      let nativeFrame = 0;
      this.active === active && nativeFrame < nativeFrames;
      nativeFrame += 1
    ) {
      const nextFrame = active.frame + 1;
      if (nextFrame > active.activity.durationFrames) {
        if (this.beforeComplete) {
          active.completing = true;
          void this.#completeCovered(active);
          return false;
        }
        this.#finish("complete");
        this.onComplete?.(active.id);
        return false;
      }
      const accepted = this.activityRuntime.updateActivity({
        ...active.activity,
        previousFrame: active.frame,
        currentFrame: nextFrame,
      });
      if (accepted !== true) {
        this.active = null;
        this.onStopped?.("presentation-failed", active.id);
        throw new Error(`AUTH standalone scene ${active.id} rejected frame ${nextFrame}`);
      }
      active.frame = nextFrame;
    }
    return true;
  }

  stop(reason = "stopped") {
    this.pendingStart?.abort(new DOMException(String(reason), "AbortError"));
    const active = this.active;
    if (!active) return true;
    if (!this.#finish(reason)) return false;
    this.onStopped?.(reason, active.id);
    return true;
  }

  async #completeCovered(active) {
    try {
      await this.beforeComplete(active.id);
      if (this.active !== active) return;
      if (!this.#finish("complete")) throw new Error("AUTH completion cleanup was rejected");
      this.onComplete?.(active.id);
    } catch (error) {
      if (this.active === active) {
        if (!this.stop(error) && this.active === active) {
          this.active = null;
          this.clock.reset();
          this.onStopped?.(error, active.id);
        }
      }
    }
  }

  #finish(reason) {
    const active = this.active;
    if (!active) return true;
    const accepted = this.activityRuntime.stopActivity({
      reason,
      activity: active.activity,
    });
    if (accepted !== true) return false;
    this.active = null;
    this.clock.reset();
    return true;
  }
}

export function createNativeAseqStandaloneActivityRuntime(options) {
  return new NativeAseqStandaloneActivityRuntime(options);
}
