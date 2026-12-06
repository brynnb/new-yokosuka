import * as BABYLON from "../../src/rendering/babylonCore.js";
import { setSourceOrderRotation } from "../../src/Mt5InteractionRotation.js";
import { markWorldMeshDynamic } from "../../src/rendering/SceneSpatialIndex.js";

const ACTOR_TAG = /^[A-Z0-9_]{4}$/;

import { Quaternion } from "../../src/rendering/babylonCore.js";

function requireText(value, label) {
  if (typeof value !== "string" || !value.trim()) {
    throw new TypeError(`${label} must be non-empty text`);
  }
  return value.trim();
}

function vectorSnapshot(value, label) {
  const result = [value?.x, value?.y, value?.z];
  if (!result.every(Number.isFinite)) {
    throw new Error(`AUTH scene object ${label} is unavailable`);
  }
  return result;
}

function generatedVector(value, label) {
  if (!Array.isArray(value) || value.length !== 3 || !value.every(Number.isFinite)) {
    throw new Error(`AUTH scene object ${label} must contain three finite values`);
  }
  return Object.freeze([...value]);
}

function generatedPresentation(value, actorTag) {
  if (!value || typeof value !== "object") return null;
  return Object.freeze({
    position: generatedVector(value.position, `${actorTag} presentation position`),
    rotationDegrees: generatedVector(
      value.rotationDegrees,
      `${actorTag} presentation rotation`,
    ),
    scale: generatedVector(value.scale, `${actorTag} presentation scale`),
  });
}

function captureRoot(root) {
  return {
    enabled: root.isEnabled?.() !== false,
    position: vectorSnapshot(root.position, "position"),
    rotation: vectorSnapshot(root.rotation, "rotation"),
    scaling: vectorSnapshot(root.scaling, "scaling"),
    quaternion: root.rotationQuaternion
      ? [
          root.rotationQuaternion.x,
          root.rotationQuaternion.y,
          root.rotationQuaternion.z,
          root.rotationQuaternion.w,
        ]
      : null,
  };
}

function restoreRoot(root, snapshot) {
  root.position.set(...snapshot.position);
  root.rotation.set(...snapshot.rotation);
  root.scaling.set(...snapshot.scaling);
  if (snapshot.quaternion) {
    root.rotationQuaternion ||= Quaternion.Identity();
    root.rotationQuaternion.set(...snapshot.quaternion);
  } else {
    root.rotationQuaternion = null;
  }
  root.setEnabled(snapshot.enabled);
  root.computeWorldMatrix?.(true);
}

function captureExploration(root) {
  return {
    ...captureRoot(root),
    leased: true,
    nodes: [root, ...root.getDescendants(false)].map(node => ({
      node,
      metadata: node.metadata,
      isPickable: node.isPickable,
      checkCollisions: node.checkCollisions,
      frozen: Boolean(node.isWorldMatrixFrozen),
    })),
  };
}

function prepareRoot(root, actorTag) {
  for (const node of [root, ...root.getDescendants(false)]) {
    markWorldMeshDynamic(node);
    node.checkCollisions = false;
    node.isPickable = false;
    node.metadata = {
      ...(node.metadata || {}),
      cameraBlocker: false,
      nativeAseqSceneObject: actorTag,
    };
  }
  root.setEnabled(false);
}

function applyGeneratedPresentation(root, presentation) {
  root.position.set(
    -presentation.position[0],
    presentation.position[1],
    presentation.position[2],
  );
  setSourceOrderRotation(root, [
    BABYLON.Tools.ToRadians(presentation.rotationDegrees[0]),
    BABYLON.Tools.ToRadians(-presentation.rotationDegrees[1]),
    BABYLON.Tools.ToRadians(-presentation.rotationDegrees[2]),
  ]);
  root.scaling.set(...presentation.scale);
  root.computeWorldMatrix?.(true);
}

export class NativeAseqSceneObjectRuntime {
  constructor({ definitions, instantiateAsset = null } = {}) {
    if (!definitions || Array.isArray(definitions) || typeof definitions !== "object") {
      throw new TypeError("AUTH scene objects require generated definitions");
    }
    this.definitions = new Map(Object.entries(definitions).map(([actorTag, value]) => {
      const normalized = actorTag.toUpperCase();
      if (!ACTOR_TAG.test(normalized)) {
        throw new TypeError(`AUTH scene object tag ${actorTag} is invalid`);
      }
      const lifecycle = value?.lifecycle?.kind || "auth-scoped";
      if (!["auth-scoped", "room-script-persistent", "native-composite-owner"].includes(
        lifecycle,
      )) {
        throw new Error(`AUTH scene object ${normalized} lifecycle is invalid`);
      }
      const initialPresentation = generatedPresentation(
        value?.initialPresentation,
        normalized,
      );
      if (lifecycle === "room-script-persistent" && !initialPresentation) {
        throw new Error(
          `AUTH persistent scene object ${normalized} has no initial presentation`,
        );
      }
      if (value?.visualStyle != null && value.visualStyle !== "unlit-additive") {
        throw new Error(`AUTH scene object ${normalized} visual style is invalid`);
      }
      const assetFormat = value?.assetFormat || "MT5";
      if (!["MT5", "MT7"].includes(assetFormat)) {
        throw new Error(`AUTH scene object ${normalized} asset format is invalid`);
      }
      return [normalized, Object.freeze({
        actorTag: normalized,
        visualStyle: value?.visualStyle || null,
        referenceOnly: value?.referenceOnly === true,
        includeUntexturedGeometry: value?.includeUntexturedGeometry === true,
        objectTag: value?.objectTag ? requireText(value.objectTag, `${normalized} world object tag`) : null,
        model: requireText(value?.model, `${normalized} model`),
        browserFilename: requireText(
          value?.browserFilename,
          `${normalized} browser filename`,
        ),
        assetPath: value?.assetPath
          ? requireText(value.assetPath, `${normalized} asset path`)
          : null,
        textureAssetPath: value?.textureAssetPath
          ? requireText(value.textureAssetPath, `${normalized} texture asset path`)
          : null,
        assetFormat,
        replacesTransitionId: value?.replacesTransitionId
          ? requireText(value.replacesTransitionId, `${normalized} replaced transition`)
          : null,
        lifecycle,
        initialPresentation,
      })];
    }));
    if (this.definitions.size === 0) {
      throw new Error("AUTH scene object definitions are empty");
    }
    this.actorTags = new Set(this.definitions.keys());
    this.persistentActorTags = new Set(
      [...this.definitions].filter(
        ([, value]) => value.lifecycle === "room-script-persistent",
      ).map(([actorTag]) => actorTag),
    );
    this.compositeActorTags = new Set(
      [...this.definitions].filter(
        ([, value]) => value.lifecycle === "native-composite-owner",
      ).map(([actorTag]) => actorTag),
    );
    this.objects = new Map();
    this.instantiateAsset = instantiateAsset;
    this.ownedRoots = new Set();
    this.replacedWorldRoots = new Map();
    this.active = null;
    this.program = null;
    this.preparedOpacityTracks = [];
  }

  async load(roots) {
    if (!Array.isArray(roots)) {
      throw new TypeError("AUTH scene objects require loaded world roots");
    }
    this.clear();
    for (const [actorTag, definition] of this.definitions) {
      if (definition.replacesTransitionId) {
        const replacements = roots.filter(root => (
          root?.metadata?.interactiveMapTransition?.transition?.id === definition.replacesTransitionId
        ));
        if (replacements.length !== 1 || this.replacedWorldRoots.has(replacements[0])) {
          throw new Error(`AUTH scene object ${actorTag} expected one unleased transition ${definition.replacesTransitionId}; found ${replacements.length}`);
        }
        const root = replacements[0];
        this.replacedWorldRoots.set(root, { enabled: root.isEnabled(false), leased: true });
        root.setEnabled(false);
      }
      let matches = definition.referenceOnly ? [] : roots.filter(root => (
        root?._filename?.toUpperCase() === definition.browserFilename.toUpperCase()
        && (!definition.objectTag || root.metadata?.runtimeObject?.objectTag === definition.objectTag)
      ));
      if (matches.length === 0 && (definition.assetPath || definition.referenceOnly)) {
        if (typeof this.instantiateAsset !== "function") {
          throw new Error(`AUTH scene object ${actorTag} has no package asset loader`);
        }
        const loaded = await this.instantiateAsset(definition);
        if (!Array.isArray(loaded)) {
          throw new Error(`AUTH scene object ${actorTag} loader returned no roots`);
        }
        for (const root of loaded) this.ownedRoots.add(root);
        matches = loaded.filter(root => (
          root?._filename?.toUpperCase() === definition.browserFilename.toUpperCase()
        ));
      }
      if (matches.length !== 1) {
        throw new Error(
          `AUTH scene object ${actorTag} expected one ${definition.browserFilename}; `
          + `found ${matches.length}`,
        );
      }
      const root = matches[0];
      // Interactive targets and explicitly selected logical world placements
      // belong to exploration. Legacy cinematic/composite roots are different:
      // their program owns visibility and must still leave them hidden.
      const explorationSnapshot = !this.ownedRoots.has(root)
        && (definition.objectTag || Object.keys(root.metadata || {}).some(key => key.startsWith("interactive")))
        ? captureExploration(root) : null;
      prepareRoot(root, actorTag);
      this.objects.set(actorTag, Object.freeze({
        actorCode: actorTag,
        root,
        explorationSnapshot,
        model: null,
        sceneObject: true,
      }));
    }
    return this.objects.size;
  }

  prepareActivity(activity) {
    if (this.active) {
      throw new Error("AUTH scene-object state cannot change during ownership");
    }
    const seen = new Set();
    this.preparedOpacityTracks = (activity?.authoredSceneObjectOpacityTracks || []).map(track => {
      const tag=String(track?.actorTag || "").toUpperCase();
      if(!this.objects.has(tag)||seen.has(tag)||!track.evidence||!Array.isArray(track.keyframes)||track.keyframes.length<2
        ||track.keyframes.some((key,index)=>!Number.isSafeInteger(key.frame)||key.frame<0||key.frame>activity.durationFrames
          ||!Number.isFinite(key.opacity)||key.opacity<0||key.opacity>1||(index>0&&key.frame<=track.keyframes[index-1].frame))
        ||track.keyframes[0].frame!==0||!Number.isFinite(track.depthBias??0)) {
        throw new Error(`AUTH activity ${activity?.activityId} has invalid authored scene-object opacity`);
      }
      seen.add(tag);
      return {actorTag:tag,keyframes:track.keyframes,depthBias:track.depthBias??0};
    });
    for (const [root, snapshot] of this.replacedWorldRoots) {
      if (!snapshot.leased) {
        snapshot.enabled = root.isEnabled(false);
        snapshot.leased = true;
        root.setEnabled(false);
      }
    }
    for (const [actorTag, record] of this.objects) {
      if (record.explorationSnapshot && !record.explorationSnapshot.leased) {
        Object.assign(record.explorationSnapshot, captureExploration(record.root));
        prepareRoot(record.root, actorTag);
      }
    }
    if (this.persistentActorTags.size === 0) return true;
    if (!activity?.activityId || !Array.isArray(activity.nativeSceneObjectStates)) {
      throw new TypeError("AUTH activity has no generated scene-object state");
    }
    const states = new Map();
    for (const state of activity.nativeSceneObjectStates) {
      const actorTag = String(state?.actorTag || "").toUpperCase();
      if (
        !this.persistentActorTags.has(actorTag)
        || typeof state.presented !== "boolean"
        || states.has(actorTag)
      ) {
        throw new Error(`AUTH activity ${activity.activityId} has invalid scene-object state`);
      }
      states.set(actorTag, state.presented);
    }
    if (states.size !== this.persistentActorTags.size) {
      throw new Error(`AUTH activity ${activity.activityId} has incomplete scene-object state`);
    }
    for (const actorTag of this.persistentActorTags) {
      const definition = this.definitions.get(actorTag);
      const root = this.objects.get(actorTag)?.root;
      if (!root) throw new Error(`AUTH persistent scene object ${actorTag} is not loaded`);
      applyGeneratedPresentation(root, definition.initialPresentation);
      root.setEnabled(states.get(actorTag));
      root.metadata = {
        ...(root.metadata || {}),
        nativeAseqPersistentSceneObject: actorTag,
      };
      root.computeWorldMatrix?.(true);
    }
    return true;
  }

  begin(owner, actorTags) {
    if (this.active) throw new Error("AUTH scene objects are already owned");
    if (owner === null || owner === undefined) {
      throw new TypeError("AUTH scene objects require an owner");
    }
    if (
      !Array.isArray(actorTags)
      || actorTags.length === 0
      || new Set(actorTags).size !== actorTags.length
    ) {
      throw new TypeError("AUTH scene object ownership must be non-empty and unique");
    }
    const records = actorTags.map((value) => {
      const actorTag = String(value || "").toUpperCase();
      const record = this.objects.get(actorTag);
      if (!record) throw new Error(`AUTH scene object ${actorTag} is unavailable`);
      return record;
    });
    this.active = {
      owner,
      presentationStates: new Map(),
      opacityTracks: this.preparedOpacityTracks,
      opacityMeshes: [],
      opacityMaterials: new Map(),
      snapshots: new Map(records.map(record => [
        record.actorCode,
        captureRoot(record.root),
      ])),
    };
    try {
      for(const track of this.active.opacityTracks){
        if(!this.active.snapshots.has(track.actorTag))throw Error(`AUTH opacity actor ${track.actorTag} is not owned`);
        const root=this.objects.get(track.actorTag).root;
        if(!this.ownedRoots.has(root))throw Error(`AUTH opacity actor ${track.actorTag} must be package-owned`);
        const meshes=root.getChildMeshes().filter(mesh=>mesh.material);
        if(!meshes.length)throw Error(`AUTH opacity actor ${track.actorTag} has no renderable material`);
        for(const mesh of meshes){
          const material=mesh.material;
          for(const [otherTag,record] of this.objects){
            if(otherTag!==track.actorTag&&record.root.getChildMeshes().some(other=>other.material===material)) {
              throw Error("AUTH opacity actors cannot share a material");
            }
          }
          this.active.opacityMeshes.push({mesh,visibility:mesh.visibility,actorTag:track.actorTag});
          if(!this.active.opacityMaterials.has(material))this.active.opacityMaterials.set(material,{
            transparencyMode:material.transparencyMode,disableDepthWrite:material.disableDepthWrite,zOffset:material.zOffset,zOffsetUnits:material.zOffsetUnits,
          });
          material.transparencyMode=BABYLON.Material.MATERIAL_ALPHABLEND;
          material.disableDepthWrite=true;
          material.zOffset=track.depthBias;material.zOffsetUnits=track.depthBias;
        }
      }
    } catch(error) { this.end(owner);throw error; }
    // Native entry setup belongs to the activity lease, not the shared asset.
    // AUTH movement supplies position/rotation afterward but carries no scale
    // channel (for example, JOMO's enlarged dream mirrors).
    for (const record of records) {
      const definition = this.definitions.get(record.actorCode);
      if (definition.lifecycle === "auth-scoped" && definition.initialPresentation) {
        applyGeneratedPresentation(record.root, definition.initialPresentation);
      }
    }
    return records;
  }

  beginProgram(owner) {
    if (this.program) {
      throw new Error("AUTH scene-object program is already owned");
    }
    if (this.active) {
      throw new Error("AUTH scene-object program cannot begin during activity ownership");
    }
    if (owner === null || owner === undefined) {
      throw new TypeError("AUTH scene-object program requires an owner");
    }
    // A native program may mutate room-script-persistent objects between
    // AUTH activities (for example OP00 presents MNLF before its first
    // activity).  They need the same outer lease as composite-owned objects:
    // the program presentation bridge can then apply those mutations, while
    // endProgram still restores the pre-program world state.
    const programActorTags = new Set([
      ...this.compositeActorTags,
      ...this.persistentActorTags,
    ]);
    const records = [...programActorTags].map((actorTag) => {
      const record = this.objects.get(actorTag);
      if (!record) {
        throw new Error(`AUTH composite scene object ${actorTag} is unavailable`);
      }
      return record;
    });
    this.program = {
      owner,
      snapshots: new Map(records.map(record => [
        record.actorCode,
        captureRoot(record.root),
      ])),
    };
    return records;
  }

  activate(owner, actorTagValue) {
    if (this.active?.owner !== owner) return false;
    const actorTag = String(actorTagValue || "").toUpperCase();
    if (!this.active.snapshots.has(actorTag)) return false;
    const record = this.objects.get(actorTag);
    // AUTH movement updates continue while a callback hides an effect. Moving
    // an object must not undo its explicit stage visibility every frame.
    record.root.setEnabled(this.active.presentationStates.get(actorTag) ?? true);
    record.root.computeWorldMatrix?.(true);
    return true;
  }

  applyTransform(owner, actorTag, pose) {
    if (this.active?.owner !== owner || !this.active.snapshots.has(actorTag)
      || ![pose?.x, pose?.y, pose?.z, pose?.rotationX, pose?.rotationY, pose?.rotationZ].every(Number.isFinite)) return false;
    const root = this.objects.get(actorTag)?.root;
    if (!root) return false;
    // Authored movement uses the same native coordinates as AUTH. Preserve
    // the leased entry scale; a movement curve does not contain scale channels.
    applyGeneratedPresentation(root, {
      position: [pose.x, pose.y, pose.z],
      rotationDegrees: [pose.rotationX, pose.rotationY, pose.rotationZ],
      scale: vectorSnapshot(root.scaling, "movement scale"),
    });
    return this.activate(owner, actorTag);
  }

  applyStateCue(cue) {
    const record = this.objects.get(cue?.actorTag);
    if (!record || !this.active?.snapshots.has(cue.actorTag)) {
      throw new Error(`AUTH scene-object cue ${cue?.actorTag} has no activity ownership`);
    }
    if (cue.presented !== undefined) {
      if (typeof cue.presented !== "boolean") throw new Error("AUTH scene-object visibility is invalid");
      this.active.presentationStates.set(cue.actorTag, cue.presented);
      record.root.setEnabled(cue.presented);
    }
    if (cue.scale !== undefined) record.root.scaling.set(...generatedVector(cue.scale, "cue scale"));
    record.root.computeWorldMatrix?.(true);
    return true;
  }

  applyAuthoredOpacity(frame) {
    if(!Number.isSafeInteger(frame) || frame<0)return false;
    if(!this.active)return this.preparedOpacityTracks.length===0;
    for(const track of this.active.opacityTracks){
      let previous=track.keyframes[0],next=previous;
      for(const key of track.keyframes){if(key.frame<=frame)previous=key;else{next=key;break;}next=key;}
      const t=next.frame===previous.frame?0:(frame-previous.frame)/(next.frame-previous.frame);
      const opacity=previous.opacity+(next.opacity-previous.opacity)*t;
      for(const state of this.active.opacityMeshes)if(state.actorTag===track.actorTag)state.mesh.visibility=state.visibility*opacity;
    }
    return true;
  }

  end(owner, reason = "stopped") {
    if (this.active?.owner !== owner) return false;
    for(const state of this.active.opacityMeshes)state.mesh.visibility=state.visibility;
    for(const [material,state] of this.active.opacityMaterials)Object.assign(material,state);
    const successful = reason === "complete" || reason === "replaced";
    for (const [actorTag, snapshot] of this.active.snapshots) {
      const programOwnsActor = this.program?.snapshots.has(actorTag) === true;
      if (!successful || !programOwnsActor) {
        restoreRoot(this.objects.get(actorTag).root, snapshot);
      }
    }
    this.active = null;
    this.preparedOpacityTracks = [];
    return true;
  }

  endProgram(owner) {
    if (this.program?.owner !== owner) return false;
    if (this.active) {
      throw new Error("AUTH scene-object program cannot end during activity ownership");
    }
    for (const [actorTag, snapshot] of this.program.snapshots) {
      restoreRoot(this.objects.get(actorTag).root, snapshot);
    }
    this.program = null;
    return true;
  }

  releaseStandaloneObjects() {
    // Continuous room programs retain their props across AUTH subleases.
    // Ordinary scenes release the borrow without discarding cached assets.
    if (this.active || this.program) return false;
    for (const [root, snapshot] of this.replacedWorldRoots) {
      if (!snapshot.leased) continue;
      root.setEnabled(snapshot.enabled);
      snapshot.leased = false;
    }
    for (const record of this.objects.values()) {
      const snapshot = record.explorationSnapshot;
      // prepareActivity enables room fixtures before AUTH takes its sublease.
      // Its snapshot therefore still has them enabled at the end. Keep warm
      // assets cached, but never leave a standalone film's room in gameplay.
      // An outer native program deliberately retains them between activities.
      if (!snapshot && this.persistentActorTags.has(record.actorCode)) {
        record.root.setEnabled(false);
      }
      if (!snapshot?.leased) continue;
      restoreRoot(record.root, snapshot);
      for (const state of snapshot.nodes) {
        state.node.metadata = state.metadata;
        state.node.isPickable = state.isPickable;
        state.node.checkCollisions = state.checkCollisions;
        state.node.computeWorldMatrix?.(true);
        if (state.frozen) state.node.freezeWorldMatrix?.();
      }
      snapshot.leased = false;
    }
    return true;
  }

  clear() {
    if (this.active) this.end(this.active.owner);
    if (this.program) this.endProgram(this.program.owner);
    this.releaseStandaloneObjects();
    for (const record of this.objects.values()) {
      if (!record.explorationSnapshot) record.root.setEnabled(false);
    }
    this.objects.clear();
    this.replacedWorldRoots.clear();
    // Package roots are instantiated by their own loader, including their
    // materials and textures. Borrowed world roots are not in this set.
    for (const root of this.ownedRoots) root.dispose?.(false, true);
    this.ownedRoots.clear();
  }
}

export function createNativeAseqSceneObjectRuntime(options) {
  return new NativeAseqSceneObjectRuntime(options);
}
