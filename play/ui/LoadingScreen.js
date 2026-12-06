export const FADE_TO_BLACK_MS = 1_000;
export const REVEAL_MS = 500;

export class LoadingScreen {
  constructor({
    dom,
    getDate,
    worldHud,
    onFinished,
    timers = window,
  }) {
    this.dom = dom;
    this.getDate = getDate;
    this.worldHud = worldHud;
    this.onFinished = onFinished;
    this.timers = timers;
    this.phase = "loading";
    this.operation = null;
    this.disposed = false;
    this.completed = 0;
    this.total = 1;
    this.error = null;
    this.presentation = null;
    this.frameOwner = null;
    this.storyFadeOwner = null;
    this.storyCoverOwner = null;
  }

  render() {
    this.dom.loadingProgress.hidden = Boolean(this.error);
    this.dom.loadingError.hidden = !this.error;
    this.dom.loadingError.textContent = this.error || "";
    this.dom.loadingCount.textContent = `(${this.completed}/${this.total})`;
  }

  setProgress(completed, total) {
    this.error = null;
    this.total = Math.max(1, Math.trunc(total));
    this.completed = Math.min(
      this.total,
      Math.max(0, Math.trunc(completed)),
    );
    this.render();
  }

  advance(amount = 1) {
    this.setProgress(this.completed + amount, this.total);
  }

  setError(message) {
    this.replaceOperation();
    this.setPhase("loading");
    this.releaseFrame();
    this.error = message;
    this.render();
  }

  setWorld(world, presentation = null) {
    this.presentation = presentation;
    this.dom.loadingPlaceJapanese.textContent = presentation?.japaneseLabel ?? world.japaneseLabel;
    this.dom.loadingPlaceEnglish.textContent = presentation?.label ?? world.label;
    this.refreshDate();
  }

  get canRender() {
    return ["hidden", "preparing-reveal", "revealing"].includes(this.phase);
  }

  setPhase(phase) {
    if (["covered", "loading", "hidden"].includes(phase)) {
      // Timers can run just before the compositor's final transition frame.
      // Commit the endpoint before teardown/loading; otherwise even after
      // two paints Chromium can report opacity 0.999878 rather than black.
      for (const animation of this.dom.loading.getAnimations()) animation.finish();
    }
    this.phase = phase;
    this.dom.loading.ownerDocument?.body?.classList?.toggle("world-loading", phase !== "hidden");
    for (const name of ["hidden", "covering", "covered", "revealing"]) {
      this.dom.loading.classList.toggle(name, phase === name);
    }
    this.dom.loading.style.setProperty("--loading-cover-ms", `${FADE_TO_BLACK_MS}ms`);
    this.dom.loading.style.setProperty("--loading-reveal-ms", `${REVEAL_MS}ms`);
  }

  replaceOperation(signal) {
    this.storyCoverOwner = null;
    this.operation?.abort();
    const controller = new AbortController();
    this.operation = controller;
    return signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
  }

  wait(ms, signal, frame = false) {
    if (signal?.aborted || this.disposed) return Promise.resolve(false);
    return new Promise(resolve => {
      const done = () => {
        if (frame) this.timers.cancelAnimationFrame(id);
        else this.timers.clearTimeout(id);
        signal?.removeEventListener("abort", done);
        resolve(!signal?.aborted && !this.disposed);
      };
      const id = frame
        ? this.timers.requestAnimationFrame(done)
        : this.timers.setTimeout(done, ms);
      signal?.addEventListener("abort", done, { once: true });
    });
  }

  presentStoryFade(owner, alpha, rgb = null) {
    if (!owner || !this.canRender || (this.storyFadeOwner && this.storyFadeOwner !== owner)) {
      throw new Error("Story screen fade lost its viewport");
    }
    this.storyFadeOwner = owner;
    this.storyFadeAlpha = alpha;
    const hasRgb = Array.isArray(rgb) && (rgb[0] || rgb[1] || rgb[2]);
    this.dom.storyScreenFade.style.backgroundColor = (
      hasRgb ? `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})` : ""
    );
    // Partial white flashes (e.g. dream/lightning 0x002e pulses) brighten the
    // scene via screen blend; full cover (alpha 255) and dark fades stay normal.
    const isPartialBrightFlash = hasRgb
      && alpha > 0 && alpha < 255
      && rgb[0] >= 220 && rgb[1] >= 220 && rgb[2] >= 220;
    this.dom.storyScreenFade.style.mixBlendMode = isPartialBrightFlash ? "screen" : "";
    this.dom.storyScreenFade.style.opacity = String(alpha / 255);
    this.dom.storyScreenFade.hidden = alpha === 0;
  }

  takeStoryCover(owner) {
    if (this.storyFadeOwner !== owner || this.storyFadeAlpha !== 255 || !this.canRender) {
      throw new Error("Story travel requires a fully covered viewport");
    }
    this.replaceOperation();
    this.setPhase("covered");
    this.storyCoverOwner = owner;
    this.clearStoryOverlay(owner);
  }

  clearStoryOverlay(owner) {
    if (this.storyFadeOwner !== owner) return;
    this.storyFadeOwner = null;
    this.storyFadeAlpha = 0;
    this.dom.storyScreenFade.style.backgroundColor = "";
    this.dom.storyScreenFade.style.mixBlendMode = "";
    this.dom.storyScreenFade.hidden = true;
  }

  cancelStoryFade(owner) {
    this.clearStoryOverlay(owner);
    if (this.storyCoverOwner === owner) {
      this.storyCoverOwner = null;
      if (this.phase === "covered") this.setPhase("hidden");
    }
  }

  captureFrame(owner = null) {
    const frame = this.dom.transitionFrame;
    const canvas = this.dom.canvas;
    if (!frame || !canvas || (owner && !this.canRender)) return false;
    // Callers must cover BEFORE releasing scene ownership. Snapshot the last
    // presented frame so a render already in progress cannot change the fade.
    frame.width = canvas.width;
    frame.height = canvas.height;
    frame.getContext("2d").drawImage(canvas, 0, 0);
    frame.hidden = false;
    this.frameOwner = owner;
    return true;
  }

  releaseFrame(owner = null) {
    if (owner && this.frameOwner !== owner) return false;
    const frame = this.dom.transitionFrame;
    if (!frame) return false;
    frame.hidden = true;
    frame.width = frame.height = 0;
    this.frameOwner = null;
    return true;
  }

  async cover(signal = null) {
    if (signal?.aborted || this.disposed) return false;
    const operation = this.replaceOperation(signal);
    if (!["loading", "covered"].includes(this.phase)) {
      if (this.phase !== "covering") this.captureFrame();
      this.setPhase("covering");
      if (!await this.wait(FADE_TO_BLACK_MS, operation)) return false;
    }
    if (operation.aborted) return false;
    this.setPhase("covered");
    this.releaseFrame();
    return true;
  }

  async begin(world, signal = null, presentation = null) {
    const covering = this.cover(signal);
    const operation = this.operation;
    if (!await covering || operation !== this.operation || signal?.aborted) return false;
    this.dom.loadingWord.textContent = "Loading";
    this.setProgress(0, 1);
    this.setWorld(world, presentation);
    this.dom.loading.classList.remove("awaiting-server");
    this.setPhase("loading");
    return this.waitUntilPainted(signal
      ? AbortSignal.any([signal, operation.signal]) : operation.signal);
  }

  async waitUntilPainted(signal = null) {
    // A single animation-frame callback runs before paint. Waiting for the
    // following frame guarantees the newly-visible overlay was composited
    // before synchronous world teardown can occupy the main thread.
    for (let frame = 0; frame < 2; frame += 1) {
      if (!await this.wait(0, signal, true)) return false;
    }
    return true;
  }

  beginCutsceneLoading(signal) {
    const overlay = this.dom.storyCutsceneLoading;
    const owner = {};
    this.cutsceneLoadingOwner = owner;
    overlay.toggleAttribute("data-active", true);
    overlay.setAttribute("aria-hidden", "false");
    // Unlike world loading, the current world must keep rendering so the
    // cutscene can acquire the camera and present its first frame.
    // Wait for the fade-to-black CSS transition (240ms) to finish before
    // returning ready so heavy model/audio decoding never stalls mid-fade.
    const ready = (async () => {
      if (!await this.waitUntilPainted(signal)) return false;
      return this.wait(240, signal);
    })();
    return {
      ready,
      release: () => {
        if (this.cutsceneLoadingOwner === owner) this.clearCutsceneLoading();
      },
    };
  }

  clearCutsceneLoading() {
    if (!this.cutsceneLoadingOwner) return;
    this.cutsceneLoadingOwner = null;
    this.dom.storyCutsceneLoading.toggleAttribute("data-active", false);
    this.dom.storyCutsceneLoading.setAttribute("aria-hidden", "true");
  }

  async beginDayRollover(world, date, signal = null) {
    if (!await this.begin(world, signal)) return false;
    this.setProgress(1, 1);
    this.worldHud.setLoadingDate(date);
    return true;
  }

  async showDayRollover(world, date, signal = null) {
    if (!await this.beginDayRollover(world, date, signal)) return false;
    return this.finish(signal);
  }

  prepareReveal() {
    // Allow a staged presentation to advance under the opaque loading cover.
    this.setPhase("preparing-reveal");
  }

  async finish(signal = null) {
    if (signal?.aborted || this.disposed) return false;
    const operation = this.replaceOperation(signal);
    // Start rendering/simulation behind the cover. The reveal runs alongside
    // the new scene, never as a delay before its timeline is allowed to start.
    this.prepareReveal();
    if (!await this.waitUntilPainted(operation)) return false;
    this.setPhase("revealing");
    if (!await this.wait(REVEAL_MS, operation)) return false;
    this.setPhase("hidden");
    this.onFinished();
    return true;
  }

  refreshDate() {
    // A loading caption is not a world-clock override. Keep it through server
    // refreshes, and reset it when the next load begins without a presentation.
    this.worldHud.setLoadingDate(this.presentation?.dateTime
      ? new Date(this.presentation.dateTime) : this.getDate());
  }

  dispose() {
    this.disposed = true;
    this.dom.loading.ownerDocument?.body?.classList?.remove("world-loading");
    this.operation?.abort();
    this.clearCutsceneLoading();
    if (this.storyFadeOwner) this.clearStoryOverlay(this.storyFadeOwner);
    this.storyCoverOwner = null;
    this.releaseFrame();
  }
}
