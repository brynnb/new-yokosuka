import * as BABYLON from "@babylonjs/core";
import { NativeLipSyncCuePlayer } from "../../src/NativeLipSync.js";

export const MT7_HEAD_NODE_IDS = Object.freeze([0x0046, 0xffbd]);
export const MT7_EYE_NODE_IDS = Object.freeze([0x0051, 0x0052, 0x004d, 0x004e]);
const MT7_TORSO_NODE_ID = 0x0001;

// NativeLipSyncCuePlayer maps SRF shapes 0..5 to TALK poses 0..5.
// Each pose drives jaw opening, mouth corner width, and lip protrusion.
export const MT7_MOUTH_SHAPES_BY_POSE = Object.freeze([
  Object.freeze({ open: 0, width: 0, protrude: 0 }),
  Object.freeze({ open: 0.35, width: 0.22, protrude: 0.06 }),
  Object.freeze({ open: 0.60, width: 0.14, protrude: 0.12 }),
  Object.freeze({ open: 1.00, width: 0.18, protrude: 0.08 }),
  Object.freeze({ open: 0.72, width: -0.28, protrude: 0.34 }),
  Object.freeze({ open: 0.48, width: -0.38, protrude: 0.42 }),
]);

function clamp01(value) {
  return value <= 0 ? 0 : value >= 1 ? 1 : value;
}

function smoothstep(edge0, edge1, value) {
  if (edge0 === edge1) return value < edge0 ? 0 : 1;
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function low16Id(sourceNode) {
  return Number(sourceNode?.id) & 0xffff;
}

function findHeadNodes(mt7Nodes) {
  const byOffset = new Map(
    mt7Nodes.map((entry) => [entry?.sourceNode?.offset, entry]),
  );
  const candidates = mt7Nodes.filter((entry) => (
    MT7_HEAD_NODE_IDS.includes(low16Id(entry?.sourceNode))
  ));
  if (candidates.length === 0) return [];
  const torsoChildren = candidates.filter((entry) => {
    const parent = byOffset.get(entry.sourceNode?.parentOffset);
    return low16Id(parent?.sourceNode) === MT7_TORSO_NODE_ID;
  });
  return torsoChildren.length > 0 ? torsoChildren : candidates;
}

function eyeLocalZForHead(mt7Nodes, headEntry) {
  const headOffset = headEntry?.sourceNode?.offset;
  if (!Number.isInteger(headOffset)) return null;
  const eyeZValues = [];
  for (const entry of mt7Nodes) {
    if (entry?.sourceNode?.parentOffset !== headOffset) continue;
    if (!MT7_EYE_NODE_IDS.includes(low16Id(entry.sourceNode))) continue;
    const z = entry.transform?.position?.z ?? entry.sourceNode?.position?.[2];
    if (Number.isFinite(z)) eyeZValues.push(z);
  }
  if (eyeZValues.length === 0) return null;
  return eyeZValues.reduce((sum, value) => sum + value, 0) / eyeZValues.length;
}

function computeHeadRegionInfluences(localPoints, eyeLocalZ) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const point of localPoints) {
    if (point.x < minX) minX = point.x;
    if (point.x > maxX) maxX = point.x;
    if (point.y < minY) minY = point.y;
    if (point.y > maxY) maxY = point.y;
    if (point.z < minZ) minZ = point.z;
    if (point.z > maxZ) maxZ = point.z;
  }
  const spanX = maxX - minX;
  const halfSpanY = Math.max(Math.abs(minY), Math.abs(maxY), (maxY - minY) * 0.5);
  const spanZ = maxZ - minZ;
  if (spanX <= 1e-6 || halfSpanY <= 1e-6 || spanZ <= 1e-6) return null;

  // In MT7 head-local browser space: -X is face front, +Z is crown/up, +/-Y is lateral.
  const eyeNz = Number.isFinite(eyeLocalZ)
    ? clamp01((eyeLocalZ - minZ) / spanZ)
    : null;
  const upperCutoffNz = eyeNz !== null
    ? Math.max(0.32, Math.min(0.45, eyeNz - 0.08))
    : 0.44;
  const lowerCutoffNz = 0.04;
  const mouthCenterNz = lowerCutoffNz + (upperCutoffNz - lowerCutoffNz) * 0.56;

  // Amplitudes scale with the model's authored head size.
  const jawDropScale = spanZ * 0.085;
  const jawSwingBackScale = spanX * 0.025;
  const widthScale = halfSpanY * 0.06;
  const protrudeScale = spanX * 0.055;

  const influences = [];
  for (let i = 0; i < localPoints.length; i += 1) {
    const point = localPoints[i];
    const nx = (point.x - minX) / spanX;
    const ny = Math.abs(point.y) / halfSpanY;
    const nz = (point.z - minZ) / spanZ;

    if (nx >= 0.46 || ny >= 0.62 || nz <= lowerCutoffNz || nz >= upperCutoffNz) {
      continue;
    }

    const frontWeight = 1 - smoothstep(0.08, 0.46, nx);
    const sideWeight = 1 - smoothstep(0.18, 0.62, ny);
    const bottomFade = smoothstep(lowerCutoffNz, lowerCutoffNz + 0.09, nz);
    const topFade = 1 - smoothstep(upperCutoffNz - 0.11, upperCutoffNz, nz);
    const regionWeight = frontWeight * sideWeight * bottomFade * topFade;
    if (regionWeight <= 1e-4) continue;

    // Lower jaw/chin moves down more than upper lip; lips protrude forward (-X).
    const lowerBias = 1 - smoothstep(mouthCenterNz - 0.06, upperCutoffNz, nz);
    const openWeight = regionWeight * (0.35 + 0.65 * lowerBias);
    const lipBand = Math.exp(-(((nz - mouthCenterNz) / 0.11) ** 2));
    const cornerWeight = regionWeight * lipBand * smoothstep(0.05, 0.35, ny);
    const cornerSign = point.y >= 0 ? 1 : -1;
    const protrudeWeight = regionWeight * lipBand * (1 - smoothstep(0.15, 0.45, ny));

    influences.push({
      localIndex: i,
      openLocal: new BABYLON.Vector3(
        jawSwingBackScale * openWeight,
        0,
        -jawDropScale * openWeight,
      ),
      widthLocal: new BABYLON.Vector3(
        0,
        cornerSign * widthScale * cornerWeight,
        0,
      ),
      protrudeLocal: new BABYLON.Vector3(
        -protrudeScale * protrudeWeight,
        0,
        0,
      ),
    });
  }
  return influences;
}

function pushMeshInfluence(meshMap, mesh, positions, vertexIndex, bindMatrix, influence) {
  let entry = meshMap.get(mesh);
  if (!entry) {
    entry = {
      mesh,
      restPositions: Float32Array.from(positions),
      vertexIndices: [],
      openDeltas: [],
      widthDeltas: [],
      protrudeDeltas: [],
    };
    meshMap.set(mesh, entry);
  }
  const openDelta = bindMatrix
    ? BABYLON.Vector3.TransformNormal(influence.openLocal, bindMatrix)
    : influence.openLocal;
  const widthDelta = bindMatrix
    ? BABYLON.Vector3.TransformNormal(influence.widthLocal, bindMatrix)
    : influence.widthLocal;
  const protrudeDelta = bindMatrix
    ? BABYLON.Vector3.TransformNormal(influence.protrudeLocal, bindMatrix)
    : influence.protrudeLocal;

  entry.vertexIndices.push(vertexIndex);
  entry.openDeltas.push(openDelta.x, openDelta.y, openDelta.z);
  entry.widthDeltas.push(widthDelta.x, widthDelta.y, widthDelta.z);
  entry.protrudeDeltas.push(protrudeDelta.x, protrudeDelta.y, protrudeDelta.z);
}

const MT7_LIP_SYNC_BINDING_CACHE = new WeakMap();

/**
 * Resolves a vertex-level mouth/jaw lip-sync binding for a Shenmue II MT7
 * character model. Works on both GPU-rigged/merged MT7 rigs (the production
 * path in `loadNativeCharacterModel`) and unmerged transform-hierarchy MT7s.
 */
export function resolveShenmue2Mt7LipSync(model) {
  const root = model?.renderRoot;
  const mt7Nodes = root?._mt7Nodes;
  if (!Array.isArray(mt7Nodes) || mt7Nodes.length === 0) return null;
  if (MT7_LIP_SYNC_BINDING_CACHE.has(root)) {
    return MT7_LIP_SYNC_BINDING_CACHE.get(root);
  }

  const headNodes = findHeadNodes(mt7Nodes);
  if (headNodes.length === 0) return null;

  const meshMap = new Map();
  const rig = root._mt7CharacterGpuRig;

  if (rig?.boneByNodeOffset && Array.isArray(rig.skinnedMeshes)) {
    for (const headEntry of headNodes) {
      const bone = rig.boneByNodeOffset.get(headEntry.sourceNode.offset);
      if (!bone) continue;
      const boneIndex = bone.getIndex();
      const bindMatrix = bone.getBaseMatrix();
      const invBindMatrix = bindMatrix.clone().invert();
      const eyeLocalZ = eyeLocalZForHead(mt7Nodes, headEntry);

      const collected = [];
      const localPoints = [];
      for (const mesh of rig.skinnedMeshes) {
        if (!mesh || typeof mesh.getVerticesData !== "function") continue;
        const positions = mesh.getVerticesData(BABYLON.VertexBuffer.PositionKind);
        const indices = mesh.getVerticesData(BABYLON.VertexBuffer.MatricesIndicesKind);
        const weights = mesh.getVerticesData(BABYLON.VertexBuffer.MatricesWeightsKind);
        if (!positions || !indices || !weights) continue;
        const vertexCount = positions.length / 3;
        for (let v = 0; v < vertexCount; v += 1) {
          let headWeight = 0;
          const base = v * 4;
          for (let k = 0; k < 4; k += 1) {
            if (indices[base + k] === boneIndex) headWeight += weights[base + k];
          }
          if (headWeight <= 0.5) continue;
          const localPoint = BABYLON.Vector3.TransformCoordinates(
            BABYLON.Vector3.FromArray(positions, v * 3),
            invBindMatrix,
          );
          collected.push({ mesh, positions, vertexIndex: v });
          localPoints.push(localPoint);
        }
      }
      if (localPoints.length === 0) continue;
      const influences = computeHeadRegionInfluences(localPoints, eyeLocalZ);
      if (!influences?.length) continue;
      for (const influence of influences) {
        const target = collected[influence.localIndex];
        pushMeshInfluence(
          meshMap,
          target.mesh,
          target.positions,
          target.vertexIndex,
          bindMatrix,
          influence,
        );
      }
    }
  } else {
    for (const headEntry of headNodes) {
      const transform = headEntry?.transform;
      if (!transform?.getChildren) continue;
      const directMeshes = transform.getChildren().filter((child) => (
        child instanceof BABYLON.Mesh
        && child.isVerticesDataPresent(BABYLON.VertexBuffer.PositionKind)
        && child.getTotalVertices() > 0
      ));
      if (directMeshes.length === 0) continue;
      const eyeLocalZ = eyeLocalZForHead(mt7Nodes, headEntry);
      const collected = [];
      const localPoints = [];
      for (const mesh of directMeshes) {
        const positions = mesh.getVerticesData(BABYLON.VertexBuffer.PositionKind);
        if (!positions) continue;
        const vertexCount = positions.length / 3;
        for (let v = 0; v < vertexCount; v += 1) {
          collected.push({ mesh, positions, vertexIndex: v });
          localPoints.push(BABYLON.Vector3.FromArray(positions, v * 3));
        }
      }
      if (localPoints.length === 0) continue;
      const influences = computeHeadRegionInfluences(localPoints, eyeLocalZ);
      if (!influences?.length) continue;
      for (const influence of influences) {
        const target = collected[influence.localIndex];
        pushMeshInfluence(
          meshMap,
          target.mesh,
          target.positions,
          target.vertexIndex,
          null,
          influence,
        );
      }
    }
  }

  const meshTargets = [...meshMap.values()].map((entry) => Object.freeze({
    mesh: entry.mesh,
    restPositions: entry.restPositions,
    vertexIndices: Uint32Array.from(entry.vertexIndices),
    openDeltas: Float32Array.from(entry.openDeltas),
    widthDeltas: Float32Array.from(entry.widthDeltas),
    protrudeDeltas: Float32Array.from(entry.protrudeDeltas),
  }));
  const totalInfluencedVertices = meshTargets.reduce(
    (sum, target) => sum + target.vertexIndices.length,
    0,
  );
  if (totalInfluencedVertices === 0) {
    MT7_LIP_SYNC_BINDING_CACHE.set(root, null);
    return null;
  }

  const binding = Object.freeze({
    headNodes: Object.freeze(headNodes),
    meshTargets: Object.freeze(meshTargets),
    totalInfluencedVertices,
  });
  MT7_LIP_SYNC_BINDING_CACHE.set(root, binding);
  return binding;
}

export class Shenmue2Mt7LipSyncController {
  constructor(binding) {
    if (!binding?.meshTargets?.length) {
      throw new TypeError("MT7 lip-sync controller requires a valid binding");
    }
    this.binding = binding;
    this.scratchBuffers = binding.meshTargets.map((target) => {
      const buffer = target.mesh.getVertexBuffer(BABYLON.VertexBuffer.PositionKind);
      if (!buffer?.isUpdatable?.()) {
        const bounds = target.mesh.getBoundingInfo();
        const minimum = bounds.minimum.clone();
        const maximum = bounds.maximum.clone();
        target.mesh.setVerticesData(
          BABYLON.VertexBuffer.PositionKind,
          Float32Array.from(target.restPositions),
          true,
        );
        target.mesh.getBoundingInfo().reConstruct(
          minimum,
          maximum,
          target.mesh.getWorldMatrix(),
        );
      }
      return Float32Array.from(target.restPositions);
    });
    this.open = 0;
    this.width = 0;
    this.protrude = 0;
    this.targetOpen = 0;
    this.targetWidth = 0;
    this.targetProtrude = 0;
    this.transitionTicksRemaining = 0;
    this.apply();
  }

  get isAtRest() {
    return this.open === 0 && this.width === 0 && this.protrude === 0;
  }

  transition(pose, ticks) {
    if (!Number.isInteger(ticks) || ticks <= 0) {
      throw new TypeError("MT7 lip-sync transition ticks must be positive");
    }
    const shape = MT7_MOUTH_SHAPES_BY_POSE[pose] || MT7_MOUTH_SHAPES_BY_POSE[0];
    this.targetOpen = shape.open;
    this.targetWidth = shape.width;
    this.targetProtrude = shape.protrude;
    this.transitionTicksRemaining = ticks;
  }

  advanceTick() {
    if (this.transitionTicksRemaining <= 0) return false;
    const step = 1 / this.transitionTicksRemaining;
    this.open += (this.targetOpen - this.open) * step;
    this.width += (this.targetWidth - this.width) * step;
    this.protrude += (this.targetProtrude - this.protrude) * step;
    this.transitionTicksRemaining -= 1;
    if (this.transitionTicksRemaining === 0) {
      this.open = this.targetOpen;
      this.width = this.targetWidth;
      this.protrude = this.targetProtrude;
    }
    this.apply();
    return true;
  }

  reset() {
    this.open = 0;
    this.width = 0;
    this.protrude = 0;
    this.targetOpen = 0;
    this.targetWidth = 0;
    this.targetProtrude = 0;
    this.transitionTicksRemaining = 0;
    this.apply();
  }

  apply() {
    const open = this.open;
    const width = this.width;
    const protrude = this.protrude;
    const atRest = open === 0 && width === 0 && protrude === 0;

    for (let t = 0; t < this.binding.meshTargets.length; t += 1) {
      const target = this.binding.meshTargets[t];
      const output = this.scratchBuffers[t];
      output.set(target.restPositions);
      if (!atRest) {
        const { vertexIndices, openDeltas, widthDeltas, protrudeDeltas } = target;
        for (let i = 0; i < vertexIndices.length; i += 1) {
          const outOffset = vertexIndices[i] * 3;
          const deltaOffset = i * 3;
          output[outOffset] += (
            openDeltas[deltaOffset] * open
            + widthDeltas[deltaOffset] * width
            + protrudeDeltas[deltaOffset] * protrude
          );
          output[outOffset + 1] += (
            openDeltas[deltaOffset + 1] * open
            + widthDeltas[deltaOffset + 1] * width
            + protrudeDeltas[deltaOffset + 1] * protrude
          );
          output[outOffset + 2] += (
            openDeltas[deltaOffset + 2] * open
            + widthDeltas[deltaOffset + 2] * width
            + protrudeDeltas[deltaOffset + 2] * protrude
          );
        }
      }
      target.mesh.updateVerticesData(
        BABYLON.VertexBuffer.PositionKind,
        output,
        false,
        false,
      );
    }
  }
}

/**
 * Evaluates `shenmue-srf-mouth-cues-v1` lip-sync cues via `NativeLipSyncCuePlayer`
 * and drives an MT7 actor's mouth/jaw vertices in sync, restoring rest pose cleanly.
 */
export class Shenmue2Mt7FaceSpeech {
  constructor(binding) {
    this.controller = new Shenmue2Mt7LipSyncController(binding);
    this.player = new NativeLipSyncCuePlayer();
    this.frame = 0;
    this.cueIndex = -1;
    this.prefetched = false;
  }

  start(descriptor) {
    this.stop();
    const started = this.player.start(descriptor);
    if (started) this.#syncCue();
    return started;
  }

  advance(frames = 1) {
    if (!Number.isInteger(frames) || frames < 0) {
      throw new TypeError("MT7 speech frames must be a non-negative integer");
    }
    for (let index = 0; index < frames; index += 1) {
      this.controller.advanceTick();
      this.player.advance(1);
      this.#syncCue();
      if (
        !this.player.active
        && this.controller.transitionTicksRemaining === 0
        && !this.controller.isAtRest
      ) {
        this.controller.reset();
      }
      this.frame += 1;
    }
  }

  seekFrame(frame) {
    if (!Number.isInteger(frame) || frame < 0) {
      throw new TypeError("MT7 speech frame must be a non-negative integer");
    }
    if (frame < this.frame) {
      const descriptor = this.player.descriptor;
      if (descriptor) this.start(descriptor);
      else this.stop();
    }
    this.advance(frame - this.frame);
  }

  finish() {
    this.player.stop();
    this.cueIndex = -1;
    this.prefetched = false;
    this.controller.transition(0, 8);
  }

  stop() {
    this.controller.reset();
    this.player.stop();
    this.frame = 0;
    this.cueIndex = -1;
    this.prefetched = false;
  }

  snapshot() {
    return Object.freeze({
      frame: this.frame,
      active: this.player.active,
      pose: this.player.pose,
      open: this.controller.open,
      width: this.controller.width,
      protrude: this.controller.protrude,
      transitionTicksRemaining: this.controller.transitionTicksRemaining,
      isAtRest: this.controller.isAtRest,
    });
  }

  #syncCue() {
    const state = this.player.snapshot();
    if (state.cueIndex === this.cueIndex && state.prefetched === this.prefetched) {
      return;
    }
    this.cueIndex = state.cueIndex;
    this.prefetched = state.prefetched;
    if (state.transitionTicksRemaining > 0) {
      this.controller.transition(state.pose, state.transitionTicksRemaining);
    }
  }
}
