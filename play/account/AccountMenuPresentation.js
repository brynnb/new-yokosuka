export const ACCOUNT_MENU_VISIBILITY_EVENT =
  "new-yokosuka:account-menu-visibility";
export const ACCOUNT_MENU_FADE_SECONDS = 0.18;

export const ENTRY_THEME_STORAGE_KEY = "new-yokosuka.entry-theme.v1";
export const ENTRY_THEME_CHANGE_EVENT = "new-yokosuka:entry-theme-change";

export function accountMenuIsVisible() {
  return document.body.classList.contains("account-menu-visible");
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
