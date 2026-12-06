import { Color3, Color4, Layer, RawTexture } from "../../src/rendering/babylonCore.js";
import { validateLightingOverride } from "../../src/LightingInterpolation.js";
import { acquireResidentStageIsolation } from "./ResidentStageIsolation.js";

function requireText(value, label) {
  if (typeof value !== "string" || !value.trim()) {
    throw new TypeError(`${label} must be non-empty text`);
  }
  return value.trim();
}

function requireAddress(value, label) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new TypeError(`${label} must be a non-negative integer`);
  }
  return value;
}

export class NativeAseqMapLayerRuntime {
  constructor({ definitions = [], geometryMasks = [], scene = null, acquireEnvironmentIsolation = null,
    acquireActivityLighting = null, acquireActorIsolation = null } = {}) {
    if (!Array.isArray(definitions)) {
      throw new TypeError("AUTH map visibility requires generated definitions");
    }
    this.definitions = new Map();
    const filenames = new Set();
    for (const value of definitions) {
      const nativeName = requireText(value?.nativeName, "AUTH map visibility name");
      if (this.definitions.has(nativeName)) {
        throw new Error(`AUTH map visibility model ${nativeName} is duplicated`);
      }
      const browserFilename = requireText(
        value.browserFilename,
        `AUTH map visibility ${nativeName} browser filename`,
      );
      const normalizedFilename = browserFilename.toUpperCase();
      if (filenames.has(normalizedFilename)) {
        throw new Error(`AUTH map visibility filename ${browserFilename} is duplicated`);
      }
      filenames.add(normalizedFilename);
      this.definitions.set(nativeName, Object.freeze({
        nativeName,
        browserFilename,
      }));
    }
    if (!Array.isArray(geometryMasks)) {
      throw new TypeError("AUTH map geometry masks must be an array");
    }
    this.geometryMasks = Object.freeze(geometryMasks.map((value, index) => (
      Object.freeze({
        browserFilename: requireText(
          value?.browserFilename,
          `AUTH map geometry mask ${index} browser filename`,
        ),
        nodeAddress: requireAddress(
          value?.nodeAddress,
          `AUTH map geometry mask ${index} node address`,
        ),
        lifetime: value?.lifetime ?? "world",
      })
    )));
    if(this.geometryMasks.some(mask=>!["world","activity"].includes(mask.lifetime)))throw new TypeError("Invalid AUTH map geometry mask lifetime");
    this.roots = new Map();
    this.maskedGeometry = [];
    this.active = null;
    this.scene = scene;
    this.background = null;
    this.worldRoots = [];
    this.acquireEnvironmentIsolation = acquireEnvironmentIsolation;
    this.releaseEnvironmentIsolation = null;
    this.acquireActorIsolation = acquireActorIsolation;
    this.releaseActorIsolation = null;
    this.acquireActivityLighting = acquireActivityLighting;
    this.releaseActivityLighting = null;
    this.lightingPresetIndex = null;
    this.lightingOverride = null;
    this.lightingSnapshot = null;
  }

  load(roots) {
    if (!Array.isArray(roots)) {
      throw new TypeError("AUTH map visibility requires loaded world roots");
    }
    this.clear();
    // Scheduled bodies/attachments have their own visibility owner. Including
    // them here would also hide retained cinematic cast and restore stale poses.
    this.worldRoots = roots.filter(root => !root.metadata?.scheduledActorInstanceId);
    for (const [nativeName, definition] of this.definitions) {
      const matches = roots.filter(root => (
        root?._filename?.toUpperCase() === definition.browserFilename.toUpperCase()
      ));
      if (matches.length !== 1) {
        throw new Error(
          `AUTH map visibility ${nativeName} expected one ${definition.browserFilename}; `
          + `found ${matches.length}`,
        );
      }
      this.roots.set(nativeName, matches[0]);
    }
    this.#applyGeometryMasks(roots,this.geometryMasks.filter(mask=>mask.lifetime==="world"),this.maskedGeometry);
    return this.roots.size;
  }

  #applyGeometryMasks(roots,masks,snapshots) {
    try { for (const mask of masks) {
      const rootsForMask = roots.filter(root => (
        root?._filename?.toUpperCase() === mask.browserFilename.toUpperCase()
      ));
      if (rootsForMask.length !== 1) {
        throw new Error(
          `AUTH map geometry expected one ${mask.browserFilename}; `
          + `found ${rootsForMask.length}`,
        );
      }
      const nodes = (rootsForMask[0]._mt5Nodes || []).filter(
        node => node?.addr === mask.nodeAddress,
      );
      if (nodes.length > 1) {
        throw new Error(
          `AUTH map geometry ${mask.browserFilename} expected node `
          + `0x${mask.nodeAddress.toString(16)}; found ${nodes.length}`,
        );
      }
      if (nodes.length === 1) {
        const mesh = nodes[0].mesh;
        if (typeof mesh?.setEnabled !== "function") {
          throw new Error(`AUTH map geometry ${mask.browserFilename} node 0x${mask.nodeAddress.toString(16)} cannot be hidden`);
        }
        snapshots.push({ mesh, enabled: mesh.isEnabled?.() !== false });
        mesh.setEnabled(false);
        mesh.computeWorldMatrix?.(true);
        continue;
      }
      // Prepared scenery merges multiple native nodes into a material batch.
      // Collapse only the selected source faces, preserving triangle numbering
      // for picking and all other members of the batch.
      let matches = 0;
      for (const mesh of rootsForMask[0].getChildMeshes?.() || []) {
        const sources = (mesh.metadata?.staticBatchSources || []).filter(source => source.nodeAddress === mask.nodeAddress);
        if (!sources.length) continue;
        if (typeof mesh.setIndices !== "function" || !mesh.getIndices?.()) throw new Error(`AUTH map batch ${mesh.name} has no mutable indices`);
        let snapshot = snapshots.find(entry => entry.mesh === mesh && entry.indices);
        if (!snapshot) {
          mesh.makeGeometryUnique?.();
          snapshot = { mesh, indices: mesh.getIndices().slice() };
          snapshots.push(snapshot);
        }
        const indices = mesh.getIndices().slice();
        for (const source of sources) {
          if (!Number.isSafeInteger(source.firstFace) || !Number.isSafeInteger(source.faceCount) || source.firstFace < 0 || source.faceCount < 0 || (source.firstFace + source.faceCount) * 3 > indices.length) throw new Error(`AUTH map batch ${mesh.name} has invalid source face range`);
          for (let face = source.firstFace; face < source.firstFace + source.faceCount; face++) indices[face * 3 + 1] = indices[face * 3 + 2] = indices[face * 3];
          matches++;
        }
        mesh.setIndices(indices, null, false, true);
      }
      if (!matches) throw new Error(`AUTH map geometry ${mask.browserFilename} expected node 0x${mask.nodeAddress.toString(16)}; found 0`);
    } } catch (error) {
      try { this.#restoreGeometryMasks(snapshots); } catch (cleanup) { throw new AggregateError([error, cleanup], "AUTH map geometry setup failed"); }
      snapshots.length=0;
      throw error;
    }
  }

  #restoreGeometryMasks(snapshots) {
    const errors=[];
    for(const {mesh,enabled,indices} of snapshots){
      try{if(!mesh?.isDisposed?.()){
        if(indices)mesh.setIndices(indices,null,false,true);else mesh.setEnabled(enabled);
        mesh.computeWorldMatrix?.(true);
      }}catch(error){errors.push(error);}
    }
    if(errors.length)throw new AggregateError(errors,"AUTH geometry mask restore failed");
  }

  applyActivity(activity) {
    if (!activity?.activityId || !Array.isArray(activity.browserMapVisibility)) {
      throw new TypeError("AUTH activity has no generated browser map visibility");
    }
    if (this.roots.size !== this.definitions.size) {
      throw new Error("AUTH map visibility models are not loaded");
    }
    const states = new Map();
    for (const state of activity.browserMapVisibility) {
      const nativeName = state?.nativeName;
      const definition = this.definitions.get(nativeName);
      if (
        !definition
        || typeof state.visible !== "boolean"
        || states.has(nativeName)
      ) {
        throw new Error(`AUTH activity ${activity.activityId} has invalid browser map visibility`);
      }
      states.set(nativeName, state.visible);
    }
    if (states.size !== this.definitions.size) {
      throw new Error(`AUTH activity ${activity.activityId} has incomplete browser map visibility`);
    }
    const color = activity.browserBackgroundColor;
    const lightingPresetIndex = activity.browserLightingPresetIndex ?? null;
    const lightingOverride = activity.browserLightingOverride ?? null;
    const validatedLighting = lightingOverride === null ? null : validateLightingOverride(lightingOverride);
    if (lightingOverride !== null && lightingPresetIndex === null) {
      throw new Error(`AUTH activity ${activity.activityId} lighting override requires a base preset`);
    }
    if (lightingPresetIndex !== null && (!Number.isInteger(lightingPresetIndex)
      || lightingPresetIndex < 0 || lightingPresetIndex > 3 || !this.acquireActivityLighting)) {
      throw new Error(`AUTH activity ${activity.activityId} has invalid lighting ownership`);
    }
    if (activity.browserIsolatedEnvironment !== undefined && typeof activity.browserIsolatedEnvironment !== "boolean") {
      throw new Error(`AUTH activity ${activity.activityId} has invalid environment isolation`);
    }
    if (activity.browserIsolatedStage !== undefined && typeof activity.browserIsolatedStage !== "boolean") {
      throw new Error(`AUTH activity ${activity.activityId} has invalid isolated-stage state`);
    }
    if (color !== undefined && (!this.scene || !Array.isArray(color)
      || color.length !== 4 || !color.every(value => Number.isFinite(value) && value >= 0 && value <= 1))) {
      throw new Error(`AUTH activity ${activity.activityId} has invalid background color`);
    }
    this.active ||= {
      snapshots: new Map([...this.roots].map(([nativeName, root]) => [
        nativeName,
        root.isEnabled?.() !== false,
      ])),
      activityId: null,
      residentIsolation: null,
      maskedGeometry: null,
    };
    if(!this.active.maskedGeometry){
      const snapshots=[];
      this.#applyGeometryMasks(this.worldRoots,this.geometryMasks.filter(mask=>mask.lifetime==="activity"),snapshots);
      this.active.maskedGeometry=snapshots;
    }
    if (lightingPresetIndex !== this.lightingPresetIndex || lightingOverride !== this.lightingOverride) {
      this.#restoreLighting();
      this.releaseActivityLighting?.();
      this.releaseActivityLighting = null;
      this.lightingPresetIndex = lightingPresetIndex;
      this.lightingOverride = lightingOverride;
      if (lightingPresetIndex !== null) this.releaseActivityLighting = this.acquireActivityLighting(lightingPresetIndex, validatedLighting);
    }
    // Complete outdoor sets can replace geometry/cast while retaining the live
    // sky and weather. Existing stages still isolate both unless stated otherwise.
    const isolateEnvironment = activity.browserIsolatedEnvironment ?? activity.browserIsolatedStage;
    if (isolateEnvironment && !this.releaseEnvironmentIsolation) {
      this.releaseEnvironmentIsolation = this.acquireEnvironmentIsolation?.() ?? null;
    } else if (!isolateEnvironment && this.releaseEnvironmentIsolation) {
      this.releaseEnvironmentIsolation();
      this.releaseEnvironmentIsolation = null;
    }
    // A complete replacement stage must also exclude live scheduled residents.
    // This lease uses the package's declared cast, not a hardcoded NPC blacklist,
    // and survives adjacent shots just like the resident geometry snapshot.
    if (activity.browserIsolatedStage && !this.releaseActorIsolation) {
      this.releaseActorIsolation = this.acquireActorIsolation?.() ?? null;
    } else if (!activity.browserIsolatedStage && this.releaseActorIsolation) {
      const release = this.releaseActorIsolation;
      this.releaseActorIsolation = null;
      release();
    }
    // An isolated cinematic stage borrows the loaded world as an asset source,
    // not as scenery. Snapshot all resident roots (including placed room props),
    // leaving package-owned actors and scenery outside this list untouched.
    if (activity.browserIsolatedStage && !this.active.residentIsolation) {
      this.active.residentIsolation = acquireResidentStageIsolation(this.worldRoots);
    } else if (!activity.browserIsolatedStage && this.active.residentIsolation) {
      this.active.residentIsolation.restore();
      this.active.residentIsolation = null;
    }
    for (const [nativeName, definition] of this.definitions) {
      const root = this.roots.get(nativeName);
      root.setEnabled(states.get(nativeName));
      root.computeWorldMatrix?.(true);
      root.metadata = {
        ...(root.metadata || {}),
        nativeAseqMapVisibilityModel: definition.nativeName,
      };
    }
    this.active.activityId = activity.activityId;
    if (activity.browserIsolatedStage) {
      this.active.residentIsolation.hide();
    }
    // A background layer is independent of the gameplay clock's clear-color
    // updates. It cannot cover actors/terrain like a foreground fade overlay.
    if (color) {
      if (!this.background) {
        this.background = new Layer("native-activity-background", null, this.scene, true);
        // The solid clear-color replacement belongs behind authored SCRL
        // backdrops, even when those textures were prepared before this shot.
        this.scene.layers.splice(this.scene.layers.indexOf(this.background), 1);
        this.scene.layers.unshift(this.background);
        // Layer shaders always sample a texture, even for a flat color.
        this.background.texture = RawTexture.CreateRGBATexture(
          new Uint8Array([255, 255, 255, 255]), 1, 1, this.scene, false, false,
        );
      }
      this.background.color = Color4.FromArray(color);
    } else {
      this.background?.dispose();
      this.background = null;
    }
    return true;
  }

  applyLightingCue(cue) {
    if (!this.active || !this.scene || !Array.isArray(cue?.ambientColor)
      || cue.ambientColor.length !== 3 || !cue.ambientColor.every(value => Number.isFinite(value) && value >= 0)
      || !Number.isFinite(cue.directionalIntensity) || cue.directionalIntensity < 0) {
      throw new Error("AUTH activity lighting cue is invalid");
    }
    this.lightingSnapshot ||= {
      ambientColor: this.scene.ambientColor.clone(), baseline: [...cue.ambientColor],
      lights: this.scene.lights.map(light => ({ light, intensity: light.intensity })),
    };
    // Preserve the native flash contrast against the selected browser lighting
    // preset. Dreamcast light units are not Babylon light units; relative
    // intensity is a deliberate presentation approximation, not a new clock.
    this.scene.ambientColor = Color3.FromArray(cue.ambientColor);
    const baseline = this.lightingSnapshot.baseline.reduce((sum, value) => sum + value, 0);
    const ambientRatio = baseline > 0 ? cue.ambientColor.reduce((sum, value) => sum + value, 0) / baseline : 1;
    for (const { light, intensity } of this.lightingSnapshot.lights) {
      const type = light.getClassName();
      if (type === "DirectionalLight") light.intensity = intensity * cue.directionalIntensity;
      else if (type === "HemisphericLight") light.intensity = intensity * ambientRatio;
    }
    return true;
  }

  #restoreLighting() {
    if (!this.lightingSnapshot) return;
    this.scene.ambientColor = this.lightingSnapshot.ambientColor;
    for (const { light, intensity } of this.lightingSnapshot.lights) {
      if (!light.isDisposed()) light.intensity = intensity;
    }
    this.lightingSnapshot = null;
  }

  end() {
    const errors = [];
    const cleanup = fn => { try { fn(); } catch (error) { errors.push(...(error instanceof AggregateError ? error.errors : [error])); } };
    cleanup(() => this.background?.dispose());
    this.background = null;
    cleanup(() => this.#restoreGeometryMasks(this.active?.maskedGeometry||[]));
    cleanup(() => this.active?.residentIsolation?.restore());
    for (const [nativeName, enabled] of this.active?.snapshots || []) {
      const root = this.roots.get(nativeName);
      cleanup(() => {
        if (!root?.isDisposed?.()) {
          root.setEnabled(enabled);
          root.computeWorldMatrix?.(true);
        }
      });
    }
    this.active = null;
    // Restore borrowed values before the environment owner reapplies current
    // server time/weather. Reversing this order can overwrite its fresh state.
    cleanup(() => this.#restoreLighting());
    for (const key of ["releaseActorIsolation", "releaseEnvironmentIsolation", "releaseActivityLighting"]) {
      const release = this[key]; this[key] = null;
      cleanup(() => release?.());
    }
    this.lightingPresetIndex = null;
    this.lightingOverride = null;
    if (errors.length) throw new AggregateError(errors, "AUTH stage cleanup failed");
    return true;
  }

  clear() {
    this.end();
    this.#restoreGeometryMasks(this.maskedGeometry);
    this.maskedGeometry = [];
    this.roots.clear();
    this.worldRoots = [];
  }
}

export function createNativeAseqMapLayerRuntime(options) {
  return new NativeAseqMapLayerRuntime(options);
}
