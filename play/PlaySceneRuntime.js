import * as BABYLON from "../src/rendering/babylonCore.js";
import { createLights } from "../src/lighting.js";
import { createSceneLoaders } from "../src/rendering/SceneResources.js";
import state from "../src/state.js";
import { MenuBackgroundScene } from "./account/MenuBackgroundScene.js";
import { hasPendingModeResume } from "./account/PlayModeSession.js";
import { GraphicsSettingsRuntime } from "../src/rendering/GraphicsSettingsRuntime.js";
import { EnhancedTextureRuntime } from "../src/rendering/EnhancedTextureRuntime.js";
import { EnhancedInGameLightingRuntime } from "../src/rendering/EnhancedInGameLightingRuntime.js";
import { installStaticRenderDispatch } from "../src/rendering/StaticRenderDispatch.js";
import { releaseBabylonEngine } from "../src/rendering/WebGLTeardown.js";

export class PlaySceneRuntime {
  constructor({ dom, graphicsPreferences }) {
    this.dom = dom;
    this.graphicsPreferences = graphicsPreferences;
    this.menuBackgroundDisposed = false;

    const initialAa = graphicsPreferences.getState().antiAliasing;
    const isMobileTouch = typeof window !== "undefined"
      && Boolean(window.matchMedia?.("(pointer: coarse)")?.matches);
    const nativeAntialias = !isMobileTouch && (initialAa === "msaa4" || initialAa === "msaa2");
    // Request hardware MSAA directly on the canvas when MSAA is selected so
    // GraphicsSettingsRuntime can render straight to the back-buffer without
    // a full-resolution offscreen DefaultRenderingPipeline FBO copy. Avoid
    // preserveDrawingBuffer so the compositor does not copy the framebuffer
    // every frame.
    this.engine = new BABYLON.Engine(dom.canvas, nativeAntialias, {
      preserveDrawingBuffer: false,
      stencil: true,
      deterministicLockstep: true,
      lockstepMaxSteps: 10,
      timeStep: 1 / 60,
    });
    this.menuBackground = new MenuBackgroundScene({
      engine: this.engine,
      canvas: dom.canvas,
    });
    // Mode-switch reloads go straight into the world loading screen; do not
    // flash the menu splash scene while resuming the character.
    if (!hasPendingModeResume()) {
      this.menuBackground.start();
    }

    this.scene = new BABYLON.Scene(this.engine, { useMaterialMeshMap: true, useClonedMeshMap: true });
    // Gameplay interactions pick explicitly on clicks/actions through
    // WorldRaycastIndex; skip Babylon's brute-force scene.pick on every mousemove.
    this.scene.skipPointerMovePicking = true;
    installStaticRenderDispatch(this.scene);
    this.scene.clearColor = new BABYLON.Color4(0.4, 0.6, 0.9, 1);
    this.scene.ambientColor = new BABYLON.Color3(0.3, 0.3, 0.3);
    this.camera = new BABYLON.UniversalCamera(
      "third_person_camera",
      new BABYLON.Vector3(0, 1.2, -3.2),
      this.scene,
    );
    // 10,000 still contains the 8,192-unit water plane without sacrificing
    // depth precision for surfaces separated by only millimetres.
    this.camera.minZ = 0.25;
    this.camera.maxZ = 10000;
    this.scene.activeCamera = this.camera;
    this.graphics = new GraphicsSettingsRuntime({
      engine: this.engine,
      scene: this.scene,
      camera: this.camera,
      preferences: graphicsPreferences,
    });
    this.enhancedTextures = new EnhancedTextureRuntime({
      scene: this.scene,
      preferences: graphicsPreferences,
    });

    state.canvas = dom.canvas;
    state.engine = this.engine;
    state.scene = this.scene;
    state.enhancedTextures = this.enhancedTextures;
    Object.assign(state, createSceneLoaders(this.scene, {
      generateMipMaps: () => graphicsPreferences.getState().mipmaps,
    }));
    Object.assign(state, {
      currentMeshes: [],
      currentLoadId: 0,
      currentSkybox: null,
      currentTimeOfDay: 0,
      currentSeason: 0,
      currentWeather: "clear",
      currentWeatherIndex: 0,
      isInteriorScene: false,
      currentZone: null,
      currentScenePrefix: null,
      currentSceneComposition: null,
      currentVariantProfile: null,
      singleModelMode: false,
      allFiles: [],
      mt5Files: [],
      texturePacks: new Map(),
    });
    createLights(this.scene);

    this.actorRoot = new BABYLON.TransformNode("ryo_actor_root", this.scene);
    this.enhancedLighting = new EnhancedInGameLightingRuntime({
      scene: this.scene,
      camera: this.camera,
      graphics: this.graphics,
      preferences: graphicsPreferences,
      getActorPosition: () => this.actorRoot?.position || null,
    });
    state.enhancedLighting = this.enhancedLighting;
    this.forkliftChassisPose = new BABYLON.TransformNode(
      "local_forklift_chassis_pose",
      this.scene,
    );
    this.forkliftChassisPose.parent = this.actorRoot;
    this.forkliftChassisPose.rotationQuaternion = BABYLON.Quaternion.Identity();
    this.modelOffset = new BABYLON.TransformNode("ryo_model_offset", this.scene);
    this.modelOffset.parent = this.actorRoot;
    this.modelOffset.rotation.y = Math.PI;
    this.combatEnemyRoot = new BABYLON.TransformNode(
      "combat_enemy_root",
      this.scene,
    );
    this.combatEnemyModelOffset = new BABYLON.TransformNode(
      "combat_enemy_model_offset",
      this.scene,
    );
    this.combatEnemyModelOffset.parent = this.combatEnemyRoot;
    this.combatEnemyModelOffset.rotation.y = Math.PI;
  }

  disposeMenuBackground() {
    if (this.menuBackgroundDisposed) return false;
    this.menuBackgroundDisposed = true;
    this.menuBackground.dispose();
    return true;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.disposeMenuBackground();
    this.enhancedLighting?.dispose();
    this.enhancedTextures?.dispose();
    this.graphics.dispose();
    releaseBabylonEngine(this.engine, this.scene);
    state.canvas = null;
    state.engine = null;
    state.scene = null;
    state.enhancedTextures = null;
    state.enhancedLighting = null;
    state.currentMeshes = [];
    state.currentSkybox = null;
    state.texturePacks?.clear?.();
  }
}
