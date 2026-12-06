import * as BABYLON from "../../src/rendering/babylonCore.js";

import { parseNativeScrollSprite } from "../../src/NativeScrollSprite.js";
import { PvrDecoder } from "../../src/PvrDecoder.js";

const SKY_DOME_VERTEX_SHADER = `
  precision highp float;
  attribute vec3 position;
  uniform mat4 worldViewProjection;
  varying vec3 vLocalDir;

  void main(void) {
    vec4 clip = worldViewProjection * vec4(position, 1.0);
    gl_Position = clip.xyww;
    vLocalDir = position;
  }
`;

// Maps world ray direction directly to a 360-degree seamless panorama covering
// elevation [-30 deg, +60 deg] (90 deg vertical span -> 2x vertical sharpness
// vs a full 180-deg sphere, with uniform zenith/nadir caps outside that band).
const SKY_DOME_FRAGMENT_SHADER = `
  precision highp float;
  varying vec3 vLocalDir;
  uniform sampler2D fromTexture;
  uniform sampler2D toTexture;
  uniform float blendAmount;
  uniform float yawOffset;

  void main(void) {
    vec3 dir = normalize(vLocalDir);
    float azimuth = atan(dir.x, dir.z);
    float u = fract((azimuth - yawOffset) / 6.28318530718 + 0.5);
    float elevation = asin(clamp(dir.y, -1.0, 1.0));
    float v = clamp((elevation + 0.5235987756) / 1.5707963268, 0.002, 0.998);
    vec2 uv = vec2(u, v);
    vec4 fromColor = texture2D(fromTexture, uv);
    vec4 toColor = texture2D(toTexture, uv);
    gl_FragColor = mix(fromColor, toColor, blendAmount);
  }
`;

function definitionsOf(value) {
  const definitions = Array.isArray(value) ? value : Object.values(value || {});
  const slots = new Set();
  return definitions.map((definition) => {
    const sourcePath = String(definition?.path || "");
    if (!sourcePath) throw new TypeError("native scroll sprite asset path is required");
    const match = sourcePath.toUpperCase().match(/\.SCR([0-2])$/);
    const slotIndex = definition.nativeSlot ?? (match ? Number(match[1]) : null);
    if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex > 2) {
      throw new Error(`native scroll sprite ${sourcePath} has no native slot`);
    }
    if (
      definition.nativeSlot !== undefined
      && definition.nativeSlot !== slotIndex
    ) throw new Error(`native scroll sprite ${sourcePath} slot metadata changed`);
    if (slots.has(slotIndex)) {
      throw new Error(`native scroll sprite slot ${slotIndex} is duplicated`);
    }
    const textureOffsetY = definition.textureOffsetY ?? 0;
    if (!Number.isFinite(textureOffsetY) || Math.abs(textureOffsetY) > 1) {
      throw new Error(`native scroll sprite ${sourcePath} vertical framing is invalid`);
    }
    const horizontalCoverageScale = definition.horizontalCoverageScale ?? 1;
    if (
      !Number.isFinite(horizontalCoverageScale)
      || horizontalCoverageScale < 1
      || horizontalCoverageScale > 8
    ) {
      throw new Error(`native scroll sprite ${sourcePath} horizontal coverage is invalid`);
    }
    const horizontalWrap = definition.horizontalWrap ?? "repeat";
    if (horizontalWrap !== "repeat" && horizontalWrap !== "clamp" && horizontalWrap !== "mirror") {
      throw new Error(`native scroll sprite ${sourcePath} horizontal wrap is invalid`);
    }
    const projection = definition.projection ?? "scroll";
    if (projection !== "scroll" && projection !== "sky-dome") {
      throw new Error(`native scroll sprite ${sourcePath} projection is invalid`);
    }
    const skyDomeYawOffset = definition.skyDomeYawOffset ?? 0;
    if (!Number.isFinite(skyDomeYawOffset)) {
      throw new Error(`native scroll sprite ${sourcePath} sky dome yaw offset is invalid`);
    }
    slots.add(slotIndex);
    return Object.freeze({
      ...definition,
      path: sourcePath,
      slotIndex,
      textureOffsetY,
      horizontalCoverageScale,
      horizontalWrap,
      projection,
      skyDomeYawOffset,
    });
  }).sort((left, right) => left.slotIndex - right.slotIndex);
}

function combineTiles(bytes, parsed) {
  const pixels = new Uint8Array(parsed.width * parsed.height * 4);
  let rowOffset = 0;
  for (const tile of parsed.tiles) {
    const pvrBytes = bytes.slice(
      tile.pvrOffset,
      tile.pvrOffset + tile.pvrByteLength,
    );
    const pvr = pvrBytes.buffer.slice(
      pvrBytes.byteOffset,
      pvrBytes.byteOffset + pvrBytes.byteLength,
    );
    const decoded = new PvrDecoder(pvr).decodePixels();
    if (
      !decoded
      || decoded.width !== tile.width
      || decoded.height !== tile.height
    ) throw new Error(`native scroll sprite ${tile.name} could not be decoded`);
    pixels.set(decoded.pixelData, rowOffset * parsed.width * 4);
    rowOffset += tile.height;
  }
  return pixels;
}

function parsedSpriteFor(definition, value) {
  const bytes = value instanceof Uint8Array
    ? value
    : ArrayBuffer.isView(value)
      ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
      : new Uint8Array(value);
  const parsed = parseNativeScrollSprite(bytes, {
    sourceName: definition.path,
    nativeSlot: definition.slotIndex,
  });
  if (parsed.slotIndex !== definition.slotIndex) {
    throw new Error(`native scroll sprite ${definition.path} slot changed`);
  }
  if (
    definition.width !== undefined
    && (parsed.width !== definition.width || parsed.height !== definition.height)
  ) throw new Error(`native scroll sprite ${definition.path} dimensions changed`);
  return { bytes, parsed };
}

function nativeTextureFor(scene, bytes, parsed) {
  // Original SCRL quads assign V1 to the upper screen vertices, V0 below
  // (1ST_READ 0x0c17dbda; retained scroll-sprite-control-operation evidence).
  // Layer has that same orientation. Do not flip to match a top-down PNG.
  const texture = BABYLON.RawTexture.CreateRGBATexture(
    combineTiles(bytes, parsed),
    parsed.width,
    parsed.height,
    scene,
    false,
    false,
    BABYLON.Texture.BILINEAR_SAMPLINGMODE,
  );
  texture.name = `native-scroll-slot-${parsed.slotIndex}`;
  texture.wrapU = BABYLON.Texture.CLAMP_ADDRESSMODE;
  texture.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
  return { parsed, texture };
}

function imageTextureFor(scene, definition, parsed, resolveAssetUrl) {
  if (typeof resolveAssetUrl !== "function") {
    throw new Error(
      `native scroll sprite ${definition.path} image resolver is unavailable`,
    );
  }
  const imageUrl = resolveAssetUrl(definition.imagePath);
  const isSkyDome = definition.projection === "sky-dome";
  return new Promise((resolve, reject) => {
    let texture = null;
    // Disable mipmaps on sky-dome panoramas so the fract() wrap seam never
    // triggers a mip-level discontinuity and high-res cloud detail stays crisp.
    texture = new BABYLON.Texture(
      imageUrl,
      scene,
      isSkyDome,
      isSkyDome,
      BABYLON.Texture.BILINEAR_SAMPLINGMODE,
      () => resolve({ parsed, texture }),
      (message, error) => {
        texture?.dispose();
        reject(error || new Error(
          `native scroll sprite image ${definition.imagePath} failed: ${message}`,
        ));
      },
    );
    texture.name = `native-scroll-slot-${parsed.slotIndex}`;
    texture.wrapU = BABYLON.Texture.CLAMP_ADDRESSMODE;
    texture.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
    if (isSkyDome) {
      // Prevent anisotropic filtering from stretching taps across the atan2
      // azimuth wrap discontinuity (which produces a 1-2px vertical seam line).
      texture.anisotropicFilteringLevel = 1;
    }
  });
}

function cameraViewOf(scene) {
  const camera = scene.activeCamera;
  if (!camera || typeof camera.getForwardRay !== "function") return null;
  const direction = camera.getForwardRay(1).direction.normalizeToNew();
  let levelUp = BABYLON.Axis.Y.subtract(
    direction.scale(BABYLON.Vector3.Dot(BABYLON.Axis.Y, direction)),
  );
  if (levelUp.lengthSquared() <= 1e-12) {
    levelUp = BABYLON.Axis.Z.subtract(
      direction.scale(BABYLON.Vector3.Dot(BABYLON.Axis.Z, direction)),
    );
  }
  levelUp.normalize();
  const cameraUp = camera.upVector.subtract(
    direction.scale(BABYLON.Vector3.Dot(camera.upVector, direction)),
  ).normalize();
  const roll = Math.atan2(
    BABYLON.Vector3.Dot(
      direction,
      BABYLON.Vector3.Cross(levelUp, cameraUp),
    ),
    BABYLON.Vector3.Dot(levelUp, cameraUp),
  );
  const verticalFov = Number(camera.fov);
  const aspectRatio = Number(scene.getEngine().getAspectRatio(camera));
  if (
    !Number.isFinite(verticalFov)
    || verticalFov <= 0
    || !Number.isFinite(aspectRatio)
    || aspectRatio <= 0
  ) return null;
  return {
    yaw: Math.atan2(direction.x, direction.z),
    pitch: Math.asin(BABYLON.Scalar.Clamp(direction.y, -1, 1)),
    roll,
    verticalFov,
    aspectRatio,
  };
}

export class NativeScrollSpritePresentation {
  constructor({
    scene,
    definitions,
    loadAsset,
    resolveAssetUrl = null,
    createImageTexture = imageTextureFor,
    getSkybox = null,
    getDeltaFrames = null,
    getCameraView = null,
  } = {}) {
    if (!scene || typeof loadAsset !== "function") {
      throw new TypeError("native scroll sprite presentation dependencies are incomplete");
    }
    if (typeof createImageTexture !== "function") {
      throw new TypeError("native scroll sprite image texture factory is required");
    }
    this.scene = scene;
    this.definitions = definitionsOf(definitions);
    this.loadAsset = loadAsset;
    this.resolveAssetUrl = typeof resolveAssetUrl === "function"
      ? resolveAssetUrl
      : null;
    this.createImageTexture = createImageTexture;
    this.getSkybox = typeof getSkybox === "function" ? getSkybox : null;
    this.getDeltaFrames = typeof getDeltaFrames === "function"
      ? () => (this.paused ? 0 : getDeltaFrames())
      : () => (
          this.paused
            ? 0
            : Math.min(0.25, Math.max(0, this.scene.getEngine().getDeltaTime() / 1000)) * 30
        );
    this.paused = false;
    this.getCameraView = typeof getCameraView === "function"
      ? getCameraView
      : () => cameraViewOf(this.scene);
    this.resources = [];
    this.owner = null;
    this.sceneState = null;
    this.slotSnapshots = null;
    this.renderObserver = null;
    this.skyboxSnapshot = null;
    this.currentSlotIndex = null;
    this.activeTransition = null;
    this.lastTransitionRequestId = 0;
    this.skyDome = null;
    this.skyDomeMaterial = null;
  }

  setPaused(paused) {
    this.paused = Boolean(paused);
    return true;
  }

  async load() {
    if (this.resources.length > 0) return true;
    const loaded = [];
    try {
      for (const definition of this.definitions) {
        const value = await this.loadAsset(definition.path);
        const { bytes, parsed } = parsedSpriteFor(definition, value);
        const texture = definition.imagePath
          ? (await this.createImageTexture(
            this.scene,
            definition,
            parsed,
            this.resolveAssetUrl,
          )).texture
          : nativeTextureFor(this.scene, bytes, parsed).texture;
        const isSkyDome = definition.projection === "sky-dome";
        texture.wrapU = isSkyDome
          ? BABYLON.Texture.WRAP_ADDRESSMODE
          : definition.horizontalWrap === "mirror"
            ? BABYLON.Texture.MIRROR_ADDRESSMODE
            : definition.horizontalWrap === "clamp"
              ? BABYLON.Texture.CLAMP_ADDRESSMODE
              : BABYLON.Texture.WRAP_ADDRESSMODE;
        texture.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
        let layer = null;
        if (!isSkyDome) {
          layer = new BABYLON.Layer(
            `native-scroll-slot-${parsed.slotIndex}`,
            null,
            this.scene,
            true,
          );
          layer.texture = texture;
          layer.isEnabled = false;
        }
        loaded.push({ definition, parsed, texture, layer });
      }
      if (loaded.some(resource => resource.definition.projection === "sky-dome")) {
        const material = new BABYLON.ShaderMaterial(
          "nativeScrollSkyDomeMaterial",
          this.scene,
          {
            vertexSource: SKY_DOME_VERTEX_SHADER,
            fragmentSource: SKY_DOME_FRAGMENT_SHADER,
          },
          {
            attributes: ["position"],
            uniforms: ["worldViewProjection", "blendAmount", "yawOffset"],
            samplers: ["fromTexture", "toTexture"],
          },
        );
        material.backFaceCulling = false;
        material.disableDepthWrite = true;
        material.depthFunction = BABYLON.Engine.LEQUAL;
        const skyDome = BABYLON.MeshBuilder.CreateSphere(
          "native-scroll-sky-dome",
          {
            diameter: 200,
            segments: 48,
            sideOrientation: BABYLON.Mesh.BACKSIDE,
          },
          this.scene,
        );
        skyDome.material = material;
        skyDome.renderingGroupId = 0;
        skyDome.infiniteDistance = true;
        skyDome.isPickable = false;
        skyDome.applyFog = false;
        skyDome.isVisible = false;
        this.skyDome = skyDome;
        this.skyDomeMaterial = material;
      }
      this.resources = loaded;
      return true;
    } catch (error) {
      for (const resource of loaded) {
        if (resource.layer) resource.layer.dispose();
        else resource.texture.dispose();
      }
      this.skyDome?.dispose(false, true);
      this.skyDome = null;
      this.skyDomeMaterial = null;
      throw error;
    }
  }

  begin(owner, sceneState) {
    if (this.owner) throw new Error("native scroll sprite presentation is already active");
    if (
      !owner
      || !sceneState?.scrollSpriteControlState
      || typeof sceneState.scrollSpriteControlState.readSlot !== "function"
    ) throw new TypeError("native scroll sprite presentation requires scene ownership state");
    if (this.resources.length !== this.definitions.length) {
      throw new Error("native scroll sprite presentation is not loaded");
    }
    this.owner = owner;
    this.sceneState = sceneState;
    this.slotSnapshots = new Map();
    for (const { parsed, definition } of this.resources) {
      this.slotSnapshots.set(
        parsed.slotIndex,
        sceneState.scrollSpriteControlState.readSlot(parsed.slotIndex),
      );
      if (definition.lifecycle !== "script-allocated") {
        sceneState.scrollSpriteControlState.configureSlot(parsed.slotIndex, {
          active: true,
        });
      }
    }
    this.currentSlotIndex = this.#activeSlotIndices()[0] ?? null;
    this.activeTransition = null;
    this.lastTransitionRequestId = 0;
    this.#resetCameraRegistration();
    this.renderObserver = this.scene.onBeforeRenderObservable.add(() => this.#sync());
    this.#sync();
    return true;
  }

  end(owner) {
    if (!this.owner || owner !== this.owner) return false;
    if (this.renderObserver) {
      this.scene.onBeforeRenderObservable.remove(this.renderObserver);
      this.renderObserver = null;
    }
    for (const resource of this.resources) {
      if (resource.layer) resource.layer.isEnabled = false;
      resource.texture.uScale = 1;
      resource.texture.uOffset = 0;
      resource.texture.vOffset = 0;
      resource.texture.wAng = 0;
    }
    if (this.skyDome) this.skyDome.isVisible = false;
    this.#restoreSkybox();
    for (const [slotIndex, snapshot] of this.slotSnapshots) {
      this.sceneState.scrollSpriteControlState.configureSlot(slotIndex, snapshot);
    }
    this.owner = null;
    this.sceneState = null;
    this.slotSnapshots = null;
    this.currentSlotIndex = null;
    this.activeTransition = null;
    this.lastTransitionRequestId = 0;
    return true;
  }

  beginActivity() {
    if (!this.owner) return false;
    this.#resetCameraRegistration();
    return true;
  }

  clear() {
    if (this.owner) this.end(this.owner);
    for (const resource of this.resources) {
      if (resource.layer) resource.layer.dispose();
      else resource.texture.dispose();
    }
    this.skyDome?.dispose(false, true);
    this.skyDome = null;
    this.skyDomeMaterial = null;
    this.resources = [];
    this.#restoreSkybox();
  }

  #sync() {
    if (!this.sceneState) return;
    const slots = new Map(this.resources.map(resource => [
      resource.parsed.slotIndex,
      this.sceneState.scrollSpriteControlState.readSlot(resource.parsed.slotIndex),
    ]));
    const activeSlots = [...slots]
      .filter(([, slot]) => slot.active)
      .map(([slotIndex]) => slotIndex);
    if (!activeSlots.includes(this.currentSlotIndex)) {
      this.currentSlotIndex = activeSlots[0] ?? null;
      this.activeTransition = null;
    }

    const newestTransition = [...slots]
      .filter(([, slot]) => slot.active && Number.isInteger(slot.transition?.requestId))
      .map(([slotIndex, slot]) => ({ slotIndex, ...slot.transition }))
      .sort((left, right) => right.requestId - left.requestId)[0];
    if (
      newestTransition
      && newestTransition.requestId > this.lastTransitionRequestId
    ) {
      this.lastTransitionRequestId = newestTransition.requestId;
      if (newestTransition.slotIndex !== this.currentSlotIndex) {
        this.activeTransition = {
          sourceSlotIndex: this.currentSlotIndex,
          targetSlotIndex: newestTransition.slotIndex,
          durationFrames: Math.max(1, newestTransition.duration),
          elapsedFrames: 0,
        };
      }
    }

    const transition = this.activeTransition;
    if (transition && !activeSlots.includes(transition.targetSlotIndex)) {
      this.activeTransition = null;
    }
    if (this.activeTransition) {
      this.activeTransition.elapsedFrames = Math.min(
        this.activeTransition.durationFrames,
        this.activeTransition.elapsedFrames + this.getDeltaFrames(),
      );
      if (
        this.activeTransition.elapsedFrames
        >= this.activeTransition.durationFrames
      ) {
        this.currentSlotIndex = this.activeTransition.targetSlotIndex;
        this.activeTransition = null;
      }
    }

    const SCROLL_SPRITE_COLOR_SLOTS_ADDRESS = 0x0c1f7118;
    for (const resource of this.resources) {
      if (!resource.layer) continue;
      const slotIndex = resource.parsed.slotIndex;
      let alpha = slotIndex === this.currentSlotIndex ? 1 : 0;
      if (this.activeTransition) {
        const progress = this.activeTransition.elapsedFrames
          / this.activeTransition.durationFrames;
        if (slotIndex === this.activeTransition.sourceSlotIndex) alpha = 1 - progress;
        if (slotIndex === this.activeTransition.targetSlotIndex) alpha = progress;
      }
      const packedWord = this.sceneState?.readSceneField?.(
        SCROLL_SPRITE_COLOR_SLOTS_ADDRESS + slotIndex * 4,
        4,
      );
      if (Number.isInteger(packedWord) && packedWord !== 0) {
        const u = packedWord >>> 0;
        const tintA = ((u >>> 24) & 0xff) / 255;
        resource.layer.color.r = ((u >>> 16) & 0xff) / 255;
        resource.layer.color.g = ((u >>> 8) & 0xff) / 255;
        resource.layer.color.b = (u & 0xff) / 255;
        resource.layer.color.a = alpha * (tintA > 0 ? tintA : 1);
      } else {
        resource.layer.color.r = 1;
        resource.layer.color.g = 1;
        resource.layer.color.b = 1;
        resource.layer.color.a = alpha;
      }
      resource.layer.isEnabled = slots.get(slotIndex).active && resource.layer.color.a > 0;
    }
    if (this.skyDome && this.skyDomeMaterial) {
      const skyResources = this.resources.filter(r => r.definition.projection === "sky-dome");
      const bySlot = new Map(skyResources.map(r => [r.parsed.slotIndex, r]));
      const fromSlot = this.activeTransition
        ? this.activeTransition.sourceSlotIndex
        : this.currentSlotIndex;
      const toSlot = this.activeTransition
        ? this.activeTransition.targetSlotIndex
        : fromSlot;
      const blendAmount = this.activeTransition
        ? this.activeTransition.elapsedFrames / this.activeTransition.durationFrames
        : 0;
      const fromResource = bySlot.get(fromSlot) || null;
      const toResource = bySlot.get(toSlot) || fromResource;
      const visible = Boolean(
        fromResource
        && (slots.get(fromSlot)?.active || (toResource && slots.get(toSlot)?.active)),
      );
      if (visible) {
        this.skyDomeMaterial.setTexture("fromTexture", fromResource.texture);
        this.skyDomeMaterial.setTexture("toTexture", toResource.texture);
        this.skyDomeMaterial.setFloat("blendAmount", blendAmount);
        this.skyDomeMaterial.setFloat("yawOffset", fromResource.definition.skyDomeYawOffset);
      }
      this.skyDome.isVisible = visible;
    }
    this.#syncCameraRegistration();
    const backgroundActive = activeSlots.length > 0;
    if (backgroundActive && !this.skyboxSnapshot) {
      const skybox = this.getSkybox?.() || null;
      if (skybox) {
        this.skyboxSnapshot = {
          skybox,
          enabled: skybox.isEnabled?.() !== false,
        };
        skybox.setEnabled(false);
      }
    } else if (!backgroundActive) {
      this.#restoreSkybox();
    }
  }

  #activeSlotIndices() {
    return this.resources
      .map(resource => resource.parsed.slotIndex)
      .filter(slotIndex => this.sceneState.scrollSpriteControlState.readSlot(slotIndex).active)
      .sort((left, right) => left - right);
  }

  #syncCameraRegistration() {
    const view = this.getCameraView();
    if (!view) return;
    if (
      ![view.yaw, view.pitch, view.verticalFov, view.aspectRatio]
        .every(Number.isFinite)
      || view.verticalFov <= 0
      || view.aspectRatio <= 0
    ) return;
    // Exact Dreamcast SCRL projection (1ST_READ.BIN 0x0C09A358 + 0x0C281398):
    // Four 960x480 tiles repeat around 360 deg (90 deg = pi/2 per tile),
    // shifted vertically by +60/480 (-0.125 in Babylon bottom-up V), scrolling
    // linearly with world camera yaw and pitch plus 0x00b4 mode-4/5 offsets
    // (0x0c1f7158 / 0x0c1f715c). Linear angular scrolling avoids Math.tan()
    // singularities at +-90 deg as the camera orbits around a scene.
    const FIXED_TURN_TO_RADIANS = (Math.PI * 2) / 65536;
    const NATIVE_TILE_Y_OFFSET = -60 / 480; // -0.125
    const controlState = this.sceneState?.scrollSpriteControlState;
    const globals = typeof controlState?.readGlobals === "function"
      ? controlState.readGlobals()
      : controlState;
    const yawOffsetRad = Number.isInteger(globals?.signedWord5c)
      ? globals.signedWord5c * FIXED_TURN_TO_RADIANS
      : 0;
    const pitchOffsetRad = Number.isInteger(globals?.signedWord58)
      ? globals.signedWord58 * FIXED_TURN_TO_RADIANS
      : 0;
    const horizontalFov = 2 * Math.atan(
      Math.tan(view.verticalFov / 2) * view.aspectRatio,
    );
    const yawTotal = view.yaw + yawOffsetRad;
    const pitchTotal = view.pitch + pitchOffsetRad;
    const roll = Number.isFinite(view.roll) ? view.roll : 0;
    for (const resource of this.resources) {
      if (resource.definition.projection === "sky-dome") continue;
      const tileSpanRadians = (Math.PI / 2) * resource.definition.horizontalCoverageScale;
      const uScale = horizontalFov / tileSpanRadians;
      resource.texture.uScale = uScale;
      resource.texture.uOffset = (yawTotal / tileSpanRadians) + 0.5 - uScale / 2;
      resource.texture.wAng = -roll;
      const baseVOffset = resource.definition.textureOffsetY !== 0
        ? resource.definition.textureOffsetY
        : NATIVE_TILE_Y_OFFSET;
      resource.texture.vOffset = baseVOffset + (pitchTotal / view.verticalFov);
    }
  }

  #resetCameraRegistration() {
    for (const resource of this.resources) {
      resource.texture.uScale = 1;
      resource.texture.uOffset = 0;
      resource.texture.vOffset = resource.definition.textureOffsetY;
      resource.texture.wAng = 0;
    }
  }

  #restoreSkybox() {
    const snapshot = this.skyboxSnapshot;
    this.skyboxSnapshot = null;
    if (!snapshot || snapshot.skybox.isDisposed?.()) return;
    snapshot.skybox.setEnabled(snapshot.enabled);
  }
}

export function createNativeScrollSpritePresentation(options) {
  return new NativeScrollSpritePresentation(options);
}
