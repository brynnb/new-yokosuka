import { DailyMusicCue } from "../audio/DailyMusicCue.js";

function utcDayKey(date) {
  if (!(date instanceof Date) || !Number.isFinite(date.getTime())) return null;
  return [
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate(),
  ].join("-");
}

function calendarDayIndex(date) {
  if (!(date instanceof Date) || !Number.isFinite(date.getTime())) return 0;
  return Math.max(0, Math.floor(date.getTime() / 86_400_000));
}

// Packaged everyday AUTH vignettes recovered from Dreamcast Shenmue I archives
// (play/assets/everyday/*/manifest.json):
// - D000/YORU.PKS (SEQDATA3..5.AUTH): Dobuita evening/nightfall transition
// - JD00/JDYA.PKS (SEQDATA2..3.AUTH): Sakuragaoka evening/nightfall transition
// - D000/DJHN_01.PKS (SEQDATA1.AUTH): Dobuita vending-machine street encounter
// - MFSY/YBUS.PKS (SEQDATA7..B.AUTH): Harbor routine bus boarding / alighting
export const EVERYDAY_AUTH_VIGNETTES = Object.freeze({
  dobuitaNightfall: Object.freeze({
    id: "everyday-dobuita-nightfall",
    packageId: "everyday-dobuita-nightfall",
    worldId: "dobuita",
    triggerHour: 19,
    activities: Object.freeze([
      Object.freeze({ slot: 0, activityId: "YORU/SEQDATA3.AUTH" }),
      Object.freeze({ slot: 1, activityId: "YORU/SEQDATA4.AUTH" }),
      Object.freeze({ slot: 2, activityId: "YORU/SEQDATA5.AUTH" }),
    ]),
  }),
  sakuragaokaNightfall: Object.freeze({
    id: "everyday-sakuragaoka-nightfall",
    packageId: "everyday-sakuragaoka-nightfall",
    worldId: "sakuragaoka",
    triggerHour: 19,
    activities: Object.freeze([
      Object.freeze({ slot: 0, activityId: "JDYA/SEQDATA2.AUTH" }),
      Object.freeze({ slot: 1, activityId: "JDYA/SEQDATA3.AUTH" }),
    ]),
  }),
  dobuitaVendingEncounter: Object.freeze({
    id: "everyday-dobuita-vending-encounter",
    packageId: "everyday-dobuita-vending-encounter",
    worldId: "dobuita",
    activities: Object.freeze([
      Object.freeze({ slot: 0, activityId: "DJHN_01/SEQDATA1.AUTH" }),
    ]),
  }),
  harborBusArrival: Object.freeze({
    id: "everyday-harbor-bus-boarding",
    packageId: "everyday-harbor-bus-boarding",
    worldId: "mfsy",
    transitionId: "d000-bus-to-new-yokosuka-harbor",
    // Slots 2 and 4 (SEQDATA9 / SEQDATAB) are AKI_ORIRU_WALK_BUS_0100 alighting.
    activities: Object.freeze([
      Object.freeze({ slot: 2, activityId: "YBUS/SEQDATA9.AUTH" }),
      Object.freeze({ slot: 4, activityId: "YBUS/SEQDATAB.AUTH" }),
    ]),
  }),
});

export function buildEverydayCutsceneDescriptor(entry, variantIndex = 0) {
  const activities = entry.activities;
  const selected = activities[
    ((variantIndex % activities.length) + activities.length) % activities.length
  ];
  return Object.freeze({
    id: `${entry.id}:${selected.slot}`,
    packageId: entry.packageId,
    worldId: entry.worldId,
    everydayPresentation: true,
    activity: Object.freeze({
      slot: selected.slot,
      binding: Object.freeze({
        kind: "map-embedded-slot",
        activityId: selected.activityId,
      }),
    }),
  });
}

/**
 * Coordinates in-world playback of packaged everyday Shenmue I AUTH vignettes
 * (nightfall time cues, Dobuita vending-machine encounter, and Harbor bus
 * arrival) through NativeCutsceneDirector without interrupting active story
 * events, dialogues, combat, minigames, or previews.
 */
export class EverydayAuthVignetteRuntime {
  constructor({
    startCutscene,
    canPlay = () => true,
    getGameDate = () => null,
    getCharacter = () => null,
    getWorldId = () => null,
    onError = () => {},
  } = {}) {
    if (typeof startCutscene !== "function") {
      throw new TypeError("startCutscene adapter is required");
    }
    this.startCutscene = startCutscene;
    this.canPlay = typeof canPlay === "function" ? canPlay : () => true;
    this.getGameDate = typeof getGameDate === "function" ? getGameDate : () => null;
    this.getCharacter = typeof getCharacter === "function" ? getCharacter : () => null;
    this.getWorldId = typeof getWorldId === "function" ? getWorldId : () => null;
    this.onError = typeof onError === "function" ? onError : () => {};
    this.contextKey = null;
    this.pending = false;
    this.vendingTriggeredDay = null;
    this.lastBusArrivalAtMs = 0;

    this.nightfallCues = Object.freeze([
      this.#createNightfallCue(EVERYDAY_AUTH_VIGNETTES.dobuitaNightfall),
      this.#createNightfallCue(EVERYDAY_AUTH_VIGNETTES.sakuragaokaNightfall),
    ]);
  }

  #createNightfallCue(entry) {
    const cuesByMode = Object.fromEntries(
      [["story", 15, 15], ["free", 2, Infinity]].map(([mode, windowSec, maxAdvance]) => [
        mode,
        new DailyMusicCue({
          hour: entry.triggerHour,
          includedWorldIds: [entry.worldId],
          triggerWindowSeconds: windowSec,
          maxAdvanceSeconds: maxAdvance,
          onTrigger: () => {
            const date = this.getGameDate();
            this.#tryLaunch(entry, calendarDayIndex(date));
          },
        }),
      ]),
    );
    return { entry, cuesByMode };
  }

  reset() {
    for (const { cuesByMode } of this.nightfallCues) {
      for (const cue of Object.values(cuesByMode)) cue.reset();
    }
    this.vendingTriggeredDay = null;
  }

  #syncContext() {
    const character = this.getCharacter();
    const mode = character?.playMode === "story" ? "story" : "free";
    const key = `${character?.id || "guest"}:${character?.modeRevision || 0}:${mode}`;
    if (key !== this.contextKey) {
      this.contextKey = key;
      this.reset();
    }
    return mode;
  }

  #tryLaunch(entry, variantIndex = 0) {
    if (this.pending) return false;
    const activeWorldId = this.getWorldId();
    if (activeWorldId && activeWorldId !== entry.worldId) return false;
    if (!this.canPlay(entry)) return false;
    const cutscene = buildEverydayCutsceneDescriptor(entry, variantIndex);
    this.pending = true;
    try {
      void Promise.resolve(this.startCutscene(cutscene))
        .catch(error => this.onError(error, cutscene))
        .finally(() => {
          this.pending = false;
        });
    } catch (error) {
      this.pending = false;
      this.onError(error, cutscene);
      return false;
    }
    return true;
  }

  updateGameDate(date, worldId) {
    const mode = this.#syncContext();
    let triggered = false;
    for (const { cuesByMode } of this.nightfallCues) {
      if (cuesByMode[mode].update(date, worldId)) {
        triggered = true;
      }
    }
    return triggered;
  }

  onVendingPurchaseCompleted({ worldId = null } = {}) {
    this.#syncContext();
    const resolvedWorldId = worldId || this.getWorldId();
    const entry = EVERYDAY_AUTH_VIGNETTES.dobuitaVendingEncounter;
    if (resolvedWorldId !== entry.worldId) return false;
    const date = this.getGameDate();
    const dayKey = utcDayKey(date) || "session";
    if (this.vendingTriggeredDay === dayKey) return false;
    const launched = this.#tryLaunch(entry, 0);
    if (launched) this.vendingTriggeredDay = dayKey;
    return launched;
  }

  onTransitionArrived(transition, { now = Date.now } = {}) {
    this.#syncContext();
    const entry = EVERYDAY_AUTH_VIGNETTES.harborBusArrival;
    if (!transition || transition.id !== entry.transitionId) return false;
    const timestamp = now();
    if (timestamp - this.lastBusArrivalAtMs < 5000) return false;
    const date = this.getGameDate();
    const launched = this.#tryLaunch(entry, calendarDayIndex(date));
    if (launched) this.lastBusArrivalAtMs = timestamp;
    return launched;
  }
}

export function createEverydayAuthVignetteRuntime(options) {
  return new EverydayAuthVignetteRuntime(options);
}
