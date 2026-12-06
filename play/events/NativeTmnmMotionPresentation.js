import * as BABYLON from "../../src/rendering/babylonCore.js";
import { Mt5Loader } from "../../src/Mt5Loader.js";
import { parseTmnmMotion, sampleTmnmSequence } from "../../src/TmnmMotion.js";

function nodeLocalMatrix(node, pose) {
  // TMNM stores the complete native local transform for every animated node,
  // not deltas from the CHRM bind pose. Reuse the source-transform routine so
  // its scale → X → Y → Z → translation order remains exact.
  return Mt5Loader.sourceTransformMatrix({
    ...node,
    scl: { x: pose.sx, y: pose.sy, z: pose.sz },
    rot: { x: pose.rx, y: pose.ry, z: pose.rz },
    pos: { x: pose.tx, y: pose.ty, z: pose.tz },
  });
}

function nodeWorldMatrices(nodes, poses) {
  if (nodes.length !== poses.length) {
    throw new Error("TMNM pose does not match its character node hierarchy");
  }
  const byAddress = new Map(nodes.map(node => [node.addr, node]));
  const poseByAddress = new Map(nodes.map((node, index) => [node.addr, poses[index]]));
  const world = new Map();
  const resolve = (node) => {
    if (world.has(node.addr)) return world.get(node.addr);
    const local = nodeLocalMatrix(node, poseByAddress.get(node.addr));
    const parent = byAddress.get(node.parentAddr);
    const matrix = parent
      ? Mt5Loader.rowMultiply(local, resolve(parent))
      : local;
    world.set(node.addr, matrix);
    return matrix;
  };
  for (const node of nodes) resolve(node);
  return world;
}

function applyNodeHierarchyPoses(nodes, poses) {
  if (nodes.length !== poses.length) {
    throw new Error("TMNM pose does not match its scene-object node hierarchy");
  }
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    const pose = poses[i];
    if (!node?.mesh || !pose) continue;
    const browserMatrix = BABYLON.Matrix.FromArray(
      Mt5Loader.browserTransformMatrix({
        ...node,
        scl: { x: pose.sx, y: pose.sy, z: pose.sz },
        rot: { x: pose.rx, y: pose.ry, z: pose.rz },
        pos: { x: pose.tx, y: pose.ty, z: pose.tz },
      }),
    );
    node.mesh.rotationQuaternion ||= new BABYLON.Quaternion();
    browserMatrix.decompose(
      node.mesh.scaling,
      node.mesh.rotationQuaternion,
      node.mesh.position,
    );
  }
  return true;
}

function resolveActorRigTarget(actor) {
  const renderRoot = actor?.model?.renderRoot || actor?.root || null;
  const loader = actor?.model?.loader || renderRoot?._mt5Loader || null;
  const nodes = renderRoot?._mt5Nodes;
  if (!renderRoot || !loader || !Array.isArray(nodes) || nodes.length === 0) {
    return null;
  }
  const usesCharacterRig = Boolean(
    renderRoot._mt5CharacterGpuRig || renderRoot._mt5CharacterRig,
  );
  return { renderRoot, loader, nodes, usesCharacterRig };
}

function restoreActorRigTarget(target) {
  if (!target) return;
  if (target.usesCharacterRig) {
    target.loader.applyCharacterRigWorldMatrices(target.renderRoot, null);
  } else {
    target.loader.applyNodeHierarchyTransforms(target.renderRoot, target.nodes, false);
  }
}

/** Applies exact node-oriented TMNM motion without entering the humanoid rig. */
export class NativeTmnmMotionPresentation {
  constructor({ actors, definition, loadAsset } = {}) {
    if (!actors || !definition || typeof loadAsset !== "function") {
      throw new TypeError("TMNM presentation dependencies are incomplete");
    }
    this.actors = actors;
    this.definition = definition;
    this.loadAsset = loadAsset;
    this.motion = null;
    this.active = null;
    this.programOwner = null;
    this.programRigActors = new Set();
    this.selectedSequenceIndex = definition.initialSequenceIndex;
    this.selectedSequenceElapsed = 0;
  }

  async prepare() {
    if (!this.motion) {
      const options = Array.isArray(this.definition.sequenceIndices)
        ? { sequenceIndices: this.definition.sequenceIndices }
        : undefined;
      this.motion = parseTmnmMotion(await this.loadAsset(this.definition.path), options);
    }
    return true;
  }

  begin(owner, actorTags, detail = null) {
    if (this.active) return false;
    if (!actorTags.includes(this.definition.actorTag)) {
      this.active = {
        owner,
        actor: null,
        target: null,
        nodes: [],
        snapshots: [],
        sequence: null,
        frame: 0,
        activitySlot: detail?.activitySlot ?? detail?.slot ?? 0,
      };
      return true;
    }
    const actor = this.actors.activeActor(this.definition.actorTag);
    const target = resolveActorRigTarget(actor);
    if (!actor || !target || !this.motion) return false;
    this.active = {
      owner,
      actor,
      target,
      nodes: target.nodes,
      sequence: this.motion.sequences[this.selectedSequenceIndex],
      frame: 0,
      sequenceStartFrame: -this.selectedSequenceElapsed,
      activitySlot: detail?.activitySlot ?? detail?.slot ?? 0,
    };
    return Boolean(this.active.sequence);
  }

  beginProgram(owner) {
    if (this.programOwner || this.active) return false;
    this.programOwner = owner;
    this.programRigActors.clear();
    this.selectedSequenceIndex = this.definition.initialSequenceIndex;
    this.selectedSequenceElapsed = 0;
    return true;
  }

  applyResource(owner, { objectTag, resourceId } = {}) {
    if (this.programOwner !== owner) return false;
    if (String(objectTag || "").toUpperCase() !== this.definition.actorTag) {
      return false;
    }
    const sequenceIndex = this.definition.resourceIds.indexOf(resourceId);
    if (sequenceIndex < 0 || !this.motion?.sequences?.[sequenceIndex]) {
      return false;
    }
    const modelCode = this.definition.modelCodesBySequenceIndex?.[sequenceIndex];
    if (
      modelCode
      && !this.actors.selectProgramActorVariant?.(
        owner,
        this.definition.actorTag,
        modelCode,
      )
    ) {
      return false;
    }
    this.selectedSequenceIndex = sequenceIndex;
    this.selectedSequenceElapsed = 0;
    if (this.active?.actor) {
      this.active.actor = this.actors.activeActor(this.definition.actorTag);
      this.active.target = resolveActorRigTarget(this.active.actor);
      this.active.nodes = this.active.target?.nodes || [];
    }
    return this.active?.actor
      ? this.select(this.active.owner, sequenceIndex, this.active.frame)
      : true;
  }

  endProgram(owner) {
    if (this.programOwner !== owner || this.active) return false;
    for (const target of this.programRigActors) {
      restoreActorRigTarget(target);
    }
    this.programRigActors.clear();
    this.programOwner = null;
    this.selectedSequenceIndex = this.definition.initialSequenceIndex;
    this.selectedSequenceElapsed = 0;
    return true;
  }

  select(owner, sequenceIndex, frame = 0) {
    if (this.active?.owner !== owner) return false;
    const sequence = this.motion.sequences[sequenceIndex];
    if (!sequence || sequence.nodeCount !== this.active.nodes.length) return false;
    this.active.sequence = sequence;
    this.active.sequenceStartFrame = frame;
    this.selectedSequenceIndex = sequenceIndex;
    this.selectedSequenceElapsed = 0;
    return this.apply(owner, frame);
  }

  apply(owner, frame) {
    const active = this.active;
    if (active?.owner !== owner) return false;
    if (!active.actor || !active.target) return true;
    active.frame = frame;
    let sequence = active.sequence;
    let sequenceFrame;
    const cues = this.definition.cues;
    if (Array.isArray(cues) && cues.length > 0) {
      let chosen = null;
      for (const cue of cues) {
        if (cue.activitySlot !== undefined && cue.activitySlot !== active.activitySlot) {
          continue;
        }
        if (cue.frame <= frame) chosen = cue;
      }
      if (!chosen) return true;
      sequence = this.motion.sequences[chosen.sequenceIndex];
      if (!sequence || sequence.nodeCount !== active.nodes.length) return false;
      active.sequence = sequence;
      const speed = Number.isFinite(chosen.speed) ? chosen.speed : 1;
      const startFrame = Number.isFinite(chosen.startFrame) ? chosen.startFrame : 0;
      const endFrame = Number.isFinite(chosen.endFrame)
        ? Math.min(sequence.durationFrames, chosen.endFrame)
        : sequence.durationFrames;
      const elapsed = chosen.hold ? 0 : Math.max(0, (frame - chosen.frame) * speed);
      const rawFrame = startFrame + elapsed;
      sequenceFrame = sequence.playbackKind === "loop" && endFrame > 0
        ? rawFrame % endFrame
        : Math.min(endFrame, rawFrame);
    } else {
      if (!sequence) return false;
      const elapsed = Math.max(0, frame - active.sequenceStartFrame);
      sequenceFrame = sequence.playbackKind === "loop"
        && sequence.durationFrames > 0
        ? elapsed % sequence.durationFrames
        : Math.min(sequence.durationFrames, elapsed);
    }
    const poses = sampleTmnmSequence(this.motion, sequence, sequenceFrame);
    if (poses.length !== active.nodes.length) return false;
    // Archive-local character actors use the shared character rig, whereas
    // scene objects animate their child MT5 node transforms directly so root
    // AMOV / wrist-attachment transforms on renderRoot stay intact.
    const applied = active.target.usesCharacterRig
      ? active.target.loader.applyCharacterRigResolvedWorldMatrices(
          active.target.renderRoot,
          nodeWorldMatrices(active.nodes, poses),
        ) === true
      : applyNodeHierarchyPoses(active.nodes, poses);
    if (applied && this.programOwner) this.programRigActors.add(active.target);
    return applied;
  }

  end(owner, reason = "stopped") {
    if (this.active?.owner !== owner) return false;
    if (this.active.actor && this.active.sequence) {
      this.selectedSequenceElapsed = Math.max(
        0,
        this.active.frame - this.active.sequenceStartFrame,
      );
    }
    const preserve = Boolean(
      this.programOwner && (reason === "complete" || reason === "replaced"),
    );
    if (!preserve && this.active.target) {
      restoreActorRigTarget(this.active.target);
    }
    this.active = null;
    return true;
  }

  reset() {
    if (this.active || this.programOwner) return false;
    this.programRigActors.clear();
    this.selectedSequenceIndex = this.definition.initialSequenceIndex;
    this.selectedSequenceElapsed = 0;
    return true;
  }
}

export function createNativeTmnmMotionPresentation(options) {
  const definitions = Array.isArray(options?.definitions)
    ? options.definitions
    : Array.isArray(options?.definition)
      ? options.definition
      : null;
  if (!definitions) {
    return new NativeTmnmMotionPresentation(options);
  }
  if (definitions.length === 1) {
    return new NativeTmnmMotionPresentation({ ...options, definition: definitions[0] });
  }
  const items = definitions.map(definition => new NativeTmnmMotionPresentation({
    ...options,
    definition,
  }));
  return {
    items,
    async prepare(signal) {
      await Promise.all(items.map(item => item.prepare(signal)));
    },
    beginProgram(owner) {
      return items.every(item => item.beginProgram(owner));
    },
    endProgram(owner) {
      return items.every(item => item.endProgram(owner));
    },
    begin(owner, activity) {
      return items.every(item => item.begin(owner, activity));
    },
    selectSequence(owner, sequenceIndex, objectTag = null) {
      let matched = false;
      for (const item of items) {
        if (!objectTag || item.definition.actorTag === objectTag) {
          if (item.selectSequence(owner, sequenceIndex)) matched = true;
        }
      }
      return matched;
    },
    apply(owner, frame) {
      return items.every(item => item.apply(owner, frame));
    },
    end(owner, reason = "stopped") {
      return items.every(item => item.end(owner, reason));
    },
    reset() {
      return items.every(item => item.reset());
    },
  };
}
