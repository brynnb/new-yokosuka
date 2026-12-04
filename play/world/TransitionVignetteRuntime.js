import { INTERACTION_EMOTES } from "../config/animations.js";
import { JOMO_GENKAN_PUT_ON_STAGE } from "./SpatialActionTriggerRuntime.js";

const EMOTE_BY_ID = new Map(INTERACTION_EMOTES.map(emote => [emote.id, emote]));

// Native Dreamcast pre-warp fade timings (1ST_READ.BIN / SCN3 OP 0x002e):
// 30 frames (500 ms at 60 Hz) across JOMO, JHD0, D000, DBYO, JABE;
// 10 frames (167 ms) inside DCBN (Tomato Convenience Store).
const DEFAULT_FADE_OUT_MS = 500;
const DEFAULT_FADE_IN_MS = 380;
const DCBN_FADE_OUT_MS = 167;

// Data-driven transition vignettes recovered from Dreamcast SCN3 MAPINFO scripts:
// - JOMO front-door exit (0x571b6 / 0x57dec / 0x4434a): if clicked while still
//   in socks, walk Ryo to the genkan wooden lip in front of LKUT/RKUT and play
//   the staged 225D put-on shoe animation (or allowance variant) before dor0.
// - JHD0 house-door entry (0x397ee -> JOMO entry 0 at Z=5.41 on the stone genkan):
//   arrive wearing outdoor shoes (YKB) with LKUT/RKUT hidden; walking up to the
//   hallway step triggers SpatialActionTriggerRuntime's AKI_NUGU_KUTU_225D_F.
const TRANSITION_VIGNETTE_BY_ID = Object.freeze({
  "jomo-front-door-to-jhd0-entry-2": Object.freeze({
    preDoorApproachPose: JOMO_GENKAN_PUT_ON_STAGE.approachPose,
    preDoorMotionId: JOMO_GENKAN_PUT_ON_STAGE.motionId,
    preDoorAllowanceMotionId: JOMO_GENKAN_PUT_ON_STAGE.allowanceMotionId,
    preDoorDurationMs: JOMO_GENKAN_PUT_ON_STAGE.fallbackDurationMs,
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
    approach = null,
    setOutdoorFootwear = null,
    isOutdoorFootwear = null,
    supportsOutdoorFootwear = null,
    onSequenceStart = null,
    onFootwearChanged = null,
    acquireThirdPersonView = null,
    isDailyAllowanceAvailable = null,
    showHint = null,
    fadeOverlay = null,
    wait = waitMs,
  } = {}) {
    this.playEmote = typeof playEmote === "function" ? playEmote : null;
    this.approach = typeof approach === "function" ? approach : null;
    this.setOutdoorFootwear = typeof setOutdoorFootwear === "function"
      ? setOutdoorFootwear
      : null;
    this.isOutdoorFootwear = typeof isOutdoorFootwear === "function"
      ? isOutdoorFootwear
      : null;
    this.supportsOutdoorFootwear = typeof supportsOutdoorFootwear === "function"
      ? supportsOutdoorFootwear
      : null;
    this.onSequenceStart = typeof onSequenceStart === "function"
      ? onSequenceStart
      : null;
    this.onFootwearChanged = typeof onFootwearChanged === "function"
      ? onFootwearChanged
      : null;
    this.acquireThirdPersonView = typeof acquireThirdPersonView === "function"
      ? acquireThirdPersonView
      : null;
    this.isDailyAllowanceAvailable = typeof isDailyAllowanceAvailable === "function"
      ? isDailyAllowanceAvailable
      : null;
    this.showHint = typeof showHint === "function" ? showHint : null;
    this.fadeOverlay = fadeOverlay;
    this.wait = wait;
    this.abortController = null;
  }

  hasPreDoor(transition) {
    const profile = transitionVignetteProfile(transition);
    if (!profile?.preDoorMotionId) return false;
    if (
      typeof profile.preDoorFootwearOutdoor === "boolean"
      && this.supportsOutdoorFootwear
      && !this.supportsOutdoorFootwear()
    ) {
      return false;
    }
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
    const container = document.querySelector?.(".viewport") || document.body;
    const inViewport = container !== document.body;
    let el = document.getElementById("transition-vignette-fade");
    if (!el) {
      el = document.createElement("div");
      el.id = "transition-vignette-fade";
      Object.assign(el.style, {
        position: inViewport ? "absolute" : "fixed",
        inset: "0",
        background: "#000",
        opacity: "0",
        pointerEvents: "none",
        // Keep below .map-loading (z-index: 5) so the loading screen renders on top of the fade.
        zIndex: "4",
        transition: "opacity 0ms linear",
      });
      container.appendChild(el);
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
    if (!this.hasPreDoor(transition)) return false;
    const profile = transitionVignetteProfile(transition);
    this.cancel();
    this.abortController = new AbortController();
    const { signal } = this.abortController;
    const motionId = (
      profile.preDoorAllowanceMotionId
      && this.isDailyAllowanceAvailable?.(transition)
    )
      ? profile.preDoorAllowanceMotionId
      : profile.preDoorMotionId;
    const targetOutdoorFootwear = typeof profile.preDoorFootwearOutdoor === "boolean"
      ? profile.preDoorFootwearOutdoor
      : null;
    const initialOutdoorFootwear = targetOutdoorFootwear === null
      ? null
      : (this.isOutdoorFootwear ? Boolean(this.isOutdoorFootwear()) : !targetOutdoorFootwear);
    this.onSequenceStart?.({
      transition,
      motionId,
      outdoorFootwear: targetOutdoorFootwear,
    });
    const releaseThirdPersonView = this.acquireThirdPersonView?.() || null;

    try {
      if (profile.preDoorApproachPose && this.approach) {
        try {
          await this.approach(profile.preDoorApproachPose, signal);
        } catch (error) {
          if (!signal.aborted && error?.name !== "AbortError" && error?.message) {
            this.showHint?.(error.message);
          }
          return false;
        }
        if (signal.aborted) return false;
      }

      const emote = EMOTE_BY_ID.get(motionId);
      let completed = true;
      if (emote && this.playEmote) {
        const waitAbort = new AbortController();
        completed = await new Promise((resolve) => {
          let settled = false;
          const settle = (value) => {
            if (settled) return;
            settled = true;
            signal.removeEventListener("abort", onAbort);
            waitAbort.abort();
            resolve(value);
          };
          const onAbort = () => settle(false);
          signal.addEventListener("abort", onAbort, { once: true });
          const played = Boolean(this.playEmote(emote, null, {
            transitionVignette: transition.id,
            onComplete: ({ completed: finished = true } = {}) => settle(Boolean(finished)),
          }));
          if (!played) {
            settle(!signal.aborted);
            return;
          }
          if (!settled && profile.preDoorDurationMs > 0) {
            void Promise.resolve(this.wait(profile.preDoorDurationMs, waitAbort.signal))
              .then(() => {
                settle(!signal.aborted);
              });
          } else if (!settled) {
            settle(!signal.aborted);
          }
        });
      }

      if (signal.aborted || !completed) {
        if (initialOutdoorFootwear !== null) {
          this.setOutdoorFootwear?.(initialOutdoorFootwear);
          this.onFootwearChanged?.(initialOutdoorFootwear, {
            transition,
            motionId,
            animateShoeTurn: false,
          });
        }
        return false;
      }

      if (targetOutdoorFootwear !== null) {
        this.setOutdoorFootwear?.(targetOutdoorFootwear);
        this.onFootwearChanged?.(targetOutdoorFootwear, {
          transition,
          motionId,
          animateShoeTurn: false,
        });
      }
      return true;
    } finally {
      if (typeof releaseThirdPersonView === "function") {
        releaseThirdPersonView();
      }
    }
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
