export const PAUSE_VITE_RELOAD_STORAGE_KEY = "new-yokosuka.pause-vite-reload.v1";

function readPausedFlag(storage) {
  try {
    return storage?.getItem?.(PAUSE_VITE_RELOAD_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function writePausedFlag(storage, paused) {
  try {
    if (paused) storage?.setItem?.(PAUSE_VITE_RELOAD_STORAGE_KEY, "1");
    else storage?.removeItem?.(PAUSE_VITE_RELOAD_STORAGE_KEY);
  } catch {}
}

function flushTeardownTick(schedule) {
  return new Promise((resolve) => {
    schedule(resolve, 0);
  });
}

// Coordinates Vite dev full-reloads so heavy WebGL2 contexts and WASM physics
// worlds are always disposed synchronously BEFORE location.reload(), and lets
// developers optionally pause cascading auto-reloads while testing in-game.
export class ViteReloadGuard {
  constructor({
    hot = null,
    storage = globalThis.localStorage,
    beforeReload = () => {},
    reload = () => globalThis.location?.reload?.(),
    onStateChange = () => {},
    schedule = (fn, ms) => globalThis.setTimeout(fn, ms),
  } = {}) {
    this.hot = hot;
    this.storage = storage;
    this.beforeReload = beforeReload;
    this.reload = reload;
    this.onStateChange = onStateChange;
    this.schedule = schedule;
    this.paused = readPausedFlag(storage);
    this.pendingReloadCount = 0;
    this.releasePendingPromise = null;
    this.releasePendingResolve = null;
    this.reloading = false;
    this.disposed = false;
    this.onBeforeFullReload = () => this.handleBeforeFullReload();
    this.onHotDispose = () => {
      this.runTeardownOnce();
    };
    this.installed = false;
    this.#installHotHooks();
  }

  get state() {
    return {
      enabled: Boolean(this.hot),
      paused: this.paused,
      pendingReloadCount: this.pendingReloadCount,
    };
  }

  #installHotHooks() {
    if (!this.hot || this.installed) return;
    this.installed = true;
    this.hot.on?.("vite:beforeFullReload", this.onBeforeFullReload);
    this.hot.dispose?.(this.onHotDispose);
  }

  #emit() {
    this.onStateChange(this.state);
  }

  runTeardownOnce() {
    if (this.reloading) return;
    this.reloading = true;
    try {
      this.beforeReload();
    } catch (error) {
      console.warn("[ViteReloadGuard] Teardown error before reload:", error);
    }
  }

  async handleBeforeFullReload() {
    if (this.disposed) return;
    if (this.paused) {
      this.pendingReloadCount += 1;
      this.#emit();
      if (!this.releasePendingPromise) {
        this.releasePendingPromise = new Promise((resolve) => {
          this.releasePendingResolve = resolve;
        });
      }
      await this.releasePendingPromise;
      if (this.disposed) return;
    }
    this.runTeardownOnce();
    // Yield one macrotask so the browser/GPU driver flushes WEBGL_lose_context
    // and socket closures before location.reload() starts loading the next page.
    await flushTeardownTick(this.schedule);
  }

  setPaused(nextPaused) {
    const paused = Boolean(nextPaused);
    if (this.paused === paused) return this.state;
    this.paused = paused;
    writePausedFlag(this.storage, paused);
    this.#emit();
    if (!paused && this.releasePendingResolve) {
      const resolve = this.releasePendingResolve;
      this.releasePendingResolve = null;
      this.releasePendingPromise = null;
      resolve();
    }
    return this.state;
  }

  async reloadNow() {
    if (this.releasePendingResolve) {
      const resolve = this.releasePendingResolve;
      this.releasePendingResolve = null;
      this.releasePendingPromise = null;
      this.paused = false;
      resolve();
      return;
    }
    this.runTeardownOnce();
    await flushTeardownTick(this.schedule);
    this.reload();
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    if (this.hot && this.installed) {
      this.hot.off?.("vite:beforeFullReload", this.onBeforeFullReload);
      this.installed = false;
    }
    if (this.releasePendingResolve) {
      const resolve = this.releasePendingResolve;
      this.releasePendingResolve = null;
      this.releasePendingPromise = null;
      resolve();
    }
  }
}
