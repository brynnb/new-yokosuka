import { evaluateAuthCamera } from "../../src/AuthCamera.js";
import { evaluateAuthActor } from "../../src/AuthMovement.js";

const AUTH_FRAMES_PER_SECOND = 30;
const AUTH_MOTION_BLEND_FRAMES = 6;
const AUTH_CAMERA_CUT_DISTANCE = 0.35;
const AUTH_ACTOR_TELEPORT_DISTANCE = 0.15;
const AUTH_ACTOR_TELEPORT_YAW_DEGREES = 15;

function angularDeltaDegrees(a, b) {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  let diff = ((b - a) % 360 + 540) % 360 - 180;
  return Math.abs(diff);
}

function didShotOrActorCut(active, actorTag, frameNumber) {
  if (!Number.isInteger(frameNumber) || frameNumber <= 0) return false;
  const tPrev = Math.fround((frameNumber - 1) / AUTH_FRAMES_PER_SECOND);
  const tCurr = Math.fround(frameNumber / AUTH_FRAMES_PER_SECOND);
  if (active.cameraTrack) {
    const prevCam = evaluateAuthCamera(active.cameraTrack, tPrev);
    const currCam = evaluateAuthCamera(active.cameraTrack, tCurr);
    const camPosJump = Math.hypot(
      currCam.positionX - prevCam.positionX,
      currCam.positionY - prevCam.positionY,
      currCam.positionZ - prevCam.positionZ,
    );
    const camTargetJump = Math.hypot(
      currCam.targetX - prevCam.targetX,
      currCam.targetY - prevCam.targetY,
      currCam.targetZ - prevCam.targetZ,
    );
    if (
      camPosJump > AUTH_CAMERA_CUT_DISTANCE
      || camTargetJump > AUTH_CAMERA_CUT_DISTANCE
    ) {
      return true;
    }
  }
  const movement = active.movementByActor.get(actorTag);
  if (movement) {
    const prevPose = evaluateAuthActor(movement, tPrev);
    const currPose = evaluateAuthActor(movement, tCurr);
    const actorJump = Math.hypot(
      currPose.x - prevPose.x,
      currPose.y - prevPose.y,
      currPose.z - prevPose.z,
    );
    if (
      actorJump > AUTH_ACTOR_TELEPORT_DISTANCE
      || angularDeltaDegrees(prevPose.rotationY, currPose.rotationY)
        > AUTH_ACTOR_TELEPORT_YAW_DEGREES
    ) {
      return true;
    }
  }
  return false;
}

function requireAdapter(adapter, methods, label) {
  for (const method of methods) {
    if (typeof adapter?.[method] !== "function") {
      throw new TypeError(`AUTH presentation requires ${label}.${method}`);
    }
  }
  return adapter;
}

function accepted(value, label) {
  if (value !== true || value?.then) {
    throw new Error(`AUTH presentation ${label} was rejected`);
  }
}

function orderedFrames(frames, expectedFrame) {
  if (!Array.isArray(frames)) {
    throw new TypeError("AUTH presentation frames must be an array");
  }
  for (const frame of frames) {
    if (frame?.frame !== expectedFrame || !Array.isArray(frame.commands)) {
      throw new Error(`AUTH presentation received an invalid frame ${expectedFrame}`);
    }
  }
  return frames;
}

export class NativeAseqPresentationRuntime {
  constructor({
    actors,
    camera,
    audio,
    faces = null,
    hands = null,
    actorLookPoints = null,
    secondaryMotion = null,
    cloth = null,
    nodeMotion = null,
    screenFade = null,
    mapLayers = null,
    onMotionSoundCue = null,
  } = {}) {
    this.screenFade = screenFade || null;
    this.mapLayers = mapLayers || null;
    this.onMotionSoundCue = typeof onMotionSoundCue === "function"
      ? onMotionSoundCue
      : null;
    this.actors = requireAdapter(
      actors,
      ["begin", "applyTransform", "applyMotion", "end"],
      "actors",
    );
    this.camera = requireAdapter(camera, ["begin", "apply", "end"], "camera");
    this.audio = requireAdapter(audio, ["begin", "play", "end"], "audio");
    this.faces = faces
      ? requireAdapter(faces, ["prepare", "begin", "play", "apply", "end"], "faces")
      : null;
    this.hands = hands
      ? requireAdapter(hands, ["prepare", "begin", "play", "apply", "end"], "hands")
      : null;
    this.actorLookPoints = actorLookPoints
      ? requireAdapter(actorLookPoints, ["begin", "play", "end"], "actor look points")
      : null;
    this.secondaryMotion = secondaryMotion
      ? requireAdapter(
          secondaryMotion,
          ["begin", "apply", "end"],
          "secondary motion",
        )
      : null;
    this.cloth = cloth
      ? requireAdapter(cloth, ["begin", "apply", "end"], "cloth")
      : null;
    this.nodeMotion = nodeMotion
      ? requireAdapter(nodeMotion, ["prepare", "begin", "apply", "end"], "node motion")
      : null;
    this.active = null;
    this.audioOwner = null;
    this.programOwner = null;
    this.faceProgramOwner = null;
  }

  async prepareActors(detail, { signal } = {}) {
    signal?.throwIfAborted();
    if (this.actors.prepare) {
      accepted(await this.actors.prepare(detail.actors, { signal }), "actor preparation");
    }
    signal?.throwIfAborted();
    return true;
  }

  async prepare(detail) {
    // Rollback must not race a sibling that is still creating scene resources.
    // Include synchronous adapter failures in the same settlement boundary.
    const results = await Promise.allSettled([
      () => this.faces ? this.faces.prepare(detail) : true,
      () => this.hands ? this.hands.prepare(detail) : true,
      () => this.cloth?.prepare ? this.cloth.prepare(detail) : true,
      () => this.nodeMotion ? this.nodeMotion.prepare(detail) : true,
    ].map(prepare => Promise.resolve().then(prepare)));
    const failed = results.find(result => result.status === "rejected");
    if (failed) throw failed.reason;
    const [facesPrepared, handsPrepared, clothPrepared, nodeMotionPrepared] = results.map(
      result => result.value,
    );
    if (facesPrepared !== true) throw new Error("AUTH face preparation was rejected");
    if (handsPrepared !== true) throw new Error("AUTH hand preparation was rejected");
    if (clothPrepared !== true) throw new Error("AUTH cloth preparation was rejected");
    if (nodeMotionPrepared !== true) throw new Error("AUTH node-motion preparation was rejected");
    return true;
  }

  reset() {
    if (this.active) return false;
    if (
      typeof this.actors.resetPresentationState === "function"
      && this.actors.resetPresentationState() !== true
    ) {
      return false;
    }
    if (typeof this.faces?.reset === "function" && this.faces.reset() !== true) {
      return false;
    }
    if (typeof this.hands?.reset === "function" && this.hands.reset() !== true) {
      return false;
    }
    if (
      typeof this.actorLookPoints?.reset === "function"
      && this.actorLookPoints.reset() !== true
    ) return false;
    if (
      typeof this.secondaryMotion?.reset === "function"
      && this.secondaryMotion.reset() !== true
    ) {
      return false;
    }
    if (typeof this.cloth?.reset === "function" && this.cloth.reset() !== true) {
      return false;
    }
    if (typeof this.nodeMotion?.reset === "function" && this.nodeMotion.reset() !== true) {
      return false;
    }
    if (!this.programOwner) {
      if (this.audioOwner) {
        this.audio.end(this.audioOwner);
        this.audioOwner = null;
      } else {
        this.audio.voicePresentation?.hide?.();
      }
    }
    return true;
  }

  setPaused(owner, paused) {
    if (!this.audioOwner || (this.active?.owner !== owner && this.programOwner !== owner)) return false;
    if (typeof this.audio.setPaused !== "function") return true;
    return this.audio.setPaused(this.audioOwner, paused) === true;
  }

  setSeeking(seeking) {
    return this.audioOwner ? this.audio.setSeeking(this.audioOwner, seeking) : true;
  }

  beginProgram(owner, options = {}) {
    if (this.programOwner || this.audioOwner) throw new Error("AUTH audio program is already owned");
    let cameraBegun = false;
    let nodeMotionBegun = false;
    let facesBegun = false;
    try {
      accepted(this.audio.begin(owner), "program audio ownership");
      this.audioOwner = owner;
      this.programOwner = owner;
      if (typeof this.camera.beginProgram === "function") {
        accepted(this.camera.beginProgram(owner, options), "camera program ownership");
        cameraBegun = true;
      }
      if (this.nodeMotion?.beginProgram) {
        accepted(this.nodeMotion.beginProgram(owner), "node-motion program ownership");
        nodeMotionBegun = true;
      }
      if (options.continuousActivities && this.faces?.beginProgram) {
        accepted(
          this.faces.beginProgram(owner, options.actorTags || []),
          "face program ownership",
        );
        facesBegun = true;
        this.faceProgramOwner = owner;
      }
      return true;
    } catch (error) {
      if (facesBegun) {
        this.faces.endProgram(owner);
        this.faceProgramOwner = null;
      }
      if (nodeMotionBegun) this.nodeMotion.endProgram(owner);
      if (cameraBegun) this.camera.endProgram(owner);
      if (this.audioOwner === owner) this.audio.end(owner);
      this.audioOwner = null;
      this.programOwner = null;
      throw error;
    }
  }

  async prepareProgramAssets() {
    if (!this.nodeMotion?.prepare) return true;
    await this.nodeMotion.prepare();
    return true;
  }

  applyNodeMotionResource(owner, detail) {
    if (!this.nodeMotion?.applyResource) return false;
    return this.nodeMotion.applyResource(owner, detail) === true;
  }

  endProgram(owner) {
    if (this.programOwner !== owner || this.active) return false;
    const errors = [];
    try {
      accepted(this.audio.end(owner), "program audio cleanup");
    } catch (error) { errors.push(error); }
    this.audioOwner = null;
    this.programOwner = null;
    if (this.faceProgramOwner === owner && this.faces?.endProgram) {
      try {
        accepted(this.faces.endProgram(owner), "face program cleanup");
        this.faceProgramOwner = null;
      } catch (error) {
        errors.push(error);
      }
    }
    if (this.nodeMotion?.endProgram) {
      try {
        accepted(this.nodeMotion.endProgram(owner), "node-motion program cleanup");
      } catch (error) {
        errors.push(error);
      }
    }
    if (typeof this.camera.endProgram === "function") {
      try {
        accepted(this.camera.endProgram(owner), "camera program cleanup");
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length > 0) {
      throw new AggregateError(errors, "AUTH program presentation cleanup failed");
    }
    return true;
  }

  beginActivity(detail) {
    if (this.active) throw new Error("an AUTH presentation is already active");
    const owner = Object.freeze({
      kind: "native-aseq-presentation",
      activityId: String(detail?.activityId || ""),
    });
    if (!owner.activityId || !Array.isArray(detail?.actors)) {
      throw new TypeError("AUTH presentation requires an activity and actors");
    }
    const active = {
      owner,
      currentFrame: 0,
      cameraTrack: null,
      movementByActor: new Map(),
      motionByActor: new Map(),
      actorsBegun: false,
      secondaryMotionBegun: false,
      clothBegun: false,
      nodeMotionBegun: false,
      handsBegun: false,
      actorLookPointsBegun: false,
      pendingLookPoints: [],
      facesBegun: false,
      cameraBegun: false,
      audioBegun: false,
      screenFadeTransition: null,
      screenFadeActive: false,
      savedMapLayers: new Map(),
    };
    try {
      accepted(this.actors.begin(owner, detail.actors), "actor ownership");
      active.actorsBegun = true;
      // A native AUTH may animate an invisible reference actor. Actor presence
      // in the resource is not itself a request to show that actor.
      for (const actorTag of detail.hiddenActors || []) {
        if (!detail.actors.includes(actorTag)) throw new Error(`Hidden AUTH actor ${actorTag} is outside this activity`);
        const actor = this.actors.activeActor(actorTag);
        if (!actor?.root) throw new Error(`Hidden AUTH actor ${actorTag} is unavailable`);
        actor.root.setEnabled(false);
      }
      if (this.secondaryMotion) {
        accepted(
          this.secondaryMotion.begin(owner, detail.actors),
          "secondary-motion ownership",
        );
        active.secondaryMotionBegun = true;
      }
      if (this.cloth) {
        accepted(
          this.cloth.begin(owner, detail.actors, { slot: detail.slot }),
          "cloth ownership",
        );
        active.clothBegun = true;
      }
      if (this.nodeMotion) {
        accepted(this.nodeMotion.begin(owner, detail.actors, detail), "node-motion ownership");
        active.nodeMotionBegun = true;
      }
      if (this.hands) {
        accepted(this.hands.begin(owner, detail.actors), "hand ownership");
        active.handsBegun = true;
      }
      if (this.actorLookPoints) {
        accepted(this.actorLookPoints.begin(owner), "actor look-point ownership");
        active.actorLookPointsBegun = true;
      }
      if (this.faces) {
        accepted(this.faces.begin(owner, detail.actors), "face ownership");
        active.facesBegun = true;
      }
      accepted(this.camera.begin(owner), "camera ownership");
      active.cameraBegun = true;
      // A standalone activity is a session of one. Nested shots reuse the
      // enclosing program's session; their teardown never owns its sounds.
      if (!this.audioOwner) {
        accepted(this.audio.begin(owner), "audio ownership");
        this.audioOwner = owner;
        active.audioBegun = true;
      }
      this.active = active;
      this.#consume(active, orderedFrames(detail.initialFrames || [], 0));
      this.#consume(active, orderedFrames(detail.primedFrames || [], 1));
      this.#apply(active);
      return owner;
    } catch (error) {
      this.#cleanup(active, "begin-failed");
      this.active = null;
      throw error;
    }
  }

  advanceActivity(detail) {
    const active = this.active;
    if (
      !active
      || detail?.owner !== active.owner
      || detail?.previousFrame !== active.currentFrame
      || detail?.currentFrame !== active.currentFrame + 1
    ) return false;
    this.audio.advanceFrame?.(this.audioOwner);
    this.#consume(
      active,
      orderedFrames(detail.frames || [], detail.currentFrame),
    );
    active.currentFrame = detail.currentFrame;
    this.#apply(active);
    return true;
  }

  endActivity(detail) {
    const active = this.active;
    if (!active || detail?.owner !== active.owner) return false;
    try {
      this.#cleanup(active, String(detail.reason || "stopped"));
    } finally {
      this.active = null;
    }
    return true;
  }

  #consume(active, frames) {
    for (const frame of frames) {
      for (const command of frame.commands) {
        if (command.name === "camera") {
          active.cameraTrack = command.camera;
          continue;
        }
        if (command.name === "move") {
          active.movementByActor.set(command.actorTag, command.movement);
          continue;
        }
        if (command.name === "motion") {
          const sampleFrameOffset = command.motion.sampleFrameOffset || 0;
          const hold = command.hold === true;
          const existing = active.motionByActor.get(command.actorTag);
          // Frame-1 motions are visually primed at synthetic frame 0 so the
          // first render never flashes a bind pose. When frame 1 arrives with
          // the same motion command, keep commandFrame at 0 instead of
          // resetting elapsedFrames and sampling startFrame - 1 twice.
          if (
            !command.presentationPrime
            && existing?.primedFromFrame === frame.frame
            && existing.sequence === command.motion.sequence
            && existing.startFrame === command.startFrame
            && existing.endFrame === command.endFrame
            && existing.sampleFrameOffset === sampleFrameOffset
            && existing.hold === hold
          ) {
            existing.primedFromFrame = null;
            continue;
          }
          let blendFrom = null;
          if (
            !command.presentationPrime
            && existing
            && !existing.hold
            && existing.sequence
            && existing.sequence !== command.motion.sequence
            && !didShotOrActorCut(active, command.actorTag, frame.frame)
          ) {
            const prevElapsed = Math.max(0, frame.frame - 1 - existing.commandFrame);
            const prevFrameCount = Math.max(0, existing.endFrame - existing.startFrame + 1);
            const clampedElapsed = prevFrameCount > 0
              ? Math.min(prevElapsed, prevFrameCount - 1)
              : prevElapsed;
            const prevRaw = existing.startFrame - 1 + clampedElapsed - existing.sampleFrameOffset;
            const prevDuration = existing.sequence?.durationFrames;
            const prevFrame = Number.isInteger(prevDuration) && prevDuration > 0
              ? Math.min(Math.max(0, prevRaw), prevDuration - 1)
              : Math.max(0, prevRaw);
            blendFrom = {
              sequence: existing.sequence,
              frame: prevFrame,
            };
          }
          active.motionByActor.set(command.actorTag, {
            sequence: command.motion.sequence,
            commandFrame: command.presentationPrime ? 0 : frame.frame,
            primedFromFrame: command.presentationPrime ? frame.frame : null,
            startFrame: command.startFrame,
            endFrame: command.endFrame,
            sampleFrameOffset,
            hold,
            blendFrom,
            lastSoundFrame: null,
          });
          continue;
        }
        if (command.name === "voice" || command.name === "sound") {
          accepted(this.audio.play(this.audioOwner, command), `${command.name} cue`);
          continue;
        }
        if (
          (
            command.name === "face-clip"
            || command.name === "face-record-param"
            || command.name === "face-gaze"
            || command.name === "face-controller"
          )
          && this.faces
        ) {
          accepted(
            this.faces.play(active.owner, command, { frame: frame.frame }),
            `${command.name} cue`,
          );
          continue;
        }
        if (command.name === "effect") {
          // AUTH type 4 is the native FACE/CLIP route at 0x0c154220. Its
          // resolved handler forwards the three authored halfwords to
          // CLIP: group, expression selector, and transition duration. A
          // package may deliberately have no verified detailed FACE surface
          // (OP02's MGR variant is one); it must still consume the authored
          // FACE/CLIP command rather than abort the whole cutscene.
          if (this.faces) {
            accepted(this.faces.play(active.owner, {
              name: "face-clip",
              actorTag: command.actorTag,
              clipGroup: command.effectType,
              selector: command.pattern,
              durationNativeTicks: Math.max(1, command.speed),
            }, { frame: frame.frame }), "AUTH FACE effect cue");
          }
          continue;
        }
        if (
          (
            command.name === "hand-pose"
            || command.name === "hand-motion"
            || command.name === "hand-motion-control"
            || command.name === "body-hand-pose"
            || command.name === "hand-component"
            || command.name === "detailed-hand-default"
          )
          && this.hands
        ) {
          accepted(
            this.hands.play(active.owner, command, { frame: frame.frame }),
            "hand pose cue",
          );
          continue;
        }
        if (command.name === "actor-look-point" && this.actorLookPoints) {
          active.pendingLookPoints.push(command);
          continue;
        }
        if (command.name === "screen-fade") {
          active.screenFadeTransition = {
            startFrame: frame.frame,
            durationNativeTicks: command.durationNativeTicks,
            start: command.endpoints[0],
            end: command.endpoints[1],
          };
          continue;
        }
        if (command.name === "map-layer") {
          if (this.mapLayers?.setScriptState) {
            if (!active.savedMapLayers.has(command.layer)) {
              active.savedMapLayers.set(command.layer, this.mapLayers.scriptState?.(command.layer));
            }
            this.mapLayers.setScriptState(command.layer, command.value);
          }
          continue;
        }
        throw new Error(`AUTH command ${command.name || "<unknown>"} is unsupported`);
      }
    }
  }

  #apply(active) {
    const time = Math.fround(active.currentFrame / AUTH_FRAMES_PER_SECOND);
    for (const [actorTag, movement] of active.movementByActor) {
      const pose = evaluateAuthActor(movement, time);
      accepted(
        this.actors.applyTransform(
          active.owner,
          actorTag,
          pose,
        ),
        `${actorTag} transform`,
      );
      // AMOV faceX/faceY/faceZ (kaoX/kaoY/kaoZ) record the actor's own
      // model-local head position (matching MOTN control 23, e.g. OISI in
      // bunkado-handguard SEQDATA1.AUTH), not a world-space gaze target.
      // Do not route them into the type-4 neck look-point controller.
    }
    for (const [actorTag, motion] of active.motionByActor) {
      const elapsedFrames = motion.hold ? 0 : active.currentFrame - motion.commandFrame;
      // Native motionCommand (0x0C15400E) installs startFrame - 1 on start,
      // counts down (endFrame - startFrame) updates, and holds endFrame - 1.
      // Single-frame holds (startFrame === endFrame) therefore render once,
      // and multi-frame clips render (endFrame - startFrame + 1) inclusive frames.
      const frameCount = Math.max(0, motion.endFrame - motion.startFrame + 1);
      if (elapsedFrames >= frameCount) {
        active.motionByActor.delete(actorTag);
        continue;
      }
      const rawFrame = motion.startFrame - 1 + elapsedFrames - motion.sampleFrameOffset;
      const durationFrames = motion.sequence?.durationFrames;
      const frame = Number.isInteger(durationFrames) && durationFrames > 0
        ? Math.min(Math.max(0, rawFrame), durationFrames - 1)
        : rawFrame;
      const motionPayload = {
        sequence: motion.sequence,
        frame,
      };
      if (
        motion.blendFrom
        && !motion.hold
        && elapsedFrames >= 0
        && elapsedFrames < AUTH_MOTION_BLEND_FRAMES
      ) {
        motionPayload.blendFrom = {
          sequence: motion.blendFrom.sequence,
          frame: motion.blendFrom.frame,
          alpha: (elapsedFrames + 1) / (AUTH_MOTION_BLEND_FRAMES + 1),
        };
      }
      accepted(
        this.actors.applyMotion(active.owner, actorTag, motionPayload),
        `${actorTag} motion`,
      );
      if (
        this.onMotionSoundCue
        && !motion.hold
        && motion.lastSoundFrame !== frame
      ) {
        motion.lastSoundFrame = frame;
        const surfaceCues = motion.sequence?.actionMetadata?.surfaceSoundCues;
        if (Array.isArray(surfaceCues) && surfaceCues.length > 0) {
          for (const cue of surfaceCues) {
            if (Math.round(cue.frame) === frame) {
              this.onMotionSoundCue({
                owner: active.owner,
                actorTag,
                frame,
                sequence: motion.sequence,
                cue,
              });
            }
          }
        }
      }
    }
    if (this.nodeMotion) {
      accepted(
        this.nodeMotion.apply(active.owner, active.currentFrame),
        "node-motion frame",
      );
    }
    for (const command of active.pendingLookPoints.splice(0)) {
      accepted(this.actorLookPoints.play(active.owner, command), "actor look-point cue");
      // Detailed eyes use the same target as the shared type-4 neck controller.
      if (this.faces) accepted(this.faces.play(active.owner, {
        name: "face-gaze", actorTag: command.actorTag,
        mode: command.target === null ? 0 : 2, durationNativeTicks: 1,
        target: command.target,
      }), "look-point eye gaze");
    }
    if (this.actorLookPoints?.apply) {
      accepted(this.actorLookPoints.apply(active.owner), "actor look-point frame");
    }
    if (this.faces) {
      accepted(
        this.faces.apply(active.owner, {
          frame: active.currentFrame,
          timeSeconds: time,
          voiceCues: this.audio.voiceCues?.() || new Map(),
        }),
        "face frame",
      );
    }
    if (this.hands) {
      accepted(
        this.hands.apply(active.owner, {
          frame: active.currentFrame,
          timeSeconds: time,
        }),
        "hand frame",
      );
    }
    // Native OSAG consumes the final animated attachment transforms. Run it
    // after body, FACE, and HAND presentation so a later surface integration
    // pass cannot overwrite the secondary node matrices in the same frame.
    if (this.secondaryMotion) {
      accepted(
        this.secondaryMotion.apply(active.owner, {
          frame: active.currentFrame,
          timeSeconds: time,
        }),
        "secondary-motion frame",
      );
    }
    // Native CLTH consumes the final animated/controller state and owns its
    // paired output vertices. It therefore runs after body attachments and
    // OSAG, but remains independent of camera presentation.
    if (this.cloth) {
      accepted(
        this.cloth.apply(active.owner, {
          frame: active.currentFrame,
          timeSeconds: time,
        }),
        "cloth frame",
      );
    }
    if (active.screenFadeTransition && this.screenFade?.present) {
      const tr = active.screenFadeTransition;
      const elapsedTicks = Math.max(0, (active.currentFrame - tr.startFrame) * 2);
      const t = tr.durationNativeTicks > 0
        ? Math.min(1, elapsedTicks / tr.durationNativeTicks)
        : 1;
      const lerpByte = (a, b) => Math.max(0, Math.min(255, Math.round(a + (b - a) * t)));
      const alpha = lerpByte(tr.start[0], tr.end[0]);
      const rgb = [
        lerpByte(tr.start[1], tr.end[1]),
        lerpByte(tr.start[2], tr.end[2]),
        lerpByte(tr.start[3], tr.end[3]),
      ];
      this.screenFade.present(active.owner, alpha, rgb);
      active.screenFadeActive = true;
    }
    if (active.cameraTrack) {
      accepted(
        this.camera.apply(
          active.owner,
          evaluateAuthCamera(active.cameraTrack, time),
          { frame: active.currentFrame },
        ),
        "camera frame",
      );
    }
  }

  #cleanup(active, reason) {
    const errors = [];
    if (active.screenFadeActive) {
      // Cutscene program and story fade adapters expose clear(owner); accept
      // release(owner) too so standalone AUTH fades never leak storyFadeOwner.
      const clearScreenFade = this.screenFade?.clear || this.screenFade?.release;
      if (typeof clearScreenFade === "function") {
        try {
          clearScreenFade.call(this.screenFade, active.owner);
        } catch (error) {
          errors.push(error);
        }
      }
      active.screenFadeActive = false;
    }
    if (active.savedMapLayers?.size && this.mapLayers) {
      for (const [layer, previous] of active.savedMapLayers) {
        try {
          if (typeof this.mapLayers.restoreScriptState === "function") {
            // WorldMapLayerState.scriptState() returns a { present, value }
            // snapshot; restoreScriptState deletes overrides that were absent.
            this.mapLayers.restoreScriptState(layer, previous);
          } else if (typeof this.mapLayers.setScriptState === "function") {
            const restored = previous && typeof previous === "object"
              ? previous.value
              : previous;
            this.mapLayers.setScriptState(layer, restored ?? 0);
          }
        } catch (error) {
          errors.push(error);
        }
      }
      active.savedMapLayers.clear();
    }
    if (active.audioBegun) {
      try {
        accepted(this.audio.end(active.owner, reason), "audio cleanup");
        this.audioOwner = null;
      } catch (error) {
        errors.push(error);
      }
    } else if (reason !== "complete" && this.audioOwner) {
      try {
        this.audio.play(this.audioOwner, {
          name: "voice",
          audio: { kind: "voice", silent: true, stop: true },
        });
      } catch (error) {
        errors.push(error);
      }
    }
    if (active.cameraBegun) {
      try {
        accepted(this.camera.end(active.owner, reason), "camera cleanup");
      } catch (error) {
        errors.push(error);
      }
    }
    if (active.facesBegun) {
      try {
        accepted(this.faces.end(active.owner, reason), "face cleanup");
      } catch (error) {
        errors.push(error);
      }
    }
    if (active.actorLookPointsBegun) {
      try {
        accepted(
          this.actorLookPoints.end(active.owner, reason),
          "actor look-point cleanup",
        );
      } catch (error) {
        errors.push(error);
      }
    }
    if (active.handsBegun) {
      try {
        accepted(this.hands.end(active.owner, reason), "hand cleanup");
      } catch (error) {
        errors.push(error);
      }
    }
    // Cloth is acquired after secondary motion and must release its activity
    // state before the matrices it consumed are restored.
    if (active.clothBegun) {
      try {
        accepted(this.cloth.end(active.owner, reason), "cloth cleanup");
      } catch (error) {
        errors.push(error);
      }
    }
    if (active.nodeMotionBegun) {
      try {
        accepted(this.nodeMotion.end(active.owner, reason), "node-motion cleanup");
      } catch (error) {
        errors.push(error);
      }
    }
    if (active.secondaryMotionBegun) {
      try {
        accepted(
          this.secondaryMotion.end(active.owner, reason),
          "secondary-motion cleanup",
        );
      } catch (error) {
        errors.push(error);
      }
    }
    if (active.actorsBegun) {
      try {
        accepted(this.actors.end(active.owner, reason), "actor cleanup");
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length > 0) throw new AggregateError(errors, "AUTH cleanup failed");
  }
}

export function createNativeAseqPresentationRuntime(options) {
  return new NativeAseqPresentationRuntime(options);
}
