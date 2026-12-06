import * as BABYLON from "../../src/rendering/babylonCore.js";

import { nativeFloat32FromWord } from "./NativeEventNumericRuntime.js";

function browserVectorFromWords(words) {
  if (!Array.isArray(words) || words.length < 3) return BABYLON.Vector3.Zero();
  const x = nativeFloat32FromWord(words[0]);
  const y = nativeFloat32FromWord(words[1]);
  const z = nativeFloat32FromWord(words[2]);
  if (![x, y, z].every(Number.isFinite)) return BABYLON.Vector3.Zero();
  return new BABYLON.Vector3(-x, y, z);
}

function rgbaFromPackedWord(packedWord) {
  if (!Number.isInteger(packedWord)) {
    return { r: 1, g: 1, b: 1, a: 0.45 };
  }
  const u = packedWord >>> 0;
  return {
    a: ((u >>> 24) & 0xff) / 255,
    r: ((u >>> 16) & 0xff) / 255,
    g: ((u >>> 8) & 0xff) / 255,
    b: (u & 0xff) / 255,
  };
}

/**
 * Lightweight Babylon.js presentation bridge for NativeProceduralModelControllerState
 * (operation 0x0163). Renders active procedural planes/ripples/overlays for the
 * two native controller slots and cleans them up when released or on scene end.
 */
export class NativeProceduralModelBabylonPresentation {
  constructor({ scene, readState = () => null } = {}) {
    this.scene = scene || null;
    this.readState = readState;
    this.meshes = new Map();
  }

  sync() {
    if (!this.scene || this.scene.isDisposed) return false;
    const state = this.readState?.();
    const slots = Array.isArray(state?.slots) ? state.slots : [];
    const activeHandles = new Set();

    for (let handle = 0; handle < slots.length; handle += 1) {
      const record = slots[handle];
      if (!record) continue;
      activeHandles.add(handle);
      let entry = this.meshes.get(handle);
      if (!entry) {
        const mesh = BABYLON.MeshBuilder.CreateGround(
          `native-procedural-model-${handle}`,
          { width: 1, height: 1, subdivisions: 2 },
          this.scene,
        );
        const material = new BABYLON.StandardMaterial(
          `native-procedural-model-mat-${handle}`,
          this.scene,
        );
        material.disableLighting = true;
        material.backFaceCulling = false;
        material.needDepthPrePass = false;
        mesh.material = material;
        mesh.isPickable = false;
        entry = { mesh, material };
        this.meshes.set(handle, entry);
      }

      const origin = browserVectorFromWords(record.originWords);
      const rawScale = Math.abs(nativeFloat32FromWord(record.scaleWord));
      const scale = Number.isFinite(rawScale) && rawScale > 1e-4
        ? Math.min(20, rawScale)
        : 1;
      entry.mesh.position.copyFrom(origin);
      entry.mesh.scaling.set(scale, 1, scale);
      entry.mesh.isVisible = Boolean(record.flagBit2Set);

      const color = rgbaFromPackedWord(record.packedColor);
      entry.material.emissiveColor.set(color.r, color.g, color.b);
      entry.material.alpha = Math.min(1, Math.max(0, color.a));
    }

    for (const [handle, entry] of [...this.meshes.entries()]) {
      if (!activeHandles.has(handle)) {
        entry.mesh.dispose(false, true);
        this.meshes.delete(handle);
      }
    }
    return true;
  }

  restore() {
    for (const entry of this.meshes.values()) {
      entry.mesh.dispose(false, true);
    }
    this.meshes.clear();
  }

  dispose() {
    this.restore();
  }
}

export function createNativeProceduralModelBabylonPresentation(options) {
  return new NativeProceduralModelBabylonPresentation(options);
}
