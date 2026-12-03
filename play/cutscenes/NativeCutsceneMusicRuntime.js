export class NativeCutsceneMusicRuntime {
  constructor(definition, controls, { getFrame = () => 0 } = {}) {
    this.cues = definition?.cues || [];
    this.packageCue = this.cues.find(value => value.startActivity === true && value.activitySlot == null);
    this.gain = definition?.gain ?? 1;
    this.controls = controls;
    this.getFrame = typeof getFrame === "function" ? getFrame : () => 0;
    this.trackId = null;
    this.activeCue = null;
    this.trackStartFrame = 0;
    this.owner = {};
    this.retainers = new Set();
  }

  beginActivity(activity) {
    const slot = activity?.slot;
    const cue = this.cues.find(value => value.activitySlot != null && value.activitySlot === slot)
      || this.packageCue;
    return this.#beginCue(cue);
  }

  beginNamedCue(name) {
    const cue = this.cues.find(value => value.nativeName === name);
    return this.#beginCue(cue);
  }

  endActivity({ programActive = false } = {}) {
    // An activity slot is a start trigger, not the soundtrack's lifetime.
    // OP00's OPEN1/OPEN2 span several AUTHs; releasing on their triggering
    // activity truncated 82/249-second tracks to 28/27 seconds. A new cue can
    // replace the track; program completion/cancellation releases ownership.
    if (programActive) return;
    this.reset();
  }

  setPaused(paused) {
    this.controls.setPlaybackPaused(Boolean(paused));
    return true;
  }

  syncSeek(seekStartFrame, seekStartTrackId, currentFrame) {
    if (!this.trackId) return false;
    const frame = Number.isFinite(currentFrame) ? currentFrame : this.getFrame();
    if (typeof this.controls.seekTemporaryToSeconds === "function") {
      const targetSeconds = Math.max(0, (frame - this.trackStartFrame) / 30);
      return this.controls.seekTemporaryToSeconds(targetSeconds);
    }
    const deltaSeconds = Math.max(
      0,
      (frame - (this.trackId === seekStartTrackId ? seekStartFrame : this.trackStartFrame)) / 30,
    );
    return this.controls.seekTemporaryBySeconds?.(deltaSeconds) ?? false;
  }

  stop() {
    if (!this.trackId) return false;
    const stopped = this.controls.stopTemporaryTrack(this.trackId, this.owner);
    this.trackId = null;
    this.activeCue = null;
    this.trackStartFrame = 0;
    return stopped;
  }

  reset() {
    if (this.retainers.size) { this.setPaused(false); return false; }
    this.stop();
    this.setPaused(false);
    return true;
  }

  retain(owner) {
    if (!owner || this.retainers.has(owner)) throw new Error("Invalid cutscene music owner");
    this.retainers.add(owner);
    let released = false;
    return () => {
      if (released) return false;
      released = true;
      if (!this.retainers.delete(owner)) return false;
      if (!this.retainers.size) this.reset();
      return true;
    };
  }

  clear() {
    this.retainers.clear();
    return this.reset();
  }

  #beginCue(cue) {
    if (!cue) return false;
    if (cue === this.activeCue && cue === this.packageCue
      && (this.controls.ownsTemporaryTrack?.(this.trackId, this.owner) ?? true)) return true;
    this.stop();
    const started = this.controls.playTemporaryTrack(cue.trackId, {
      gain: this.gain,
      loop: Boolean(cue.loop),
    }, this.owner);
    if (started) {
      this.trackId = cue.trackId;
      this.activeCue = cue;
      this.trackStartFrame = this.getFrame();
    }
    return started;
  }
}

export function createNativeCutsceneMusicRuntime(definition, controls, options) {
  return new NativeCutsceneMusicRuntime(definition, controls, options);
}
