// A standalone review playback transaction. Its inputs are presentation commands and
// subtitles only; it never executes Yarn, sends a choice, or commits state.
export class StoryCutsceneReviewRuntime {
  constructor({ presentation, dialogue, getStage, voiceLines, setActive, cover, setMusicPaused = () => {} }) {
    Object.assign(this, { presentation, dialogue, getStage, voiceLines, setActive, cover, setMusicPaused });
    this.active = null;
  }

  start(scene, options, replay = null) {
    const { review } = scene;
    const { signal, onComplete, onError } = options;
    signal.throwIfAborted();
    if (this.active) throw Error("Another Story preview is active.");
    const owner = { signal, onError, ready: false, pending: null, scene, options,
      elapsedSeconds: 0, paused: Boolean(replay?.paused), lineStarts: replay?.lineStarts ?? [], replay };
    this.presentation.begin({ area: review.area, reviewTransport: owner });
    const ready = new Promise((resolve, reject) => Object.assign(owner, { resolve, reject }));
    this.active = owner;
    this.setActive(true);
    if (replay) this.#setAudioPaused(true);
    const abort = () => this.finish(owner, signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    void (async () => {
      try {
        for (const [index, id] of review.sequenceIds.entries()) {
          signal.throwIfAborted();
          await this.command(id);
          signal.throwIfAborted();
          this.reveal(owner);
          if (owner.replay) await owner.replay.finished;
          const stageBeforeLines = this.getStage();
          const isFinalStage = index === review.sequenceIds.length - 1;
          const voiceIds = isFinalStage ? review.voiceIds ?? [] : [];
          const embeddedCues = isFinalStage && !voiceIds.length && Array.isArray(stageBeforeLines?.scene?.dialogueCues)
            ? stageBeforeLines.scene.dialogueCues
            : [];
          const entries = voiceIds.length
            ? voiceIds.map(voiceId => ({ voiceId, atSeconds: null }))
            : embeddedCues.map(cue => ({ voiceId: cue.voiceId, atSeconds: cue.atSeconds }));
          for (let lineIndex = replay?.lineIndex ?? 0; lineIndex < entries.length; lineIndex++) {
            const { voiceId, atSeconds } = entries[lineIndex];
            const cue = replay?.cue?.lineIndex === lineIndex ? replay.cue : null;
            if (atSeconds != null && !cue) {
              const waitSeconds = Math.max(0, atSeconds - (this.getStage()?.elapsed ?? 0));
              if (waitSeconds > 0) await this.wait(owner, waitSeconds);
            }
            const line = this.voiceLines?.[voiceId];
            if (!line) {
              if (voiceIds.length) throw Error(`No reviewed subtitle for ${voiceId}`);
              continue;
            }
            const previousEntry = lineIndex > 0 ? entries[lineIndex - 1] : null;
            const previousLine = previousEntry ? this.voiceLines?.[previousEntry.voiceId] : null;
            const previousSpeakerEntry = (previousLine?.metadata || []).find(
              value => typeof value === "string" && value.startsWith("speaker:"),
            );
            const previousSpeakerCode = previousSpeakerEntry
              ? previousSpeakerEntry.slice("speaker:".length).toUpperCase()
              : null;
            owner.currentLineIndex = lineIndex;
            owner.lineStarts[lineIndex] = cue?.lineStartSeconds ?? owner.elapsedSeconds;
            await this.wait(owner, 45, advance => this.dialogue.show(line, {
              onAdvance: advance,
              voiceStartSeconds: cue?.voiceSeconds,
              lineIndex,
              previousSpeakerCode,
              sceneKey: owner.scene.id,
            }));
          }
          owner.currentLineIndex = undefined;
          if (entries.length) this.dialogue.hide();
          const stage = this.getStage();
          const remaining = Math.max(0, (stage?.durationSeconds ?? 7) - (stage?.elapsed ?? 0));
          if (remaining > 0) await this.wait(owner, remaining);
          if (index + 1 < review.sequenceIds.length) {
            await this.command(id.replace(/\.start$/, ".finish"));
          }
        }
        owner.completing = true;
        await this.cover(signal);
        signal.throwIfAborted();
        const failure = this.finish(owner);
        if (failure) onError(failure);
        else onComplete();
      } catch (error) {
        if (signal.aborted || this.active !== owner) return;
        const failure = this.finish(owner, error);
        if (owner.ready) onError(failure);
      } finally {
        signal.removeEventListener("abort", abort);
      }
    })();
    return ready;
  }

  command(id) {
    return this.presentation.execute({
      name: "play_sequence",
      arguments: [{ type: "string", isStatic: true, value: id }],
    });
  }

  reveal(owner) {
    if (owner.ready || this.active !== owner) return;
    owner.ready = true;
    owner.resolve(true);
  }

  wait(owner, seconds, show = null) {
    owner.signal.throwIfAborted();
    return new Promise((resolve, reject) => {
      const pending = { seconds, reject, advance: () => {
        if (owner.pending !== pending) return;
        owner.pending = null;
        resolve();
      } };
      owner.pending = pending;
      try { show?.(pending.advance); }
      catch (error) { owner.pending = null; reject(error); }
    });
  }

  advance() {
    const owner = this.active;
    if (!owner) return false;
    if (!owner.replay) owner.pending?.advance();
    return true;
  }

  #voiceIdsForOwner(owner) {
    if (owner.scene.review.voiceIds?.length) return owner.scene.review.voiceIds;
    const cues = this.getStage()?.scene?.dialogueCues;
    return Array.isArray(cues) && cues.length ? cues.map(cue => cue.voiceId) : [];
  }

  transportState() {
    const owner = this.active;
    if (!owner) return { active: false };
    const enabled = owner.ready && !owner.replay && !owner.completing;
    const voiceIds = this.#voiceIdsForOwner(owner);
    const durationSeconds = voiceIds.length > 0
      ? undefined : this.getStage()?.durationSeconds;
    return {
      active: true, paused: owner.paused, seeking: Boolean(owner.replay),
      elapsedSeconds: owner.replay?.fromSeconds ?? owner.elapsedSeconds, durationSeconds,
      canPause: enabled, canSeekForward: enabled,
      canSeekBackward: enabled && owner.elapsedSeconds > 0 && owner.scene.review.sequenceIds.length === 1,
      forwardStep: voiceIds.length && this.dialogue.active ? "line" : undefined,
      backwardStep: owner.lineStarts.length ? "cue" : undefined,
    };
  }

  setPaused(paused) {
    const owner = this.active;
    if (!owner || !this.transportState().canPause) return false;
    owner.paused = Boolean(paused);
    this.#setAudioPaused(owner.paused);
    return true;
  }

  captureReviewCue() {
    const owner = this.active;
    const lineIndex = owner?.currentLineIndex;
    if (!Number.isInteger(lineIndex)) return undefined;
    const lineStartSeconds = owner.lineStarts[lineIndex];
    return {
      lineIndex, lineStartSeconds,
      voiceSeconds: this.dialogue.audio?.currentTime ?? owner.elapsedSeconds - lineStartSeconds,
    };
  }

  seekToReviewTime(seconds, cue) {
    const owner = this.active;
    const state = this.transportState();
    if (!state.canPause || !Number.isFinite(seconds) || seconds < 0
      || owner.scene.review.sequenceIds.length !== 1) return false;
    if (Math.abs(owner.elapsedSeconds - seconds) < 1 / 30) return true;
    const voiceIds = this.#voiceIdsForOwner(owner);
    const validCue = Number.isInteger(cue?.lineIndex) && cue.lineIndex >= 0
      && cue.lineIndex < voiceIds.length
      && Number.isFinite(cue.lineStartSeconds) && cue.lineStartSeconds >= 0 && cue.lineStartSeconds <= seconds + 0.05
      && Number.isFinite(cue.voiceSeconds) && cue.voiceSeconds >= 0 && cue.voiceSeconds <= 45;
    const lineIndex = validCue ? cue.lineIndex : Math.max(0, owner.lineStarts.findLastIndex(start => start <= seconds));
    return this.restartAt(owner, seconds, lineIndex, validCue ? cue : null);
  }

  #setAudioPaused(paused) {
    this.dialogue.setPaused?.(paused);
    this.setMusicPaused(paused);
    const stage = this.getStage();
    for (const audio of [stage?.voiceAudio, ...(stage?.soundCueAudio || [])]) {
      if (!audio || audio.ended) continue;
      if (paused) audio.pause?.();
      else Promise.resolve(audio.play?.()).catch(() => {});
    }
  }

  seekBySeconds(seconds) {
    const owner = this.active;
    const state = this.transportState();
    if (!owner || !Number.isFinite(seconds) || !seconds) return false;
    if (seconds > 0) {
      if (!state.canSeekForward) return false;
      // Spoken sections have media-paced line boundaries, not fixed cue
      // durations. Forward review navigation advances to the next line.
      if (this.#voiceIdsForOwner(owner).length && this.dialogue.active) return this.advance();
      let remaining = seconds;
      while (this.active === owner && remaining > 0) {
        const step = Math.min(remaining, 0.25);
        if (!this.#updateOwner(owner, step)) return false;
        remaining -= step;
      }
      return true;
    }
    if (!state.canSeekBackward) return false;
    const requested = Math.max(0, owner.elapsedSeconds + seconds);
    const lineIndex = owner.lineStarts.findLastIndex(start => start <= requested);
    // Rewind a spoken scene to the preceding cue so its clipped/recovered
    // voice, facial binding and subtitle remain synchronized.
    return this.restartAt(owner, lineIndex >= 0 ? owner.lineStarts[lineIndex] : requested, Math.max(0, lineIndex));
  }

  restartAt(owner, targetSeconds, lineIndex, cue = null) {
    const replay = {
      targetSeconds, cue,
      fromSeconds: owner.elapsedSeconds, paused: owner.paused,
      lineIndex, lineStarts: owner.lineStarts.slice(0, lineIndex),
    };
    replay.finished = new Promise((resolve, reject) => Object.assign(replay, { resolve, reject }));
    void replay.finished.catch(() => {});
    this.finish(owner, new DOMException("Review rewind", "AbortError"));
    try {
      void this.start(owner.scene, owner.options, replay).catch(error => replay.reject(error));
    } catch (error) {
      owner.onError(error);
      return false;
    }
    return replay.finished.then(() => true, () => false);
  }

  update(deltaSeconds) {
    const owner = this.active;
    if (!owner || (owner.paused && !owner.replay)) return;
    this.#updateOwner(owner, deltaSeconds);
  }

  #updateOwner(owner, deltaSeconds) {
    try {
      let stage = this.getStage();
      if (owner.replay && stage?.actorsBegun) {
        let frames = 0;
        while (owner.elapsedSeconds + 1e-6 < owner.replay.targetSeconds && frames++ < 60) {
          const step = Math.min(1 / 30, owner.replay.targetSeconds - owner.elapsedSeconds);
          if (!this.presentation.update(step)) throw Error("Story preview stopped updating.");
          owner.elapsedSeconds += step;
        }
        if (owner.elapsedSeconds + 1e-6 >= owner.replay.targetSeconds) {
          const replay = owner.replay;
          owner.replay = null;
          this.#setAudioPaused(owner.paused);
          replay.resolve();
        }
        this.reveal(owner);
        return true;
      }
      if (!this.presentation.update(deltaSeconds)) throw Error("Story preview stopped updating.");
      // Advance dialogue lip-sync and voice presentation alongside the stage.
      this.dialogue.update?.(deltaSeconds);
      stage = this.getStage();
      if (stage?.lastCameraPose || (stage?.scene.useGameplayCamera && stage.actorsBegun)) {
        this.reveal(owner);
      }
      if (owner.ready && !owner.replay) owner.elapsedSeconds += Math.max(0, deltaSeconds);
      if (owner.pending && (owner.pending.seconds -= deltaSeconds) <= 0) owner.pending.advance();
      return true;
    } catch (error) {
      const failure = this.finish(owner, error);
      if (owner.ready) owner.onError(failure);
      return false;
    }
  }

  finish(owner, error = null) {
    if (this.active !== owner) return error;
    this.active = null;
    const { pending } = owner;
    owner.pending = null;
    const errors = error ? [error] : [];
    for (const cleanup of [
      () => this.dialogue.hide(),
      () => this.presentation.rollback("local-cutscene-review"),
      () => this.#setAudioPaused(false),
      () => this.setActive(false),
    ]) {
      try { cleanup(); } catch (failure) { errors.push(failure); }
    }
    const failure = errors.length > 1 ? new AggregateError(errors, errors[0].message) : errors[0];
    if (failure) {
      owner.reject(failure);
      pending?.reject(failure);
      owner.replay?.reject(failure);
    }
    return failure;
  }
}
