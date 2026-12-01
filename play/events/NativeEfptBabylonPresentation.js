import * as BABYLON from "@babylonjs/core";

import { nativeFloat32FromWord } from "./NativeEventNumericRuntime.js";

const DEFAULT_PARTICLE_COUNT = 24;
const MAX_PARTICLE_COUNT = 96;

function createSoftParticleTexture(scene) {
  const size = 32;
  const data = new Uint8Array(size * size * 4);
  const half = (size - 1) / 2;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = (x - half) / half;
      const dy = (y - half) / half;
      const dist = Math.min(1, Math.hypot(dx, dy));
      const alpha = Math.round(Math.pow(1 - dist, 1.8) * 220);
      const offset = (y * size + x) * 4;
      data[offset] = 250;
      data[offset + 1] = 250;
      data[offset + 2] = 255;
      data[offset + 3] = alpha;
    }
  }
  const texture = BABYLON.RawTexture.CreateRGBATexture(
    data,
    size,
    size,
    scene,
    false,
    false,
    BABYLON.Texture.BILINEAR_SAMPLINGMODE,
  );
  texture.name = "native-efpt-soft-disc";
  texture.hasAlpha = true;
  return texture;
}

function browserPositionFromWords(words) {
  if (!Array.isArray(words) || words.length < 3) return BABYLON.Vector3.Zero();
  const x = nativeFloat32FromWord(words[0]);
  const y = nativeFloat32FromWord(words[1]);
  const z = nativeFloat32FromWord(words[2]);
  if (![x, y, z].every(Number.isFinite)) return BABYLON.Vector3.Zero();
  // Dreamcast native X is negated in Babylon's left-handed coordinate frame.
  return new BABYLON.Vector3(-x, y, z);
}

/**
 * Lightweight Babylon.js presentation bridge for NativeEfptControllerState
 * (operations 0x0047 / 0x0100). Synchronizes the eight native EFPT slots into
 * bounded billboard particle emitters and disposes cleanly on scene exit.
 */
export class NativeEfptBabylonPresentation {
  constructor({ scene, readState = () => null } = {}) {
    this.scene = scene || null;
    this.readState = readState;
    this.texture = null;
    this.emitters = new Map();
  }

  #ensureTexture() {
    if (!this.texture && this.scene) {
      this.texture = createSoftParticleTexture(this.scene);
    }
    return this.texture;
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
      let entry = this.emitters.get(handle);
      if (!entry) {
        const capacity = Math.min(
          MAX_PARTICLE_COUNT,
          Math.max(8, (record.countWord & 0xff) || DEFAULT_PARTICLE_COUNT),
        );
        const system = new BABYLON.ParticleSystem(
          `native-efpt-slot-${handle}`,
          capacity,
          this.scene,
        );
        system.particleTexture = this.#ensureTexture();
        system.emitter = browserPositionFromWords(record.firstVectorWords);
        const spread = Math.max(
          0.08,
          Math.min(2.5, Math.abs(nativeFloat32FromWord(record.scalarWord)) || 0.25),
        );
        system.minEmitBox = new BABYLON.Vector3(-spread, -spread * 0.5, -spread);
        system.maxEmitBox = new BABYLON.Vector3(spread, spread * 0.5, spread);
        const vel = browserPositionFromWords(record.secondVectorWords);
        system.direction1 = vel.add(new BABYLON.Vector3(-0.15, 0.05, -0.15));
        system.direction2 = vel.add(new BABYLON.Vector3(0.15, 0.25, 0.15));
        system.minSize = 0.04;
        system.maxSize = Math.min(0.35, 0.08 + spread * 0.1);
        system.minLifeTime = 0.4;
        system.maxLifeTime = 1.4;
        system.emitRate = Math.min(48, Math.max(6, capacity));
        system.color1 = new BABYLON.Color4(0.92, 0.92, 0.95, 0.45);
        system.color2 = new BABYLON.Color4(0.85, 0.85, 0.9, 0.25);
        system.colorDead = new BABYLON.Color4(0.8, 0.8, 0.85, 0);
        system.blendMode = BABYLON.ParticleSystem.BLENDMODE_STANDARD;
        system.start();
        entry = { system, record };
        this.emitters.set(handle, entry);
      } else {
        entry.system.emitter = browserPositionFromWords(record.firstVectorWords);
        entry.record = record;
      }
    }

    for (const [handle, entry] of [...this.emitters.entries()]) {
      if (!activeHandles.has(handle)) {
        entry.system.stop();
        entry.system.dispose(false);
        this.emitters.delete(handle);
      }
    }
    return true;
  }

  restore() {
    for (const entry of this.emitters.values()) {
      entry.system.stop();
      entry.system.dispose(false);
    }
    this.emitters.clear();
  }

  dispose() {
    this.restore();
    if (this.texture) {
      this.texture.dispose();
      this.texture = null;
    }
  }
}

export function createNativeEfptBabylonPresentation(options) {
  return new NativeEfptBabylonPresentation(options);
}
