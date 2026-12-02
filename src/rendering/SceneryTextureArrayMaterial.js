import { MaterialPluginBase } from "@babylonjs/core/Materials/materialPluginBase.js";

/**
 * Experimental opaque scenery only. Texture-array layers retain native repeat,
 * filtering and mip isolation, unlike a naive atlas that bleeds between tiles.
 * Keep Babylon's ordinary lighting/fog/vertex-color pipeline; change only the
 * base-color sample. uv2.x is a compiler-owned, constant-per-triangle layer ID.
 *
 * Optionally supports an Enhanced-mode HD texture-array overlay: only layers
 * with an HD replacement are packed into `sceneryHdSampler`, mapped through a
 * tiny (maxLayers x 1) NEAREST lookup texture `sceneryHdMapSampler` where byte
 * 0 means "use classic scenerySampler" and byte (k + 1) means "use HD layer k".
 * Preserves 1 draw call per cell and instant live Classic <-> Enhanced toggling.
 */
export class SceneryTextureArrayMaterial extends MaterialPluginBase {
  constructor(
    material,
    texture,
    {
      layerHashes = null,
      layerTextureIds = null,
      layerTransposeFlags = null,
      arraySettings = null,
      useAlphaFromArray = false,
      alphaTestDiscard = false,
    } = {},
  ) {
    super(
      material,
      "SceneryTextureArray",
      200,
      {
        SCENERY_HD_OVERLAY: false,
        SCENERY_ALPHA_FROM_ARRAY: false,
        SCENERY_ALPHA_TEST: false,
      },
      true,
      true,
    );
    this.texture = texture;
    this.layerHashes = Array.isArray(layerHashes) ? layerHashes : null;
    this.layerTextureIds = Array.isArray(layerTextureIds) ? layerTextureIds : null;
    this.layerTransposeFlags = Array.isArray(layerTransposeFlags) ? layerTransposeFlags : null;
    this.arraySettings = arraySettings || null;
    this.useAlphaFromArray = Boolean(useAlphaFromArray);
    this.alphaTestDiscard = Boolean(alphaTestDiscard);
    this.maxLayers = Math.max(
      1,
      this.layerHashes?.length
        || this.layerTextureIds?.length
        || texture?.getSize?.()?.depth
        || 64,
    );
    this.hdTexture = null;
    this.hdMapTexture = null;
    this.hdEnabled = false;
    // Allow SceneStandardMaterial's fast readiness shortcut to include this plugin.
    this._allowSceneStandardFastReady = true;
    material._sceneryTextureArrayPlugin = this;
  }

  setHdOverlay(hdTexture, hdMapTexture, enabled = true) {
    this.hdTexture = hdTexture || null;
    this.hdMapTexture = hdMapTexture || null;
    this.hdEnabled = Boolean(enabled && this.hdTexture && this.hdMapTexture);
    this.markAllDefinesAsDirty();
  }

  setHdEnabled(enabled) {
    const next = Boolean(enabled && this.hdTexture && this.hdMapTexture);
    if (this.hdEnabled === next) return;
    this.hdEnabled = next;
    this.markAllDefinesAsDirty();
  }

  prepareDefines(defines) {
    defines.SCENERY_HD_OVERLAY = Boolean(
      this.hdEnabled && this.hdTexture && this.hdMapTexture,
    );
    defines.SCENERY_ALPHA_FROM_ARRAY = this.useAlphaFromArray;
    defines.SCENERY_ALPHA_TEST = this.useAlphaFromArray && this.alphaTestDiscard;
  }

  isReadyForSubMesh() {
    if (!this.texture?.isReady()) return false;
    if (this.hdEnabled) {
      if (this.hdTexture && !this.hdTexture.isReady()) return false;
      if (this.hdMapTexture && !this.hdMapTexture.isReady()) return false;
    }
    return true;
  }

  getActiveTextures(textures) {
    textures.push(this.texture);
    if (this.hdTexture) textures.push(this.hdTexture);
    if (this.hdMapTexture) textures.push(this.hdMapTexture);
  }

  hasTexture(texture) {
    return texture === this.texture
      || (Boolean(this.hdTexture) && texture === this.hdTexture)
      || (Boolean(this.hdMapTexture) && texture === this.hdMapTexture);
  }

  getSamplers(samplers) {
    samplers.push("scenerySampler", "sceneryHdSampler", "sceneryHdMapSampler");
  }

  getAttributes(attributes) {
    for (const kind of ["uv", "uv2"]) {
      if (!attributes.includes(kind)) attributes.push(kind);
    }
  }

  bindForSubMesh(buffer) {
    buffer.setTexture("scenerySampler", this.texture);
    if (this.hdEnabled && this.hdTexture && this.hdMapTexture) {
      buffer.setTexture("sceneryHdSampler", this.hdTexture);
      buffer.setTexture("sceneryHdMapSampler", this.hdMapTexture);
    }
  }

  getCustomCode(type) {
    if (type === "vertex") {
      return {
        CUSTOM_VERTEX_DEFINITIONS: `
        #ifndef UV1
        attribute vec2 uv;
        #endif
        #ifndef UV2
        attribute vec2 uv2;
        #endif
        varying vec2 vSceneryUV;
        varying float vSceneryLayer;`,
        CUSTOM_VERTEX_MAIN_END: "vSceneryUV = uv; vSceneryLayer = uv2.x;",
      };
    }
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `
        uniform highp sampler2DArray scenerySampler;
        #ifdef SCENERY_HD_OVERLAY
        uniform highp sampler2DArray sceneryHdSampler;
        uniform highp sampler2D sceneryHdMapSampler;
        #endif
        varying vec2 vSceneryUV;
        varying float vSceneryLayer;`,
      // This is the StandardMaterial base-color initialization, before vertex
      // colors and lighting. No diffuseTexture means no redundant 2D sample.
      // Use texelFetch so the GLSL source is identical across arrays of any
      // depth (Babylon caches compiled Effects by defines, not array depth).
      "!vec4 baseColor=vec4\\(1\\.,1\\.,1\\.,1\\.\\);": `
        #ifdef SCENERY_HD_OVERLAY
        float sceneryHdCode = texelFetch(sceneryHdMapSampler, ivec2(int(vSceneryLayer + 0.5), 0), 0).r * 255.0;
        vec4 baseColor = sceneryHdCode > 0.5
          ? texture(sceneryHdSampler, vec3(vSceneryUV, floor(sceneryHdCode + 0.5) - 1.0))
          : texture(scenerySampler, vec3(vSceneryUV, vSceneryLayer));
        #else
        vec4 baseColor = texture(scenerySampler, vec3(vSceneryUV, vSceneryLayer));
        #endif`,
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: `
        #ifdef SCENERY_ALPHA_FROM_ARRAY
        alpha *= baseColor.a;
        #ifdef SCENERY_ALPHA_TEST
        if (alpha < 0.5) discard;
        #endif
        #endif`,
    };
  }
}
