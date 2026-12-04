import { applyMediaElementAudio, createGameAudio } from "./MediaElementAudio.js";
import { resolveRuntimeAssetUrl } from "../../src/RuntimeAssets.js";
import { isAudioPermissionError } from "./BrowserAudioPlayback.js";

export const PLAY_MUSIC_VOLUME_STORAGE_KEY = "new-yokosuka.music-volume";
export const PLAY_MUSIC_MUTED_STORAGE_KEY = "new-yokosuka.music-muted";

const DEFAULT_VOLUME = 0.55;
const DEFAULT_CROSSFADE_MS = 1200;

function clamp(value, minimum = 0, maximum = 1) {
  return Math.min(maximum, Math.max(minimum, Number(value) || 0));
}

export function readMusicPreferences(storage = globalThis.localStorage) {
  let volume = DEFAULT_VOLUME;
  let muted = false;
  try {
    const savedValue = storage?.getItem(PLAY_MUSIC_VOLUME_STORAGE_KEY);
    const savedVolume = Number(savedValue);
    if (savedValue !== null && Number.isFinite(savedVolume)) {
      volume = clamp(savedVolume);
    }
    muted = storage?.getItem(PLAY_MUSIC_MUTED_STORAGE_KEY) === "1";
  } catch {
    // Storage is optional.
  }
  return { volume, muted };
}

function savePreference(storage, key, value) {
  try {
    storage?.setItem(key, value);
  } catch {
    // Storage is optional.
  }
}

export class PlayMusicDirector {
  constructor({
    audioFactory = () => createGameAudio("", { recovery: "resume" }),
    storage = globalThis.localStorage,
    requestFrame = (callback) => requestAnimationFrame(callback),
    cancelFrame = (handle) => cancelAnimationFrame(handle),
    now = () => performance.now(),
    crossfadeMs = DEFAULT_CROSSFADE_MS,
    onStateChange = () => {},
    masterMuted = false,
    overallVolume = 1,
    initialVolume = null,
    initialMuted = null,
    persistPreferences = true,
    audioLabel = "Music",
  } = {}) {
    const preferences = persistPreferences
      ? readMusicPreferences(storage)
      : {
        volume: initialVolume === null ? DEFAULT_VOLUME : clamp(initialVolume),
        muted: initialMuted === null ? false : Boolean(initialMuted),
      };
    this.audioFactory = audioFactory;
    this.storage = storage;
    this.requestFrame = requestFrame;
    this.cancelFrame = cancelFrame;
    this.now = now;
    this.crossfadeMs = Math.max(0, crossfadeMs);
    this.onStateChange = onStateChange;
    this.persistPreferences = persistPreferences;
    this.audioLabel = audioLabel;
    this.volume = preferences.volume;
    this.muted = preferences.muted;
    this.masterMuted = Boolean(masterMuted);
    this.overallVolume = clamp(overallVolume);
    this.manifest = null;
    this.worldId = null;
    this.unlocked = false;
    this.playbackPaused = false;
    this.bgmOverrides = new Set();
    this.current = null;
    this.outgoing = null;
    this.fadeHandle = null;
    this.fadeRevision = 0;
  }

  setManifest(manifest) {
    if (!manifest?.tracks || !manifest?.worlds) {
      throw new Error("Music manifest is missing tracks or worlds.");
    }
    for (const [worldId, assignment] of Object.entries(manifest.worlds)) {
      if (!manifest.tracks[assignment.track]) {
        throw new Error(
          `Music world ${worldId} references missing track ${assignment.track}.`,
        );
      }
    }
    for (const [selection, track] of Object.entries(manifest.selections ?? {})) {
      if (!manifest.tracks[track]) throw new Error(`Music selection ${selection} references missing track ${track}.`);
    }
    this.manifest = manifest;
    this.#syncWorld();
    this.#emitState();
  }

  setWorld(worldId, { preserveTemporary = false, selection } = {}) {
    this.worldId = worldId;
    this.selection = selection;
    this.#syncWorld({ interruptTemporary: !preserveTemporary });
    this.#emitState();
  }

  unlock() {
    if (this.unlocked) return;
    this.unlocked = true;
    this.#syncWorld();
    this.#emitState();
  }

  setVolume(value) {
    this.volume = clamp(value);
    if (this.persistPreferences) {
      savePreference(
        this.storage,
        PLAY_MUSIC_VOLUME_STORAGE_KEY,
        String(this.volume),
      );
    }
    this.#applyCurrentVolume();
    this.#emitState();
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.persistPreferences) {
      savePreference(
        this.storage,
        PLAY_MUSIC_MUTED_STORAGE_KEY,
        this.muted ? "1" : "0",
      );
    }
    this.#applyCurrentVolume();
    this.#emitState();
  }

  toggleMuted() {
    this.setMuted(!this.muted);
  }

  setMasterMuted(muted) {
    this.masterMuted = Boolean(muted);
    this.#applyCurrentVolume();
    this.#emitState();
  }

  setOverallVolume(value) {
    this.overallVolume = clamp(value);
    this.#applyCurrentVolume();
    this.#emitState();
  }

  setPlaybackPaused(paused) {
    const next = Boolean(paused);
    if (this.playbackPaused === next) return true;
    this.playbackPaused = next;
    for (const entry of [this.current, this.outgoing]) {
      if (!entry) continue;
      if (next) {
        entry.audio.pause();
        continue;
      }
      const playResult = entry.audio.play();
      playResult?.catch?.((error) => {
        if (!isAudioPermissionError(error) && error.name !== "AbortError") {
          console.warn(`[${this.audioLabel}] playback could not resume`, error);
        }
      });
    }
    this.#emitState();
    return true;
  }

  playTemporaryTrack(trackId, { gain = 1, loop = false } = {}, owner = null) {
    if (!this.unlocked || !this.manifest) return false;
    const track = this.manifest.tracks[trackId];
    if (!track) return false;
    const next = this.#startTrack({
      track,
      trackId,
      gain: clamp(gain),
      loop: Boolean(loop),
      temporary: true,
      owner,
    });
    if (!loop) {
      next.audio.onended = () => {
        if (this.current !== next) return;
        next.audio.onended = null;
        next.audio.pause();
        next.audio.removeAttribute?.("src");
        this.current = null;
        this.#syncWorld();
        this.#emitState();
      };
    }
    this.#emitState();
    return true;
  }

  seekTemporaryBySeconds(seconds) {
    const entry = this.current;
    if (!entry?.temporary || !Number.isFinite(seconds) || seconds < 0) return false;
    const duration = entry.audio.duration;
    if (!Number.isFinite(duration) || duration <= 0) return false;
    const next = entry.audio.currentTime + seconds;
    entry.audio.currentTime = entry.audio.loop ? next % duration : Math.min(next, duration);
    return true;
  }

  seekTemporaryToSeconds(seconds) {
    const entry = this.current;
    if (!entry?.temporary || !Number.isFinite(seconds) || seconds < 0) return false;
    this.#clearPendingSeek(entry);
    const applyWithDuration = duration => {
      if (this.current !== entry) return;
      if (!entry.audio.loop && seconds >= duration) {
        this.stopTemporaryTrack(entry.trackId, entry.owner);
        return;
      }
      entry.audio.currentTime = entry.audio.loop ? seconds % duration : Math.min(seconds, duration);
    };
    const duration = entry.audio.duration;
    if (Number.isFinite(duration) && duration > 0) {
      applyWithDuration(duration);
      return true;
    }
    // Track metadata may still be loading (for example when a rewind starts a
    // cue while paused). Pin the requested offset immediately and reconcile
    // loop wrap or non-loop expiration once loadedmetadata arrives.
    entry.audio.currentTime = seconds;
    if (typeof entry.audio.addEventListener === "function") {
      const onLoadedMetadata = () => {
        this.#clearPendingSeek(entry);
        const loadedDuration = entry.audio.duration;
        if (Number.isFinite(loadedDuration) && loadedDuration > 0) {
          applyWithDuration(loadedDuration);
        }
      };
      entry.pendingSeekCleanup = () => {
        entry.audio.removeEventListener?.("loadedmetadata", onLoadedMetadata);
      };
      entry.audio.addEventListener("loadedmetadata", onLoadedMetadata, { once: true });
    }
    return true;
  }

  #clearPendingSeek(entry) {
    if (!entry?.pendingSeekCleanup) return;
    entry.pendingSeekCleanup();
    entry.pendingSeekCleanup = null;
  }

  ownsTemporaryTrack(trackId, owner) {
    return Boolean(this.current?.temporary && this.current.trackId === trackId && this.current.owner === owner);
  }

  stopTemporaryTrack(trackId = null, owner = null) {
    if (
      !this.current?.temporary
      || (trackId && this.current.trackId !== trackId)
      || (owner !== null && this.current.owner !== owner)
    ) return false;
    this.#stopPlayback();
    this.#syncWorld();
    this.#emitState();
    return true;
  }

  setBgmOverride(owner, active) {
    const key = owner ?? "external";
    const wasOverridden = this.bgmOverrides.size > 0;
    if (active) this.bgmOverrides.add(key);
    else this.bgmOverrides.delete(key);
    const isOverridden = this.bgmOverrides.size > 0;
    if (wasOverridden === isOverridden) return false;
    if (isOverridden) {
      if (!this.current?.temporary) {
        this.#stopPlayback();
      }
    } else {
      this.#syncWorld();
    }
    this.#emitState();
    return true;
  }

  getState() {
    const assignment = this.#worldAssignment();
    const trackId = this.current?.trackId || assignment?.track || null;
    const track = trackId
      ? this.manifest.tracks[trackId]
      : null;
    return {
      unlocked: this.unlocked,
      volume: this.volume,
      muted: this.muted,
      masterMuted: this.masterMuted,
      overallVolume: this.overallVolume,
      worldId: this.worldId,
      trackId,
      label: track?.label || "Music unavailable",
      playing: Boolean(this.current),
      playbackPaused: this.playbackPaused,
      temporary: Boolean(this.current?.temporary),
      bgmOverridden: this.bgmOverrides.size > 0,
    };
  }

  dispose() {
    this.bgmOverrides.clear();
    this.fadeRevision++;
    if (this.fadeHandle !== null) this.cancelFrame(this.fadeHandle);
    this.fadeHandle = null;
    if (this.current) {
      this.#clearPendingSeek(this.current);
      this.current.audio.onended = null;
      this.current.audio.pause();
      this.current.audio.removeAttribute?.("src");
      this.current = null;
    }
    if (this.outgoing) {
      this.#clearPendingSeek(this.outgoing);
      this.outgoing.audio.onended = null;
      this.outgoing.audio.pause();
      this.outgoing.audio.removeAttribute?.("src");
      this.outgoing = null;
    }
  }

  #worldAssignment() {
    const base = this.manifest?.worlds?.[this.worldId];
    if (this.selection === undefined) return base;
    const track = this.manifest?.selections?.[this.selection];
    if (!this.manifest) return null;
    if (!track || !this.manifest.tracks[track]) {
      throw new Error(`Music selection ${this.selection} is missing from the manifest.`);
    }
    return { ...base, track };
  }

  #syncWorld({ interruptTemporary = false } = {}) {
    if (!this.worldId) {
      this.#stopPlayback();
      return;
    }
    if (!this.unlocked || !this.manifest) return;
    if (this.current?.temporary && !interruptTemporary) return;
    if (this.bgmOverrides.size > 0) {
      if (!this.current?.temporary || interruptTemporary) {
        this.#stopPlayback();
      }
      return;
    }
    const assignment = this.#worldAssignment();
    if (!assignment) {
      this.#stopPlayback();
      return;
    }
    const track = this.manifest.tracks[assignment.track];
    const gain = clamp(assignment.gain ?? 1);
    if (
      this.current?.trackId === assignment.track
      && !this.current.temporary
    ) {
      this.current.gain = gain;
      this.#applyCurrentVolume();
      return;
    }

    this.#startTrack({
      track,
      trackId: assignment.track,
      gain,
      loop: track.loop !== false,
      temporary: false,
    });
  }

  #stopPlayback() {
    this.fadeRevision++;
    if (this.fadeHandle !== null) this.cancelFrame(this.fadeHandle);
    this.fadeHandle = null;
    for (const entry of [this.current, this.outgoing]) {
      if (!entry) continue;
      this.#clearPendingSeek(entry);
      entry.audio.onended = null;
      entry.audio.pause();
      entry.audio.removeAttribute?.("src");
    }
    this.current = null;
    this.outgoing = null;
  }

  #startTrack({
    track,
    trackId,
    gain,
    loop,
    temporary,
    owner = null,
  }) {
    const audio = this.audioFactory();
    audio.preload = "auto";
    audio.loop = loop;
    audio.src = resolveRuntimeAssetUrl(track.url);
    applyMediaElementAudio(audio, {
      muted: this.muted || this.masterMuted,
      volume: 0,
    });
    const next = {
      audio,
      trackId,
      gain,
      temporary,
      owner,
    };
    const previous = this.current;
    if (previous) {
      this.#clearPendingSeek(previous);
      previous.audio.onended = null;
    }
    this.current = next;
    if (!this.playbackPaused) {
      const playResult = audio.play();
      playResult?.catch?.((error) => {
        if (!isAudioPermissionError(error) && error.name !== "AbortError") {
          console.warn(`[${this.audioLabel}] playback could not start`, error);
        }
      });
    }
    this.#crossfade(previous, next);
    return next;
  }

  #targetVolume(entry) {
    return this.muted || this.masterMuted
      ? 0
      : clamp(this.volume * entry.gain * this.overallVolume);
  }

  #applyCurrentVolume() {
    if (this.current) {
      applyMediaElementAudio(this.current.audio, {
        muted: this.muted || this.masterMuted,
        volume: this.#targetVolume(this.current),
      });
    }
    if ((this.muted || this.masterMuted) && this.outgoing) {
      applyMediaElementAudio(this.outgoing.audio, { muted: true, volume: 0 });
    }
  }

  #crossfade(previous, next) {
    this.fadeRevision++;
    const revision = this.fadeRevision;
    if (this.fadeHandle !== null) this.cancelFrame(this.fadeHandle);
    if (this.outgoing && this.outgoing !== previous) {
      this.outgoing.audio.pause();
      this.outgoing.audio.removeAttribute?.("src");
    }
    this.outgoing = previous;
    const startedAt = this.now();
    const previousStart = previous?.audio.volume || 0;
    const previousTarget = previous ? this.#targetVolume(previous) : 0;
    const previousStartRatio = previousTarget > 0
      ? previousStart / previousTarget
      : 1;
    const step = () => {
      if (revision !== this.fadeRevision) return;
      const elapsed = this.now() - startedAt;
      const progress = this.crossfadeMs === 0
        ? 1
        : clamp(elapsed / this.crossfadeMs);
      applyMediaElementAudio(next.audio, {
        muted: this.muted || this.masterMuted,
        volume: this.#targetVolume(next) * progress,
      });
      if (previous) {
        applyMediaElementAudio(previous.audio, {
          muted: this.muted || this.masterMuted,
          volume: this.#targetVolume(previous)
            * previousStartRatio
            * (1 - progress),
        });
      }
      if (progress < 1) {
        this.fadeHandle = this.requestFrame(step);
        return;
      }
      this.fadeHandle = null;
      if (previous) {
        previous.audio.pause();
        previous.audio.removeAttribute?.("src");
      }
      if (this.outgoing === previous) this.outgoing = null;
      this.#emitState();
    };
    step();
  }

  #emitState() {
    this.onStateChange(this.getState());
  }
}
