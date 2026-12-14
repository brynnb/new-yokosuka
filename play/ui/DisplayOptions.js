export const DEBUG_VISIBLE_STORAGE_KEY =
  "new-yokosuka.show-debug";
export const WORLD_CONTROLS_VISIBLE_STORAGE_KEY =
  "new-yokosuka.show-controls";

function readStoredVisibility(storage, key, defaultValue = true) {
  try {
    const value = storage?.getItem(key);
    if (value === "0") return false;
    if (value === "1") return true;
  } catch {
    // Use the default when browser storage is unavailable.
  }
  return defaultValue;
}

function saveStoredVisibility(storage, key, visible) {
  try {
    storage?.setItem(key, visible ? "1" : "0");
  } catch {
    // Visibility still works for this session without persistence.
  }
}

export class DisplayOptions {
  constructor(dom, { storage = globalThis.localStorage } = {}) {
    this.dom = dom;
    this.storage = storage;
  }

  sync() {
    this.dom.chatPanel.classList.toggle(
      "big-chat",
      this.dom.bigChat.checked,
    );
    this.dom.app.classList.toggle(
      "hide-world-controls",
      this.dom.hideControls.checked,
    );
    this.dom.app.classList.toggle(
      "hide-discord",
      this.dom.hideDiscord.checked,
    );
    this.dom.app.classList.toggle(
      "hide-debug-panel",
      !this.dom.showDebug.checked,
    );
  }

  hideWorldControls() {
    this.dom.hideControls.checked = true;
    saveStoredVisibility(this.storage, WORLD_CONTROLS_VISIBLE_STORAGE_KEY, false);
    this.sync();
  }

  initialize({ debugEnabled = false } = {}) {
    this.dom.debugVisibilityOption.hidden = !debugEnabled;
    this.dom.showDebug.checked = readStoredVisibility(
      this.storage,
      DEBUG_VISIBLE_STORAGE_KEY,
      true,
    );
    this.dom.hideControls.checked = !readStoredVisibility(
      this.storage,
      WORLD_CONTROLS_VISIBLE_STORAGE_KEY,
      true,
    );
    const change = () => {
      this.sync();
    };
    const controlsVisibilityChange = () => {
      saveStoredVisibility(
        this.storage,
        WORLD_CONTROLS_VISIBLE_STORAGE_KEY,
        !this.dom.hideControls.checked,
      );
      this.sync();
    };
    const debugVisibilityChange = () => {
      saveStoredVisibility(
        this.storage,
        DEBUG_VISIBLE_STORAGE_KEY,
        this.dom.showDebug.checked,
      );
      this.sync();
    };
    this.dom.bigChat.addEventListener("change", change);
    this.dom.hideControls.addEventListener("change", controlsVisibilityChange);
    this.dom.hideDiscord.addEventListener("change", change);
    this.dom.showDebug.addEventListener(
      "change",
      debugVisibilityChange,
    );
    this.dom.hideWorldControlsButton?.addEventListener("click", () => {
      this.hideWorldControls();
    });
    this.sync();
  }

  reset() {
    this.dom.bigChat.checked = false;
    this.dom.hideControls.checked = false;
    this.dom.hideDiscord.checked = false;
    this.dom.showDebug.checked = true;
    saveStoredVisibility(this.storage, WORLD_CONTROLS_VISIBLE_STORAGE_KEY, true);
    saveStoredVisibility(this.storage, DEBUG_VISIBLE_STORAGE_KEY, true);
    this.sync();
  }
}
