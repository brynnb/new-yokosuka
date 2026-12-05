export const ACCOUNT_MENU_VISIBILITY_EVENT =
  "new-yokosuka:account-menu-visibility";
export const ACCOUNT_MENU_FADE_SECONDS = 0.18;

export const ENTRY_THEME_STORAGE_KEY = "new-yokosuka.entry-theme.v1";
export const ENTRY_THEME_CHANGE_EVENT = "new-yokosuka:entry-theme-change";
export const MENU_HARBOR_LOAD_EVENT = "new-yokosuka:menu-harbor-load";
export const MENU_DIORAMA_PLACEMENT_EVENT = "new-yokosuka:menu-diorama-placement";
export const MENU_HARBOR_PLACEMENT_EVENT = "new-yokosuka:menu-harbor-placement";
export const MENU_MOUNTAIN_PLACEMENT_EVENT = "new-yokosuka:menu-mountain-placement";
export const MENU_SHIP_PLACEMENT_EVENT = "new-yokosuka:menu-ship-placement";
export const MENU_SHRINE_PLACEMENT_EVENT = "new-yokosuka:menu-shrine-placement";
export const MENU_WIND_SETTINGS_EVENT = "new-yokosuka:menu-wind-settings";
export const MENU_CHARACTER_PREVIEW_EVENT = "new-yokosuka:menu-character-preview";

let menuHarborLoadState = {
  ready: false,
  failed: false,
  progress: 0,
  status: "Loading Yokosuka Harbor...",
};

let menuDioramaPlacement = {
  scale: 6,
  yaw: -4.6028,
  pitch: 0.0323,
  roll: 0,
  offsetX: 55.48,
  offsetY: -74,
  offsetZ: 10.46,
};

let menuHarborPlacement = {
  scale: 2.1711,
  yaw: 1.3103,
  offsetX: 533.54,
  offsetY: 1.5,
  offsetZ: 426.72,
};

let menuMountainPlacement = {
  scale: 0.52,
  yaw: -3.2805,
  offsetX: 1184.61,
  offsetY: -189.5,
  offsetZ: 466.34,
};

let menuShipPlacement = {
  scale: 1.45,
  yaw: -1.8417,
  offsetX: 400.97,
  offsetY: -165,
  offsetZ: 261.74,
};

let menuShrinePlacement = {
  scale: 20,
  yaw: 2.9758,
  pitch: -0.0262,
  roll: 0.0349,
  offsetX: -4.87,
  offsetY: -19.2,
  offsetZ: 40.08,
};

let menuWindSettings = {
  strength: 0.4,
  speed: 1.15,
  flutter: 1.0,
  groundPlants: 1.0,
};

export function getMenuDioramaPlacement() {
  return menuDioramaPlacement;
}

export function setMenuDioramaPlacement(partial) {
  menuDioramaPlacement = {
    ...menuDioramaPlacement,
    ...partial,
  };
  globalThis.window?.dispatchEvent(new CustomEvent(MENU_DIORAMA_PLACEMENT_EVENT, {
    detail: menuDioramaPlacement,
  }));
  return menuDioramaPlacement;
}

export function getMenuHarborPlacement() {
  return menuHarborPlacement;
}

export function setMenuHarborPlacement(partial) {
  menuHarborPlacement = {
    ...menuHarborPlacement,
    ...partial,
  };
  globalThis.window?.dispatchEvent(new CustomEvent(MENU_HARBOR_PLACEMENT_EVENT, {
    detail: menuHarborPlacement,
  }));
  return menuHarborPlacement;
}

export function getMenuMountainPlacement() {
  return menuMountainPlacement;
}

export function setMenuMountainPlacement(partial) {
  menuMountainPlacement = {
    ...menuMountainPlacement,
    ...partial,
  };
  globalThis.window?.dispatchEvent(new CustomEvent(MENU_MOUNTAIN_PLACEMENT_EVENT, {
    detail: menuMountainPlacement,
  }));
  return menuMountainPlacement;
}

export function getMenuShipPlacement() {
  return menuShipPlacement;
}

export function setMenuShipPlacement(partial) {
  menuShipPlacement = {
    ...menuShipPlacement,
    ...partial,
  };
  globalThis.window?.dispatchEvent(new CustomEvent(MENU_SHIP_PLACEMENT_EVENT, {
    detail: menuShipPlacement,
  }));
  return menuShipPlacement;
}

export function getMenuShrinePlacement() {
  return menuShrinePlacement;
}

export function setMenuShrinePlacement(partial) {
  menuShrinePlacement = {
    ...menuShrinePlacement,
    ...partial,
  };
  globalThis.window?.dispatchEvent(new CustomEvent(MENU_SHRINE_PLACEMENT_EVENT, {
    detail: menuShrinePlacement,
  }));
  return menuShrinePlacement;
}

export function getMenuWindSettings() {
  return menuWindSettings;
}

export function setMenuWindSettings(partial) {
  menuWindSettings = {
    ...menuWindSettings,
    ...partial,
  };
  globalThis.window?.dispatchEvent(new CustomEvent(MENU_WIND_SETTINGS_EVENT, {
    detail: menuWindSettings,
  }));
  return menuWindSettings;
}

export function getMenuHarborLoadState() {
  return menuHarborLoadState;
}

export function setMenuHarborLoadState(partial) {
  menuHarborLoadState = {
    ...menuHarborLoadState,
    ...partial,
  };
  globalThis.window?.dispatchEvent(new CustomEvent(MENU_HARBOR_LOAD_EVENT, {
    detail: menuHarborLoadState,
  }));
  return menuHarborLoadState;
}

export function accountMenuIsVisible() {
  return document.body.classList.contains("account-menu-visible");
}

let menuCharacterPreview = {
  character: null,
  zoomed: false,
};

export function getMenuCharacterPreview() {
  return menuCharacterPreview;
}

export function setMenuCharacterPreview(next = {}) {
  menuCharacterPreview = {
    character: next.character ?? null,
    zoomed: Boolean(next.zoomed),
  };
  globalThis.window?.dispatchEvent(new CustomEvent(MENU_CHARACTER_PREVIEW_EVENT, {
    detail: menuCharacterPreview,
  }));
  return menuCharacterPreview;
}

export function setAccountMenuVisible(visible) {
  const nextVisible = Boolean(visible);
  document.body.classList.toggle("account-menu-visible", nextVisible);
  globalThis.window?.dispatchEvent(new CustomEvent(ACCOUNT_MENU_VISIBILITY_EVENT, {
    detail: { visible: nextVisible },
  }));
}

export function readStoredEntryTheme() {
  try {
    const stored = globalThis.localStorage?.getItem(ENTRY_THEME_STORAGE_KEY);
    if (stored === "dark" || stored === "light") return stored;
  } catch {}
  return null;
}

export function getEntryTheme() {
  const stored = readStoredEntryTheme();
  if (stored) return stored;
  try {
    if (globalThis.window?.matchMedia?.("(prefers-color-scheme: dark)")?.matches) {
      return "dark";
    }
  } catch {}
  return "light";
}

export function setEntryTheme(theme) {
  const nextTheme = theme === "dark" ? "dark" : "light";
  try {
    globalThis.localStorage?.setItem(ENTRY_THEME_STORAGE_KEY, nextTheme);
  } catch {}
  if (globalThis.document?.documentElement) {
    globalThis.document.documentElement.dataset.entryTheme = nextTheme;
  }
  globalThis.window?.dispatchEvent(new CustomEvent(ENTRY_THEME_CHANGE_EVENT, {
    detail: { theme: nextTheme },
  }));
  return nextTheme;
}
