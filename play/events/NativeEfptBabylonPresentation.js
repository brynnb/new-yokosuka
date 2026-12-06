import * as BABYLON from "../../src/rendering/babylonCore.js";

import { decodeNativeEfptRecord } from "../effects/NativeParticleCues.js";
import { createNativeParticleTexture } from "../effects/NativeParticleEffects.js";

function applyDecodedCueToSystem(system, cue) {
  system.emitter = new BABYLON.Vector3(
    cue.position.x,
    cue.position.y,
    cue.position.z,
  );
  system.minEmitBox = new BABYLON.Vector3(
    -cue.spread,
    -cue.spread * 0.5,
    -cue.spread,
  );
  system.maxEmitBox = new BABYLON.Vector3(
    cue.spread,
    cue.spread * 0.5,
    cue.spread,
  );
  const vel = new BABYLON.Vector3(
    cue.velocity.x,
    cue.velocity.y,
    cue.velocity.z,
  );
  const jitter = Math.max(0.15, cue.speedFactor * 0.35);
  system.direction1 = vel.add(new BABYLON.Vector3(-jitter, 0.05, -jitter));
  system.direction2 = vel.add(new BABYLON.Vector3(jitter, 0.25 + jitter * 0.5, jitter));
  system.gravity = new BABYLON.Vector3(
    cue.gravity.x,
    cue.gravity.y,
    cue.gravity.z,
  );
  system.minSize = cue.minSize;
  system.maxSize = cue.maxSize;
  system.minLifeTime = Math.max(0.12, cue.lifetimeSeconds * 0.65);
  system.maxLifeTime = Math.max(system.minLifeTime, cue.lifetimeSeconds * 1.15);
  system.emitRate = cue.emitRate;
  system.color1 = new BABYLON.Color4(
    cue.color.r,
    cue.color.g,
    cue.color.b,
    cue.color.a,
  );
  system.color2 = new BABYLON.Color4(
    cue.color.r * 0.92,
    cue.color.g * 0.92,
    cue.color.b * 0.92,
    cue.color.a * 0.6,
  );
  system.colorDead = new BABYLON.Color4(
    cue.color.r * 0.85,
    cue.color.g * 0.85,
    cue.color.b * 0.85,
    0,
  );
  system.blendMode = cue.effectType === "spark"
    ? BABYLON.ParticleSystem.BLENDMODE_ADD
    : BABYLON.ParticleSystem.BLENDMODE_STANDARD;
}

/**
 * Babylon.js presentation bridge for both native Shenmue EFPT controllers:
 * - Secondary 8-slot EFPT controller (operation 0x0047, selector 2)
 * - Primary 16-slot EFPT controller (operation 0x0100, selector 0)
 *
 * Synchronizes decoded Dreamcast particle parameters (position, velocity, RGB
 * color, alpha, size, lifetime, active/paused state, and global resets) into
 * bounded Babylon ParticleSystems and disposes cleanly on cutscene end, skip,
 * cancel, or world change.
 */
export class NativeEfptBabylonPresentation {
  constructor({
    scene,
    readState = () => null,
    readPrimaryState = () => null,
    createParticleSystem = null,
    createTexture = null,
  } = {}) {
    this.scene = scene || null;
    this.readState = readState;
    this.readPrimaryState = readPrimaryState;
    this.createParticleSystem = createParticleSystem
      || ((name, capacity, targetScene) => (
        new BABYLON.ParticleSystem(name, capacity, targetScene)
      ));
    this.createTexture = createTexture
      || ((targetScene, kind) => createNativeParticleTexture(targetScene, kind));
    this.texture = null;
    this.emitters = new Map();
    this.lastGlobalResetCount = 0;
  }

  get activeCount() {
    return this.emitters.size;
  }

  #ensureTexture() {
    if (!this.texture && this.scene) {
      this.texture = this.createTexture(this.scene, "soft");
    }
    return this.texture;
  }

  #syncBank(bank, state, activeKeys) {
    const slots = Array.isArray(state?.slots) ? state.slots : [];
    for (let handle = 0; handle < slots.length; handle += 1) {
      const record = slots[handle];
      if (!record) continue;
      const cue = decodeNativeEfptRecord(record, { bank, handle });
      if (!cue) continue;
      const key = `${bank}:${handle}`;
      activeKeys.add(key);

      let entry = this.emitters.get(key);
      if (!entry) {
        const system = this.createParticleSystem(
          `native-efpt-${bank}-${handle}`,
          cue.capacity,
          this.scene,
        );
        system.particleTexture = this.#ensureTexture();
        applyDecodedCueToSystem(system, cue);
        if (cue.active) system.start();
        entry = { system, record, cue, running: cue.active };
        this.emitters.set(key, entry);
      } else {
        applyDecodedCueToSystem(entry.system, cue);
        if (cue.active && !entry.running) {
          entry.system.start();
          entry.running = true;
        } else if (!cue.active && entry.running) {
          entry.system.stop();
          entry.running = false;
        }
        entry.record = record;
        entry.cue = cue;
      }
    }
  }

  sync() {
    if (!this.scene || this.scene.isDisposed) return false;
    const secondaryState = this.readState?.() || null;
    const primaryState = this.readPrimaryState?.() || null;

    const resetCount = Number(secondaryState?.globalResetCount) || 0;
    if (resetCount !== this.lastGlobalResetCount) {
      this.lastGlobalResetCount = resetCount;
      this.restore();
    }

    const activeKeys = new Set();
    this.#syncBank("secondary", secondaryState, activeKeys);
    this.#syncBank("primary", primaryState, activeKeys);

    for (const [key, entry] of [...this.emitters.entries()]) {
      if (!activeKeys.has(key)) {
        entry.system.stop();
        entry.system.dispose(false);
        this.emitters.delete(key);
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
