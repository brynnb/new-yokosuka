import * as BABYLON from "./babylonCore.js";
import { R2_URL, R2_PREFIX, OFFLINE_MODE } from "../constants.js";
import { fetchAssetResponse } from "../AssetCache.js";
import {
  bleedTransparentEdgeRgb,
  buildAlphaAwareMipChain,
  uploadMipChain,
} from "../PvrDecoder.js";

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
const MAX_CONCURRENT_ARRAY_BUILDS = 1;
const MAIN_THREAD_UPLOAD_BUDGET_MS = 4;

function yieldToNextFrame() {
  return typeof requestAnimationFrame === "function"
    ? new Promise((resolve) => requestAnimationFrame(resolve))
    : new Promise((resolve) => setTimeout(resolve, 0));
}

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
        const manifestUrls = (!OFFLINE_MODE && R2_URL)
          ? [`${R2_URL}/${R2_PREFIX}/textures/hd/manifest.json`, ENHANCED_TEXTURE_MANIFEST_URL]
          : [ENHANCED_TEXTURE_MANIFEST_URL];
        let response = null;
        for (const url of manifestUrls) {
          try {
            const candidate = await fetch(url);
            if (isValidResponse(candidate)) {
              response = candidate;
              break;
            }
          } catch {}
        }
        if (!response) return null;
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

export function pixelHashForTexture(texture) {
  if (!texture) return null;
  const direct = texture._shenmuePixelHash
    || texture.getInternalTexture?.()?._shenmuePixelHash
    || null;
  return typeof direct === "string" && direct.length === 64
    ? direct.toLowerCase()
    : null;
}

function resolveHdMapping(manifest, texture) {
  if (!manifest || !texture) return null;
  const textureIdHex = textureIdHexForTexture(texture);
  if (textureIdHex) {
    const hdFile = manifest.textures?.[textureIdHex];
    if (hdFile) {
      return { hdFile, transpose: needsTransposeForClassicTexture(texture) };
    }
  }
  const pixelHash = pixelHashForTexture(texture);
  if (pixelHash) {
    const entry = manifest.pixelHashes?.[pixelHash];
    if (Array.isArray(entry) && typeof entry[0] === "string") {
      return { hdFile: entry[0], transpose: Boolean(entry[1]) };
    }
    if (typeof entry === "string") {
      return { hdFile: entry, transpose: true };
    }
  }
  return null;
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
  if (hasAlpha) {
    bleedTransparentEdgeRgb(pixels, width, height, {
      passes: 3,
      alphaThreshold: gradientAlpha ? 8 : 56,
    });
  }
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
    // material -> { material, plugin, hdLayers, hdTexture, layerMap, loading, failed, disposeObserver }
    this.trackedArrayMaterials = new Map();
    this.checkedNoMatchMaterials = new WeakSet();
    // cacheKey -> { baseTexture, promise, failed, refCount }
    this.hdCache = new Map();
    this.pendingQueue = [];
    this.pendingArrayQueue = [];
    this.activeFetches = 0;
    this.activeArrayBuilds = 0;
    this.uploadChain = Promise.resolve();
    this.lastUploadTimestamp = 0;
    this.waiters = [];
    this._suppressTextureScan = false;

    this.materialObserver = scene.onNewMaterialAddedObservable.add(() => {
      this.scanDirty = true;
    });
    this.textureObserver = scene.onNewTextureAddedObservable.add(() => {
      if (!this._suppressTextureScan) this.scanDirty = true;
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
    const mapping = resolveHdMapping(this.manifest, diffuse);
    if (!mapping) return null;
    const { hdFile, transpose } = mapping;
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

  #registerArrayMaterial(material) {
    if (!material || material.isDisposed?.()) return null;
    if (this.trackedArrayMaterials.has(material)) {
      return this.trackedArrayMaterials.get(material);
    }
    const plugin = material._sceneryTextureArrayPlugin;
    const layerCount = Math.max(
      plugin?.layerHashes?.length || 0,
      plugin?.layerTextureIds?.length || 0,
    );
    if (!layerCount || !this.manifest) return null;

    const hdLayers = [];
    const layerMapBytes = new Uint8Array(plugin.maxLayers * 4);
    for (let baseLayer = 0; baseLayer < layerCount; baseLayer += 1) {
      let hdFile = null;
      let transpose = true;
      const texId = plugin.layerTextureIds?.[baseLayer];
      if (texId && this.manifest.textures?.[texId]) {
        hdFile = this.manifest.textures[texId];
        transpose = plugin.layerTransposeFlags?.[baseLayer] !== undefined
          ? Boolean(plugin.layerTransposeFlags[baseLayer])
          : true;
      } else {
        const hash = plugin.layerHashes?.[baseLayer];
        const entry = hash ? this.manifest.pixelHashes?.[hash] : null;
        if (entry) {
          hdFile = Array.isArray(entry) ? entry[0] : entry;
          transpose = Array.isArray(entry) ? Boolean(entry[1]) : true;
        }
      }
      if (typeof hdFile !== "string" || !hdFile) continue;
      const hdIndex = hdLayers.length;
      if (hdIndex >= 254) break;
      hdLayers.push({ baseLayer, hdIndex, hdFile, transpose });
      // Encode hdIndex + 1 in R channel; 0 means fallback to classic scenerySampler.
      layerMapBytes[baseLayer * 4] = hdIndex + 1;
      layerMapBytes[baseLayer * 4 + 3] = 255;
    }
    if (hdLayers.length === 0) {
      this.checkedNoMatchMaterials.add(material);
      return null;
    }

    const record = {
      material,
      plugin,
      hdLayers,
      layerMapBytes,
      hdTexture: null,
      hdMapTexture: null,
      loading: false,
      failed: false,
      disposeObserver: null,
    };
    record.disposeObserver = material.onDisposeObservable?.add(() => {
      this.#untrackArrayMaterial(material);
    }) || null;
    this.trackedArrayMaterials.set(material, record);
    return record;
  }

  #untrackArrayMaterial(material) {
    const record = this.trackedArrayMaterials.get(material);
    if (!record) return;
    this.trackedArrayMaterials.delete(material);
    if (record.disposeObserver && material.onDisposeObservable) {
      material.onDisposeObservable.remove(record.disposeObserver);
    }
    if (record.hdTexture && !record.hdTexture.isDisposed) {
      record.hdTexture.dispose();
    }
    if (record.hdMapTexture && !record.hdMapTexture.isDisposed) {
      record.hdMapTexture.dispose();
    }
    record.hdTexture = null;
    record.hdMapTexture = null;
  }

  #applyArrayRecord(record) {
    if (this.disposed || !record || record.material.isDisposed?.()) return;
    if (!this.enabled) {
      const wasFrozen = record.material.isFrozen === true;
      if (wasFrozen) record.material.unfreeze();
      record.plugin.setHdEnabled(false);
      if (wasFrozen) record.material.freeze();
      return;
    }
    if (record.hdTexture && !record.hdTexture.isDisposed) {
      const wasFrozen = record.material.isFrozen === true;
      if (wasFrozen) record.material.unfreeze();
      record.plugin.setHdEnabled(true);
      if (wasFrozen) record.material.freeze();
      return;
    }
    if (record.loading || record.failed) return;
    this.#enqueueArrayOverlay(record);
  }

  #enqueueArrayOverlay(record) {
    record.loading = true;
    this.pendingArrayQueue.push(record);
    this.#pumpArrayQueue();
  }

  #pumpArrayQueue() {
    while (
      !this.disposed
      && this.activeArrayBuilds < MAX_CONCURRENT_ARRAY_BUILDS
      && this.pendingArrayQueue.length > 0
    ) {
      const record = this.pendingArrayQueue.shift();
      if (!record || record.failed || record.material.isDisposed?.()) {
        if (record) record.loading = false;
        continue;
      }
      this.#loadArrayOverlay(record);
    }
    if (
      this.activeFetches === 0
      && this.pendingQueue.length === 0
      && this.activeArrayBuilds === 0
      && this.pendingArrayQueue.length === 0
    ) {
      this.#resolveWaiters();
    }
  }

  #loadArrayOverlay(record) {
    this.activeArrayBuilds += 1;
    (async () => {
      const bitmaps = new Array(record.hdLayers.length).fill(null);
      try {
        // Fetch & decode layers with bounded concurrency
        let nextIdx = 0;
        const worker = async () => {
          while (nextIdx < record.hdLayers.length && !this.disposed) {
            const idx = nextIdx++;
            const layer = record.hdLayers[idx];
            const blob = await fetchEnhancedTextureBlob(layer.hdFile);
            if (!blob || this.disposed) continue;
            bitmaps[idx] = await decodeBlobToBitmap(blob);
          }
        };
        await Promise.all(
          Array.from(
            { length: Math.min(MAX_CONCURRENT_FETCHES, record.hdLayers.length) },
            () => worker(),
          ),
        );
        if (this.disposed || record.material.isDisposed?.()) return;

        // Determine uniform RGBA array layer size (capped at 512px for large
        // arrays > 16 HD layers to keep GPU memory reasonable, 1024px otherwise).
        const dimCap = record.hdLayers.length > 16 ? 512 : 1024;
        let maxW = 0;
        let maxH = 0;
        let validCount = 0;
        for (let i = 0; i < bitmaps.length; i += 1) {
          const bmp = bitmaps[i];
          if (!bmp) continue;
          validCount += 1;
          const t = record.hdLayers[i].transpose;
          const w = t ? bmp.height : bmp.width;
          const h = t ? bmp.width : bmp.height;
          if (w > maxW) maxW = w;
          if (h > maxH) maxH = h;
        }
        if (validCount === 0) {
          record.failed = true;
          return;
        }
        const snapPow2 = (v) => {
          const clamped = Math.max(64, Math.min(dimCap, v));
          let p = 64;
          while (p < clamped && p < dimCap) p *= 2;
          return p;
        };
        const width = snapPow2(maxW);
        const height = snapPow2(maxH);
        const layerByteSize = width * height * 4;
        const pixels = new Uint8Array(layerByteSize * record.hdLayers.length);

        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) {
          record.failed = true;
          return;
        }
        let sliceStarted = performance.now();
        for (let i = 0; i < record.hdLayers.length; i += 1) {
          if (this.disposed || record.material.isDisposed?.()) {
            canvas.width = 0;
            canvas.height = 0;
            return;
          }
          const bmp = bitmaps[i];
          if (!bmp) {
            record.layerMapBytes[record.hdLayers[i].baseLayer * 4] = 0;
            continue;
          }
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.clearRect(0, 0, width, height);
          if (record.hdLayers[i].transpose) {
            ctx.setTransform(0, height / bmp.width, width / bmp.height, 0, 0, 0);
            ctx.drawImage(bmp, 0, 0);
          } else {
            ctx.drawImage(bmp, 0, 0, width, height);
          }
          const img = ctx.getImageData(0, 0, width, height);
          const layerOffset = i * layerByteSize;
          pixels.set(img.data, layerOffset);
          bleedTransparentEdgeRgb(
            pixels.subarray(layerOffset, layerOffset + layerByteSize),
            width,
            height,
            { passes: 3, alphaThreshold: 56 },
          );
          if (i + 1 < record.hdLayers.length && performance.now() - sliceStarted >= MAIN_THREAD_UPLOAD_BUDGET_MS) {
            await yieldToNextFrame();
            sliceStarted = performance.now();
          }
        }
        canvas.width = 0;
        canvas.height = 0;
        await yieldToNextFrame();

        if (this.disposed || record.material.isDisposed?.()) return;
        const settings = record.plugin.arraySettings || {};
        const generateMipMaps = this.preferences.getState().mipmaps !== false
          && settings.generateMipMaps !== false;
        const samplingMode = generateMipMaps
          ? BABYLON.Engine.TEXTURE_TRILINEAR_SAMPLINGMODE
          : BABYLON.Engine.TEXTURE_BILINEAR_SAMPLINGMODE;

        this._suppressTextureScan = true;
        let hdArrayTex = null;
        let hdMapTex = null;
        try {
          hdArrayTex = new BABYLON.RawTexture2DArray(
            pixels,
            width,
            height,
            record.hdLayers.length,
            BABYLON.Engine.TEXTUREFORMAT_RGBA,
            this.scene,
            generateMipMaps,
            Boolean(settings.invertY),
            samplingMode,
          );
          hdArrayTex.name = `hd_array_${record.material.name}`;
          if (settings.wrapU !== undefined) hdArrayTex.wrapU = settings.wrapU;
          if (settings.wrapV !== undefined) hdArrayTex.wrapV = settings.wrapV;
          hdArrayTex.anisotropicFilteringLevel = this.#resolveAnisotropy();
          hdArrayTex._graphicsMipmapsGenerated = generateMipMaps;
          hdArrayTex._isEnhancedHdTexture = true;
          const internal = hdArrayTex.getInternalTexture?.();
          if (internal) internal._bufferView = null;

          hdMapTex = new BABYLON.RawTexture(
            record.layerMapBytes,
            record.plugin.maxLayers,
            1,
            BABYLON.Engine.TEXTUREFORMAT_RGBA,
            this.scene,
            false,
            false,
            BABYLON.Engine.TEXTURE_NEAREST_SAMPLINGMODE,
          );
          hdMapTex.name = `hd_map_${record.material.name}`;
          hdMapTex.wrapU = BABYLON.Texture.CLAMP_ADDRESSMODE;
          hdMapTex.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
          hdMapTex._isEnhancedHdTexture = true;
          const mapInternal = hdMapTex.getInternalTexture?.();
          if (mapInternal) mapInternal._bufferView = null;
        } finally {
          this._suppressTextureScan = false;
        }

        if (!this.trackedArrayMaterials.has(record.material) || record.material.isDisposed?.()) {
          hdArrayTex?.dispose();
          hdMapTex?.dispose();
          return;
        }
        record.hdTexture = hdArrayTex;
        record.hdMapTexture = hdMapTex;
        const wasFrozen = record.material.isFrozen === true;
        if (wasFrozen) record.material.unfreeze();
        record.plugin.setHdOverlay(hdArrayTex, hdMapTex, this.enabled);
        if (wasFrozen) record.material.freeze();
      } catch (error) {
        console.warn(`[EnhancedTextures] Failed building HD array for ${record.material?.name}:`, error);
        record.failed = true;
      } finally {
        for (const bmp of bitmaps) bmp?.close?.();
        record.loading = false;
        this.activeArrayBuilds = Math.max(0, this.activeArrayBuilds - 1);
        this.#pumpArrayQueue();
      }
    })();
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

  #setMaterialDiffuse(material, texture) {
    const prevHash = pixelHashForTexture(material.diffuseTexture);
    if (prevHash && !material.metadata?.classicPixelHash) {
      material.metadata = {
        ...(material.metadata || {}),
        classicPixelHash: prevHash,
      };
    }
    const wasFrozen = material.isFrozen === true;
    if (wasFrozen) material.unfreeze();
    material.diffuseTexture = texture;
    if (wasFrozen) material.freeze();
  }

  #applyRecord(record) {
    if (this.disposed || !record || record.material.isDisposed?.()) return;
    if (!this.enabled) {
      if (record.applied && !record.classicTexture.isDisposed) {
        this.#setMaterialDiffuse(record.material, record.classicTexture);
        record.applied = false;
      }
      return;
    }
    if (record.applied && record.boundHdTexture && !record.boundHdTexture.isDisposed) {
      if (record.material.diffuseTexture !== record.boundHdTexture) {
        this.#setMaterialDiffuse(record.material, record.boundHdTexture);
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
      this._suppressTextureScan = true;
      let wrapper;
      try {
        wrapper = entry.baseTexture.clone();
      } finally {
        this._suppressTextureScan = false;
      }
      copySamplerProperties(record.classicTexture, wrapper);
      record.boundHdTexture = wrapper;
      entry.refCount += 1;
    }
    this.#setMaterialDiffuse(record.material, record.boundHdTexture);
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
        if (
          this.activeFetches === 0
          && this.pendingQueue.length === 0
          && this.activeArrayBuilds === 0
          && this.pendingArrayQueue.length === 0
        ) {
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
      // Serialize main-thread canvas readback + mipmap generation across frames
      // so concurrent HD texture completions do not cause >100ms frame hitches.
      const runUpload = async () => {
        if (this.disposed) return null;
        if (performance.now() - this.lastUploadTimestamp < MAIN_THREAD_UPLOAD_BUDGET_MS) {
          await yieldToNextFrame();
        }
        if (this.disposed) return null;
        this._suppressTextureScan = true;
        try {
          return createEnhancedBabylonTexture(this.scene, bitmap, {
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
          this._suppressTextureScan = false;
          this.lastUploadTimestamp = performance.now();
        }
      };
      const uploadPromise = this.uploadChain.then(runUpload, runUpload);
      this.uploadChain = uploadPromise.then(() => {}, () => {});
      let baseTexture = null;
      try {
        baseTexture = await uploadPromise;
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
      if (material._sceneryTextureArrayPlugin) {
        if (!this.checkedNoMatchMaterials.has(material)) {
          let arrayRec = this.trackedArrayMaterials.get(material);
          if (!arrayRec) arrayRec = this.#registerArrayMaterial(material);
          if (arrayRec) this.#applyArrayRecord(arrayRec);
        }
        continue;
      }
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
    for (const record of this.trackedArrayMaterials.values()) {
      this.#applyArrayRecord(record);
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
    if (
      this.activeFetches === 0
      && this.pendingQueue.length === 0
      && this.activeArrayBuilds === 0
      && this.pendingArrayQueue.length === 0
    ) return;
    await new Promise((resolve) => this.waiters.push(resolve));
  }

  // Release cached HD GPU base textures that are no longer referenced by any live material.
  pruneUnused() {
    for (const [material] of Array.from(this.trackedMaterials.entries())) {
      if (material.isDisposed?.() || !this.scene.materials.includes(material)) {
        this.#untrackMaterial(material);
      }
    }
    for (const [material] of Array.from(this.trackedArrayMaterials.entries())) {
      if (material.isDisposed?.() || !this.scene.materials.includes(material)) {
        this.#untrackArrayMaterial(material);
      }
    }
    // Drop queued HD texture jobs belonging to materials disposed during a zone transition.
    if (this.pendingQueue.length > 0) {
      this.pendingQueue = this.pendingQueue.filter((item) => (
        item && (!item.material || !item.material.isDisposed?.())
      ));
    }
    if (this.pendingArrayQueue.length > 0) {
      this.pendingArrayQueue = this.pendingArrayQueue.filter((record) => (
        record && record.material && !record.material.isDisposed?.()
      ));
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
    let appliedArrayCount = 0;
    for (const record of this.trackedArrayMaterials.values()) {
      if (record.plugin?.hdEnabled && record.hdTexture) appliedArrayCount += 1;
    }
    return {
      enabled: this.enabled,
      manifestLoaded: Boolean(this.manifest),
      mappedIds: this.manifest?.mappedTextureIds || 0,
      trackedMaterials: this.trackedMaterials.size,
      appliedMaterials: appliedCount,
      trackedArrays: this.trackedArrayMaterials.size,
      appliedArrays: appliedArrayCount,
      cachedTextures: this.hdCache.size,
      pending: this.pendingQueue.length + this.activeFetches + this.activeArrayBuilds + this.pendingArrayQueue.length,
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
        this.#setMaterialDiffuse(material, record.classicTexture);
      }
      this.#untrackMaterial(material);
    }
    for (const [material] of Array.from(this.trackedArrayMaterials.entries())) {
      const record = this.trackedArrayMaterials.get(material);
      if (record && !material.isDisposed?.()) {
        record.plugin.setHdOverlay(null, null, false);
      }
      this.#untrackArrayMaterial(material);
    }
    for (const entry of this.hdCache.values()) {
      if (entry.baseTexture && !entry.baseTexture.isDisposed) {
        entry.baseTexture.dispose();
      }
    }
    this.hdCache.clear();
    this.pendingQueue.length = 0;
    this.pendingArrayQueue.length = 0;
    this.#resolveWaiters();
  }
}
