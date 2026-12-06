import * as BABYLON from "./babylonCore.js";
import { markMaterialsDirtyInScene } from "./SceneResources.js";
import { isMobileTouchDevice } from "./GraphicsPreferences.js";

export function antiAliasingConfiguration(value, maximumSamples = 4) {
  const maximum = Math.max(1, Number(maximumSamples) || 1);
  if (value === "fxaa") return { fxaa: true, samples: 1 };
  if (value === "msaa2") {
    return { fxaa: false, samples: Math.min(2, maximum) };
  }
  if (value === "msaa4") {
    return { fxaa: false, samples: Math.min(4, maximum) };
  }
  return { fxaa: false, samples: 1 };
}

export function anisotropyForTextureFiltering(value, maximum = 8) {
  const requested = value === "high" ? 8 : value === "balanced" ? 4 : 1;
  return Math.max(1, Math.min(requested, Number(maximum) || 1));
}

export class GraphicsSettingsRuntime {
  constructor({ engine, scene, camera, preferences }) {
    this.engine = engine;
    this.scene = scene;
    this.preferences = preferences;
    this.maximumAnisotropy = engine.getCaps().maxAnisotropy || 1;
    this.mipmapSamplingModes = new WeakMap();
    this.pipeline = null;
    this.pipelineHdr = false;
    this.todGrading = null;
    this.camera = camera;
    this.cameraObserver = scene.onActiveCameraChanged.add(() => {
      const next = scene.activeCamera;
      if (!next || next === this.camera) return;
      if (this.pipeline) {
        this.pipeline.removeCamera(this.camera);
        this.pipeline.addCamera(next);
      }
      this.camera = next;
    });
    this.textureFiltering = preferences.getState().textureFiltering;
    this.mipmaps = preferences.getState().mipmaps;
    this.textureObserver = scene.onNewTextureAddedObservable.add((texture) => {
      this.#applyMipmaps(texture);
      this.#applyTextureFiltering(texture);
    });
    this.materialObserver = scene.onNewMaterialAddedObservable.add((mat) => {
      if (!mat || !mat._mt5PreservesAlphaForCoverage) return;
      const effectiveSamples = this.scene._effectiveRenderSampleCount ?? 1;
      if (effectiveSamples < 2) {
        mat.transparencyMode = BABYLON.Material.MATERIAL_ALPHATEST;
        if (!(mat.alphaCutOff > 0)) mat.alphaCutOff = 0.5;
      }
    });
    this.unsubscribe = preferences.subscribe((state) => this.apply(state));
    this.apply(preferences.getState());
  }

  setTimeOfDayGrading(grading) {
    this.todGrading = grading || null;
    this.#syncImageProcessing(this.preferences.getState().graphicsMode !== "classic");
  }

  refreshAlphaToCoverage() {
    const nativeSamples = this.engine._mainPassSampleCount || 1;
    const effectiveSamples = this.pipeline ? this.pipeline.samples : nativeSamples;
    this.#syncAlphaToCoverageFallback(effectiveSamples);
  }

  #syncImageProcessing(enhancedMode = this.preferences.getState().graphicsMode !== "classic") {
    const ip = this.scene.imageProcessingConfiguration;
    if (!ip) return;
    const active = Boolean(enhancedMode && this.todGrading);
    if (!active) {
      if (ip.toneMappingEnabled) ip.toneMappingEnabled = false;
      if (ip.colorCurvesEnabled) ip.colorCurvesEnabled = false;
      if (ip.exposure !== 1) ip.exposure = 1;
      if (ip.contrast !== 1) ip.contrast = 1;
      return;
    }
    const g = this.todGrading;
    ip.isEnabled = true;
    if (!ip.toneMappingEnabled) ip.toneMappingEnabled = true;
    if (ip.toneMappingType !== BABYLON.ImageProcessingConfiguration.TONEMAPPING_STANDARD) {
      ip.toneMappingType = BABYLON.ImageProcessingConfiguration.TONEMAPPING_STANDARD;
    }
    ip.exposure = g.exposure;
    ip.contrast = g.contrast;
    if (!ip.colorCurvesEnabled) ip.colorCurvesEnabled = true;
    if (!ip.colorCurves) {
      ip.colorCurves = new BABYLON.ColorCurves();
    }
    ip.colorCurves.highlightsHue = g.highlightsHue;
    ip.colorCurves.highlightsDensity = g.highlightsDensity;
    ip.colorCurves.highlightsSaturation = g.highlightsSaturation;
    ip.colorCurves.shadowsHue = g.shadowsHue;
    ip.colorCurves.shadowsDensity = g.shadowsDensity;
    ip.colorCurves.shadowsSaturation = g.shadowsSaturation;
  }

  #syncAlphaToCoverageFallback(effectiveSamples) {
    this.scene._effectiveRenderSampleCount = effectiveSamples;
    const allowCoverage = effectiveSamples >= 2;
    const changedFrozen = new Set();
    for (const mat of this.scene.materials) {
      if (!mat || !mat._mt5PreservesAlphaForCoverage) continue;
      const desired = allowCoverage
        ? BABYLON.Material.MATERIAL_ALPHABLEND
        : BABYLON.Material.MATERIAL_ALPHATEST;
      if (mat.transparencyMode === desired) continue;
      mat.transparencyMode = desired;
      if (!allowCoverage && !(mat.alphaCutOff > 0)) {
        mat.alphaCutOff = 0.5;
      }
      if (mat.isFrozen) {
        changedFrozen.add(mat);
      } else {
        mat.markAsDirty?.(BABYLON.Material.TextureDirtyFlag);
      }
    }
    if (changedFrozen.size > 0) {
      markMaterialsDirtyInScene(this.scene, changedFrozen, { forceRebind: true });
    }
  }

  #syncPipeline(antiAliasing, enhancedMode = this.preferences.getState().graphicsMode !== "classic") {
    const nativeSamples = this.engine._mainPassSampleCount || 1;
    // On mobile touch GPUs, never allocate a heavy offscreen MSAA render target
    // (native canvas MSAA is intentionally off); fall back to lightweight FXAA.
    const effectiveAa = (isMobileTouchDevice() && antiAliasing.samples > 1)
      ? { fxaa: true, samples: 1 }
      : antiAliasing;
    // Only allocate an offscreen DefaultRenderingPipeline render target when
    // FXAA post-processing is requested or the user enables MSAA on a canvas
    // whose back-buffer does not already provide enough hardware samples.
    // Enhanced tone mapping and color curves run directly on
    // scene.imageProcessingConfiguration so we keep native 4x hardware MSAA
    // and alpha-to-coverage with zero offscreen FBO bandwidth cost.
    const needsPipeline = effectiveAa.fxaa
      || (effectiveAa.samples > 1 && nativeSamples < effectiveAa.samples);
    if (!needsPipeline) {
      if (this.pipeline) {
        this.pipeline.dispose();
        this.pipeline = null;
        this.pipelineHdr = false;
      }
    } else {
      if (!this.pipeline) {
        this.pipeline = new BABYLON.DefaultRenderingPipeline(
          "game_graphics_pipeline",
          false,
          this.scene,
          [this.camera],
        );
        this.pipelineHdr = false;
      }
      if (this.pipeline.samples !== effectiveAa.samples) {
        this.pipeline.samples = effectiveAa.samples;
      }
      if (this.pipeline.fxaaEnabled !== effectiveAa.fxaa) {
        this.pipeline.fxaaEnabled = effectiveAa.fxaa;
      }
      if (this.pipeline.imageProcessingEnabled) {
        this.pipeline.imageProcessingEnabled = false;
      }
      if (this.pipeline.bloomEnabled) {
        this.pipeline.bloomEnabled = false;
      }
    }
    this.#syncImageProcessing(enhancedMode);
    const effectiveSamples = this.pipeline ? this.pipeline.samples : nativeSamples;
    this.#syncAlphaToCoverageFallback(effectiveSamples);
  }

  apply(state) {
    const antiAliasing = antiAliasingConfiguration(
      state.antiAliasing,
      this.engine.getCaps().maxMSAASamples,
    );
    this.#syncPipeline(antiAliasing, state.graphicsMode !== "classic");
    this.textureFiltering = state.textureFiltering;
    this.mipmaps = state.mipmaps;
    for (const texture of this.scene.textures) {
      this.#applyMipmaps(texture);
      this.#applyTextureFiltering(texture);
    }
  }

  dispose() {
    this.scene.onActiveCameraChanged.remove(this.cameraObserver);
    this.unsubscribe?.();
    if (this.textureObserver) {
      this.scene.onNewTextureAddedObservable.remove(this.textureObserver);
    }
    if (this.materialObserver) {
      this.scene.onNewMaterialAddedObservable.remove(this.materialObserver);
    }
    if (this.pipeline) {
      this.pipeline.dispose();
      this.pipeline = null;
    }
  }

  #applyTextureFiltering(texture) {
    if (
      !texture
      || texture.isRenderTarget
      || texture.is3D
      || texture.metadata?.preserveSampling
      || !("anisotropicFilteringLevel" in texture)
    ) {
      return;
    }
    texture.anisotropicFilteringLevel = anisotropyForTextureFiltering(
      this.mipmaps ? this.textureFiltering : "performance",
      this.maximumAnisotropy,
    );
  }

  #applyMipmaps(texture) {
    if (
      !texture
      || texture.is3D
      || texture.metadata?.preserveSampling
      || typeof texture.updateSamplingMode !== "function"
    ) {
      return;
    }
    if (!this.mipmaps) {
      if (!this.mipmapSamplingModes.has(texture)) {
        this.mipmapSamplingModes.set(texture, texture.samplingMode);
      }
      texture.updateSamplingMode(BABYLON.Texture.BILINEAR_SAMPLINGMODE);
      return;
    }
    const samplingMode = this.mipmapSamplingModes.get(texture);
    if (samplingMode === undefined) return;
    texture.updateSamplingMode(samplingMode);
    this.mipmapSamplingModes.delete(texture);
  }
}
