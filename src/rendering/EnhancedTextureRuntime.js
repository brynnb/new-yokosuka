import * as BABYLON from "@babylonjs/core";
import { R2_URL, R2_PREFIX, OFFLINE_MODE } from "../constants.js";
import { fetchAssetResponse } from "../AssetCache.js";
import { buildAlphaAwareMipChain, uploadMipChain } from "../PvrDecoder.js";

export const ENHANCED_TEXTURE_MANIFEST_SCHEMA = "new-yokosuka-enhanced-textures-v1";
export const ENHANCED_TEXTURE_MANIFEST_URL = "/textures/hd/manifest.json";

// PvrDecoder decodes standard twiddled/VQ/palettized Dreamcast PVRs transposed
// (matching Mt5Loader's [v, u] UV swap), whereas RECTANGLE (0x09), STRIDE
// (0x0b), and TWIDDLED_RECT (0x0d) decode in native upright orientation.
const NATIVE_PVR_DATA_FORMATS = new Set([0x09, 0x0b, 0x0d]);

const SAMPLER_COPY_KEYS = [
  "wrapU",
  "wrapV",
  "uOffset",
  "vOffset",
  "uScale",
  "vScale",
  "uAng",
  "vAng",
  "wAng",
  "coordinatesIndex",
  "coordinatesMode",
  "level",
  "hasAlpha",
  "gammaSpace",
  "anisotropicFilteringLevel",
  "getAlphaFromRGB",
];

const MAX_CONCURRENT_FETCHES = 6;

let manifestPromise = null;
let cachedManifest = undefined;

function isValidResponse(response) {
  if (!response?.ok) return false;
  const ct = response.headers?.get?.("content-type") || "";
  return !ct.includes("text/html");
}

export async function loadEnhancedTextureManifest() {
  if (cachedManifest !== undefined) return cachedManifest;
  if (!manifestPromise) {
    manifestPromise = (async () => {
      try {
        const response = await fetch(ENHANCED_TEXTURE_MANIFEST_URL);
        if (!isValidResponse(response)) return null;
        const data = await response.json();
        if (
          data?.schema !== ENHANCED_TEXTURE_MANIFEST_SCHEMA
          || !data.textures
          || typeof data.textures !== "object"
        ) {
          return null;
        }
        return data;
      } catch {
        return null;
      }
    })();
  }
  cachedManifest = await manifestPromise;
  return cachedManifest;
}

export function resolveEnhancedTexturePaths(filename) {
  const clean = String(filename || "").replace(/^\/+/, "");
  return {
    localPath: `/textures/hd/${clean}`,
    r2Path: R2_URL ? `${R2_URL}/${R2_PREFIX}/textures/hd/${clean}` : null,
  };
}

async function fetchEnhancedTextureBlob(filename) {
  const { localPath, r2Path } = resolveEnhancedTexturePaths(filename);
  const preferLocal = OFFLINE_MODE || Boolean(import.meta.env?.DEV);
  const candidates = preferLocal
    ? [localPath, r2Path]
    : [r2Path, localPath];

  for (const url of candidates) {
    if (!url) continue;
    try {
      const response = await fetchAssetResponse(url);
      if (isValidResponse(response)) {
        return await response.blob();
      }
    } catch {
      // Try next fallback candidate
    }
  }
  return null;
}

export function textureIdHexForTexture(texture) {
  if (!texture) return null;
  const direct = texture._shenmueTextureIdHex
    || texture.getInternalTexture?.()?._shenmueTextureIdHex
    || null;
  return typeof direct === "string" && direct.length === 16
    ? direct.toLowerCase()
    : null;
}

export function needsTransposeForClassicTexture(texture) {
  const dataFormat = texture?._pvrDataFormat
    ?? texture?.getInternalTexture?.()?._pvrDataFormat
    ?? null;
  if (dataFormat === null || dataFormat === undefined) return false;
  return !NATIVE_PVR_DATA_FORMATS.has(dataFormat);
}

function uploadPolicyForClassicTexture(texture) {
  const internal = texture?.getInternalTexture?.();
  const policy = internal?._pvrUploadPolicy || null;
  const hasAlpha = Boolean(texture?.hasAlpha);
  const gradientAlpha = policy
    ? Boolean(policy.gradientAlpha)
    : Boolean(texture?._hasGradientAlpha);
  const alphaAware = policy
    ? Boolean(policy.alphaAware)
    : Boolean(texture?._alphaAwareMipmaps || (hasAlpha && !gradientAlpha));
  const preserveCoverage = policy
    ? Boolean(policy.preserveCoverage)
    : Boolean(hasAlpha && !gradientAlpha);
  return { hasAlpha, gradientAlpha, alphaAware, preserveCoverage };
}

function copySamplerProperties(source, target) {
  if (!source || !target) return;
  for (const key of SAMPLER_COPY_KEYS) {
    if (source[key] !== undefined) {
      target[key] = source[key];
    }
  }
  target._shenmueTextureIdHex = textureIdHexForTexture(source);
  target._pvrDataFormat = source._pvrDataFormat
    ?? source.getInternalTexture?.()?._pvrDataFormat
    ?? null;
  target._hasGradientAlpha = source._hasGradientAlpha;
  target._isEnhancedHdTexture = true;
}

async function decodeBlobToBitmap(blob) {
  if (typeof createImageBitmap === "function") {
    return createImageBitmap(blob);
  }
  const objectUrl = URL.createObjectURL(blob);
  try {
    return await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = objectUrl;
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function createEnhancedBabylonTexture(scene, bitmap, {
  transpose,
  hasAlpha,
  gradientAlpha,
  alphaAware,
  preserveCoverage,
  generateMipMaps,
  anisotropy,
  name,
}) {
  const srcW = bitmap.width;
  const srcH = bitmap.height;
  const width = transpose ? srcH : srcW;
  const height = transpose ? srcW : srcH;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  if (transpose) {
    ctx.setTransform(0, 1, 1, 0, 0, 0);
  }
  ctx.drawImage(bitmap, 0, 0);
  const imageData = ctx.getImageData(0, 0, width, height);
  // Release temporary canvas backing immediately
  canvas.width = 0;
  canvas.height = 0;

  const pixels = new Uint8Array(
    imageData.data.buffer,
    imageData.data.byteOffset,
    imageData.data.byteLength,
  );
  const mipChain = generateMipMaps && alphaAware && hasAlpha
    ? buildAlphaAwareMipChain(pixels, width, height, {
        preserveCoverage: !gradientAlpha && preserveCoverage,
      })
    : null;

  const texture = new BABYLON.RawTexture(
    pixels,
    width,
    height,
    BABYLON.Engine.TEXTUREFORMAT_RGBA,
    scene,
    generateMipMaps,
    false,
    generateMipMaps
      ? BABYLON.Engine.TEXTURE_TRILINEAR_SAMPLINGMODE
      : BABYLON.Engine.TEXTURE_BILINEAR_SAMPLINGMODE,
    BABYLON.Engine.TEXTURETYPE_UNSIGNED_BYTE,
    0,
    false,
    false,
    mipChain?.length,
  );
  texture.name = name || "enhanced_hd_tex";
  texture.width = width;
  texture.height = height;
  texture.hasAlpha = hasAlpha;
  texture._hasGradientAlpha = gradientAlpha;
  texture._graphicsMipmapsGenerated = generateMipMaps;
  texture._isEnhancedHdTexture = true;
  texture._alphaAwareMipmaps = mipChain ? uploadMipChain(texture, mipChain) : false;
  texture.anisotropicFilteringLevel = anisotropy;

  // Drop retained JS pixel copy once uploaded to GPU to keep browser RAM low.
  const internal = texture.getInternalTexture?.();
  if (internal) {
    internal._bufferView = null;
  }
  return texture;
}

export class EnhancedTextureRuntime {
  constructor({ scene, preferences }) {
    this.scene = scene;
    this.preferences = preferences;
    this.disposed = false;
    this.enabled = preferences.getState().graphicsMode === "enhanced";
    this.manifest = null;
    this.manifestLoadStarted = false;
    this.scanDirty = true;

    // material -> { classicTexture, hdFile, cacheKey, boundHdTexture, applied }
    this.trackedMaterials = new Map();
    // cacheKey -> { baseTexture, promise, failed, refCount }
    this.hdCache = new Map();
    this.pendingQueue = [];
    this.activeFetches = 0;
    this.waiters = [];

    this.materialObserver = scene.onNewMaterialAddedObservable.add(() => {
      this.scanDirty = true;
    });
    this.textureObserver = scene.onNewTextureAddedObservable.add(() => {
      this.scanDirty = true;
    });
    this.beforeRenderObserver = scene.onBeforeRenderObservable.add(() => {
      if (!this.scanDirty) return;
      this.scanDirty = false;
      this.syncSceneMaterials();
    });

    this.unsubscribe = preferences.subscribe((nextState) => {
      const nextEnabled = nextState.graphicsMode === "enhanced";
      if (nextEnabled !== this.enabled) {
        this.enabled = nextEnabled;
        if (this.enabled) {
          this.ensureManifestLoaded();
        }
        this.applyModeToTrackedMaterials();
        this.scanDirty = true;
      }
    });

    if (this.enabled) {
      this.ensureManifestLoaded();
    }
  }

  ensureManifestLoaded() {
    if (this.manifest || this.manifestLoadStarted || this.disposed) return;
    this.manifestLoadStarted = true;
    loadEnhancedTextureManifest().then((manifest) => {
      if (this.disposed) return;
      this.manifest = manifest;
      if (manifest) {
        this.scanDirty = true;
        this.syncSceneMaterials();
      }
    });
  }

  isActive() {
    return !this.disposed && this.enabled && Boolean(this.manifest);
  }

  #resolveAnisotropy() {
    const capsMax = Math.max(1, this.scene?.getEngine?.()?.getCaps?.()?.maxAnisotropy || 1);
    const prefs = this.preferences.getState();
    const requested = prefs.mipmaps
      ? (prefs.textureFiltering === "high" ? 8 : prefs.textureFiltering === "balanced" ? 4 : 1)
      : 1;
    return Math.max(1, Math.min(requested, capsMax));
  }

  #registerMaterial(material) {
    if (!material || material.isDisposed?.() || this.trackedMaterials.has(material)) {
      return this.trackedMaterials.get(material) || null;
    }
    const diffuse = material.diffuseTexture;
    if (!diffuse || diffuse._isEnhancedHdTexture) return null;
    const textureIdHex = textureIdHexForTexture(diffuse);
    if (!textureIdHex) return null;
    const hdFile = this.manifest?.textures?.[textureIdHex];
    if (!hdFile) return null;

    const transpose = needsTransposeForClassicTexture(diffuse);
    const policy = uploadPolicyForClassicTexture(diffuse);
    const mipmaps = this.preferences.getState().mipmaps !== false;
    const cacheKey = [
      hdFile,
      transpose ? "T" : "N",
      policy.hasAlpha ? (policy.gradientAlpha ? "GA" : policy.preserveCoverage ? "AC" : "A") : "O",
      mipmaps ? "M1" : "M0",
    ].join("|");

    const record = {
      material,
      classicTexture: diffuse,
      hdFile,
      cacheKey,
      transpose,
      policy,
      mipmaps,
      boundHdTexture: null,
      applied: false,
      disposeObserver: null,
    };
    record.disposeObserver = material.onDisposeObservable?.add(() => {
      this.#untrackMaterial(material);
    }) || null;
    this.trackedMaterials.set(material, record);
    return record;
  }

  #untrackMaterial(material) {
    const record = this.trackedMaterials.get(material);
    if (!record) return;
    this.trackedMaterials.delete(material);
    if (record.disposeObserver && material.onDisposeObservable) {
      material.onDisposeObservable.remove(record.disposeObserver);
    }
    // If material was disposed while HD texture was active, also dispose the
    // stashed classic texture if no other material references it.
    if (record.applied && record.classicTexture && !record.classicTexture.isDisposed) {
      const stillReferenced = this.scene.materials.some(
        (other) => other !== material && !other.isDisposed?.()
          && (other.diffuseTexture === record.classicTexture
            || this.trackedMaterials.get(other)?.classicTexture === record.classicTexture),
      );
      if (!stillReferenced) {
        record.classicTexture.dispose();
      }
    }
    if (record.boundHdTexture) {
      const entry = this.hdCache.get(record.cacheKey);
      if (entry) entry.refCount = Math.max(0, entry.refCount - 1);
      if (!record.boundHdTexture.isDisposed) {
        record.boundHdTexture.dispose();
      }
      record.boundHdTexture = null;
    }
  }

  #applyRecord(record) {
    if (this.disposed || !record || record.material.isDisposed?.()) return;
    if (!this.enabled) {
      if (record.applied && !record.classicTexture.isDisposed) {
        record.material.diffuseTexture = record.classicTexture;
        record.applied = false;
      }
      return;
    }
    if (record.applied && record.boundHdTexture && !record.boundHdTexture.isDisposed) {
      if (record.material.diffuseTexture !== record.boundHdTexture) {
        record.material.diffuseTexture = record.boundHdTexture;
      }
      return;
    }
    const entry = this.hdCache.get(record.cacheKey);
    if (entry?.baseTexture && !entry.baseTexture.isDisposed) {
      this.#bindCachedHdTexture(record, entry);
      return;
    }
    if (entry?.failed) return;
    this.#enqueueLoad(record);
  }

  #bindCachedHdTexture(record, entry) {
    if (this.disposed || !this.enabled || record.material.isDisposed?.()) return;
    if (!record.boundHdTexture || record.boundHdTexture.isDisposed) {
      const wrapper = entry.baseTexture.clone();
      copySamplerProperties(record.classicTexture, wrapper);
      record.boundHdTexture = wrapper;
      entry.refCount += 1;
    }
    record.material.diffuseTexture = record.boundHdTexture;
    record.applied = true;
  }

  #enqueueLoad(record) {
    let entry = this.hdCache.get(record.cacheKey);
    if (entry) {
      entry.pendingRecords.add(record);
      return;
    }
    entry = {
      cacheKey: record.cacheKey,
      hdFile: record.hdFile,
      transpose: record.transpose,
      policy: record.policy,
      mipmaps: record.mipmaps,
      baseTexture: null,
      failed: false,
      refCount: 0,
      pendingRecords: new Set([record]),
    };
    this.hdCache.set(record.cacheKey, entry);
    this.pendingQueue.push(entry);
    this.#pumpQueue();
  }

  #pumpQueue() {
    while (!this.disposed && this.activeFetches < MAX_CONCURRENT_FETCHES && this.pendingQueue.length > 0) {
      const entry = this.pendingQueue.shift();
      if (!entry || entry.failed || entry.baseTexture) continue;
      this.activeFetches += 1;
      this.#loadEntry(entry).finally(() => {
        this.activeFetches = Math.max(0, this.activeFetches - 1);
        this.#pumpQueue();
        if (this.activeFetches === 0 && this.pendingQueue.length === 0) {
          this.#resolveWaiters();
        }
      });
    }
  }

  async #loadEntry(entry) {
    try {
      const blob = await fetchEnhancedTextureBlob(entry.hdFile);
      if (this.disposed) return;
      if (!blob) {
        entry.failed = true;
        entry.pendingRecords.clear();
        return;
      }
      const bitmap = await decodeBlobToBitmap(blob);
      if (this.disposed) {
        bitmap?.close?.();
        return;
      }
      let baseTexture = null;
      try {
        baseTexture = createEnhancedBabylonTexture(this.scene, bitmap, {
          transpose: entry.transpose,
          hasAlpha: entry.policy.hasAlpha,
          gradientAlpha: entry.policy.gradientAlpha,
          alphaAware: entry.policy.alphaAware,
          preserveCoverage: entry.policy.preserveCoverage,
          generateMipMaps: entry.mipmaps,
          anisotropy: this.#resolveAnisotropy(),
          name: `hd_${entry.hdFile}`,
        });
      } finally {
        bitmap?.close?.();
      }
      if (!baseTexture) {
        entry.failed = true;
        entry.pendingRecords.clear();
        return;
      }
      entry.baseTexture = baseTexture;
      for (const record of entry.pendingRecords) {
        if (!this.trackedMaterials.has(record.material)) continue;
        if (this.enabled) {
          this.#bindCachedHdTexture(record, entry);
        }
      }
      entry.pendingRecords.clear();
    } catch (error) {
      console.warn(`[EnhancedTextures] Failed loading ${entry.hdFile}:`, error);
      entry.failed = true;
      entry.pendingRecords.clear();
    }
  }

  #resolveWaiters() {
    const list = this.waiters.splice(0);
    for (const resolve of list) resolve();
  }

  syncSceneMaterials() {
    if (this.disposed) return;
    if (!this.manifest) {
      if (this.enabled) this.ensureManifestLoaded();
      return;
    }
    for (const material of this.scene.materials) {
      if (!material || material.isDisposed?.()) continue;
      let record = this.trackedMaterials.get(material);
      if (!record) {
        record = this.#registerMaterial(material);
      }
      if (record) {
        this.#applyRecord(record);
      }
    }
  }

  applyModeToTrackedMaterials() {
    for (const record of this.trackedMaterials.values()) {
      this.#applyRecord(record);
    }
  }

  // Wait until currently discovered materials have finished streaming their HD textures.
  async waitUntilIdle() {
    if (!this.enabled || this.disposed) return;
    if (!this.manifest) {
      this.manifest = await loadEnhancedTextureManifest();
      this.manifestLoadStarted = true;
    }
    this.syncSceneMaterials();
    if (this.activeFetches === 0 && this.pendingQueue.length === 0) return;
    await new Promise((resolve) => this.waiters.push(resolve));
  }

  // Release cached HD GPU base textures that are no longer referenced by any live material.
  pruneUnused() {
    for (const [material] of Array.from(this.trackedMaterials.entries())) {
      if (material.isDisposed?.() || !this.scene.materials.includes(material)) {
        this.#untrackMaterial(material);
      }
    }
    for (const [cacheKey, entry] of Array.from(this.hdCache.entries())) {
      if (entry.refCount <= 0 && entry.pendingRecords.size === 0) {
        if (entry.baseTexture && !entry.baseTexture.isDisposed) {
          entry.baseTexture.dispose();
        }
        this.hdCache.delete(cacheKey);
      }
    }
  }

  getStats() {
    let appliedCount = 0;
    for (const record of this.trackedMaterials.values()) {
      if (record.applied) appliedCount += 1;
    }
    return {
      enabled: this.enabled,
      manifestLoaded: Boolean(this.manifest),
      mappedIds: this.manifest?.mappedTextureIds || 0,
      trackedMaterials: this.trackedMaterials.size,
      appliedMaterials: appliedCount,
      cachedTextures: this.hdCache.size,
      pending: this.pendingQueue.length + this.activeFetches,
    };
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.scene.onNewMaterialAddedObservable.remove(this.materialObserver);
    this.scene.onNewTextureAddedObservable.remove(this.textureObserver);
    this.scene.onBeforeRenderObservable.remove(this.beforeRenderObserver);
    this.unsubscribe?.();
    for (const [material] of Array.from(this.trackedMaterials.entries())) {
      const record = this.trackedMaterials.get(material);
      if (record?.applied && !material.isDisposed?.() && !record.classicTexture?.isDisposed) {
        material.diffuseTexture = record.classicTexture;
      }
      this.#untrackMaterial(material);
    }
    for (const entry of this.hdCache.values()) {
      if (entry.baseTexture && !entry.baseTexture.isDisposed) {
        entry.baseTexture.dispose();
      }
    }
    this.hdCache.clear();
    this.#resolveWaiters();
  }
}
