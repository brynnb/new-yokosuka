export const GRAPHICS_PREFERENCES_STORAGE_KEY =
  "new-yokosuka.graphics-preferences.v1";

export function isMobileTouchDevice() {
  return typeof window !== "undefined"
    && Boolean(window.matchMedia?.("(pointer: coarse)")?.matches);
}

export const DEFAULT_GRAPHICS_PREFERENCES = Object.freeze({
  graphicsMode: "enhanced",
  rememberGraphicsMode: false,
  enhancedShadows: "high",
  antiAliasing: "msaa4",
  textureFiltering: "high",
  mipmaps: true,
  dynamicResolution: true,
  renderResolution: "highDpi",
});

export function defaultGraphicsPreferences() {
  if (isMobileTouchDevice()) {
    return {
      ...DEFAULT_GRAPHICS_PREFERENCES,
      enhancedShadows: "off",
      antiAliasing: "fxaa",
      textureFiltering: "balanced",
      renderResolution: "standard",
    };
  }
  return { ...DEFAULT_GRAPHICS_PREFERENCES };
}

const GRAPHICS_MODE_VALUES = new Set([
  "classic",
  "enhanced",
]);
const ENHANCED_SHADOWS_VALUES = new Set([
  "high",
  "medium",
  "off",
]);
const ANTI_ALIASING_VALUES = new Set([
  "off",
  "fxaa",
  "msaa2",
  "msaa4",
]);
const TEXTURE_FILTERING_VALUES = new Set([
  "performance",
  "balanced",
  "high",
]);
const RENDER_RESOLUTION_VALUES = new Set([
  "highDpi",
  "standard",
  "low",
]);

export function renderPixelRatioCap(value) {
  if (value === "standard") return 1;
  if (value === "low") return 0.8;
  return 2;
}

function allowed(value, choices, fallback) {
  return choices.has(value) ? value : fallback;
}

function readStoredState(storage) {
  const defaults = defaultGraphicsPreferences();
  try {
    const saved = JSON.parse(
      storage?.getItem(GRAPHICS_PREFERENCES_STORAGE_KEY),
    );
    return {
      graphicsMode: allowed(
        saved?.graphicsMode,
        GRAPHICS_MODE_VALUES,
        defaults.graphicsMode,
      ),
      rememberGraphicsMode: saved?.rememberGraphicsMode === true,
      enhancedShadows: allowed(
        saved?.enhancedShadows,
        ENHANCED_SHADOWS_VALUES,
        defaults.enhancedShadows,
      ),
      antiAliasing: allowed(
        saved?.antiAliasing,
        ANTI_ALIASING_VALUES,
        defaults.antiAliasing,
      ),
      textureFiltering: allowed(
        saved?.textureFiltering,
        TEXTURE_FILTERING_VALUES,
        defaults.textureFiltering,
      ),
      mipmaps: saved?.mipmaps !== false,
      dynamicResolution: saved?.dynamicResolution !== false,
      renderResolution: allowed(
        saved?.renderResolution,
        RENDER_RESOLUTION_VALUES,
        defaults.renderResolution,
      ),
    };
  } catch {
    return defaults;
  }
}

export class GraphicsPreferences {
  constructor({ storage = globalThis.localStorage } = {}) {
    this.storage = storage;
    this.state = readStoredState(storage);
    this.listeners = new Set();
  }

  getState() {
    return { ...this.state };
  }

  setGraphicsMode(value) {
    this.#set("graphicsMode", value, GRAPHICS_MODE_VALUES);
  }

  setRememberGraphicsMode(enabled) {
    this.#setBoolean("rememberGraphicsMode", enabled);
  }

  setEnhancedShadows(value) {
    this.#set("enhancedShadows", value, ENHANCED_SHADOWS_VALUES);
  }

  chooseGraphicsMode(mode, { remember = false } = {}) {
    const nextMode = allowed(
      mode,
      GRAPHICS_MODE_VALUES,
      DEFAULT_GRAPHICS_PREFERENCES.graphicsMode,
    );
    const nextRemember = Boolean(remember);
    if (
      this.state.graphicsMode === nextMode
      && this.state.rememberGraphicsMode === nextRemember
    ) {
      return;
    }
    this.state = {
      ...this.state,
      graphicsMode: nextMode,
      rememberGraphicsMode: nextRemember,
    };
    this.#changed();
  }

  setAntiAliasing(value) {
    this.#set("antiAliasing", value, ANTI_ALIASING_VALUES);
  }

  setTextureFiltering(value) {
    this.#set("textureFiltering", value, TEXTURE_FILTERING_VALUES);
  }

  setMipmaps(enabled) {
    this.#setBoolean("mipmaps", enabled);
  }

  setDynamicResolution(enabled) {
    this.#setBoolean("dynamicResolution", enabled);
  }

  setRenderResolution(value) {
    this.#set("renderResolution", value, RENDER_RESOLUTION_VALUES);
  }

  reset() {
    this.state = defaultGraphicsPreferences();
    this.#changed();
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  #set(key, value, choices) {
    if (!choices.has(value) || this.state[key] === value) return;
    this.state = { ...this.state, [key]: value };
    this.#changed();
  }

  #setBoolean(key, enabled) {
    const value = Boolean(enabled);
    if (this.state[key] === value) return;
    this.state = { ...this.state, [key]: value };
    this.#changed();
  }

  #changed() {
    const state = this.getState();
    try {
      this.storage?.setItem(
        GRAPHICS_PREFERENCES_STORAGE_KEY,
        JSON.stringify(state),
      );
    } catch {
      // Preferences remain active for this page when storage is unavailable.
    }
    for (const listener of this.listeners) listener(state);
  }
}

export const graphicsPreferences = new GraphicsPreferences();
