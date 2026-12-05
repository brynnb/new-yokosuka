import * as BABYLON from "@babylonjs/core";
import { evaluateAuthCamera, parseAuthCamera } from "../../src/AuthCamera.js";
import { evaluateAuthActor, parseAuthMovement } from "../../src/AuthMovement.js";
import {
  applyAuthMotionSubstitutions,
  parseAuthSequence,
} from "../../src/AuthSequence.js";
import { parseAuthStrings } from "../../src/AuthStrings.js";
import { readAuthTag } from "../../src/AuthTrack.js";
import { Mt5Loader } from "../../src/Mt5Loader.js";
import {
  mt7BrowserVector,
  mt7SourceRotationQuaternion,
} from "../../src/Mt7Loader.js";
import {
  parseShenmue2AuthContainer,
  parseShenmue2PksAsync,
  parseShenmue2PksAuthAsync,
} from "../../src/Shenmue2AuthContainer.js";
import {
  createShenmue2CutsceneMotionBank,
  evaluateShenmue2CutscenePose,
  resolveShenmue2CutsceneMotionId,
} from "../../src/Shenmue2CutsceneMotionAdapter.js";
import { resolveShenmue2NativeMotionId } from "../../src/Shenmue2MotLoader.js";
import {
  applyShenmue2Mt7MotionPose,
  evaluateShenmue2Mt7ControllerPose,
} from "../characters/Shenmue2ScheduledActorMotionRuntime.js";
import { scheduledMt7HumanoidMotionNodes } from "../characters/ScheduledActorRuntime.js";
import { prependAuthoredActivityLeadIn } from "../events/AuthoredActivityLeadIn.js";
import {
  enrichNativeAseqActivityFrames,
  validateNativeAseqActivityMetadata,
} from "../events/NativeAseqActivityCommands.js";
import { NativeAseqAudioCatalog } from "../events/NativeAseqAudioCatalog.js";
import {
  createNativeAseqPresentationRuntime,
} from "../events/NativeAseqPresentationRuntime.js";

const AUTH_FRAMES_PER_SECOND = 30;
const AUTH_MOTION_BLEND_FRAMES = 6;
const AUTH_CAMERA_CUT_DISTANCE = 0.35;
const AUTH_ACTOR_TELEPORT_DISTANCE = 0.15;
const AUTH_ACTOR_TELEPORT_YAW_DEGREES = 15;

export const SHENMUE2_ACTIVITY_MANIFEST_SCHEMAS = Object.freeze([
  "new-yokosuka-aseq-activity-pack-v1",
  "new-yokosuka-s2-aseq-activity-pack-v1",
  "new-yokosuka-shenmue2-story-pack-v1",
]);

function normalizedTag(value) {
  return String(value || "").trim().toLowerCase();
}

/**
 * Returns true when a cutscene package definition is tagged for Shenmue II
 * (e.g. `game === "s2"` or `motionFormat === "s2-mot"`). All untagged S1
 * definitions return false so S1 playback stays 100% unchanged.
 */
export function isShenmue2CutscenePackage(definition) {
  if (!definition || typeof definition !== "object") return false;
  const game = normalizedTag(
    definition.game
      ?? definition.playback?.game
      ?? definition.playback?.manifest?.game,
  );
  if (game === "s2" || game === "shenmue2") return true;

  const motionFormat = normalizedTag(
    definition.motionFormat
      ?? definition.playback?.motionFormat
      ?? definition.playback?.manifest?.motionFormat,
  );
  if (motionFormat === "s2-mot" || motionFormat === "shenmue2-mot") return true;

  const containerFormat = normalizedTag(
    definition.containerFormat
      ?? definition.playback?.containerFormat
      ?? definition.playback?.manifest?.containerFormat,
  );
  if (containerFormat === "s2-pks" || containerFormat === "s2-auth") return true;

  return definition.playback?.manifest?.schema === "new-yokosuka-s2-aseq-activity-pack-v1";
}

function byteView(input, label) {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  throw new TypeError(`${label} loader result must be binary data`);
}

function isGzipBytes(bytes) {
  return bytes.byteLength >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

function leadingTag(bytes) {
  if (bytes.byteLength < 4) return "";
  return readAuthTag(
    new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    0,
  );
}

function selectAuthScene(container, sceneTag) {
  if (sceneTag) return container.scene(sceneTag, { required: true });
  if (container.scenes.length === 1) return container.scenes[0];
  throw new Error(
    `Shenmue II AUTH container has ${container.scenes.length} scenes; sceneTag is required.`,
  );
}

/**
 * Unwraps a Shenmue II cutscene container (raw/gzip PKS archive, AUTHOR.AUTH
 * container, or standalone TRCK slice) into its TRCK bytes and sibling AUVW.
 */
export async function unwrapShenmue2CutsceneTrack(
  input,
  { sceneTag = null, gunzip } = {},
) {
  const bytes = byteView(input, "Shenmue II cutscene asset");
  const tag = leadingTag(bytes);
  if (isGzipBytes(bytes) || tag === "PAKS") {
    const parsed = await parseShenmue2PksAuthAsync(bytes, { gunzip });
    const scene = selectAuthScene(parsed, sceneTag);
    return {
      containerKind: "pks",
      pks: parsed.pks,
      authEntry: parsed.authEntry,
      sceneTag: scene.tag,
      trck: scene.trck,
      auvw: scene.auvw,
    };
  }
  if (tag === "AUTH") {
    const container = parseShenmue2AuthContainer(bytes);
    const scene = selectAuthScene(container, sceneTag);
    return {
      containerKind: "auth",
      pks: null,
      authEntry: null,
      sceneTag: scene.tag,
      trck: scene.trck,
      auvw: scene.auvw,
    };
  }
  if (tag === "TRCK") {
    return {
      containerKind: "trck",
      pks: null,
      authEntry: null,
      sceneTag: sceneTag || null,
      trck: bytes,
      auvw: null,
    };
  }
  throw new Error(
    `Unsupported Shenmue II cutscene container header "${tag || "<empty>"}".`,
  );
}

/**
 * Computes the sampled local frame for an ASEQ v7 motion command at
 * `currentFrame`, applying float32 `playbackRate` scaling and TMNM loop wrap.
 */
export function computeShenmue2MotionFrame(motion, currentFrame) {
  const playbackRate = Number.isFinite(motion?.playbackRate)
    ? motion.playbackRate
    : 1;
  const baseFrame = motion.startFrame > 0 ? motion.startFrame - 1 : 0;
  const endIndex = motion.endFrame > 0 ? motion.endFrame - 1 : 0;
  const spanFrames = Math.max(0, endIndex - baseFrame);
  const frameCount = spanFrames + 1;
  const elapsedTimelineFrames = motion.hold
    ? 0
    : Math.max(0, currentFrame - motion.commandFrame);
  const scaledElapsed = elapsedTimelineFrames * playbackRate;

  if (playbackRate > 0 && !motion.hold && scaledElapsed >= frameCount) {
    return {
      active: false,
      expired: true,
      frame: null,
      scaledElapsed,
      playbackRate,
    };
  }

  const sampleFrameOffset = motion.sampleFrameOffset || 0;
  const rawFrame = baseFrame + scaledElapsed - sampleFrameOffset;
  const sequence = motion.sequence;
  const durationFrames = sequence?.durationFrames;
  let frame;
  if (
    (sequence?.isTmnm || sequence?.kind === "tmnm")
    && sequence?.playbackKind === "loop"
    && Number.isInteger(durationFrames)
    && durationFrames > 0
  ) {
    frame = ((rawFrame % durationFrames) + durationFrames) % durationFrames;
  } else if (Number.isInteger(durationFrames) && durationFrames > 0) {
    frame = Math.min(Math.max(0, rawFrame), Math.max(0, durationFrames - 1));
  } else {
    frame = Math.max(0, rawFrame);
  }
  return {
    active: true,
    expired: false,
    frame,
    scaledElapsed,
    playbackRate,
  };
}

function collectMotionBanks(motionBanks) {
  const byBankId = new Map();
  const ordered = [];
  if (motionBanks instanceof Map) {
    for (const [key, value] of motionBanks.entries()) {
      if (!value) continue;
      const list = Array.isArray(value) ? value : [value];
      byBankId.set(key, list);
      ordered.push(...list);
    }
  } else if (Array.isArray(motionBanks)) {
    ordered.push(...motionBanks.filter(Boolean));
  } else if (motionBanks && typeof motionBanks === "object") {
    for (const [key, value] of Object.entries(motionBanks)) {
      if (!value) continue;
      const list = Array.isArray(value) ? value : [value];
      const numericKey = Number(key);
      byBankId.set(Number.isInteger(numericKey) ? numericKey : key, list);
      ordered.push(...list);
    }
  }
  return { byBankId, ordered };
}

function lookupSequenceInBank(bank, event) {
  if (!bank) return null;
  if (typeof bank.getSequenceByMotionId === "function") {
    const exact = bank.getSequenceByMotionId(event.motionId);
    if (exact) return exact;
  }
  if (typeof bank.resolveMotionId === "function") {
    const resolved = bank.resolveMotionId(event.motionId);
    if (resolved?.sequence) return resolved.sequence;
  }
  if (bank.isCutsceneBank) {
    const resolved = resolveShenmue2CutsceneMotionId(event.motionId, bank);
    if (resolved && bank.sequences?.[resolved.sequenceIndex]) {
      return bank.sequences[resolved.sequenceIndex];
    }
  }
  if (Number.isInteger(event.sequenceIndex)) {
    return bank.sequences?.find(
      candidate => candidate.index === event.sequenceIndex,
    ) || bank.sequences?.[event.sequenceIndex] || null;
  }
  return null;
}

/**
 * Resolves ASEQ v7 motion commands against loaded Shenmue II motion banks
 * (bank 0x7f cutscene banks including sub-bank bounds, shared S2 native banks,
 * and TMNM sequences embedded in .MOTN banks).
 */
export function resolveShenmue2AuthMotions(
  sequence,
  motionBanks,
  { nativeMotionBanks = null } = {},
) {
  const { byBankId, ordered } = collectMotionBanks(motionBanks);
  return (sequence?.motions || []).map((event) => {
    let matchedBank = null;
    let motion = null;

    const directCandidates = byBankId.get(event.motionBank) || [];
    for (const candidateBank of directCandidates) {
      const found = lookupSequenceInBank(candidateBank, event);
      if (found) {
        matchedBank = candidateBank;
        motion = found;
        break;
      }
    }

    if (!motion) {
      for (const candidateBank of ordered) {
        if (typeof candidateBank.getSequenceByMotionId !== "function") continue;
        const found = candidateBank.getSequenceByMotionId(event.motionId);
        if (found) {
          matchedBank = candidateBank;
          motion = found;
          break;
        }
      }
    }

    if (!motion && nativeMotionBanks) {
      const nativeResolved = resolveShenmue2NativeMotionId(event.motionId);
      if (nativeResolved) {
        const nativeBank = nativeMotionBanks instanceof Map
          ? nativeMotionBanks.get(nativeResolved.bank)
          : nativeMotionBanks[nativeResolved.bank];
        const found = nativeBank?.sequences?.[nativeResolved.sequenceIndex] || null;
        if (found) {
          matchedBank = nativeBank;
          motion = found;
        }
      }
    }

    const outsideClip = motion?.durationFrames > 0
      && !motion.isTmnm
      && event.startFrame > motion.durationFrames;
    const wholeClipWindow = outsideClip
      && event.endFrame - event.startFrame + 1 === motion.durationFrames;
    const playbackRate = Number.isFinite(event.playbackRate)
      ? event.playbackRate
      : 1;

    return {
      ...event,
      playbackRate,
      sequence: motion || null,
      motionName: motion?.name || null,
      motionKind: motion?.isTmnm || motion?.kind === "tmnm"
        ? "tmnm"
        : motion?.kind || (motion ? "compact" : null),
      motionDurationFrames: motion?.durationFrames ?? null,
      motionValid: motion?.valid === true && (!outsideClip || wholeClipWindow),
      motionPackageResolved: Boolean(matchedBank || directCandidates.length > 0),
      ...(wholeClipWindow ? { sampleFrameOffset: event.startFrame - 1 } : {}),
    };
  });
}

function mt5NodeWorldMatrices(nodes, poses) {
  const byAddress = new Map(nodes.map(node => [node.addr, node]));
  const poseByAddress = new Map(nodes.map((node, index) => [node.addr, poses[index]]));
  const world = new Map();
  const resolve = (node) => {
    if (world.has(node.addr)) return world.get(node.addr);
    const pose = poseByAddress.get(node.addr);
    const local = Mt5Loader.sourceTransformMatrix({
      ...node,
      scl: { x: pose.sx, y: pose.sy, z: pose.sz },
      rot: { x: pose.rx, y: pose.ry, z: pose.rz },
      pos: { x: pose.tx, y: pose.ty, z: pose.tz },
    });
    const parent = byAddress.get(node.parentAddr);
    const matrix = parent ? Mt5Loader.rowMultiply(local, resolve(parent)) : local;
    world.set(node.addr, matrix);
    return matrix;
  };
  for (const node of nodes) resolve(node);
  return world;
}

/**
 * Applies a Shenmue II TMNM non-humanoid sequence pose (such as the opening
 * hawk) to an MT7 transform-node rig, an MT5 node hierarchy, or a custom target.
 */
export function applyShenmue2TmnmActorPose(model, sequence, frame) {
  if (!model || !sequence?.valid) return false;
  const pose = evaluateShenmue2CutscenePose(sequence, frame);
  if (!pose || pose.kind !== "tmnm" || !Array.isArray(pose.nodes)) return false;

  if (typeof model.applyTmnmPose === "function") {
    const applied = model.applyTmnmPose(pose) === true;
    if (applied) model.latestTmnmPose = pose;
    return applied;
  }

  const mt7Nodes = model.mt7MotionNodes
    || model.tmnmNodes
    || model.renderRoot?._mt7Nodes;
  if (Array.isArray(mt7Nodes) && mt7Nodes.length > 0) {
    if (mt7Nodes.length !== pose.nodes.length) return false;
    for (let index = 0; index < mt7Nodes.length; index += 1) {
      const entry = mt7Nodes[index];
      const transform = entry?.transform || entry;
      const nodePose = pose.nodes[index];
      if (!transform || !nodePose) continue;
      transform.scaling?.set?.(nodePose.sx, nodePose.sy, nodePose.sz);
      transform.rotationQuaternion = mt7SourceRotationQuaternion([
        nodePose.rx,
        nodePose.ry,
        nodePose.rz,
      ]);
      const browserPos = mt7BrowserVector([
        nodePose.tx,
        nodePose.ty,
        nodePose.tz,
      ]);
      transform.position?.set?.(browserPos[0], browserPos[1], browserPos[2]);
      transform.computeWorldMatrix?.(true);
    }
    model.renderRoot?.computeWorldMatrix?.(true);
    model.loader?.updateCharacterGpuRig?.(model.renderRoot);
    model.latestTmnmPose = pose;
    return true;
  }

  const mt5Nodes = model.renderRoot?._mt5Nodes;
  const loader = model.loader || model.renderRoot?._mt5Loader || null;
  if (Array.isArray(mt5Nodes) && mt5Nodes.length === pose.nodes.length) {
    const usesCharacterRig = Boolean(
      model.renderRoot?._mt5CharacterGpuRig || model.renderRoot?._mt5CharacterRig,
    );
    if (usesCharacterRig && typeof loader?.applyCharacterRigResolvedWorldMatrices === "function") {
      const applied = loader.applyCharacterRigResolvedWorldMatrices(
        model.renderRoot,
        mt5NodeWorldMatrices(mt5Nodes, pose.nodes),
      ) === true;
      if (applied) model.latestTmnmPose = pose;
      return applied;
    }
    for (let index = 0; index < mt5Nodes.length; index += 1) {
      const node = mt5Nodes[index];
      const nodePose = pose.nodes[index];
      if (!node?.mesh || !nodePose) continue;
      const browserMatrix = BABYLON.Matrix.FromArray(
        Mt5Loader.browserTransformMatrix({
          ...node,
          scl: { x: nodePose.sx, y: nodePose.sy, z: nodePose.sz },
          rot: { x: nodePose.rx, y: nodePose.ry, z: nodePose.rz },
          pos: { x: nodePose.tx, y: nodePose.ty, z: nodePose.tz },
        }),
      );
      node.mesh.rotationQuaternion ||= new BABYLON.Quaternion();
      browserMatrix.decompose(
        node.mesh.scaling,
        node.mesh.rotationQuaternion,
        node.mesh.position,
      );
    }
    model.latestTmnmPose = pose;
    return true;
  }

  return false;
}

/**
 * Wraps a motion runtime so `applyActivitySequence` dispatches Shenmue II
 * compact humanoid motions to `applyShenmue2Mt7MotionPose` and embedded TMNM
 * motions to `applyShenmue2TmnmActorPose`, while falling back to S1 MOTN.
 */
export function createShenmue2CutsceneMotionRuntime({
  fallbackMotionRuntime = null,
  applyCompactPose = applyShenmue2Mt7MotionPose,
  applyTmnmPose = applyShenmue2TmnmActorPose,
} = {}) {
  return {
    shenmue2Runtime: fallbackMotionRuntime?.shenmue2Runtime || null,
    applyActivitySequence(model, motion = {}) {
      const { sequence, frame, blendFrom = null } = motion;
      if (!sequence?.valid || !Number.isFinite(frame) || frame < 0) {
        return false;
      }
      if (sequence.isTmnm || sequence.kind === "tmnm") {
        return applyTmnmPose(model, sequence, frame);
      }
      if (sequence.kind === "compact" || Array.isArray(sequence.curves)) {
        if (!model?.mt7MotionNodes && model?.renderRoot?._mt7Nodes) {
          const mt7Nodes = scheduledMt7HumanoidMotionNodes(model.renderRoot);
          if (mt7Nodes?.length) {
            model.mt7MotionNodes = mt7Nodes;
          }
        }
        let blendFromPose = null;
        let blendAmount = 1;
        if (
          blendFrom?.sequence?.valid
          && !blendFrom.sequence.isTmnm
          && Number.isFinite(blendFrom.frame)
          && blendFrom.frame >= 0
          && Number.isFinite(blendFrom.alpha)
          && blendFrom.alpha > 0
          && blendFrom.alpha < 1
        ) {
          blendFromPose = evaluateShenmue2Mt7ControllerPose(
            blendFrom.sequence,
            blendFrom.frame,
          );
          blendAmount = blendFrom.alpha;
        }
        return applyCompactPose(model, sequence, frame, {
          preserveHorizontalRoot: motion.preserveHorizontalRoot ?? false,
          blendFromPose,
          blendAmount,
        });
      }
      if (typeof fallbackMotionRuntime?.applyActivitySequence === "function") {
        return fallbackMotionRuntime.applyActivitySequence(model, motion);
      }
      return false;
    },
    apply(...args) {
      return fallbackMotionRuntime?.apply?.(...args) ?? false;
    },
  };
}

function angularDeltaDegrees(a, b) {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.abs(((b - a) % 360 + 540) % 360 - 180);
}

function didShotOrActorCut(state, actorTag, frameNumber) {
  if (!Number.isInteger(frameNumber) || frameNumber <= 0) return false;
  const tPrev = Math.fround((frameNumber - 1) / AUTH_FRAMES_PER_SECOND);
  const tCurr = Math.fround(frameNumber / AUTH_FRAMES_PER_SECOND);
  if (state.cameraTrack) {
    const prevCam = evaluateAuthCamera(state.cameraTrack, tPrev);
    const currCam = evaluateAuthCamera(state.cameraTrack, tCurr);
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
  const movement = state.movementByActor.get(actorTag);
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

function splitMotionCommands(frames) {
  const motionFrames = [];
  const nonMotionFrames = [];
  for (const frame of frames || []) {
    const motions = [];
    const others = [];
    for (const command of frame.commands || []) {
      if (command.name === "motion") {
        motions.push(command);
      } else {
        others.push(command);
      }
    }
    if (motions.length > 0) {
      motionFrames.push({ frame: frame.frame, commands: motions });
    }
    nonMotionFrames.push(Object.freeze({
      ...frame,
      commands: Object.freeze(others),
    }));
  }
  return { motionFrames, nonMotionFrames };
}

/**
 * Bridges Shenmue II ASEQ v7 playbackRate motion scheduling into
 * `NativeAseqPresentationRuntime` while reusing its full camera, actor, audio,
 * face, hand, cloth, secondary-motion, fade, and map-layer lifecycle.
 */
export class Shenmue2CutscenePresentationRuntime {
  constructor(options = {}) {
    const { actors, nodeMotion = null } = options;
    this.actors = actors;
    this.innerNodeMotion = nodeMotion;
    this.motionState = {
      owner: null,
      cameraTrack: null,
      movementByActor: new Map(),
      motionByActor: new Map(),
    };

    const s2MotionHook = {
      prepare: async (detail) => (
        this.innerNodeMotion ? this.innerNodeMotion.prepare(detail) : true
      ),
      beginProgram: (owner) => (
        this.innerNodeMotion?.beginProgram
          ? this.innerNodeMotion.beginProgram(owner)
          : true
      ),
      endProgram: (owner) => (
        this.innerNodeMotion?.endProgram
          ? this.innerNodeMotion.endProgram(owner)
          : true
      ),
      applyResource: (owner, detail) => (
        this.innerNodeMotion?.applyResource
          ? this.innerNodeMotion.applyResource(owner, detail)
          : false
      ),
      begin: (owner, actorTags, detail) => {
        this.motionState.owner = owner;
        return this.innerNodeMotion
          ? this.innerNodeMotion.begin(owner, actorTags, detail)
          : true;
      },
      apply: (owner, frame) => {
        this.#applyMotions(owner, frame);
        return this.innerNodeMotion
          ? this.innerNodeMotion.apply(owner, frame)
          : true;
      },
      end: (owner, reason) => {
        this.#clearMotionState();
        return this.innerNodeMotion
          ? this.innerNodeMotion.end(owner, reason)
          : true;
      },
      reset: () => {
        this.#clearMotionState();
        return this.innerNodeMotion?.reset ? this.innerNodeMotion.reset() : true;
      },
    };

    this.inner = createNativeAseqPresentationRuntime({
      ...options,
      nodeMotion: s2MotionHook,
    });
  }

  get active() {
    return this.inner.active;
  }

  get faces() {
    return this.inner.faces;
  }

  prepareActors(detail, options) {
    return this.inner.prepareActors(detail, options);
  }

  prepare(detail) {
    return this.inner.prepare(detail);
  }

  prepareProgramAssets() {
    return this.inner.prepareProgramAssets();
  }

  applyNodeMotionResource(owner, detail) {
    return this.inner.applyNodeMotionResource(owner, detail);
  }

  beginProgram(owner, options) {
    return this.inner.beginProgram(owner, options);
  }

  endProgram(owner) {
    return this.inner.endProgram(owner);
  }

  setPaused(owner, paused) {
    return this.inner.setPaused(owner, paused);
  }

  setSeeking(seeking) {
    return this.inner.setSeeking(seeking);
  }

  reset() {
    this.#clearMotionState();
    return this.inner.reset();
  }

  beginActivity(detail) {
    this.#clearMotionState();
    const initial = splitMotionCommands(detail?.initialFrames);
    const primed = splitMotionCommands(detail?.primedFrames);
    this.#trackAuxiliaryCommands(detail?.initialFrames);
    this.#trackAuxiliaryCommands(detail?.primedFrames);
    this.#consumeMotions(initial.motionFrames);
    this.#consumeMotions(primed.motionFrames);
    try {
      return this.inner.beginActivity({
        ...detail,
        initialFrames: initial.nonMotionFrames,
        primedFrames: primed.nonMotionFrames,
      });
    } catch (error) {
      this.#clearMotionState();
      throw error;
    }
  }

  advanceActivity(detail) {
    const split = splitMotionCommands(detail?.frames);
    this.#trackAuxiliaryCommands(detail?.frames);
    this.#consumeMotions(split.motionFrames);
    return this.inner.advanceActivity({
      ...detail,
      frames: split.nonMotionFrames,
    });
  }

  endActivity(detail) {
    try {
      return this.inner.endActivity(detail);
    } finally {
      this.#clearMotionState();
    }
  }

  #clearMotionState() {
    this.motionState.owner = null;
    this.motionState.cameraTrack = null;
    this.motionState.movementByActor.clear();
    this.motionState.motionByActor.clear();
  }

  #trackAuxiliaryCommands(frames) {
    for (const frame of frames || []) {
      for (const command of frame.commands || []) {
        if (command.name === "camera") {
          this.motionState.cameraTrack = command.camera;
        } else if (command.name === "move") {
          this.motionState.movementByActor.set(command.actorTag, command.movement);
        }
      }
    }
  }

  #consumeMotions(frames) {
    for (const frame of frames) {
      for (const command of frame.commands) {
        const sampleFrameOffset = command.motion.sampleFrameOffset || 0;
        const hold = command.hold === true;
        const playbackRate = Number.isFinite(command.playbackRate)
          ? command.playbackRate
          : Number.isFinite(command.motion?.playbackRate)
            ? command.motion.playbackRate
            : 1;
        const existing = this.motionState.motionByActor.get(command.actorTag);
        if (
          !command.presentationPrime
          && existing?.primedFromFrame === frame.frame
          && existing.sequence === command.motion.sequence
          && existing.startFrame === command.startFrame
          && existing.endFrame === command.endFrame
          && existing.sampleFrameOffset === sampleFrameOffset
          && existing.playbackRate === playbackRate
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
          && !existing.sequence.isTmnm
          && !command.motion.sequence?.isTmnm
          && existing.sequence !== command.motion.sequence
          && !didShotOrActorCut(this.motionState, command.actorTag, frame.frame)
        ) {
          const prevSample = computeShenmue2MotionFrame(
            existing,
            Math.max(existing.commandFrame, frame.frame - 1),
          );
          if (prevSample.active && Number.isFinite(prevSample.frame)) {
            blendFrom = {
              sequence: existing.sequence,
              frame: prevSample.frame,
            };
          }
        }
        this.motionState.motionByActor.set(command.actorTag, {
          sequence: command.motion.sequence,
          motionId: command.motionId,
          motionBank: command.motionBank,
          commandFrame: command.presentationPrime ? 0 : frame.frame,
          primedFromFrame: command.presentationPrime ? frame.frame : null,
          startFrame: command.startFrame,
          endFrame: command.endFrame,
          sampleFrameOffset,
          playbackRate,
          hold,
          blendFrom,
        });
      }
    }
  }

  #applyMotions(owner, currentFrame) {
    for (const [actorTag, motion] of this.motionState.motionByActor) {
      const sample = computeShenmue2MotionFrame(motion, currentFrame);
      if (!sample.active) {
        this.motionState.motionByActor.delete(actorTag);
        continue;
      }
      const elapsedFrames = motion.hold
        ? 0
        : Math.max(0, currentFrame - motion.commandFrame);
      const payload = {
        sequence: motion.sequence,
        frame: sample.frame,
        playbackRate: sample.playbackRate,
        motionId: motion.motionId,
        motionBank: motion.motionBank,
        preserveHorizontalRoot: !this.motionState.movementByActor.has(actorTag),
      };
      if (
        motion.blendFrom
        && !motion.hold
        && elapsedFrames >= 0
        && elapsedFrames < AUTH_MOTION_BLEND_FRAMES
      ) {
        payload.blendFrom = {
          sequence: motion.blendFrom.sequence,
          frame: motion.blendFrom.frame,
          alpha: (elapsedFrames + 1) / (AUTH_MOTION_BLEND_FRAMES + 1),
        };
      }
      if (this.actors.applyMotion(owner, actorTag, payload) !== true) {
        // Static scene props (e.g. A001 / AA02) may lack an animatable rig;
        // skip their motion cleanly rather than aborting the cutscene.
        if (/^a[0-9a-z]{3}$/i.test(actorTag)) {
          this.motionState.motionByActor.delete(actorTag);
          continue;
        }
        throw new Error(`AUTH presentation ${actorTag} S2 motion was rejected`);
      }
    }
  }
}

export function createShenmue2CutscenePresentationRuntime(options) {
  return new Shenmue2CutscenePresentationRuntime(options);
}

function requireInteger(value, label, minimum = 0) {
  if (!Number.isSafeInteger(value) || value < minimum) {
    throw new RangeError(`${label} must be an integer of at least ${minimum}`);
  }
  return value;
}

function requireText(value, label) {
  const text = String(value || "").trim();
  if (!text) throw new TypeError(`${label} is required`);
  return text;
}

function bindingKey(slot, primaryPointer, secondaryPointer) {
  return `${slot}:${primaryPointer}:${secondaryPointer}`;
}

function embeddedBindingKey(slot, activityId) {
  return `embedded:${slot}:${activityId}`;
}

async function sha256Hex(bytes) {
  if (typeof globalThis.crypto?.subtle?.digest !== "function") {
    throw new Error("AUTH activity SHA-256 verifier is unavailable");
  }
  const digest = new Uint8Array(
    await globalThis.crypto.subtle.digest("SHA-256", bytes),
  );
  return [...digest].map(value => value.toString(16).padStart(2, "0")).join("");
}

function outputsByPath(manifest) {
  const outputs = new Map();
  for (const output of manifest.outputs || []) {
    const path = requireText(output?.path, "activity asset path");
    const byteLength = output?.byteLength !== undefined
      ? requireInteger(output.byteLength, `activity asset ${path} byte length`)
      : null;
    const sha256 = output?.sha256 !== undefined
      ? requireText(output.sha256, `activity asset ${path} SHA-256`)
      : null;
    if (sha256 && !/^[0-9a-f]{64}$/.test(sha256)) {
      throw new Error(`activity asset ${path} has an invalid SHA-256`);
    }
    if (outputs.has(path)) throw new Error(`duplicate activity asset ${path}`);
    outputs.set(path, Object.freeze({ path, byteLength, sha256 }));
  }
  return outputs;
}

export class Shenmue2CutsceneActivityCatalog {
  constructor(manifest) {
    if (!SHENMUE2_ACTIVITY_MANIFEST_SCHEMAS.includes(manifest?.schema)) {
      throw new Error(
        `unsupported Shenmue II AUTH activity manifest ${manifest?.schema || "<missing>"}`,
      );
    }
    this.outputs = outputsByPath(manifest);
    this.presentationMetadata = validateNativeAseqActivityMetadata(manifest);
    this.motionBanks = new Map();
    for (const record of manifest.motionBanks || []) {
      const bank = typeof record?.bank === "string"
        ? record.bank
        : requireInteger(record?.bank, "Shenmue II AUTH motion bank");
      const path = requireText(record?.path, `Shenmue II AUTH motion bank ${bank} path`);
      const output = this.outputs.get(path) || Object.freeze({
        path,
        byteLength: record?.byteLength ?? null,
        sha256: record?.sha256 ?? null,
      });
      if (
        record?.byteLength !== undefined
        && output.byteLength !== null
        && output.byteLength !== record.byteLength
      ) {
        throw new Error(`Shenmue II AUTH motion bank ${bank} byteLength disagrees with outputs`);
      }
      if (
        record?.sha256 !== undefined
        && output.sha256 !== null
        && output.sha256 !== record.sha256
      ) {
        throw new Error(`Shenmue II AUTH motion bank ${bank} sha256 disagrees with outputs`);
      }
      const entry = Object.freeze({
        ...output,
        id: record?.id || null,
        bank,
        archiveMember: record?.archiveMember || null,
      });
      const existing = this.motionBanks.get(bank) || [];
      existing.push(entry);
      this.motionBanks.set(bank, existing);
    }

    this.activities = new Map();
    const rawActivities = Array.isArray(manifest.activities)
      ? manifest.activities
      : (manifest.scenes || []);
    for (const record of rawActivities) {
      const slot = requireInteger(record?.slot ?? 0, "Shenmue II AUTH activity slot");
      const activityId = requireText(record?.activityId, "Shenmue II AUTH activity ID");
      const embedded = record?.binding?.kind === "map-embedded-slot"
        || (record?.primaryPointer === undefined && record?.secondaryPointer === undefined);
      const primaryPointer = embedded
        ? null
        : requireInteger(record?.primaryPointer, "Shenmue II AUTH activity primary pointer");
      const secondaryPointer = embedded
        ? null
        : requireInteger(record?.secondaryPointer, "Shenmue II AUTH activity secondary pointer");
      const assetPath = record?.assetPath
        || (record?.archiveMember
          ? [...this.outputs.keys()].find(
              path => path === record.archiveMember || path.endsWith(`/${record.archiveMember}`),
            )
          : null)
        || record?.archiveMember
        || null;
      if (!assetPath) {
        throw new Error(`Shenmue II AUTH activity ${activityId} has no asset path`);
      }
      const key = embedded
        ? embeddedBindingKey(slot, activityId)
        : bindingKey(slot, primaryPointer, secondaryPointer);
      if (this.activities.has(key)) {
        throw new Error(`duplicate Shenmue II AUTH activity binding ${key}`);
      }
      this.activities.set(key, Object.freeze({
        ...record,
        slot,
        primaryPointer,
        secondaryPointer,
        activityId,
        assetPath,
        sceneTag: record?.sceneTag || null,
        binding: embedded
          ? Object.freeze({ kind: "map-embedded-slot", activityId })
          : record.binding,
      }));
    }
    if (this.activities.size === 0) {
      throw new Error("Shenmue II AUTH activity manifest is empty");
    }
  }

  resolve({ slot = 0, binding, activityId } = {}) {
    const selectedSlot = requireInteger(slot, "Shenmue II AUTH activity slot");
    const effectiveActivityId = binding?.activityId || activityId;
    const key = binding?.kind === "map-embedded-slot"
      || (effectiveActivityId && binding?.primaryPointer === undefined)
      ? embeddedBindingKey(
          selectedSlot,
          requireText(effectiveActivityId, "embedded Shenmue II AUTH activity ID"),
        )
      : bindingKey(
          selectedSlot,
          requireInteger(binding?.primaryPointer, "Shenmue II AUTH activity primary pointer"),
          requireInteger(binding?.secondaryPointer, "Shenmue II AUTH activity secondary pointer"),
        );
    const activity = this.activities.get(key) || (
      binding?.primaryPointer === 0 && binding?.secondaryPointer === 0
        ? [...this.activities.values()].find(candidate => candidate.slot === selectedSlot) || null
        : null
    );
    if (!activity) {
      throw new Error(`Shenmue II AUTH activity binding ${key} is not catalogued`);
    }
    return activity;
  }

  has(detail = {}) {
    try {
      return Boolean(this.resolve(detail));
    } catch {
      return false;
    }
  }

  embeddedBindings() {
    return Object.freeze([...this.activities.values()]
      .filter(activity => activity.binding?.kind === "map-embedded-slot")
      .map(activity => Object.freeze({
        slot: activity.slot,
        activityId: activity.activityId,
      })));
  }

  selectionsForProgram(program) {
    if (!program) {
      throw new TypeError("Shenmue II AUTH preparation requires a resolved program");
    }
    if (program.preview) {
      const selections = program.preview.activities
        || (program.preview.activity ? [program.preview.activity] : []);
      if (selections.length > 0) return selections;
    }
    return [...this.activities.values()].map(record => ({
      slot: record.slot,
      binding: record.binding?.kind === "map-embedded-slot"
        ? { kind: "map-embedded-slot", activityId: record.activityId }
        : {
            primaryPointer: record.primaryPointer,
            secondaryPointer: record.secondaryPointer,
          },
    }));
  }
}

function audioCatalogsBySlot(records) {
  const catalogs = new Map();
  for (const record of records || []) {
    const slot = requireInteger(record?.activitySlot, "AUTH audio activity slot");
    if (catalogs.has(slot)) {
      throw new Error(`duplicate AUTH audio manifest for activity slot ${slot}`);
    }
    catalogs.set(slot, new NativeAseqAudioCatalog(record?.manifest));
  }
  return catalogs;
}

function resolveS2Command(command, prepared, motionByOffset, audioCatalog) {
  if (command.name === "camera") {
    const camera = prepared.camera.cameras[command.cameraIndex];
    if (!camera) throw new Error(`AUTH camera ${command.cameraIndex} is unavailable`);
    return Object.freeze({ ...command, camera });
  }
  if (command.name === "move") {
    const movement = prepared.movement.actors[command.movementIndex];
    if (!movement || movement.tag !== command.actorTag) {
      throw new Error(`AUTH movement ${command.movementIndex} does not match ${command.actorTag}`);
    }
    return Object.freeze({ ...command, movement });
  }
  if (command.name === "motion") {
    const motion = motionByOffset.get(command.recordOffset);
    if (!motion?.motionValid || !motion.motionName || !motion.sequence) {
      throw new Error(
        `Shenmue II AUTH motion 0x${command.motionId.toString(16)} at 0x${command.recordOffset.toString(16)} is unavailable`,
      );
    }
    return Object.freeze({ ...command, motion });
  }
  if (command.name === "voice" || command.name === "sound") {
    const stringValue = prepared.strings.strings[command.stringIndex];
    if (typeof stringValue !== "string") {
      throw new Error(`AUTH ${command.name} string ${command.stringIndex} is unavailable`);
    }
    if (command.name === "sound" && command.stop === true) {
      return Object.freeze({
        ...command,
        stringValue,
        audio: Object.freeze({ kind: "sound", silent: true, stop: true }),
      });
    }
    if (!audioCatalog) {
      return Object.freeze({
        ...command,
        stringValue,
        audio: Object.freeze({
          kind: command.name,
          silent: true,
          stringValue,
          ...(command.lipSync ? { lipSync: command.lipSync } : {}),
          ...(Number.isFinite(command.durationSeconds)
            ? { durationSeconds: command.durationSeconds }
            : {}),
        }),
      });
    }
    return Object.freeze({
      ...command,
      stringValue,
      audio: audioCatalog.resolve(command, stringValue),
    });
  }
  return command;
}

function presentationDetail(prepared) {
  const { record } = prepared;
  const primedFrames = prepared.frames
    .filter(frame => frame.frame === 1)
    .map(frame => Object.freeze({
      ...frame,
      commands: Object.freeze(frame.commands
        .filter(command => (
          command.name === "camera"
          || command.name === "move"
          || command.name === "motion"
        ))
        .map(command => Object.freeze({
          ...command,
          presentationPrime: true,
        }))),
    }))
    .filter(frame => frame.commands.length > 0);
  return {
    activityId: record.activityId,
    slot: record.slot,
    durationFrames: prepared.sequence.durationFrames,
    actors: prepared.sequence.actors,
    hiddenActors: record.hiddenActors || [],
    initialFrames: prepared.frames.filter(frame => frame.frame === 0),
    primedFrames,
    prepared,
  };
}

export class Shenmue2CutsceneActivityRuntime {
  constructor({
    manifest,
    audioManifest = null,
    audioManifests = [],
    loadAsset,
    presentation,
    nativeMotionBanks = null,
    gunzip = null,
    onActivityPreparing = null,
    onActivityStarted = null,
    onActivityAdvanced = null,
    onActivityStopped = null,
  } = {}) {
    if (typeof loadAsset !== "function") {
      throw new TypeError("Shenmue II AUTH activity runtime requires an asset loader");
    }
    if (
      typeof presentation?.beginActivity !== "function"
      || typeof presentation?.advanceActivity !== "function"
      || typeof presentation?.endActivity !== "function"
    ) {
      throw new TypeError("Shenmue II AUTH activity runtime requires complete presentation ownership");
    }
    this.catalog = new Shenmue2CutsceneActivityCatalog(manifest);
    this.audioCatalog = audioManifest
      ? new NativeAseqAudioCatalog(audioManifest)
      : null;
    this.audioCatalogs = audioCatalogsBySlot(audioManifests);
    this.loadAsset = loadAsset;
    this.presentation = presentation;
    this.nativeMotionBanks = nativeMotionBanks;
    this.gunzip = gunzip;
    this.onActivityPreparing = onActivityPreparing;
    this.onActivityStarted = onActivityStarted;
    this.onActivityAdvanced = onActivityAdvanced;
    this.onActivityStopped = onActivityStopped;
    this.prepared = new Map();
    this.presentationPrepared = new Map();
    this.active = null;
    this.lastUpdateError = null;
  }

  async loadAssetBytes(outputOrPath, { signal } = {}) {
    signal?.throwIfAborted();
    const output = typeof outputOrPath === "string"
      ? (this.catalog.outputs.get(outputOrPath) || { path: outputOrPath, byteLength: null, sha256: null })
      : outputOrPath;
    const bytes = byteView(
      await this.loadAsset(output.path, { signal }),
      output.path,
    );
    signal?.throwIfAborted();
    if (output.byteLength !== null && output.byteLength !== undefined && bytes.byteLength !== output.byteLength) {
      throw new Error(`${output.path} byte length changed`);
    }
    if (output.sha256 && await sha256Hex(bytes) !== output.sha256) {
      throw new Error(`${output.path} SHA-256 changed`);
    }
    signal?.throwIfAborted();
    return bytes;
  }

  async prepare(record, { signal } = {}) {
    signal?.throwIfAborted();
    if (!this.prepared.has(record.activityId)) {
      this.prepared.set(record.activityId, this.prepareUncached(record, { signal }));
    }
    const pending = this.prepared.get(record.activityId);
    try {
      const prepared = await pending;
      signal?.throwIfAborted();
      return prepared;
    } catch (error) {
      if (this.prepared.get(record.activityId) === pending) {
        this.prepared.delete(record.activityId);
      }
      throw error;
    }
  }

  async #loadMotionBankEntry(entry, { signal } = {}) {
    const raw = await this.loadAssetBytes(entry, { signal });
    const tag = leadingTag(raw);
    if (isGzipBytes(raw) || tag === "PAKS") {
      const pks = await parseShenmue2PksAsync(raw, { gunzip: this.gunzip || undefined });
      const member = entry.archiveMember
        ? pks.entry(entry.archiveMember, { required: true })
        : pks.entries.find(item => item.extension === "MOTN" || item.extension === "MOT");
      if (!member) {
        throw new Error(`Shenmue II PKS ${entry.path} has no MOTN/MOT entry`);
      }
      return createShenmue2CutsceneMotionBank(member.data);
    }
    return createShenmue2CutsceneMotionBank(raw);
  }

  async prepareUncached(record, { signal } = {}) {
    const rawAsset = await this.loadAssetBytes(record.assetPath, { signal });
    const unwrapped = await unwrapShenmue2CutsceneTrack(rawAsset, {
      sceneTag: record.sceneTag,
      gunzip: this.gunzip || undefined,
    });
    const trck = unwrapped.trck;
    const sequence = parseAuthSequence(trck);
    const movement = parseAuthMovement(trck);
    const camera = parseAuthCamera(trck);
    const strings = parseAuthStrings(trck);

    if (
      (record.durationFrames !== undefined && sequence.durationFrames !== record.durationFrames)
      || (record.frameCount !== undefined && sequence.frames.length !== record.frameCount)
      || (Array.isArray(record.actors) && JSON.stringify(sequence.actors) !== JSON.stringify(record.actors))
    ) {
      throw new Error(`Shenmue II AUTH activity ${record.activityId} differs from its manifest`);
    }

    const playbackSequence = applyAuthMotionSubstitutions(
      sequence,
      record.authoredMotionSubstitutions,
    );
    const motionPackages = new Map();
    const addBank = (bankKey, parsedBank) => {
      const list = motionPackages.get(bankKey) || [];
      list.push(parsedBank);
      motionPackages.set(bankKey, list);
    };

    // If the activity came from a PKS archive that also embeds .MOTN/.MOT
    // entries (e.g. 0007A.MOTN), register them automatically under their bank.
    if (unwrapped.pks) {
      for (const entry of unwrapped.pks.entries) {
        if (entry.extension !== "MOTN" && entry.extension !== "MOT") continue;
        const parsedBank = createShenmue2CutsceneMotionBank(entry.data);
        const bankId = Number.isInteger(parsedBank.motionIdLowerBound)
          ? (parsedBank.motionIdLowerBound >>> 8) & 0xff
          : 0x7f;
        addBank(bankId, parsedBank);
      }
    }

    const requiredMotions = [
      ...playbackSequence.motions,
      ...Object.values(record.authoredLeadIn?.actorMotions || {}),
    ];
    const preferredBankIds = Array.isArray(record.motionBankIds) && record.motionBankIds.length > 0
      ? new Set(record.motionBankIds)
      : (record.motionBankId ? new Set([record.motionBankId]) : null);
    for (const bank of new Set(requiredMotions.map(command => command.motionBank))) {
      const allEntries = this.catalog.motionBanks.get(bank) || [];
      const scopedEntries = preferredBankIds
        ? allEntries.filter(entry => entry.id && preferredBankIds.has(entry.id))
        : [];
      const entries = scopedEntries.length > 0 ? scopedEntries : allEntries;
      for (const entry of entries) {
        addBank(bank, await this.#loadMotionBankEntry(entry, { signal }));
      }
    }
    // Also load any named/shared motion banks declared on the manifest if needed.
    for (const [bankKey, entries] of this.catalog.motionBanks.entries()) {
      if (motionPackages.has(bankKey)) continue;
      if (typeof bankKey === "string") {
        for (const entry of entries) {
          addBank(bankKey, await this.#loadMotionBankEntry(entry, { signal }));
        }
      }
    }

    const motions = resolveShenmue2AuthMotions(playbackSequence, motionPackages, {
      nativeMotionBanks: this.nativeMotionBanks,
    });
    const motionByOffset = new Map(motions.map(motion => [motion.recordOffset, motion]));
    if (motions.some(motion => !motion.motionValid || !motion.motionName)) {
      throw new Error(
        `Shenmue II AUTH activity ${record.activityId} has unresolved motion data`,
      );
    }

    const audioCatalog = this.audioCatalogs.get(record.slot) || this.audioCatalog;
    const effectiveRecord = Object.freeze({
      ...record,
      durationFrames: sequence.durationFrames,
      actors: sequence.actors,
      qstFilename: sequence.qstFilename || null,
      sceneTag: unwrapped.sceneTag,
    });
    const base = {
      record: effectiveRecord,
      sequence,
      movement,
      camera,
      strings,
      auvw: unwrapped.auvw,
      containerKind: unwrapped.containerKind,
      motionPackages,
      motions,
    };
    const parsedFrames = sequence.frames.map(frame => Object.freeze({
      frame: frame.frame,
      commands: Object.freeze(frame.commands.map(
        command => resolveS2Command(command, base, motionByOffset, audioCatalog),
      )),
    }));
    const frames = enrichNativeAseqActivityFrames({
      record: effectiveRecord,
      sequence,
      frames: parsedFrames,
      metadata: this.catalog.presentationMetadata,
      audioCatalog,
    });
    return Object.freeze(
      prependAuthoredActivityLeadIn(
        { ...base, frames: Object.freeze(frames) },
        record.authoredLeadIn,
        audioCatalog,
      ),
    );
  }

  async preparePresentation(prepared, { signal } = {}) {
    signal?.throwIfAborted();
    if (this.presentation.prepareActors) {
      const accepted = await this.presentation.prepareActors(
        presentationDetail(prepared),
        { signal },
      );
      signal?.throwIfAborted();
      if (accepted !== true) {
        throw new Error(`Shenmue II AUTH activity ${prepared.record.activityId} actor preparation was rejected`);
      }
    }
    if (typeof this.presentation.prepare !== "function") return true;
    const { activityId } = prepared.record;
    if (!this.presentationPrepared.has(activityId)) {
      this.presentationPrepared.set(activityId, Promise.resolve().then(async () => {
        signal?.throwIfAborted();
        const accepted = await this.presentation.prepare(presentationDetail(prepared));
        signal?.throwIfAborted();
        if (accepted !== true) {
          throw new Error(`Shenmue II AUTH activity ${activityId} preparation was rejected`);
        }
        return true;
      }));
    }
    const pending = this.presentationPrepared.get(activityId);
    try {
      const result = await pending;
      signal?.throwIfAborted();
      return result;
    } catch (error) {
      if (this.presentationPrepared.get(activityId) === pending) {
        this.presentationPrepared.delete(activityId);
      }
      throw error;
    }
  }

  async prepareActivities(selections, { signal } = {}) {
    const preparedActivities = [];
    const records = new Map(selections.map(selection => {
      const record = this.catalog.resolve(selection);
      return [record.activityId, record];
    }));
    for (const record of records.values()) {
      preparedActivities.push(await this.prepare(record, { signal }));
    }
    for (const prepared of preparedActivities) {
      await this.preparePresentation(prepared, { signal });
    }
    signal?.throwIfAborted();
    return true;
  }

  async prepareAllActivities(options) {
    return this.prepareActivities([...this.catalog.activities.values()].map(record => ({
      slot: record.slot,
      binding: record.binding?.kind === "map-embedded-slot"
        ? { kind: "map-embedded-slot", activityId: record.activityId }
        : {
            primaryPointer: record.primaryPointer,
            secondaryPointer: record.secondaryPointer,
          },
    })), options);
  }

  async startActivity(detail = {}, { signal } = {}) {
    signal?.throwIfAborted();
    if (this.active) throw new Error("a Shenmue II AUTH activity is already active");
    this.lastUpdateError = null;
    const sourceRecord = this.catalog.resolve(detail);
    const prepared = await this.prepare(sourceRecord, { signal });
    const record = prepared.record;
    const presDetail = presentationDetail(prepared);
    const activityPrepared = await this.onActivityPreparing?.(record);
    signal?.throwIfAborted();
    if (activityPrepared !== undefined && activityPrepared !== true) {
      throw new Error(`Shenmue II AUTH activity ${record.activityId} preparation was rejected`);
    }
    await this.preparePresentation(prepared, { signal });
    signal?.throwIfAborted();
    const owner = await this.presentation.beginActivity(presDetail);
    if (owner === null || owner === undefined || owner === false) {
      throw new Error(`Shenmue II AUTH activity ${record.activityId} presentation was rejected`);
    }
    try {
      signal?.throwIfAborted();
      const activityStarted = await this.onActivityStarted?.(record);
      signal?.throwIfAborted();
      if (activityStarted !== undefined && activityStarted !== true) {
        throw new Error(`Shenmue II AUTH activity ${record.activityId} start was rejected`);
      }
    } catch (error) {
      await this.presentation.endActivity({
        owner,
        reason: "activity-start-failed",
        activityId: record.activityId,
        currentFrame: 0,
        error,
      });
      throw error;
    }
    this.active = { record, prepared, owner, currentFrame: 0 };
    return {
      activityId: record.activityId,
      slot: record.slot,
      actors: record.actors,
      binding: record.binding?.kind === "map-embedded-slot"
        ? Object.freeze({
            kind: "map-embedded-slot",
            activityId: record.activityId,
          })
        : Object.freeze({
            primaryPointer: record.primaryPointer,
            secondaryPointer: record.secondaryPointer,
          }),
      durationFrames: record.durationFrames,
    };
  }

  acceptsActivity(detail) {
    return this.catalog.has(detail);
  }

  embeddedBindings() {
    return this.catalog.embeddedBindings();
  }

  setPaused(paused) {
    return Boolean(this.active) && (this.presentation.setPaused?.(this.active.owner, paused) ?? true);
  }

  updateActivity(update) {
    const active = this.active;
    if (
      !active
      || update?.activityId !== active.record.activityId
      || update?.slot !== active.record.slot
      || update?.previousFrame !== active.currentFrame
      || update?.currentFrame !== active.currentFrame + 1
      || update?.durationFrames !== active.record.durationFrames
    ) {
      this.lastUpdateError = new Error(
        `Shenmue II AUTH activity update mismatch: expected ${active?.record.activityId || "none"}`
        + ` slot ${active?.record.slot ?? "none"} frame ${active?.currentFrame ?? "none"}`
        + `/${active?.record.durationFrames ?? "none"}`,
      );
      return false;
    }
    const frames = active.prepared.frames.filter(
      frame => frame.frame === update.currentFrame,
    );
    try {
      const activityAdvanced = this.onActivityAdvanced?.(
        active.record,
        update.currentFrame,
      );
      if (
        activityAdvanced !== undefined
        && (activityAdvanced !== true || activityAdvanced?.then)
      ) {
        throw new Error("Shenmue II AUTH activity advanced hook rejected a frame");
      }
      const accepted = this.presentation.advanceActivity({
        ...update,
        owner: active.owner,
        frames,
        prepared: active.prepared,
      });
      if (accepted !== true || accepted?.then) {
        throw new Error("Shenmue II AUTH activity presentation rejected a frame");
      }
      active.currentFrame = update.currentFrame;
      this.lastUpdateError = null;
      return true;
    } catch (error) {
      this.lastUpdateError = error;
      try {
        this.presentation.endActivity({
          owner: active.owner,
          reason: "presentation-failed",
          activityId: active.record.activityId,
          currentFrame: active.currentFrame,
          error,
        });
      } finally {
        this.active = null;
      }
      return false;
    }
  }

  stopActivity({ reason, activity } = {}) {
    const active = this.active;
    if (!active) return true;
    if (activity?.activityId !== active.record.activityId) return false;
    try {
      const accepted = this.presentation.endActivity({
        owner: active.owner,
        reason,
        activityId: active.record.activityId,
        currentFrame: active.currentFrame,
      });
      if (accepted !== true || accepted?.then) return false;
      const activityStopped = this.onActivityStopped?.(active.record, reason);
      if (
        activityStopped !== undefined
        && (activityStopped !== true || activityStopped?.then)
      ) {
        this.lastUpdateError = new Error(
          "Shenmue II AUTH activity stopped hook rejected cleanup",
        );
        return false;
      }
      this.lastUpdateError = null;
      return true;
    } catch (error) {
      this.lastUpdateError = error;
      return false;
    } finally {
      this.active = null;
    }
  }

  rollbackActivity(reason = "transaction-rollback") {
    const active = this.active;
    if (!active) return true;
    return this.stopActivity({
      reason,
      activity: { activityId: active.record.activityId },
    });
  }
}

export function createShenmue2CutsceneActivityRuntime(options) {
  return new Shenmue2CutsceneActivityRuntime(options);
}
