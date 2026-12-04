import {
  audioPreferences,
  effectiveEffectsVolume,
} from "./AudioPreferences.js";

// Dreamcast Shenmue-inspired QTE audio cues synthesized via Web Audio API:
// - prompt: sharp urgent dual-blip alert when a cue pops onto screen
// - correct: crisp metallic chime/impact burst when nailed in time
// - wrong: gritty descending two-tone buzzer on miss or wrong key
// - success: brief rising harmonic flourish when a full sequence clears
export class QteSounds {
  constructor({ preferences = audioPreferences } = {}) {
    this.preferences = preferences;
    this.context = null;
  }

  #getContext() {
    if (this.context) {
      if (this.context.state === "suspended") {
        this.context.resume?.().catch?.(() => {});
      }
      return this.context;
    }
    const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      this.context = new AudioCtx();
      return this.context;
    } catch {
      return null;
    }
  }

  #effectiveGain() {
    const state = this.preferences?.getState?.();
    if (!state) return 0.7;
    if (state.masterMuted || state.effectsMuted) return 0;
    const vol = effectiveEffectsVolume(state) * (state.overallVolume ?? 1);
    return Math.max(0, Math.min(1, Number.isFinite(vol) ? vol : 0.7));
  }

  play(cue) {
    const gainLevel = this.#effectiveGain();
    if (gainLevel <= 0.001) return;
    const ctx = this.#getContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    if (cue === "prompt") {
      this.#playPromptAlert(ctx, now, gainLevel);
    } else if (cue === "correct") {
      this.#playHitConfirm(ctx, now, gainLevel);
    } else if (cue === "wrong") {
      this.#playFailBuzzer(ctx, now, gainLevel);
    } else if (cue === "success") {
      this.#playSequenceSuccess(ctx, now, gainLevel);
    }
  }

  #tone(ctx, { type, freq, endFreq = null, start, duration, peak, dest }) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), start + duration);
    }
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(peak, start + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(start);
    osc.stop(start + duration + 0.015);
  }

  // Iconic sharp Dreamcast QTE pop-in alert: rapid staccato double-ping
  #playPromptAlert(ctx, now, level) {
    const master = ctx.createGain();
    master.gain.setValueAtTime(level * 0.42, now);
    master.connect(ctx.destination);

    // First sharp high pip
    this.#tone(ctx, {
      type: "triangle",
      freq: 1318.5,
      endFreq: 1396.9,
      start: now,
      duration: 0.055,
      peak: 0.9,
      dest: master,
    });
    this.#tone(ctx, {
      type: "square",
      freq: 2637.0,
      start: now,
      duration: 0.032,
      peak: 0.22,
      dest: master,
    });

    // Second urgent higher pip 55ms later
    this.#tone(ctx, {
      type: "triangle",
      freq: 1760.0,
      endFreq: 1864.7,
      start: now + 0.052,
      duration: 0.09,
      peak: 1.0,
      dest: master,
    });
    this.#tone(ctx, {
      type: "sine",
      freq: 3520.0,
      start: now + 0.052,
      duration: 0.065,
      peak: 0.28,
      dest: master,
    });
  }

  // Satisfying crisp metallic "CHING!" hit confirmation
  #playHitConfirm(ctx, now, level) {
    const master = ctx.createGain();
    master.gain.setValueAtTime(level * 0.48, now);
    master.connect(ctx.destination);

    // Punchy transient click
    this.#tone(ctx, {
      type: "square",
      freq: 987.8,
      endFreq: 1975.5,
      start: now,
      duration: 0.04,
      peak: 0.45,
      dest: master,
    });
    // Shimmering fifth + octave bell chord
    this.#tone(ctx, {
      type: "triangle",
      freq: 1046.5,
      start: now,
      duration: 0.16,
      peak: 0.85,
      dest: master,
    });
    this.#tone(ctx, {
      type: "sine",
      freq: 1567.98,
      start: now + 0.015,
      duration: 0.21,
      peak: 0.72,
      dest: master,
    });
    this.#tone(ctx, {
      type: "sine",
      freq: 2093.0,
      start: now + 0.025,
      duration: 0.24,
      peak: 0.45,
      dest: master,
    });
  }

  // Gritty low Dreamcast QTE fail buzzer ("BZZT-DUN")
  #playFailBuzzer(ctx, now, level) {
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(920, now);
    filter.frequency.exponentialRampToValueAtTime(340, now + 0.34);

    const master = ctx.createGain();
    master.gain.setValueAtTime(level * 0.46, now);
    filter.connect(master);
    master.connect(ctx.destination);

    // First harsh buzz
    this.#tone(ctx, {
      type: "sawtooth",
      freq: 215,
      endFreq: 185,
      start: now,
      duration: 0.13,
      peak: 0.85,
      dest: filter,
    });
    this.#tone(ctx, {
      type: "square",
      freq: 152,
      endFreq: 138,
      start: now,
      duration: 0.13,
      peak: 0.55,
      dest: filter,
    });

    // Lower heavy drop note
    this.#tone(ctx, {
      type: "sawtooth",
      freq: 146,
      endFreq: 104,
      start: now + 0.11,
      duration: 0.24,
      peak: 0.9,
      dest: filter,
    });
    this.#tone(ctx, {
      type: "square",
      freq: 110,
      endFreq: 82,
      start: now + 0.11,
      duration: 0.24,
      peak: 0.5,
      dest: filter,
    });
  }

  // Brief triumphant shimmer on full sequence clear
  #playSequenceSuccess(ctx, now, level) {
    const master = ctx.createGain();
    master.gain.setValueAtTime(level * 0.4, now);
    master.connect(ctx.destination);

    const notes = [1046.5, 1318.5, 1567.98, 2093.0];
    notes.forEach((freq, idx) => {
      this.#tone(ctx, {
        type: "triangle",
        freq,
        start: now + idx * 0.045,
        duration: 0.22,
        peak: 0.65,
        dest: master,
      });
    });
  }
}
