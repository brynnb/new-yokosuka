import * as BABYLON from "@babylonjs/core";
import { Mt7Loader } from "../../src/Mt7Loader.js";

export const SHENMUE2_MT7_LEFT_WRIST_NODE_ID = 0xffbf; // -65
export const SHENMUE2_MT7_RIGHT_WRIST_NODE_ID = 0xffbe; // -66

const SIDE_SPECS = Object.freeze({
  left: Object.freeze({
    sideName: "left",
    suffix: "TL",
    wristNodeId: SHENMUE2_MT7_LEFT_WRIST_NODE_ID,
    preferredParentId: 0x0007,
  }),
  right: Object.freeze({
    sideName: "right",
    suffix: "TR",
    wristNodeId: SHENMUE2_MT7_RIGHT_WRIST_NODE_ID,
    preferredParentId: 0x000c,
  }),
});

function toArrayBuffer(input, label) {
  if (input instanceof ArrayBuffer) return input;
  if (ArrayBuffer.isView(input)) {
    return input.buffer.slice(
      input.byteOffset,
      input.byteOffset + input.byteLength,
    );
  }
  throw new TypeError(`${label} must be binary data`);
}

async function sha256Hex(buffer) {
  if (typeof globalThis.crypto?.subtle?.digest !== "function") return null;
  const digest = new Uint8Array(
    await globalThis.crypto.subtle.digest("SHA-256", buffer),
  );
  return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function resolveSideAssetRecord(sideValue) {
  if (typeof sideValue === "string" && sideValue.trim()) {
    return { assetPath: sideValue.trim(), browserFilename: null };
  }
  if (sideValue && typeof sideValue === "object") {
    const assetPath = String(sideValue.assetPath || sideValue.path || "").trim();
    if (!assetPath) return null;
    return {
      assetPath,
      browserFilename: sideValue.browserFilename || null,
      byteLength: sideValue.byteLength,
      sha256: sideValue.sha256,
    };
  }
  return null;
}

async function loadOptionalVerifiedAsset(loadAsset, record, label) {
  const buffer = toArrayBuffer(await loadAsset(record.assetPath), label);
  if (Number.isInteger(record.byteLength) && buffer.byteLength !== record.byteLength) {
    throw new Error(
      `${label} byte length ${buffer.byteLength} differs from expected ${record.byteLength}`,
    );
  }
  if (typeof record.sha256 === "string" && record.sha256.length === 64) {
    const digest = await sha256Hex(buffer);
    if (digest && digest !== record.sha256.toLowerCase()) {
      throw new Error(`${label} SHA-256 differs from its configured manifest`);
    }
  }
  return buffer;
}

function low16Id(sourceNode) {
  return Number(sourceNode?.id) & 0xffff;
}

function findMt7WristEntry(actorModel, sideSpec) {
  const nodes = actorModel?.renderRoot?._mt7Nodes || actorModel?.mt7MotionNodes;
  if (!Array.isArray(nodes) || nodes.length === 0) return null;
  const byOffset = new Map(
    nodes.map((entry) => [entry?.sourceNode?.offset, entry]),
  );
  const candidates = nodes.filter(
    (entry) => low16Id(entry?.sourceNode) === sideSpec.wristNodeId && entry?.transform,
  );
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0];
  return (
    candidates.find((entry) => {
      const parent = byOffset.get(entry.sourceNode?.parentOffset);
      return low16Id(parent?.sourceNode) === sideSpec.preferredParentId;
    })
    || candidates.find((entry) => entry.motionTerminal === true)
    || candidates[0]
  );
}

function collectDescendantNodeOffsets(nodes, rootOffset) {
  const offsets = new Set([rootOffset]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const entry of nodes) {
      const offset = entry?.sourceNode?.offset;
      const parentOffset = entry?.sourceNode?.parentOffset;
      if (
        Number.isInteger(offset)
        && !offsets.has(offset)
        && offsets.has(parentOffset)
      ) {
        offsets.add(offset);
        changed = true;
      }
    }
  }
  return offsets;
}

function collectSeparateBodyHandMeshes(actorModel, wristEntry, excludeRoot) {
  const renderRoot = actorModel?.renderRoot;
  const nodes = renderRoot?._mt7Nodes || [];
  const rootOffset = wristEntry?.sourceNode?.offset;
  if (!renderRoot || !Number.isInteger(rootOffset)) return [];

  const handOffsets = collectDescendantNodeOffsets(nodes, rootOffset);
  const hiddenSet = new Set();
  const excludedMeshes = new Set(
    excludeRoot ? [excludeRoot, ...(excludeRoot.getChildMeshes?.(false) || [])] : [],
  );

  // 1. Unmerged GPU-rigged MT7 meshes carry per-node `mt7NodeOffset` metadata.
  // Merged GPU body meshes omit `mt7NodeOffset` and must remain visible so the
  // rest of the actor's body/arms are untouched.
  const rig = renderRoot._mt7CharacterGpuRig;
  if (Array.isArray(rig?.skinnedMeshes)) {
    for (const mesh of rig.skinnedMeshes) {
      if (
        mesh
        && !excludedMeshes.has(mesh)
        && Number.isInteger(mesh.metadata?.mt7NodeOffset)
        && handOffsets.has(mesh.metadata.mt7NodeOffset)
      ) {
        hiddenSet.add(mesh);
      }
    }
  }

  // 2. Transform-hierarchical (non-GPU-rigged) MT7 models parent each node's
  // meshes directly beneath that node's TransformNode.
  for (const entry of nodes) {
    if (!handOffsets.has(entry?.sourceNode?.offset)) continue;
    const children = entry?.transform?.getChildren?.() || [];
    for (const child of children) {
      if (
        child instanceof BABYLON.Mesh
        && !excludedMeshes.has(child)
        && child.getTotalVertices?.() > 0
      ) {
        hiddenSet.add(child);
      }
    }
  }

  return [...hiddenSet].map((mesh) => ({
    mesh,
    wasEnabled: mesh.isEnabled(),
  }));
}

function syncHandRootToWrist(handRoot, wristTransform) {
  if (handRoot.parent !== wristTransform) {
    handRoot.parent = wristTransform;
  }
  handRoot.position.set(0, 0, 0);
  if (!handRoot.rotationQuaternion) {
    handRoot.rotationQuaternion = BABYLON.Quaternion.Identity();
  } else {
    handRoot.rotationQuaternion.set(0, 0, 0, 1);
  }
  handRoot.rotation.set(0, 0, 0);
  handRoot.scaling.set(1, 1, 1);
  wristTransform.computeWorldMatrix?.(true);
  handRoot.computeWorldMatrix?.(true);
  for (const mesh of handRoot.getChildMeshes?.(false) || []) {
    mesh.computeWorldMatrix?.(true);
  }
}

export class Shenmue2Mt7HandPresentation {
  constructor({ scene, actors, definitions = {}, loadAsset } = {}) {
    if (
      !scene
      || typeof actors?.activeActor !== "function"
      || !definitions
      || typeof loadAsset !== "function"
    ) {
      throw new TypeError(
        "Shenmue II MT7 hand presentation requires scene, actors, definitions, and loadAsset",
      );
    }
    this.scene = scene;
    this.actors = actors;
    this.definitions = new Map(
      Object.entries(definitions)
        .filter(([, def]) => def && typeof def === "object")
        .map(([actorTag, def]) => [String(actorTag).toUpperCase(), def]),
    );
    this.loadAsset = loadAsset;
    this.entries = new Map();
    this.pending = new Map();
    this.active = null;
  }

  async prepare({ actors: actorTags } = {}) {
    const requested = Array.isArray(actorTags)
      ? [...new Set(actorTags.map((tag) => String(tag || "").toUpperCase()))]
          .filter((tag) => this.definitions.has(tag))
      : [...this.definitions.keys()];
    if (requested.length === 0) return true;
    const results = await Promise.allSettled(
      requested.map((actorTag) => this.#prepareActor(actorTag)),
    );
    const failed = results.find((result) => result.status === "rejected");
    if (failed) throw failed.reason;
    return true;
  }

  begin(owner, actorTags = []) {
    if (this.active) {
      throw new Error("Shenmue II MT7 hands are already owned");
    }
    const hands = new Map();
    try {
      for (const value of actorTags || []) {
        const actorTag = String(value || "").toUpperCase();
        if (!this.definitions.has(actorTag)) continue;
        const entry = this.entries.get(actorTag);
        if (!entry) {
          throw new Error(
            `Shenmue II MT7 HAND assets for ${actorTag} were not prepared`,
          );
        }
        const actor = this.actors.activeActor(actorTag);
        const actorModel = actor?.model;
        if (!actorModel?.renderRoot?._mt7Nodes?.length) continue;

        const sides = {};
        let attachedAny = false;
        for (const sideName of ["left", "right"]) {
          const sideAsset = entry[sideName];
          if (!sideAsset?.root) continue;
          const wristEntry = findMt7WristEntry(actorModel, SIDE_SPECS[sideName]);
          if (!wristEntry?.transform) continue;

          const hiddenBodyMeshes = collectSeparateBodyHandMeshes(
            actorModel,
            wristEntry,
            sideAsset.root,
          );
          for (const record of hiddenBodyMeshes) {
            record.mesh.setEnabled(false);
          }

          syncHandRootToWrist(sideAsset.root, wristEntry.transform);
          sideAsset.root.setEnabled(true);
          sides[sideName] = {
            sideName,
            sideAsset,
            wristEntry,
            wristTransform: wristEntry.transform,
            hiddenBodyMeshes,
          };
          attachedAny = true;
        }
        if (attachedAny) {
          hands.set(actorTag, { actorTag, actor, entry, sides });
        }
      }
      this.active = { owner, hands };
      if (!this.apply(owner)) {
        throw new Error("Shenmue II MT7 HAND initial pose could not be applied");
      }
      return true;
    } catch (error) {
      for (const hand of hands.values()) this.#releaseHand(hand);
      this.active = null;
      throw error;
    }
  }

  apply(owner) {
    if (this.active?.owner !== owner) return false;
    for (const hand of this.active.hands.values()) {
      const renderRoot = hand.actor?.model?.renderRoot;
      renderRoot?.computeWorldMatrix?.(true);
      for (const activeSide of Object.values(hand.sides)) {
        syncHandRootToWrist(
          activeSide.sideAsset.root,
          activeSide.wristTransform,
        );
      }
    }
    return true;
  }

  play(owner) {
    return this.active?.owner === owner;
  }

  reset() {
    return !this.active;
  }

  end(owner) {
    if (this.active?.owner !== owner) return false;
    for (const hand of this.active.hands.values()) {
      this.#releaseHand(hand);
    }
    this.active = null;
    return true;
  }

  clear() {
    if (this.active) {
      for (const hand of this.active.hands.values()) {
        this.#releaseHand(hand);
      }
      this.active = null;
    }
    for (const entry of this.entries.values()) {
      for (const sideName of ["left", "right"]) {
        const side = entry[sideName];
        if (!side) continue;
        side.root?.setEnabled(false);
        if (side.root) side.root.parent = null;
        side.root?.dispose?.(false, true);
        side.loader?.clearCaches?.();
      }
    }
    this.entries.clear();
    this.pending.clear();
    return true;
  }

  async #prepareActor(actorTag) {
    if (this.entries.has(actorTag)) return this.entries.get(actorTag);
    if (this.pending.has(actorTag)) return this.pending.get(actorTag);
    const pending = this.#loadActor(actorTag);
    this.pending.set(actorTag, pending);
    try {
      const entry = await pending;
      this.entries.set(actorTag, entry);
      return entry;
    } finally {
      this.pending.delete(actorTag);
    }
  }

  async #loadActor(actorTag) {
    const definition = this.definitions.get(actorTag);
    const leftRecord = resolveSideAssetRecord(definition.left);
    const rightRecord = resolveSideAssetRecord(definition.right);
    if (!leftRecord && !rightRecord) {
      throw new Error(`Shenmue II MT7 HAND definition for ${actorTag} has no left/right assets`);
    }

    const textureRecord = definition.textureAssetPath
      ? {
          assetPath: String(definition.textureAssetPath).trim(),
          byteLength: definition.textureByteLength,
          sha256: definition.textureSha256,
        }
      : null;

    const [leftBuffer, rightBuffer, textureBuffer] = await Promise.all([
      leftRecord
        ? loadOptionalVerifiedAsset(this.loadAsset, leftRecord, `${actorTag} left MT7 HAND`)
        : null,
      rightRecord
        ? loadOptionalVerifiedAsset(this.loadAsset, rightRecord, `${actorTag} right MT7 HAND`)
        : null,
      textureRecord
        ? loadOptionalVerifiedAsset(this.loadAsset, textureRecord, `${actorTag} MT7 HAND textures`)
        : null,
    ]);

    const loadSide = (sideName, buffer, record) => {
      if (!buffer) return null;
      const spec = SIDE_SPECS[sideName];
      const loader = new Mt7Loader(this.scene);
      const sourceFilename = record.browserFilename
        || `${definition.handCode || actorTag.replace(/_+$/, "")}_${spec.suffix}.MT7`;
      const [root] = loader.load(buffer, textureBuffer, {
        sourceFilename,
        assetKind: "CHRM",
      });
      if (!root) {
        loader.clearCaches();
        throw new Error(`${actorTag} ${sideName} MT7 HAND model did not render`);
      }
      const childMeshes = root.getChildMeshes(false);
      const vertexCount = childMeshes.reduce(
        (sum, mesh) => sum + (mesh.getTotalVertices?.() || 0),
        0,
      );
      if (childMeshes.length === 0 || vertexCount === 0) {
        root.dispose(false, true);
        loader.clearCaches();
        throw new Error(`${actorTag} ${sideName} MT7 HAND model has no geometry`);
      }
      root.name = `shenmue2_mt7_hand_${actorTag}_${sideName}`;
      root.setEnabled(false);
      for (const node of root.getDescendants(false)) {
        node.isPickable = false;
        node.checkCollisions = false;
        node.metadata = { ...(node.metadata || {}), cameraBlocker: false };
      }
      return {
        sideName,
        sourceFilename,
        loader,
        root,
        meshCount: childMeshes.length,
        vertexCount,
      };
    };

    let left = null;
    let right = null;
    try {
      left = loadSide("left", leftBuffer, leftRecord);
      right = loadSide("right", rightBuffer, rightRecord);
    } catch (error) {
      if (left) {
        left.root.dispose(false, true);
        left.loader.clearCaches();
      }
      if (right) {
        right.root.dispose(false, true);
        right.loader.clearCaches();
      }
      throw error;
    }

    return {
      actorTag,
      definition,
      left,
      right,
    };
  }

  #releaseHand(hand) {
    for (const activeSide of Object.values(hand.sides)) {
      const root = activeSide.sideAsset?.root;
      if (root) {
        root.setEnabled(false);
        root.parent = null;
      }
      for (const record of activeSide.hiddenBodyMeshes || []) {
        if (record.mesh && !record.mesh.isDisposed?.()) {
          record.mesh.setEnabled(record.wasEnabled);
        }
      }
    }
  }
}

export function createShenmue2Mt7HandPresentation(options) {
  return new Shenmue2Mt7HandPresentation(options);
}
