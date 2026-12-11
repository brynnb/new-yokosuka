import assert from "node:assert/strict";
import test from "node:test";
import { loseWebGLContext, releaseBabylonEngine } from "../src/rendering/WebGLTeardown.js";
import {
  PAUSE_VITE_RELOAD_STORAGE_KEY,
  ViteReloadGuard,
} from "../play/debug/ViteReloadGuard.js";
import { AccountSession } from "../play/account/AccountSession.js";
import {
  CHARACTER_SELECT_RETURN_STORAGE_KEY,
  PlayModeSession,
  consumeReturnToCharacterSelect,
  markReturnToCharacterSelect,
} from "../play/account/PlayModeSession.js";

function memoryStorage(entries = []) {
  const map = new Map(entries);
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    has: (k) => map.has(k),
  };
}

test("releaseBabylonEngine stops render loop, disables physics, disposes scenes and engine, and loses WebGL context", () => {
  const order = [];
  let contextLost = false;
  const gl = {
    isContextLost: () => contextLost,
    getExtension(name) {
      if (name !== "WEBGL_lose_context") return null;
      return {
        loseContext() {
          order.push("lose-webgl-context");
          contextLost = true;
        },
      };
    },
  };
  let physicsEnabled = true;
  const scene = {
    isDisposed: false,
    getPhysicsEngine: () => (physicsEnabled ? { id: "havok" } : null),
    disablePhysicsEngine() {
      order.push("disable-physics");
      physicsEnabled = false;
    },
    dispose() {
      order.push("dispose-scene");
      this.isDisposed = true;
    },
  };
  const engine = {
    _gl: gl,
    isDisposed: false,
    stopRenderLoop() {
      order.push("stop-render-loop");
    },
    dispose() {
      order.push("dispose-engine");
      this.isDisposed = true;
    },
  };

  assert.equal(releaseBabylonEngine(engine, scene), true);
  assert.deepEqual(order, [
    "stop-render-loop",
    "disable-physics",
    "dispose-scene",
    "dispose-engine",
    "lose-webgl-context",
  ]);
  // Second call is idempotent and does not lose context twice.
  assert.equal(loseWebGLContext(gl), false);
});

test("ViteReloadGuard tears down before full reload and can pause/resume pending Vite updates", async () => {
  const storage = memoryStorage();
  const listeners = new Map();
  const hot = {
    on(event, fn) { listeners.set(event, fn); },
    off(event, fn) { if (listeners.get(event) === fn) listeners.delete(event); },
    dispose(fn) { listeners.set("dispose", fn); },
  };
  let teardowns = 0;
  let manualReloads = 0;
  const stateChanges = [];

  const guard = new ViteReloadGuard({
    hot,
    storage,
    beforeReload: () => { teardowns += 1; },
    reload: () => { manualReloads += 1; },
    onStateChange: (s) => stateChanges.push(s),
    schedule: (fn) => fn(),
  });

  // Pause auto-reload and trigger two Vite full-reload events.
  guard.setPaused(true);
  assert.equal(storage.getItem(PAUSE_VITE_RELOAD_STORAGE_KEY), "1");

  let reloadResolved = false;
  const pending1 = listeners.get("vite:beforeFullReload")().then(() => {
    reloadResolved = true;
  });
  await Promise.resolve();
  assert.equal(reloadResolved, false, "reload must stay paused while pause toggle is enabled");
  assert.equal(teardowns, 0);
  assert.equal(guard.state.pendingReloadCount, 1);

  const pending2 = listeners.get("vite:beforeFullReload")();
  await Promise.resolve();
  assert.equal(guard.state.pendingReloadCount, 2);

  // Clicking Reload now resolves the held Vite reload promise and runs teardown exactly once.
  await guard.reloadNow();
  await Promise.all([pending1, pending2]);
  assert.equal(reloadResolved, true);
  assert.equal(teardowns, 1);
  assert.equal(manualReloads, 0, "pending Vite reload handles location.reload itself");

  guard.dispose();
  assert.equal(listeners.has("vite:beforeFullReload"), false);
});

test("returning to character select saves, runs full teardown, and re-enters character select directly", async () => {
  const previousDocument = globalThis.document;
  const previousStorage = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  const storage = memoryStorage();
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: storage });
  globalThis.document = { body: { classList: { add() {}, remove() {} } } };

  try {
    const events = [];
    const session = new AccountSession({
      beforeReload: () => events.push("teardown"),
    });
    session.character = { id: 9, name: "Ryo" };

    await session.returnToCharacterSelect({
      saveBeforeExit: async () => events.push("save"),
      reload: () => events.push("reload"),
      storage,
    });

    assert.deepEqual(events, ["save", "teardown", "reload"]);
    assert.equal(session.character, null);
    assert.equal(storage.getItem(CHARACTER_SELECT_RETURN_STORAGE_KEY), "1");

    // On the next boot, AccountSession skips flow.authenticate() and opens flow.chooseCharacter() directly.
    const chosenChar = { id: 12, name: "Nozomi", playMode: "free_roam", openingCompleted: true };
    const bootCalls = [];
    const nextSession = new AccountSession({
      request: async (path) => {
        bootCalls.push(path);
        if (path === "/api/session") return { account: { id: 3, accountType: "registered" } };
        if (path === "/api/characters") return { characters: [chosenChar] };
        throw new Error(`Unexpected request: ${path}`);
      },
      flow: {
        setConnectionStatus() {},
        authenticate() { throw new Error("must skip title/login when returning to character select"); },
        async chooseCharacter(data) {
          bootCalls.push(`choose:${data.characters.length}`);
          return data.characters[0];
        },
      },
      connectionStatus: { start() {}, stop() {} },
    });

    await nextSession.start();
    assert.equal(nextSession.character, chosenChar);
    assert.deepEqual(bootCalls, ["/api/session", "/api/characters", "choose:1"]);
    assert.equal(storage.getItem(CHARACTER_SELECT_RETURN_STORAGE_KEY), null);
  } finally {
    globalThis.document = previousDocument;
    if (previousStorage) Object.defineProperty(globalThis, "sessionStorage", previousStorage);
    else delete globalThis.sessionStorage;
  }
});

test("logout and play-mode switch both run full teardown before reloading", async () => {
  const logoutEvents = [];
  const account = new AccountSession({
    request: async () => null,
    beforeReload: () => logoutEvents.push("teardown"),
  });
  await account.logout({ reload: () => logoutEvents.push("reload") });
  assert.deepEqual(logoutEvents, ["teardown", "reload"]);

  const modeEvents = [];
  const storage = memoryStorage();
  const modeSession = new PlayModeSession({
    account: {
      character: { id: 7, playMode: "free_roam", modeRevision: 1 },
      request: async () => ({ character: { id: 7, playMode: "story", modeRevision: 2 } }),
    },
    canSwitch: () => true,
    saveDialogue: async () => modeEvents.push("save"),
    beforeReload: () => modeEvents.push("teardown"),
    lock: () => {},
    unlock: () => {},
    onState: () => {},
    reload: () => modeEvents.push("reload"),
    storage,
  });
  assert.equal(await modeSession.switchTo("story"), true);
  assert.deepEqual(modeEvents, ["save", "teardown", "reload"]);

  // markReturnToCharacterSelect also clears any stale mode-resume hint.
  assert.equal(markReturnToCharacterSelect(storage), true);
  assert.equal(storage.getItem("new-yokosuka.mode-resume.v1"), null);
  const consumed = await consumeReturnToCharacterSelect(
    async (path) => (path === "/api/session" ? { account: null } : { characters: [] }),
    storage,
  );
  assert.equal(consumed, null);
});
