import * as BABYLON from "../../src/rendering/babylonCore.js";

import { NATIVE_PARTICLE_EFFECT_PRESETS } from "./NativeParticleCues.js";

const DEFAULT_MAX_ACTIVE_EFFECTS = 48;

function toVector3(value, fallback = { x: 0, y: 0, z: 0 }) {
  if (value instanceof BABYLON.Vector3) return value.clone();
  if (Array.isArray(value) && value.length >= 3) {
    return new BABYLON.Vector3(
      Number(value[0]) || 0,
      Number(value[1]) || 0,
      Number(value[2]) || 0,
    );
  }
  if (value && typeof value === "object") {
    return new BABYLON.Vector3(
      Number(value.x) || 0,
      Number(value.y) || 0,
      Number(value.z) || 0,
    );
  }
  return new BABYLON.Vector3(fallback.x, fallback.y, fallback.z);
}

function toColor4(value, fallback) {
  if (value instanceof BABYLON.Color4) return value.clone();
  if (value && typeof value === "object") {
    return new BABYLON.Color4(
      Number.isFinite(value.r) ? value.r : fallback.r,
      Number.isFinite(value.g) ? value.g : fallback.g,
      Number.isFinite(value.b) ? value.b : fallback.b,
      Number.isFinite(value.a) ? value.a : fallback.a,
    );
  }
  return new BABYLON.Color4(fallback.r, fallback.g, fallback.b, fallback.a);
}

export function createNativeParticleTexture(scene, kind = "soft") {
  const size = 32;
  const data = new Uint8Array(size * size * 4);
  const half = (size - 1) / 2;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = (x - half) / half;
      const dy = (y - half) / half;
      const dist = Math.min(1, Math.hypot(dx, dy));
      let alpha;
      if (kind === "spark") {
        // Sharp starburst core for combat/QTE impact sparks.
        const core = Math.pow(Math.max(0, 1 - dist), 2.4);
        const cross = Math.max(
          0,
          (1 - Math.min(1, Math.abs(dx) * 3.5)) * (1 - dist),
          (1 - Math.min(1, Math.abs(dy) * 3.5)) * (1 - dist),
        ) * 0.7;
        alpha = Math.round(Math.min(1, Math.max(core, cross)) * 255);
      } else {
        alpha = Math.round(Math.pow(1 - dist, 1.8) * 225);
      }
      const offset = (y * size + x) * 4;
      data[offset] = 255;
      data[offset + 1] = 255;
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
  texture.name = `native-particle-${kind}`;
  texture.hasAlpha = true;
  return texture;
}

/**
 * Reusable Babylon.js native particle/VFX runtime for Shenmue cutscenes and
 * gameplay events (water/rain splashes, dust puffs, combat/QTE impact sparks,
 * steam, smoke, debris). Owns bounded emitter pools and guarantees zero leaked
 * GPU ParticleSystems on one-shot completion, cutscene skip/cancel, or world
 * teardown.
 */
export class NativeParticleEffectsRuntime {
  constructor({
    scene,
    maxActiveEffects = DEFAULT_MAX_ACTIVE_EFFECTS,
    autoUpdate = true,
    createParticleSystem = null,
    createTexture = null,
  } = {}) {
    this.scene = scene || null;
    this.maxActiveEffects = Math.max(1, maxActiveEffects);
    this.createParticleSystem = createParticleSystem
      || ((name, capacity, targetScene) => (
        new BABYLON.ParticleSystem(name, capacity, targetScene)
      ));
    this.createTexture = createTexture
      || ((targetScene, kind) => createNativeParticleTexture(targetScene, kind));
    this.textures = new Map();
    this.activeEffects = new Set();
    this.nextId = 1;
    this.disposed = false;
    this.renderObserver = null;
    if (autoUpdate && this.scene?.onBeforeRenderObservable?.add) {
      this.renderObserver = this.scene.onBeforeRenderObservable.add(() => {
        const engine = this.scene?.getEngine?.();
        const deltaMs = typeof engine?.getDeltaTime === "function"
          ? engine.getDeltaTime()
          : 16.6667;
        const deltaSeconds = Number.isFinite(deltaMs) && deltaMs > 0
          ? Math.min(0.1, deltaMs / 1000)
          : 1 / 60;
        this.update(deltaSeconds);
      });
    }
  }

  get activeCount() {
    return this.activeEffects.size;
  }

  activeCountForScope(scope) {
    let count = 0;
    for (const entry of this.activeEffects) {
      if (entry.scope === scope) count += 1;
    }
    return count;
  }

  #getTexture(kind) {
    if (!this.scene || this.scene.isDisposed) return null;
    let texture = this.textures.get(kind);
    if (!texture) {
      texture = this.createTexture(this.scene, kind);
      this.textures.set(kind, texture);
    }
    return texture;
  }

  #disposeEntry(entry) {
    if (!entry || entry.disposed) return;
    entry.disposed = true;
    this.activeEffects.delete(entry);
    try {
      entry.system?.stop?.();
    } catch {
      // Ignore already-stopped systems during teardown.
    }
    try {
      entry.system?.dispose?.(false);
    } catch {
      // Ignore already-disposed systems during teardown.
    }
    if (entry.ownedEmitterNode) {
      try {
        entry.ownedEmitterNode.dispose?.();
      } catch {
        // Ignore already-disposed transform nodes.
      }
    }
  }

  #evictOldestIfFull() {
    while (this.activeEffects.size >= this.maxActiveEffects) {
      const oldest = this.activeEffects.values().next().value;
      if (!oldest) break;
      this.#disposeEntry(oldest);
    }
  }

  spawnEffect(type = "dust", options = {}) {
    if (this.disposed || !this.scene || this.scene.isDisposed) return null;
    const preset = NATIVE_PARTICLE_EFFECT_PRESETS[type]
      || NATIVE_PARTICLE_EFFECT_PRESETS.dust;
    this.#evictOldestIfFull();

    const id = this.nextId++;
    const scope = options.scope || "world";
    const scale = Number.isFinite(options.scale) && options.scale > 0
      ? options.scale
      : 1;
    const intensity = Number.isFinite(options.intensity) && options.intensity > 0
      ? options.intensity
      : 1;
    const capacity = Math.max(
      4,
      Math.min(
        128,
        Math.round((options.capacity ?? preset.capacity) * intensity),
      ),
    );
    const system = this.createParticleSystem(
      `native-vfx-${type}-${id}`,
      capacity,
      this.scene,
    );
    system.particleTexture = this.#getTexture(preset.textureKind);

    let ownedEmitterNode = null;
    if (options.anchor) {
      if (options.offset) {
        ownedEmitterNode = new BABYLON.TransformNode(
          `native-vfx-anchor-${type}-${id}`,
          this.scene,
        );
        ownedEmitterNode.parent = options.anchor;
        ownedEmitterNode.position.copyFrom(toVector3(options.offset));
        system.emitter = ownedEmitterNode;
      } else {
        system.emitter = options.anchor;
      }
    } else {
      system.emitter = toVector3(options.position);
    }

    const spread = (options.spread ?? preset.spread) * scale;
    system.minEmitBox = new BABYLON.Vector3(-spread, -spread * 0.4, -spread);
    system.maxEmitBox = new BABYLON.Vector3(spread, spread * 0.4, spread);

    const dirBias = options.direction ? toVector3(options.direction) : BABYLON.Vector3.Zero();
    system.direction1 = toVector3(preset.direction1).add(dirBias);
    system.direction2 = toVector3(preset.direction2).add(dirBias);
    system.gravity = toVector3(options.gravity ?? preset.gravity);
    system.minSize = (options.minSize ?? preset.minSize) * scale;
    system.maxSize = (options.maxSize ?? preset.maxSize) * scale;
    system.minEmitPower = (options.minEmitPower ?? preset.minEmitPower) * scale;
    system.maxEmitPower = (options.maxEmitPower ?? preset.maxEmitPower) * scale;

    const minLifeTime = options.minLifeTime ?? preset.minLifeTime;
    const maxLifeTime = Math.max(minLifeTime, options.maxLifeTime ?? preset.maxLifeTime);
    system.minLifeTime = minLifeTime;
    system.maxLifeTime = maxLifeTime;
    const burstCount = Math.round((options.burstCount ?? preset.burstCount ?? 0) * intensity);
    if (burstCount > 0) {
      system.manualEmitCount = Math.min(capacity, burstCount);
    }
    system.emitRate = Math.max(
      4,
      Math.round((options.emitRate ?? preset.emitRate) * intensity),
    );

    system.color1 = toColor4(options.color || options.color1, preset.color1);
    system.color2 = toColor4(options.color2 || options.color, preset.color2);
    system.colorDead = toColor4(options.colorDead, preset.colorDead);
    system.blendMode = (options.additive ?? preset.additive)
      ? BABYLON.ParticleSystem.BLENDMODE_ADD
      : BABYLON.ParticleSystem.BLENDMODE_STANDARD;
    system.updateSpeed = 1 / 60;
    system.start();

    const loop = options.loop === true;
    const emitDurationSeconds = loop
      ? Infinity
      : Math.max(0.02, options.durationSeconds ?? preset.emitDurationSeconds);
    const totalLifetimeSeconds = loop
      ? Infinity
      : emitDurationSeconds + maxLifeTime + 0.05;

    const entry = {
      id,
      type,
      scope,
      loop,
      system,
      ownedEmitterNode,
      ageSeconds: 0,
      emitDurationSeconds,
      totalLifetimeSeconds,
      emissionStopped: false,
      disposed: false,
    };
    this.activeEffects.add(entry);

    return {
      id,
      type,
      scope,
      system,
      stop: () => {
        if (entry.disposed) return;
        entry.emissionStopped = true;
        entry.system?.stop?.();
      },
      dispose: () => this.#disposeEntry(entry),
    };
  }

  spawnSplash(position, options = {}) {
    return this.spawnEffect("splash", { ...options, position });
  }

  spawnRainSplash(position, options = {}) {
    return this.spawnEffect("rain-splash", {
      scope: "weather",
      ...options,
      position,
    });
  }

  spawnDust(position, options = {}) {
    return this.spawnEffect("dust", { ...options, position });
  }

  spawnKnockdownDust(position, options = {}) {
    return this.spawnEffect("knockdown-dust", {
      scope: "combat",
      ...options,
      position,
    });
  }

  spawnImpactSpark(position, options = {}) {
    return this.spawnEffect("impact-spark", {
      scope: "combat",
      ...options,
      position,
    });
  }

  spawnGuardSpark(position, options = {}) {
    return this.spawnEffect("guard-spark", {
      scope: "combat",
      ...options,
      position,
    });
  }

  update(deltaSeconds) {
    if (this.disposed || !Number.isFinite(deltaSeconds) || deltaSeconds <= 0) {
      return 0;
    }
    let disposedCount = 0;
    for (const entry of [...this.activeEffects]) {
      if (entry.loop) continue;
      entry.ageSeconds += deltaSeconds;
      if (!entry.emissionStopped && entry.ageSeconds >= entry.emitDurationSeconds) {
        entry.emissionStopped = true;
        entry.system?.stop?.();
      }
      if (entry.ageSeconds >= entry.totalLifetimeSeconds) {
        this.#disposeEntry(entry);
        disposedCount += 1;
      }
    }
    return disposedCount;
  }

  clearScope(scope) {
    let cleared = 0;
    for (const entry of [...this.activeEffects]) {
      if (entry.scope === scope) {
        this.#disposeEntry(entry);
        cleared += 1;
      }
    }
    return cleared;
  }

  clear() {
    for (const entry of [...this.activeEffects]) {
      this.#disposeEntry(entry);
    }
    this.activeEffects.clear();
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    if (this.renderObserver && this.scene?.onBeforeRenderObservable?.remove) {
      this.scene.onBeforeRenderObservable.remove(this.renderObserver);
    }
    this.renderObserver = null;
    this.clear();
    for (const texture of this.textures.values()) {
      try {
        texture?.dispose?.();
      } catch {
        // Ignore already-disposed textures.
      }
    }
    this.textures.clear();
  }
}

export function createNativeParticleEffectsRuntime(options = {}) {
  return new NativeParticleEffectsRuntime(options);
}
