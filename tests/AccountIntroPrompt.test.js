import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("the intro prompt precedes the landing menu", async () => {
  const [component, menu, styles] = await Promise.all([
    readFile(
      new URL(
        "../play/account/react/AccountApp.jsx",
        import.meta.url,
      ),
      "utf8",
    ),
    readFile(new URL("../play/account/react/AccountMainMenu.jsx", import.meta.url), "utf8"),
    readFile(
      new URL("../play/styles/account.css", import.meta.url),
      "utf8",
    ),
  ]);

  assert.match(component, /<p>Press Any Key<\/p>/);
  assert.match(component, /window\.addEventListener\("keydown"/);
  // Continue only after a completed tap so mobile playback authorization is
  // issued synchronously before React leaves the splash. Pointer-down alone
  // does not grant the same permission for a touch gesture.
  assert.match(component, /window\.addEventListener\("click", continueToMenu/);
  assert.match(component, /if \(!isAudioActivationGesture\(event\)\) return/);
  assert.doesNotMatch(component, /window\.addEventListener\("pointerdown", continueToMenu/);
  assert.match(component, /screen === "entry" && !introAccepted/);
  assert.match(component, /setAccountMenuVisible\(true\)/);
  assert.match(component, /setAccountMenuVisible\(false\)/);
  assert.match(menu, /event\.key !== "Escape" \|\| settingsOpen \|\| infoOpen/);
  assert.match(
    menu,
    /window\.addEventListener\("keydown", closeOnEscape, true\)/,
  );
  assert.match(component, /setIntroAccepted\(false\)/);
  assert.match(styles, /account-intro-appear 2s ease-out both/);
  assert.match(styles, /account-intro-pulse 1\.8s ease-in-out 2s infinite/);
  assert.match(styles, /\.account-shell-reveal\s*{/);
});
