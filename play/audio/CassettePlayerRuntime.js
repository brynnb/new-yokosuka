import { applyMediaElementAudio, createGameAudio } from "./MediaElementAudio.js";
import { isAudioPermissionError } from "./BrowserAudioPlayback.js";
import { resolveRuntimeAssetUrl } from "../../src/RuntimeAssets.js";
import { R2_URL, R2_PREFIX, OFFLINE_MODE } from "../../src/constants.js";
import {
  CASSETTE_TAPES,
  getCassetteTape,
  isCassettePlayerKey,
  isCassetteTapeKey,
} from "../../src/CassetteCatalog.js";

export const CASSETTE_STATE = Object.freeze({
  STOPPED: "stopped",
  PLAYING: "playing",
  PAUSED: "paused",
  FAST_FORWARDING: "fast_forwarding",
  REWINDING: "rewinding",
});

export const CASSETTE_LAST_TAPE_STORAGE_KEY = "new-yokosuka.cassette-last-tape";
export const CASSETTE_REPEAT_STORAGE_KEY = "new-yokosuka.cassette-repeat";
export const CASSETTE_DEFAULT_DURATION_SECONDS = 180;
export const CASSETTE_SEEK_SPEED_MULTIPLIER = 6;
export const CASSETTE_BGM_OVERRIDE_OWNER = "cassette-player";

function clamp(value, min = 0, max = 1) {
  return Math.min(max, Math.max(min, Number(value) || 0));
}

function readStorage(storage, key) {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function writeStorage(storage, key, value) {
  try {
    storage?.setItem(key, value);
  } catch {
    // Storage is optional.
  }
}

/**
 * Dreamcast-faithful Shenmue portable cassette player (Walkman) state machine.
 *
 * Manages tape selection, play/pause/stop, track skipping, fast-forward/rewind,
 * area BGM override/restoration, and cutscene-safe pause/resume.
 */
export class CassettePlayerRuntime {
  constructor({
    musicControls = null,
    audioFactory = () => createGameAudio("", { recovery: "resume" }),
    storage = globalThis.localStorage,
    onStateChange = () => {},
    volume = 0.65,
    muted = false,
    masterMuted = false,
    overallVolume = 1,
    allowUnownedCatalog = true,
    autoResumeAfterCutscene = true,
  } = {}) {
    this.musicControls = musicControls;
    this.audioFactory = audioFactory;
    this.storage = storage;
    this.onStateChange = onStateChange;
    this.volume = clamp(volume);
    this.muted = Boolean(muted);
    this.masterMuted = Boolean(masterMuted);
    this.overallVolume = clamp(overallVolume);
    this.allowUnownedCatalog = Boolean(allowUnownedCatalog);
    this.autoResumeAfterCutscene = Boolean(autoResumeAfterCutscene);

    this.state = CASSETTE_STATE.STOPPED;
    this.ownedKeys = new Set(
      CASSETTE_TAPES.filter((tape) => tape.defaultOwned).map((tape) => tape.key),
    );
    this.hasPlayerHardware = true;
    this.repeatOne = readStorage(storage, CASSETTE_REPEAT_STORAGE_KEY) === "1";

    const savedTapeKey = readStorage(storage, CASSETTE_LAST_TAPE_STORAGE_KEY);
    const initialTape = getCassetteTape(savedTapeKey)
      ?? getCassetteTape("tape_shenmue")
      ?? CASSETTE_TAPES[0];
    this.activeTapeKey = initialTape.key;

    this.audio = null;
    this.loadedTapeKey = null;
    this.currentTime = 0;
    this.duration = CASSETTE_DEFAULT_DURATION_SECONDS;

    this.cutsceneActive = false;
    this.cutsceneInterrupted = false;
    this.resumeStateAfterCutscene = null;
    this.resumeTimeAfterCutscene = 0;
    this.bgmOverridden = false;
    this.disposed = false;
  }

  getPlayableTapes() {
    if (this.allowUnownedCatalog) return CASSETTE_TAPES;
    return CASSETTE_TAPES.filter((tape) => this.ownedKeys.has(tape.key));
  }

  getActiveTape() {
    return getCassetteTape(this.activeTapeKey) ?? this.getPlayableTapes()[0] ?? CASSETTE_TAPES[0];
  }

  setInventory(inventoryItems = []) {
    const nextOwned = new Set(
      CASSETTE_TAPES.filter((tape) => tape.defaultOwned).map((tape) => tape.key),
    );
    let foundPlayer = false;
    for (const item of inventoryItems ?? []) {
      if (!item) continue;
      const key = typeof item === "string" ? item : item.key;
      const quantity = typeof item === "string" ? 1 : (item.quantity ?? 1);
      if (quantity <= 0) continue;
      if (isCassetteTapeKey(key)) nextOwned.add(key);
      if (isCassettePlayerKey(key)) foundPlayer = true;
    }
    this.ownedKeys = nextOwned;
    this.hasPlayerHardware = this.allowUnownedCatalog || foundPlayer;
    this.#emit();
  }

  selectTape(identifier, { autoPlay = false } = {}) {
    if (this.disposed) return false;
    const tape = getCassetteTape(identifier);
    if (!tape) return false;
    if (!this.allowUnownedCatalog && !this.ownedKeys.has(tape.key)) return false;

    const changed = this.activeTapeKey !== tape.key;
    this.activeTapeKey = tape.key;
    writeStorage(this.storage, CASSETTE_LAST_TAPE_STORAGE_KEY, tape.key);

    if (changed) {
      this.currentTime = 0;
      this.duration = CASSETTE_DEFAULT_DURATION_SECONDS;
      if (this.audio) {
        this.audio.pause();
        this.loadedTapeKey = null;
      }
    }

    if (autoPlay) {
      return this.play(tape.key);
    }
    if (
      changed
      && (this.state === CASSETTE_STATE.PLAYING
        || this.state === CASSETTE_STATE.FAST_FORWARDING
        || this.state === CASSETTE_STATE.REWINDING)
    ) {
      return this.play(tape.key);
    }
    this.#emit();
    return true;
  }

  play(identifier = null) {
    if (this.disposed) return false;
    if (identifier !== null && identifier !== undefined) {
      const tape = getCassetteTape(identifier);
      if (!tape) return false;
      if (!this.allowUnownedCatalog && !this.ownedKeys.has(tape.key)) return false;
      if (this.activeTapeKey !== tape.key) {
        this.activeTapeKey = tape.key;
        this.currentTime = 0;
        this.duration = CASSETTE_DEFAULT_DURATION_SECONDS;
        this.loadedTapeKey = null;
        writeStorage(this.storage, CASSETTE_LAST_TAPE_STORAGE_KEY, tape.key);
      }
    }

    const tape = this.getActiveTape();
    if (!tape) return false;

    if (this.cutsceneActive) {
      // Queue resume cleanly without overriding cutscene audio.
      this.cutsceneInterrupted = true;
      this.resumeStateAfterCutscene = CASSETTE_STATE.PLAYING;
      this.resumeTimeAfterCutscene = this.currentTime;
      this.state = CASSETTE_STATE.PAUSED;
      this.#setBgmOverride(false);
      this.#emit();
      return true;
    }

    this.cutsceneInterrupted = false;
    this.resumeStateAfterCutscene = null;
    this.#ensureAudioLoaded(tape);
    this.#applyAudioVolume();
    this.state = CASSETTE_STATE.PLAYING;
    this.#setBgmOverride(true);
    this.#startAudioElement();
    this.#emit();
    return true;
  }

  pause() {
    if (this.disposed) return false;
    if (this.state === CASSETTE_STATE.STOPPED || this.state === CASSETTE_STATE.PAUSED) {
      return false;
    }
    this.#syncTimeFromAudio();
    this.audio?.pause();
    this.state = CASSETTE_STATE.PAUSED;
    this.cutsceneInterrupted = false;
    this.resumeStateAfterCutscene = null;
    this.#setBgmOverride(false);
    this.#emit();
    return true;
  }

  togglePlayPause() {
    if (this.state === CASSETTE_STATE.PLAYING) return this.pause();
    return this.play();
  }

  stop() {
    if (this.disposed) return false;
    const wasActive = this.state !== CASSETTE_STATE.STOPPED || this.cutsceneInterrupted || this.bgmOverridden;
    this.audio?.pause();
    if (this.audio) {
      try {
        this.audio.currentTime = 0;
      } catch {
        // Ignore seek errors on unloaded media.
      }
    }
    this.currentTime = 0;
    this.state = CASSETTE_STATE.STOPPED;
    this.cutsceneInterrupted = false;
    this.resumeStateAfterCutscene = null;
    this.resumeTimeAfterCutscene = 0;
    this.#setBgmOverride(false);
    this.#emit();
    return wasActive;
  }

  nextTrack() {
    return this.#stepTrack(1);
  }

  previousTrack() {
    return this.#stepTrack(-1);
  }

  fastForward() {
    if (this.disposed || this.cutsceneActive) return false;
    const tape = this.getActiveTape();
    if (!tape) return false;
    this.#ensureAudioLoaded(tape);
    this.#syncTimeFromAudio();
    this.audio?.pause();
    this.state = CASSETTE_STATE.FAST_FORWARDING;
    this.#setBgmOverride(true);
    this.#emit();
    return true;
  }

  rewind() {
    if (this.disposed || this.cutsceneActive) return false;
    const tape = this.getActiveTape();
    if (!tape) return false;
    this.#ensureAudioLoaded(tape);
    this.#syncTimeFromAudio();
    this.audio?.pause();
    this.state = CASSETTE_STATE.REWINDING;
    this.#setBgmOverride(true);
    this.#emit();
    return true;
  }

  stopSeek({ resumePlay = true } = {}) {
    if (
      this.state !== CASSETTE_STATE.FAST_FORWARDING
      && this.state !== CASSETTE_STATE.REWINDING
    ) {
      return false;
    }
    return resumePlay ? this.play() : this.pause();
  }

  seekTo(seconds) {
    if (this.disposed || !Number.isFinite(seconds)) return false;
    const duration = this.#effectiveDuration();
    const clamped = Math.max(0, Math.min(duration, seconds));
    this.currentTime = clamped;
    if (this.audio) {
      try {
        this.audio.currentTime = clamped;
      } catch {
        // Media metadata may not be loaded yet.
      }
    }
    this.#emit();
    return true;
  }

  update(deltaSeconds) {
    if (this.disposed || !Number.isFinite(deltaSeconds) || deltaSeconds <= 0) return;

    if (this.state === CASSETTE_STATE.PLAYING) {
      this.#syncTimeFromAudio();
      return;
    }

    if (this.state === CASSETTE_STATE.FAST_FORWARDING) {
      const duration = this.#effectiveDuration();
      const nextTime = this.currentTime + deltaSeconds * CASSETTE_SEEK_SPEED_MULTIPLIER;
      if (nextTime >= duration) {
        if (this.repeatOne) {
          this.currentTime = 0;
          this.#syncAudioPosition();
          this.play();
        } else {
          this.nextTrack();
        }
        return;
      }
      this.currentTime = nextTime;
      this.#syncAudioPosition();
      this.#emit();
      return;
    }

    if (this.state === CASSETTE_STATE.REWINDING) {
      const nextTime = this.currentTime - deltaSeconds * CASSETTE_SEEK_SPEED_MULTIPLIER;
      if (nextTime <= 0) {
        this.currentTime = 0;
        this.#syncAudioPosition();
        this.state = CASSETTE_STATE.PAUSED;
        this.#setBgmOverride(false);
        this.#emit();
        return;
      }
      this.currentTime = nextTime;
      this.#syncAudioPosition();
      this.#emit();
    }
  }

  setCutsceneActive(active) {
    const next = Boolean(active);
    if (this.cutsceneActive === next) return false;
    this.cutsceneActive = next;

    if (next) {
      const wasActivelyPlaying = (
        this.state === CASSETTE_STATE.PLAYING
        || this.state === CASSETTE_STATE.FAST_FORWARDING
        || this.state === CASSETTE_STATE.REWINDING
      );
      if (wasActivelyPlaying) {
        this.#syncTimeFromAudio();
        this.audio?.pause();
        this.cutsceneInterrupted = true;
        this.resumeStateAfterCutscene = CASSETTE_STATE.PLAYING;
        this.resumeTimeAfterCutscene = this.currentTime;
        this.state = CASSETTE_STATE.PAUSED;
      }
      this.#setBgmOverride(false);
      this.#emit();
      return true;
    }

    // Cutscene ended: restore cassette playback if interrupted and auto-resume is on,
    // otherwise leave area BGM cleanly restored.
    if (this.cutsceneInterrupted && this.autoResumeAfterCutscene) {
      const resumeTime = this.resumeTimeAfterCutscene;
      this.cutsceneInterrupted = false;
      this.resumeStateAfterCutscene = null;
      this.currentTime = resumeTime;
      this.play();
      return true;
    }

    this.cutsceneInterrupted = false;
    this.resumeStateAfterCutscene = null;
    this.#setBgmOverride(false);
    this.#emit();
    return true;
  }

  setRepeatOne(enabled) {
    this.repeatOne = Boolean(enabled);
    writeStorage(this.storage, CASSETTE_REPEAT_STORAGE_KEY, this.repeatOne ? "1" : "0");
    if (this.audio) this.audio.loop = this.repeatOne;
    this.#emit();
  }

  toggleRepeatOne() {
    this.setRepeatOne(!this.repeatOne);
  }

  setVolume(value) {
    this.volume = clamp(value);
    this.#applyAudioVolume();
    this.#emit();
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    this.#applyAudioVolume();
    this.#emit();
  }

  setMasterMuted(muted) {
    this.masterMuted = Boolean(muted);
    this.#applyAudioVolume();
    this.#emit();
  }

  setOverallVolume(value) {
    this.overallVolume = clamp(value);
    this.#applyAudioVolume();
    this.#emit();
  }

  getState() {
    const playableTapes = this.getPlayableTapes();
    const activeTape = this.getActiveTape();
    const activeTapeIndex = playableTapes.findIndex((t) => t.key === activeTape?.key);
    return {
      state: this.state,
      playing: this.state === CASSETTE_STATE.PLAYING,
      seeking: this.state === CASSETTE_STATE.FAST_FORWARDING || this.state === CASSETTE_STATE.REWINDING,
      cutsceneActive: this.cutsceneActive,
      cutsceneInterrupted: this.cutsceneInterrupted,
      bgmOverridden: this.bgmOverridden,
      activeTape,
      activeTapeKey: activeTape?.key ?? null,
      activeTapeIndex,
      currentTime: this.currentTime,
      duration: this.#effectiveDuration(),
      repeatOne: this.repeatOne,
      volume: this.volume,
      muted: this.muted,
      hasPlayerHardware: this.hasPlayerHardware,
      ownedKeys: [...this.ownedKeys],
      tapes: playableTapes,
    };
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.#setBgmOverride(false);
    if (this.audio) {
      this.audio.onended = null;
      this.audio.ontimeupdate = null;
      this.audio.onloadedmetadata = null;
      this.audio.pause();
      this.audio.removeAttribute?.("src");
      this.audio = null;
    }
    this.loadedTapeKey = null;
    this.state = CASSETTE_STATE.STOPPED;
  }

  #stepTrack(delta) {
    if (this.disposed) return false;
    const playable = this.getPlayableTapes();
    if (!playable.length) return false;
    const currentIndex = Math.max(
      0,
      playable.findIndex((tape) => tape.key === this.activeTapeKey),
    );
    const nextIndex = (currentIndex + delta + playable.length) % playable.length;
    const nextTape = playable[nextIndex];
    const shouldPlay = (
      this.state === CASSETTE_STATE.PLAYING
      || this.state === CASSETTE_STATE.FAST_FORWARDING
      || this.state === CASSETTE_STATE.REWINDING
    );
    return this.selectTape(nextTape.key, { autoPlay: shouldPlay });
  }

  #ensureAudioLoaded(tape) {
    if (!this.audio) {
      this.audio = this.audioFactory();
      this.audio.preload = "auto";
      this.audio.onloadedmetadata = () => {
        if (Number.isFinite(this.audio?.duration) && this.audio.duration > 0) {
          this.duration = this.audio.duration;
          this.#emit();
        }
      };
      this.audio.ontimeupdate = () => {
        if (this.state === CASSETTE_STATE.PLAYING && Number.isFinite(this.audio?.currentTime)) {
          this.currentTime = this.audio.currentTime;
          this.#emit();
        }
      };
      this.audio.onended = () => {
        if (this.state !== CASSETTE_STATE.PLAYING) return;
        if (this.repeatOne) {
          this.currentTime = 0;
          this.#syncAudioPosition();
          this.#startAudioElement();
          this.#emit();
          return;
        }
        this.nextTrack();
      };
    }
    this.audio.loop = this.repeatOne;
    if (this.loadedTapeKey !== tape.key) {
      let resolvedUrl = resolveRuntimeAssetUrl(tape.audioUrl);
      if (!OFFLINE_MODE && R2_URL && typeof resolvedUrl === "string" && resolvedUrl.startsWith("/music/")) {
        resolvedUrl = `${R2_URL.replace(/\/$/, "")}/${R2_PREFIX}${resolvedUrl}`;
      }
      this.audio.src = resolvedUrl;
      this.loadedTapeKey = tape.key;
      this.#syncAudioPosition();
    }
  }

  #startAudioElement() {
    if (!this.audio) return;
    this.#syncAudioPosition();
    const playResult = this.audio.play();
    playResult?.catch?.((error) => {
      if (!isAudioPermissionError(error) && error?.name !== "AbortError") {
        console.warn("[CassettePlayer] playback could not start", error);
      }
    });
  }

  #syncAudioPosition() {
    if (!this.audio) return;
    try {
      this.audio.currentTime = this.currentTime;
    } catch {
      // Ignore if media element is not yet seekable.
    }
  }

  #syncTimeFromAudio() {
    if (!this.audio) return;
    if (Number.isFinite(this.audio.currentTime)) {
      this.currentTime = this.audio.currentTime;
    }
    if (Number.isFinite(this.audio.duration) && this.audio.duration > 0) {
      this.duration = this.audio.duration;
    }
  }

  #effectiveDuration() {
    return Number.isFinite(this.duration) && this.duration > 0
      ? this.duration
      : CASSETTE_DEFAULT_DURATION_SECONDS;
  }

  #applyAudioVolume() {
    if (!this.audio) return;
    const isMuted = this.muted || this.masterMuted;
    applyMediaElementAudio(this.audio, {
      muted: isMuted,
      volume: isMuted ? 0 : clamp(this.volume * this.overallVolume),
    });
  }

  #setBgmOverride(active) {
    const next = Boolean(active);
    if (this.bgmOverridden === next) return;
    this.bgmOverridden = next;
    this.musicControls?.setBgmOverride?.(CASSETTE_BGM_OVERRIDE_OWNER, next);
  }

  #emit() {
    this.onStateChange(this.getState());
  }
}
