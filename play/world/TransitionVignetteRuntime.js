import { INTERACTION_EMOTES } from "../config/animations.js";

const EMOTE_BY_ID = new Map(INTERACTION_EMOTES.map(emote => [emote.id, emote]));

// Native Dreamcast pre-warp fade timings (1ST_READ.BIN / SCN3 OP 0x002e):
// 30 frames (500 ms at 60 Hz) across JOMO, JHD0, D000, DBYO, JABE;
// 10 frames (167 ms) inside DCBN (Tomato Convenience Store).
const DEFAULT_FADE_OUT_MS = 500;
const DEFAULT_FADE_IN_MS = 380;
const DCBN_FADE_OUT_MS = 167;

// Data-driven transition vignettes recovered from Dreamcast SCN3 MAPINFO scripts:
// - JOMO front-door exit (0x571b6 / 0x57dec / 0x4434a): pre-door fallback if
//   clicked while still in socks on the flat genkan floor (AKI_HAKU_KUTU_F /
//   allowance variant) + YKC -> YKB footwear swap before dor0.
// - JHD0 house-door entry (0x397ee -> JOMO entry 0 at Z=5.41 on the stone genkan):
//   arrive wearing outdoor shoes (YKB) with LKUT/RKUT hidden; walking up to the
//   hallway step triggers SpatialActionTriggerRuntime's AKI_NUGU_KUTU_225D_F.
const TRANSITION_VIGNETTE_BY_ID = Object.freeze({
  "jomo-front-door-to-jhd0-entry-2": Object.freeze({
    preDoorMotionId: "dojoPutOnShoes",
    preDoorAllowanceMotionId: "genkanPutOnShoesAllowance",
    preDoorDurationMs: 2800,
    preDoorFootwearOutdoor: true,
    fadeOutMs: DEFAULT_FADE_OUT_MS,
    fadeInMs: DEFAULT_FADE_IN_MS,
  }),
  "jhd0-house-door-to-jomo-entry-0": Object.freeze({
    arrivalFootwearOutdoor: true,
    fadeOutMs: DEFAULT_FADE_OUT_MS,
    fadeInMs: DEFAULT_FADE_IN_MS,
  }),
  "d000-bus-to-new-yokosuka-harbor": Object.freeze({
    fadeOutMs: DEFAULT_FADE_OUT_MS,
    fadeInMs: 450,
  }),
});

export function transitionVignetteProfile(transition) {
  if (!transition) return null;
  const specific = TRANSITION_VIGNETTE_BY_ID[transition.id];
  if (specific) return specific;
  const sourceArea = String(transition.source?.area || "").toUpperCase();
  return Object.freeze({
    fadeOutMs: sourceArea === "DCBN" ? DCBN_FADE_OUT_MS : DEFAULT_FADE_OUT_MS,
    fadeInMs: DEFAULT_FADE_IN_MS,
  });
}

function waitMs(durationMs, signal) {
  if (!(durationMs > 0)) return Promise.resolve();
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, durationMs);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export class TransitionVignetteRuntime {
  constructor({
    playEmote = null,
    setOutdoorFootwear = null,
    isOutdoorFootwear = null,
    onFootwearChanged = null,
    isDailyAllowanceAvailable = null,
    fadeOverlay = null,
    wait = waitMs,
  } = {}) {
    this.playEmote = typeof playEmote === "function" ? playEmote : null;
    this.setOutdoorFootwear = typeof setOutdoorFootwear === "function"
      ? setOutdoorFootwear
      : null;
    this.isOutdoorFootwear = typeof isOutdoorFootwear === "function"
      ? isOutdoorFootwear
      : null;
    this.onFootwearChanged = typeof onFootwearChanged === "function"
      ? onFootwearChanged
      : null;
    this.isDailyAllowanceAvailable = typeof isDailyAllowanceAvailable === "function"
      ? isDailyAllowanceAvailable
      : null;
    this.fadeOverlay = fadeOverlay;
    this.wait = wait;
    this.abortController = null;
  }

  hasPreDoor(transition) {
    const profile = transitionVignetteProfile(transition);
    if (!profile?.preDoorMotionId) return false;
    if (
      typeof profile.preDoorFootwearOutdoor === "boolean"
      && this.isOutdoorFootwear
      && Boolean(this.isOutdoorFootwear()) === profile.preDoorFootwearOutdoor
    ) {
      return false;
    }
    return true;
  }

  #ensureOverlay() {
    if (this.fadeOverlay) return this.fadeOverlay;
    if (typeof document === "undefined" || !document.body) return null;
    let el = document.getElementById("transition-vignette-fade");
    if (!el) {
      el = document.createElement("div");
      el.id = "transition-vignette-fade";
      Object.assign(el.style, {
        position: "fixed",
        inset: "0",
        background: "#000",
        opacity: "0",
        pointerEvents: "none",
        zIndex: "900",
        transition: "opacity 0ms linear",
      });
      document.body.appendChild(el);
    }
    this.fadeOverlay = el;
    return el;
  }

  #setFade(opacity, durationMs) {
    const el = this.#ensureOverlay();
    if (!el) return;
    el.style.transition = `opacity ${Math.max(0, Math.round(durationMs))}ms linear`;
    el.style.opacity = String(opacity);
  }

  cancel() {
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
    this.#setFade(0, 0);
  }

  async runPreDoor(transition) {
    const profile = transitionVignetteProfile(transition);
    if (!profile?.preDoorMotionId) return false;
    this.cancel();
    this.abortController = new AbortController();
    const { signal } = this.abortController;
    const motionId = (
      profile.preDoorAllowanceMotionId
      && this.isDailyAllowanceAvailable?.(transition)
    )
      ? profile.preDoorAllowanceMotionId
      : profile.preDoorMotionId;
    const emote = EMOTE_BY_ID.get(motionId);
    let played = false;
    if (emote && this.playEmote) {
      played = Boolean(this.playEmote(emote, null, { transitionVignette: transition.id }));
    }
    if (played && profile.preDoorDurationMs > 0) {
      await this.wait(profile.preDoorDurationMs, signal);
    }
    if (!signal.aborted && typeof profile.preDoorFootwearOutdoor === "boolean") {
      this.setOutdoorFootwear?.(profile.preDoorFootwearOutdoor);
      this.onFootwearChanged?.(profile.preDoorFootwearOutdoor);
    }
    return !signal.aborted;
  }

  async runPreWarpFade(transition) {
    const profile = transitionVignetteProfile(transition);
    if (!profile) return;
    if (!this.abortController || this.abortController.signal.aborted) {
      this.abortController = new AbortController();
    }
    const { signal } = this.abortController;
    if (profile.fadeOutMs > 0) {
      this.#setFade(1, profile.fadeOutMs);
      await this.wait(profile.fadeOutMs, signal);
    }
  }

  async runPostArrival(transition) {
    const profile = transitionVignetteProfile(transition);
    if (!this.abortController || this.abortController.signal.aborted) {
      this.abortController = new AbortController();
    }
    const { signal } = this.abortController;
    if (profile?.fadeInMs > 0) {
      this.#setFade(0, profile.fadeInMs);
    } else {
      this.#setFade(0, 0);
    }
    let played = false;
    if (!signal.aborted && profile?.arrivalMotionId && this.playEmote) {
      const emote = EMOTE_BY_ID.get(profile.arrivalMotionId);
      if (emote) {
        played = Boolean(this.playEmote(emote, null, { transitionVignette: transition.id }));
      }
    }
    if (played && profile?.arrivalDurationMs > 0) {
      await this.wait(profile.arrivalDurationMs, signal);
    }
    if (!signal.aborted && profile && typeof profile.arrivalFootwearOutdoor === "boolean") {
      this.setOutdoorFootwear?.(profile.arrivalFootwearOutdoor);
      this.onFootwearChanged?.(profile.arrivalFootwearOutdoor);
    }
    this.abortController = null;
  }
}
