import { expect, test } from "@playwright/test";
import { mkdirSync } from "node:fs";
import path from "node:path";
import {
  playStoryQte,
  chooseStoryDialogueOption,
  fightS2StoryEncounter,
  verifyS2InWorldExploration,
  verifyS2NativeDoorInteraction,
  walkThroughShenmue2Route,
} from "./story-shenmue2-gameplay.js";

test.skip(
  process.env.NEW_YOKOSUKA_S2_STORY_E2E !== "true",
  "requires the isolated Shenmue II story E2E launcher (scripts/run-s2-story-e2e.mjs)",
);

const REPORT_DIR = path.resolve(import.meta.dirname, "../reports/s2-story-e2e");
const FAST_FORWARD = /^(1|true|yes)$/i.test(
  String(process.env.NEW_YOKOSUKA_S2_E2E_FAST_FORWARD || "").trim(),
);

function reportPath(filename) {
  mkdirSync(REPORT_DIR, { recursive: true });
  return path.join(REPORT_DIR, filename);
}

function optionalScreenshotPath(filename) {
  return FAST_FORWARD ? null : reportPath(filename);
}

async function captureScreenshotIfEnabled(page, filename) {
  if (!FAST_FORWARD) {
    await page.screenshot({ path: reportPath(filename) });
  }
}

async function enterStoryWorld(page, characterName) {
  await expect(page.getByLabel("Open the New Yokosuka menu")).toBeVisible({ timeout: 120_000 });
  await page.keyboard.press("Enter");
  await page.locator(".account-menu-navigation button, .account-entry-actions button")
    .filter({ hasText: "Quick Play" }).first().click();
  if (characterName) {
    const slot = page.locator("button").filter({ hasText: characterName }).first();
    await expect(slot).toBeVisible({ timeout: 30_000 });
    await slot.click();
  }
  const enterBtn = page.locator("button").filter({ hasText: /Last Known Location|Continue|Enter World/ }).first();
  await expect(enterBtn).toBeVisible({ timeout: 30_000 });
  await enterBtn.click();
  // First entry on codex/menu-ui prompts for graphics preset (Enhanced / Classic).
  const graphicsBtn = page.locator("button").filter({ hasText: /Enter with Enhanced|Enter with Classic/ }).first();
  if (await graphicsBtn.waitFor({ state: "visible", timeout: 5_000 }).then(() => true, () => false)) {
    await graphicsBtn.click();
  }
  await page.waitForFunction(
    () => window.storyProbe?.ready && window.storyProbe.regions?.getCharacter()?.id
      || (window.storyProbe?.errors?.length ?? 0) > 0,
    null,
    { timeout: 120_000 },
  );
}

async function reloadIntoStoryWorld(page, characterName) {
  await page.reload();
  await enterStoryWorld(page, characterName);
}

async function waitForWebGLFrames(page, minDelta = 10, timeout = 60_000) {
  const effectiveDelta = FAST_FORWARD ? Math.min(minDelta, 2) : minDelta;
  const startFrame = await page.evaluate(
    () => window.storyProbe?.lifecycle?.scene?.getFrameId?.() ?? 0,
  );
  await page.waitForFunction(
    ({ base, delta }) => {
      const p = window.storyProbe;
      if ((p?.sceneErrors?.length ?? 0) > 0 || (p?.errors?.length ?? 0) > 0) return true;
      const frame = p?.lifecycle?.scene?.getFrameId?.() ?? 0;
      return frame >= base + delta;
    },
    { base: startFrame, delta: effectiveDelta },
    { timeout },
  );
  expect(await page.evaluate(() => window.storyProbe.sceneErrors)).toEqual([]);
  expect(await page.evaluate(() => window.storyProbe.errors)).toEqual([]);
}

async function waitForWorldReady(page, worldId, timeout = 120_000) {
  await page.waitForFunction(
    (expectedWorld) => {
      const p = window.storyProbe;
      if ((p?.sceneErrors?.length ?? 0) > 0 || (p?.errors?.length ?? 0) > 0) return true;
      const wr = p?.lifecycle?.worldRuntime;
      return Boolean(wr?.ready && wr.activeWorld?.id === expectedWorld);
    },
    worldId,
    { timeout },
  );
  expect(await page.evaluate(() => window.storyProbe.sceneErrors)).toEqual([]);
  expect(await page.evaluate(() => window.storyProbe.errors)).toEqual([]);
}

async function waitForIdle(page, timeout = 60_000) {
  await expect.poll(
    () => page.evaluate(() => {
      const p = window.storyProbe;
      const controller = p?.lifecycle?.getController?.();
      return p?.regions?.controller?.status === "idle" && controller?.movementLocked === false;
    }),
    { timeout },
  ).toBe(true);
}

async function waitForCutsceneStart(page, cutsceneId, timeout = 120_000) {
  await page.waitForFunction(
    (id) => {
      const p = window.storyProbe;
      if ((p?.sceneErrors?.length ?? 0) > 0 || (p?.errors?.length ?? 0) > 0) return true;
      return p?.director?.activeCutscene?.cutscene?.id === id;
    },
    cutsceneId,
    { timeout },
  );
  expect(await page.evaluate(() => window.storyProbe.sceneErrors)).toEqual([]);
  expect(await page.evaluate(() => window.storyProbe.errors)).toEqual([]);
}

async function captureCutsceneFrames(page, cutsceneId, prefix, { expectActors = true, expectProps = true, expectVoices = true, expectSounds = true } = {}) {
  await waitForWebGLFrames(page, FAST_FORWARD ? 2 : 12);
  if (!FAST_FORWARD) {
    await page.waitForTimeout(1000);
  }
  const readDiag = () => page.evaluate(() => {
    const active = window.storyProbe?.director?.activeCutscene;
    const pkg = active?.packageRuntime;
    const scene = window.storyProbe?.lifecycle?.scene;
    const cam = scene?.activeCamera;
    const actors = [];
    for (const [tag, rec] of pkg?.packageActors?.records?.entries?.() || []) {
      const meshes = rec?.model?.renderMeshes || [];
      const enabledMeshes = meshes.filter(m => m?.isEnabled?.() && m?.isVisible);
      const pos = rec?.root?.position;
      actors.push({
        tag,
        enabled: Boolean(rec?.root?.isEnabled?.()),
        pos: pos ? [+pos.x.toFixed(2), +pos.y.toFixed(2), +pos.z.toFixed(2)] : null,
        visibleMeshes: enabledMeshes.length,
      });
    }
    const props = [];
    for (const [tag, obj] of pkg?.sceneObjects?.objects?.entries?.() || []) {
      const meshes = obj?.root?.getChildMeshes?.() || [];
      const visibleMeshes = meshes.filter(m => m?.isEnabled?.() && m?.isVisible).length;
      const pos = obj?.root?.position;
      props.push({
        tag,
        enabled: Boolean(obj?.root?.isEnabled?.()),
        pos: pos ? [+pos.x.toFixed(2), +pos.y.toFixed(2), +pos.z.toFixed(2)] : null,
        visibleMeshes,
      });
    }
    const mt7LipSyncActors = [...(pkg?.presentation?.inner?.faces?.active?.genericFaces?.keys?.()
      || pkg?.presentation?.faces?.active?.genericFaces?.keys?.() || [])];
    const mt7HandActors = [...(pkg?.hands?.active?.hands?.keys?.()
      || pkg?.presentation?.inner?.hands?.active?.hands?.keys?.() || [])];
    const audioCatalog = pkg?.activityRuntime?.audioCatalog;
    const subtitleEl = document.querySelector("#dialogue-overlay, .dialogue-overlay");
    return {
      cutsceneId: active?.cutscene?.id ?? null,
      activityId: pkg?.activityRuntime?.active?.record?.activityId ?? null,
      frame: pkg?.activityRuntime?.active?.currentFrame ?? null,
      camPos: cam?.position ? [+cam.position.x.toFixed(2), +cam.position.y.toFixed(2), +cam.position.z.toFixed(2)] : null,
      camTgt: cam?.getTarget ? (() => { const t = cam.getTarget(); return [+t.x.toFixed(2), +t.y.toFixed(2), +t.z.toFixed(2)]; })() : null,
      camFovDeg: cam?.fov ? +(cam.fov * 180 / Math.PI).toFixed(1) : null,
      enabledActors: actors.filter(a => a.enabled).length,
      loadedProps: props.length,
      enabledProps: props.filter(p => p.enabled).length,
      props: props.filter(p => p.enabled),
      catalogVoices: audioCatalog?.voices?.size ?? 0,
      catalogSounds: audioCatalog?.sounds?.size ?? 0,
      mt7LipSyncActors,
      mt7HandActors,
      subtitle: subtitleEl?.textContent?.trim() || "",
    };
  });
  const diag1 = await readDiag();
  console.info(`[S2-VISUAL ${prefix}-01]`, JSON.stringify(diag1));
  if (expectVoices) {
    expect(diag1.catalogVoices, `${cutsceneId} should load voice catalog`).toBeGreaterThan(0);
  }
  if (expectSounds) {
    expect(diag1.catalogSounds, `${cutsceneId} should load sound catalog`).toBeGreaterThan(0);
  }
  if (expectActors) {
    expect(diag1.enabledActors, `${cutsceneId} should render MT7 actors`).toBeGreaterThan(0);
    expect(diag1.mt7LipSyncActors.length, `${cutsceneId} should bind MT7 lip sync`).toBeGreaterThan(0);
    expect(diag1.mt7HandActors.length, `${cutsceneId} should attach MT7 detailed hands`).toBeGreaterThan(0);
  }
  if (expectProps) {
    expect(diag1.loadedProps, `${cutsceneId} should load MT7 props`).toBeGreaterThan(0);
  }
  if (FAST_FORWARD) {
    return;
  }
  await page.screenshot({ path: reportPath(`${prefix}-01.png`) });
  const stillActive = await page.evaluate(
    (id) => window.storyProbe?.director?.activeCutscene?.cutscene?.id === id,
    cutsceneId,
  );
  if (stillActive) {
    await waitForWebGLFrames(page, 12);
    await page.waitForTimeout(1500);
    const diag2 = await readDiag();
    console.info(`[S2-VISUAL ${prefix}-02]`, JSON.stringify(diag2));
    await page.screenshot({ path: reportPath(`${prefix}-02.png`) });
  }
}

async function skipOrCompleteCutscene(page, cutsceneId, timeout = 90_000) {
  const active = await page.evaluate(
    (id) => window.storyProbe?.director?.activeCutscene?.cutscene?.id === id,
    cutsceneId,
  );
  if (active) {
    await page.keyboard.press("KeyX");
  }
  await page.waitForFunction(
    (id) => {
      const p = window.storyProbe;
      if ((p?.sceneErrors?.length ?? 0) > 0 || (p?.errors?.length ?? 0) > 0) return true;
      return p?.director?.activeCutscene?.cutscene?.id !== id;
    },
    cutsceneId,
    { timeout },
  );
  expect(await page.evaluate(() => window.storyProbe.sceneErrors)).toEqual([]);
}

test.afterEach(async ({ page }, info) => {
  if (info.status === info.expectedStatus) return;
  const diag = await page.evaluate(() => {
    const p = window.storyProbe;
    const l = p?.lifecycle;
    return {
      notices: p?.notices,
      errors: p?.errors,
      sceneErrors: p?.sceneErrors,
      starts: p?.starts,
      status: p?.regions?.controller?.status,
      activeCutscene: p?.director?.activeCutscene?.cutscene?.id ?? null,
      world: l?.worldRuntime?.activeWorld?.id ?? null,
      ready: l?.worldRuntime?.ready ?? false,
      movementLocked: l?.getController?.()?.movementLocked ?? null,
      dispatches: p?.regionDispatches?.slice(-5),
      rejected: p?.scriptRejections?.slice(-5),
    };
  }).catch(() => null);
  console.info("Shenmue II story E2E failure state:", JSON.stringify(diag));
});

test("Shenmue II full interactive storyline plays end-to-end across all four discs", async ({ page }, testInfo) => {
  test.setTimeout(900_000);
  await page.setViewportSize({ width: 1920, height: 1080 });

  const pageErrors = [];
  page.on("pageerror", (error) => {
    pageErrors.push(error.message);
    console.info("S2 story pageerror:", (error.stack || error.message).split("\n").slice(0, 5).join("\n"));
  });

  const guestToken = process.env.NEW_YOKOSUKA_S2_GUEST_TOKEN;
  expect(guestToken, "NEW_YOKOSUKA_S2_GUEST_TOKEN must be set by scripts/run-s2-story-e2e.mjs").toBeTruthy();

  const authRes = await page.request.post("/api/auth/guest", { data: { guestToken } });
  expect(authRes.ok(), await authRes.text()).toBe(true);

  let characterId = Number(process.env.NEW_YOKOSUKA_S2_CHARACTER_ID || 0);
  const configuredName = process.env.NEW_YOKOSUKA_S2_CHARACTER_NAME || "";
  if (!characterId) {
    const listRes = await page.request.get("/api/characters");
    expect(listRes.ok(), await listRes.text()).toBe(true);
    const { characters = [] } = await listRes.json();
    const match = configuredName
      ? characters.find((c) => c.name === configuredName)
      : characters[0];
    expect(match, "Seeded Shenmue II test character not found").toBeTruthy();
    characterId = match.id;
  }

  const saved = async () => {
    const res = await page.request.get(`/api/characters/${characterId}/state`);
    expect(res.ok(), `GET /api/characters/${characterId}/state failed`).toBe(true);
    return res.json();
  };

  const initial = await saved();
  const character = initial.character;
  const initialYen = character.yen;
  const initialInventory = initial.inventory;

  const checkpoint = (process.env.NEW_YOKOSUKA_S2_E2E_CHECKPOINT || "voyage").trim().toLowerCase();

  expect(character.playMode).toBe("story");
  expect(character.openingCompleted).toBe(true);
  if (checkpoint === "kowloon") {
    expect(character.worldId).toBe("s2d3q100");
    expect(character.hkd).toBe(562);
  } else if (checkpoint === "guilin") {
    expect(character.worldId).toBe("s2d4krh1");
    expect(character.hkd).toBe(562);
  } else {
    expect(character.worldId).toBe("s1-voyage");
    expect(character.storyFlags?.["story.s1.departure.completed"]).toBe(true);
    expect(character.storyFlags?.["story.s1.closing-credits.completed"]).not.toBe(true);
    expect(character.hkd).toBe(0);
  }

  await page.addInitScript((token) => {
    localStorage.setItem("new-yokosuka.guest-token.v1", token);
    localStorage.setItem("new-yokosuka.quick-play-confirmations.v1", "3");
  }, guestToken);

  // Instrument served Play modules directly so prototypes match the running app.
  for (const [file, hook] of [
    ["ui/TransientNotice", `const probeNoticeShow = TransientNotice.prototype.show;
      TransientNotice.prototype.show = function(text, ...args) {
        if (window.storyProbe) (window.storyProbe.notices ||= []).push(text);
        return probeNoticeShow.call(this, text, ...args);
      };`],
    ["world/WorldClock", `const probeWorldState = WorldClock.prototype.setWorldState;
      WorldClock.prototype.setWorldState = function(...args) {
        if (window.storyProbe) window.storyProbe.clock = this;
        return probeWorldState.apply(this, args);
      };`],
    ["scripts/ScriptEventController", `const probeFailure = ScriptEventController.prototype.fail;
      ScriptEventController.prototype.fail = function(error, ...args) {
        if (window.storyProbe) window.storyProbe.sceneErrors.push(error?.message || String(error));
        return probeFailure.call(this, error, ...args);
      };
      const probeRejected = ScriptEventController.prototype.handleRejected;
      ScriptEventController.prototype.handleRejected = function(message, ...args) {
        if (window.storyProbe) (window.storyProbe.scriptRejections ||= []).push({ at: performance.now(), message, selector: this.pendingStart?.selector });
        return probeRejected.call(this, message, ...args);
      };`],
    ["ui/MusicControls", `const probeMusicInit = MusicControls.prototype.initialize;
      MusicControls.prototype.initialize = function(...args) {
        window.storyMusic = this;
        return probeMusicInit.apply(this, args);
      };`],
    ["world/PlayWorldLifecycle", `const probeInitialize = PlayWorldLifecycle.prototype.initialize;
      PlayWorldLifecycle.prototype.initialize = function(...args) {
        if (window.storyProbe) window.storyProbe.lifecycle = this;
        return probeInitialize.apply(this, args);
      };`],
    ["cutscenes/NativeCutsceneDirector", `const probeActivityAdapter = NativeCutsceneDirector.prototype.nativeActivityAdapter;
      NativeCutsceneDirector.prototype.nativeActivityAdapter = function(...args) {
        if (window.storyProbe) window.storyProbe.director = this;
        return probeActivityAdapter.apply(this, args);
      };
      const probeStart = NativeCutsceneDirector.prototype.start;
      NativeCutsceneDirector.prototype.start = function(cutscene, ...args) {
        if (window.storyProbe) {
          window.storyProbe.director = this;
          window.storyProbe.starts.push(cutscene.id);
        }
        return probeStart.call(this, cutscene, ...args).catch((error) => {
          if (window.storyProbe) window.storyProbe.sceneErrors.push(error?.message || String(error));
          throw error;
        });
      };`],
    ["scripts/StoryCombatRuntime", `const probeCombatShow = StoryCombatRuntime.prototype.show;
      StoryCombatRuntime.prototype.show = function(...args) {
        if (window.storyProbe) window.storyProbe.combatRuntime = this;
        return probeCombatShow.apply(this, args);
      };
      const probeCombatPublish = StoryCombatRuntime.prototype.publish;
      StoryCombatRuntime.prototype.publish = function(...args) {
        if (window.storyProbe) window.storyProbe.combatRuntime = this;
        const result = probeCombatPublish.apply(this, args);
        if (window.storyProbe && this.active?.view) window.storyProbe.lastCombatView = this.active.view;
        return result;
      };`],
    ["scripts/StoryRegionRuntime", `const probeUpdate = StoryRegionRuntime.prototype.update;
      StoryRegionRuntime.prototype.update = function(...args) {
        const p = window.storyProbe;
        const frame = args[0];
        const pos = frame?.playerPosition;
        const before = new Set(this.inside);
        if (p) {
          p.regions = this;
          p.lastRegionFrame = { ...frame, playerPosition: pos ? [pos.x, pos.y, pos.z] : null };
        }
        const result = probeUpdate.apply(this, args);
        if (result && p) {
          (p.regionDispatches ||= []).push({
            at: performance.now(),
            frame: p.lastRegionFrame,
            entered: [...this.inside].filter((id) => !before.has(id)),
          });
        }
        return result;
      };`],
  ]) {
    await page.route(`**/play/${file}.js*`, async (route) => {
      const response = await route.fetch({
        maxRetries: route.request().method() === "GET" ? 2 : 0,
      });
      await route.fulfill({ response, body: `${await response.text()}\n${hook}` });
    });
  }

  await page.route("**/play/play.js*", (route) => route.fulfill({
    contentType: "application/javascript",
    body: `
      import { PlayApplication } from '/play/PlayApplication.js';
      import { ArcadeAttractScreens } from '/play/arcade/ArcadeAttractScreens.js';
      window.storyProbe = {
        starts: [],
        ready: false,
        errors: [],
        sceneErrors: [],
        notices: [],
        regionDispatches: [],
        scriptRejections: [],
      };
      const create = ArcadeAttractScreens.prototype.create;
      ArcadeAttractScreens.prototype.create = function(id) {
        return this.definitions[id]?.audioChannel === 'tv' ? null : create.call(this, id);
      };
      const application = new PlayApplication();
      application.start()
        .then(() => { window.storyProbe.ready = true; })
        .catch((error) => {
          window.storyProbe.errors.push(error?.message || String(error));
          application.showStartupError(error);
        });
    `,
  }));

  await page.goto("/play/");
  await enterStoryWorld(page, character.name);

  if (checkpoint === "voyage") {
  // =========================================================================
  // Stage 1: S1 Closing Credits -> Hong Kong Handoff (s1-voyage -> s2ar01)
  // =========================================================================
  const creditsDialog = page.getByRole("dialog", { name: "Closing credits" });
  await expect(creditsDialog).toBeVisible({ timeout: 90_000 });
  expect(await page.evaluate(() => window.storyProbe.lifecycle.getController().movementLocked)).toBe(true);
  await captureScreenshotIfEnabled(page, "01-s1-closing-credits.png");

  // Escape cancels closing credits without committing completion or leaving s1-voyage.
  await page.keyboard.press("Escape");
  await expect(creditsDialog).toHaveCount(0, { timeout: 30_000 });
  await waitForIdle(page);
  const afterCreditsCancel = await saved();
  expect(afterCreditsCancel.character.worldId).toBe("s1-voyage");
  expect(afterCreditsCancel.character.storyFlags?.["story.s1.closing-credits.completed"]).not.toBe(true);
  expect(afterCreditsCancel.character.yen).toBe(initialYen);
  expect(afterCreditsCancel.character.hkd).toBe(0);

  // Reload and verify closing credits re-trigger, then click "Skip credits".
  await reloadIntoStoryWorld(page, character.name);
  await expect(creditsDialog).toBeVisible({ timeout: 90_000 });
  const skipCreditsButton = creditsDialog.getByRole("button", { name: "Skip credits" });
  await expect(skipCreditsButton).toBeVisible();
  await skipCreditsButton.click();
  await expect(creditsDialog).toHaveCount(0, { timeout: 90_000 });

  await expect.poll(
    async () => (await saved()).character.storyFlags?.["story.s1.closing-credits.completed"],
    { timeout: 60_000 },
  ).toBe(true);

  const afterCredits = await saved();
  const arrivalDate = new Date(afterCredits.character.storyTimeMs).toISOString().slice(0, 10);
  expect(arrivalDate >= "1987-02-23", `Expected monotonic voyage date >= 1987-02-23, got ${arrivalDate}`).toBe(true);
  expect(afterCredits.character.worldId).toBe("s2ar01");
  expect(afterCredits.character.yen).toBe(initialYen);
  expect(afterCredits.character.hkd).toBe(0);
  expect(afterCredits.inventory).toEqual(initialInventory);
  await waitForWorldReady(page, "s2ar01");

  // =========================================================================
  // Stage 2: S2 Opening Cutscene -> Worker's Pier (s2ar01 -> s2ar02)
  // =========================================================================
  await waitForCutsceneStart(page, "story-s2-opening");
  await captureCutsceneFrames(page, "story-s2-opening", "02-s2-opening");

  // Cancel safety: cancelling opening must leave s2ar01 and HKD untouched.
  await page.evaluate(() => window.storyProbe.regions.controller.cancel("s2-opening-cancel-check"));
  await waitForIdle(page);
  const afterOpeningCancel = await saved();
  expect(afterOpeningCancel.character.worldId).toBe("s2ar01");
  expect(afterOpeningCancel.character.storyFlags?.["story.s2.opening.completed"]).not.toBe(true);
  expect(afterOpeningCancel.character.hkd).toBe(0);
  expect(afterOpeningCancel.character.yen).toBe(initialYen);
  await captureScreenshotIfEnabled(page, "02-s2-opening-cancel-restored.png");

  // Reload and retry opening cutscene, then complete/skip it.
  await reloadIntoStoryWorld(page, character.name);
  await waitForWorldReady(page, "s2ar01");
  await waitForCutsceneStart(page, "story-s2-opening");
  await waitForWebGLFrames(page, 10);
  if (!FAST_FORWARD) {
    await page.waitForTimeout(1000);
  }
  await captureScreenshotIfEnabled(page, "02-s2-opening-retry.png");
  await skipOrCompleteCutscene(page, "story-s2-opening");

  await expect.poll(
    async () => (await saved()).character.storyFlags?.["story.s2.opening.completed"],
    { timeout: 60_000 },
  ).toBe(true);

  const afterOpening = await saved();
  expect(afterOpening.character.storyFlags?.["story.s2.opening.completed"]).toBe(true);
  expect(afterOpening.character.storyFlags?.["notebook.s2.hong-kong-arrival"]).toBe(true);
  expect(afterOpening.character.hkd).toBe(600);
  expect(afterOpening.character.yen).toBe(initialYen);
  expect(afterOpening.inventory).toEqual(initialInventory);
  expect(afterOpening.character.worldId).toBe("s2ar02");
  await waitForWorldReady(page, "s2ar02");

  // =========================================================================
  // Stage 3: Bag Theft in s2ar02 (plus playable s2ar02 screenshot)
  // =========================================================================
  await waitForCutsceneStart(page, "story-s2-bag-theft");
  await captureCutsceneFrames(page, "story-s2-bag-theft", "04-s2-bag-theft");

  // Cancel once to verify playable s2ar02 state, real walking/footsteps, and native doors.
  await page.evaluate(() => window.storyProbe.regions.controller.cancel("s2-bag-theft-playable-check"));
  await waitForIdle(page);
  await waitForWebGLFrames(page, 10);
  await verifyS2InWorldExploration(page, { walkMs: FAST_FORWARD ? 350 : 700, checkFootsteps: true });
  await verifyS2NativeDoorInteraction(page);
  await captureScreenshotIfEnabled(page, "03-s2ar02-playable.png");
  expect((await saved()).character.storyFlags?.["story.s2.bag-theft.completed"]).not.toBe(true);

  // Reload to re-enter s2ar02 and complete/skip Bag Theft.
  await reloadIntoStoryWorld(page, character.name);
  await waitForWorldReady(page, "s2ar02");
  await waitForCutsceneStart(page, "story-s2-bag-theft");
  await waitForWebGLFrames(page, 10);
  await skipOrCompleteCutscene(page, "story-s2-bag-theft");

  await expect.poll(
    async () => (await saved()).character.storyFlags?.["story.s2.bag-theft.completed"],
    { timeout: 60_000 },
  ).toBe(true);

  const afterBagTheft = await saved();
  expect(afterBagTheft.character.storyFlags?.["story.s2.bag-theft.completed"]).toBe(true);
  expect(afterBagTheft.character.storyFlags?.["notebook.s2.bag-theft"]).toBe(true);
  expect(afterBagTheft.character.yen).toBe(initialYen);
  expect(afterBagTheft.character.hkd).toBe(600);
  expect(afterBagTheft.inventory).toEqual(initialInventory);

  // =========================================================================
  // Stage 4: Wong Chase / Recovery in s2ar02 + Interactive QTE (Miss -> Retry -> Win)
  // =========================================================================
  await waitForCutsceneStart(page, "story-s2-wong-chase");
  await captureCutsceneFrames(page, "story-s2-wong-chase", "05-s2-wong-chase");
  await skipOrCompleteCutscene(page, "story-s2-wong-chase");
  await playStoryQte(page, {
    buttons: ["Left", "Right", "A"],
    testRetryFirst: true,
    screenshotPath: optionalScreenshotPath("05b-s2-wong-chase-qte.png"),
  });

  await expect.poll(
    async () => (await saved()).character.storyFlags?.["story.s2.bag-recovered.completed"],
    { timeout: 60_000 },
  ).toBe(true);
  await waitForIdle(page);

  const afterWongChase = await saved();
  expect(afterWongChase.character.storyFlags?.["story.s2.bag-recovered.completed"]).toBe(true);
  expect(afterWongChase.character.storyFlags?.["notebook.s2.bag-recovered"]).toBe(true);
  expect(afterWongChase.character.yen).toBe(initialYen);
  expect(afterWongChase.character.hkd).toBe(600);
  expect(afterWongChase.inventory).toEqual(initialInventory);
  await waitForWebGLFrames(page, 8);
  await captureScreenshotIfEnabled(page, "05-s2ar02-post-recovery.png");

  // =========================================================================
  // Stage 5: Walk on foot from Worker's Pier -> Queen's Street -> Green Market Quarter -> Come Over Guest House (s2wsy0)
  // =========================================================================
  const beforeGuestHouseDate = new Date(afterWongChase.character.storyTimeMs).toISOString().slice(0, 10);
  await walkThroughShenmue2Route(page, {
    sprint: true,
    legs: [
      {
        label: "Worker's Pier -> Queen's Street",
        fromWorld: "s2ar02",
        targetWorld: "s2ar03",
        transitionId: "s2-ar02-fldd-exit-29-to-ar03-entry-29",
        activation: "crossing",
        approach: [-267.99700927734375, 100, 473.2250061035156],
        portalMid: [-269.997, 100, 473.225],
      },
      {
        label: "Queen's Street -> Green Market Quarter",
        fromWorld: "s2ar03",
        targetWorld: "s2ws00",
        transitionId: "s2-ar03-fldd-exit-3-to-ws00-entry-1",
        activation: "crossing",
        approach: [-398, 104.05400085449219, 426.9989929199219],
        portalMid: [-400, 104.05, 427],
      },
      {
        label: "Green Market Quarter -> Come Over Guest House",
        fromWorld: "s2ws00",
        targetWorld: "s2wsy0",
        transitionId: "s2-ws00-areatbl-77-to-wsy0-1-one-way",
        activation: "interaction",
        approach: [-65.19999694824219, 98.19999694824219, 124.19999694824219],
        portalMid: [-65.3, 98.2, 122.2],
      },
    ],
  });
  await waitForWorldReady(page, "s2wsy0");

  await waitForCutsceneStart(page, "story-s2-guest-house");
  await captureCutsceneFrames(page, "story-s2-guest-house", "06-s2-guest-house");
  await skipOrCompleteCutscene(page, "story-s2-guest-house");
  await chooseStoryDialogueOption(page, /Rent a room/i, {
    screenshotPath: optionalScreenshotPath("06b-s2-guest-house-choice.png"),
  });

  await expect.poll(
    async () => (await saved()).character.storyFlags?.["story.s2.guest-house-night.completed"],
    { timeout: 60_000 },
  ).toBe(true);
  await waitForIdle(page);

  const afterGuestHouse = await saved();
  expect(afterGuestHouse.character.worldId).toBe("s2wsy0");
  expect(afterGuestHouse.character.storyFlags?.["story.s2.guest-house-night.completed"]).toBe(true);
  expect(afterGuestHouse.character.storyFlags?.["notebook.s2.come-over-guest-house"]).toBe(true);
  expect(afterGuestHouse.character.yen).toBe(initialYen);
  expect(afterGuestHouse.character.hkd).toBe(562);
  expect(afterGuestHouse.inventory).toEqual(initialInventory);

  const morningClock = new Date(afterGuestHouse.character.storyTimeMs);
  expect(morningClock.getUTCHours()).toBe(8);
  expect(morningClock.getUTCMinutes()).toBe(30);
  expect(morningClock.toISOString().slice(0, 10) > beforeGuestHouseDate).toBe(true);

  // Reload, confirm completed Guest House scene does not replay, and verify Notebook UI.
  await reloadIntoStoryWorld(page, character.name);
  await waitForWorldReady(page, "s2wsy0");
  await waitForIdle(page);
  await page.waitForTimeout(FAST_FORWARD ? 250 : 1200);
  expect(await page.evaluate(() => window.storyProbe.starts)).toEqual([]);
  expect((await saved()).character.storyFlags?.["story.s2.guest-house-night.completed"]).toBe(true);
  await verifyS2InWorldExploration(page, {
    walkMs: FAST_FORWARD ? 300 : 450,
    checkNotebookText: /Come Over Guest House/i,
    screenshotPath: optionalScreenshotPath("07b-s2-notebook-hk.png"),
  });
  await captureScreenshotIfEnabled(page, "07-s2wsy0-next-morning-reload.png");

  // =========================================================================
  // Stage 6: Walk on foot from Come Over Guest House -> Green Market Quarter -> South Carmain Quarter -> Yan Tin Apartments (s2wka0)
  // =========================================================================
  await walkThroughShenmue2Route(page, {
    sprint: true,
    legs: [
      {
        label: "Come Over Guest House -> Green Market Quarter",
        fromWorld: "s2wsy0",
        targetWorld: "s2ws00",
        transitionId: "s2-wsy0-areatbl-1-to-ws00-77-generated-return",
        activation: "interaction",
        approach: [-65.19999694824219, 98.19999694824219, 124.19999694824219],
        portalMid: [-65.1, 98.2, 126.2],
      },
      {
        label: "Green Market Quarter -> South Carmain Quarter",
        fromWorld: "s2ws00",
        targetWorld: "s2wk00",
        transitionId: "s2-ws00-fldd-exit-2-to-wk00-entry-1",
        activation: "crossing",
        approach: [-95.4000015258789, 99.9000015258789, 218.6999969482422],
        portalMid: [-95.4, 99.9, 220.7],
      },
      {
        label: "South Carmain Quarter -> Yan Tin Apartments",
        fromWorld: "s2wk00",
        targetWorld: "s2wka0",
        transitionId: "s2-wk00-areatbl-97-to-wka0-1-one-way",
        activation: "interaction",
        approach: [-66.5, 102.55000305175781, 300.79998779296875],
        portalMid: [-65.09, 102.55, 302.21],
      },
    ],
  });
  await waitForWorldReady(page, "s2wka0");
  await waitForCutsceneStart(page, "story-s2-yan-tin");
  await captureCutsceneFrames(page, "story-s2-yan-tin", "09-s2-yan-tin");
  await skipOrCompleteCutscene(page, "story-s2-yan-tin");

  await expect.poll(
    async () => (await saved()).character.storyFlags?.["story.s2.yan-tin.completed"],
    { timeout: 60_000 },
  ).toBe(true);

  const afterYanTin = await saved();
  expect(afterYanTin.character.storyFlags?.["notebook.s2.yan-tin"]).toBe(true);
  expect(afterYanTin.character.yen).toBe(initialYen);
  expect(afterYanTin.character.hkd).toBe(562);
  expect(afterYanTin.inventory).toEqual(initialInventory);

  // =========================================================================
  // Stage 7: Man Mo Temple (s2wb01) -> Meeting Xiuying -> Da Yuan handoff
  // =========================================================================
  await waitForWorldReady(page, "s2wb01");
  await waitForCutsceneStart(page, "story-s2-man-mo-temple");
  await captureCutsceneFrames(page, "story-s2-man-mo-temple", "10-s2-man-mo-temple");
  await skipOrCompleteCutscene(page, "story-s2-man-mo-temple");

  await expect.poll(
    async () => (await saved()).character.storyFlags?.["story.s2.man-mo-temple.completed"],
    { timeout: 60_000 },
  ).toBe(true);

  const afterManMo = await saved();
  expect(afterManMo.character.storyFlags?.["notebook.s2.man-mo-temple"]).toBe(true);
  expect(afterManMo.character.yen).toBe(initialYen);
  expect(afterManMo.character.hkd).toBe(562);
  expect(afterManMo.inventory).toEqual(initialInventory);

  // =========================================================================
  // Stage 8: Da Yuan Apartments (s2wta0) -> South Carmain Qtr (s2wk00)
  // =========================================================================
  await waitForWorldReady(page, "s2wta0");
  await waitForCutsceneStart(page, "story-s2-da-yuan");
  await captureCutsceneFrames(page, "story-s2-da-yuan", "11-s2-da-yuan");
  await skipOrCompleteCutscene(page, "story-s2-da-yuan");

  await expect.poll(
    async () => (await saved()).character.storyFlags?.["story.s2.da-yuan.completed"],
    { timeout: 60_000 },
  ).toBe(true);

  const afterDaYuan = await saved();
  expect(afterDaYuan.character.storyFlags?.["story.s2.da-yuan.completed"]).toBe(true);
  expect(afterDaYuan.character.storyFlags?.["notebook.s2.da-yuan"]).toBe(true);
  expect(afterDaYuan.character.yen).toBe(initialYen);
  expect(afterDaYuan.character.hkd).toBe(562);
  expect(afterDaYuan.inventory).toEqual(initialInventory);

  // =========================================================================
  // Stages 9-19: Remaining Disc 1 & Disc 2 Hong Kong Arc (Wude -> Ren)
  // =========================================================================
  const hongKongArcStages = [
    { worldId: "s2wk00", cutsceneId: "story-s2-wude-jianmin", flag: "story.s2.wude-jianmin.completed", notebook: "notebook.s2.wude-jianmin", prefix: "12-s2-wude-jianmin", expectProps: false, dialogueOption: /Spar with Master Jianmin/i, combat: { artifactPrefix: "s2-jianmin-spar", screenshotPath: optionalScreenshotPath("12b-s2-jianmin-spar.png") } },
    { worldId: "s2wn00", cutsceneId: "story-s2-wude-zhangyu", flag: "story.s2.wude-zhangyu.completed", notebook: "notebook.s2.wude-zhangyu", prefix: "13-s2-wude-zhangyu", expectProps: true },
    { worldId: "s2wesm", cutsceneId: "story-s2-wude-zhoushan", flag: "story.s2.wude-zhoushan.completed", notebook: "notebook.s2.wude-zhoushan", prefix: "14-s2-wude-zhoushan", expectProps: true },
    { worldId: "s2wk00", cutsceneId: "story-s2-wude-guixiang", flag: "story.s2.wude-guixiang.completed", notebook: "notebook.s2.wude-guixiang", prefix: "15-s2-wude-guixiang", expectProps: true },
    { worldId: "s2wb01", cutsceneId: "story-s2-man-mo-chores", flag: "story.s2.man-mo-chores.completed", notebook: "notebook.s2.man-mo-chores", prefix: "16-s2-man-mo-chores", expectProps: true },
    { worldId: "s2wta0", cutsceneId: "story-s2-da-yuan-ending", flag: "story.s2.da-yuan-ending.completed", notebook: "notebook.s2.da-yuan-ending", prefix: "17-s2-da-yuan-ending", expectProps: true },
    { worldId: "s2wt00", cutsceneId: "story-s2-chawan-sign", flag: "story.s2.chawan-sign.completed", notebook: "notebook.s2.chawan-sign", prefix: "18-s2-chawan-sign", expectProps: true },
    { worldId: "s2d2wbbk", cutsceneId: "story-s2-airing-books", flag: "story.s2.airing-books.completed", notebook: "notebook.s2.airing-books", prefix: "19-s2-airing-books", expectProps: true, dialogueOption: /Ask Xiuying about Yuanda Zhu/i },
    { worldId: "s2d2tofb", cutsceneId: "story-s2-man-mo-bistro", flag: "story.s2.man-mo-bistro.completed", notebook: "notebook.s2.man-mo-bistro", prefix: "20-s2-man-mo-bistro", expectProps: true },
    { worldId: "s2d2ab00", cutsceneId: "story-s2-beverly-hills-wharf", flag: "story.s2.beverly-hills-wharf.completed", notebook: "notebook.s2.beverly-hills-wharf", prefix: "21-s2-beverly-hills-wharf", expectProps: true, qte: { buttons: ["Right", "Down", "B"], screenshotPath: optionalScreenshotPath("21b-s2-wharf-qte.png") }, combat: { artifactPrefix: "s2-wharf-ambush", screenshotPath: optionalScreenshotPath("21c-s2-wharf-combat.png") } },
    { worldId: "s2d2ak00", cutsceneId: "story-s2-ren-of-the-heavens", flag: "story.s2.ren-of-the-heavens.completed", notebook: "notebook.s2.ren-of-the-heavens", prefix: "22-s2-ren-of-the-heavens", expectProps: true },
  ];

  for (const stage of hongKongArcStages) {
    await waitForWorldReady(page, stage.worldId);
    await waitForCutsceneStart(page, stage.cutsceneId);
    await captureCutsceneFrames(page, stage.cutsceneId, stage.prefix, { expectProps: stage.expectProps });
    await skipOrCompleteCutscene(page, stage.cutsceneId);
    if (stage.dialogueOption) {
      await chooseStoryDialogueOption(page, stage.dialogueOption);
    }
    if (stage.qte) {
      await playStoryQte(page, stage.qte);
    }
    if (stage.combat) {
      await fightS2StoryEncounter(page, testInfo, stage.combat);
    }

    await expect.poll(
      async () => (await saved()).character.storyFlags?.[stage.flag],
      { timeout: 60_000 },
    ).toBe(true);

    const afterStage = await saved();
    expect(afterStage.character.storyFlags?.[stage.flag]).toBe(true);
    expect(afterStage.character.storyFlags?.[stage.notebook]).toBe(true);
    expect(afterStage.character.yen).toBe(initialYen);
    expect(afterStage.character.hkd).toBe(562);
    expect(afterStage.inventory).toEqual(initialInventory);
  }
  } // end if (checkpoint === "voyage")

  // =========================================================================
  // Stages 20-27: Disc 3 (Kowloon) & Disc 4 (Guilin) Arc
  // =========================================================================
  const kowloonAndGuilinStages = [
    { disc: 3, worldId: "s2d3q100", cutsceneId: "story-s2-kowloon-arrival", flag: "story.s2.kowloon-arrival.completed", notebook: "notebook.s2.kowloon-arrival", prefix: "24-s2-kowloon-arrival", expectActors: false, expectProps: false, expectVoices: false, expectSounds: false },
    { disc: 3, worldId: "s2d3qrr0", cutsceneId: "story-s2-kowloon-rens-hideout", flag: "story.s2.kowloon-rens-hideout.completed", notebook: "notebook.s2.kowloon-rens-hideout", prefix: "25-s2-kowloon-rens-hideout", expectActors: true, expectProps: true, expectVoices: true, expectSounds: true, dialogueOption: /Team up with Ren/i },
    { disc: 3, worldId: "s2d3qedj", cutsceneId: "story-s2-kowloon-yuans-room", flag: "story.s2.kowloon-yuans-room.completed", notebook: "notebook.s2.kowloon-yuans-room", prefix: "26-s2-kowloon-yuans-room", expectActors: true, expectProps: true, expectVoices: true, expectSounds: true },
    { disc: 3, worldId: "s2d3qdkj", cutsceneId: "story-s2-kowloon-yuanda-zhu", flag: "story.s2.kowloon-yuanda-zhu.completed", notebook: "notebook.s2.kowloon-yuanda-zhu", prefix: "27-s2-kowloon-yuanda-zhu", expectActors: true, expectProps: true, expectVoices: true, expectSounds: true },
    { disc: 3, worldId: "s2d3qfrr", cutsceneId: "story-s2-kowloon-yellow-head-rooftop", flag: "story.s2.kowloon-yellow-head-rooftop.completed", notebook: "notebook.s2.kowloon-yellow-head-rooftop", prefix: "28-s2-kowloon-yellow-head-rooftop", expectActors: true, expectProps: true, expectVoices: true, expectSounds: true, combat: { artifactPrefix: "s2-rooftop-fight", screenshotPath: optionalScreenshotPath("28b-s2-rooftop-combat.png") }, qte: { buttons: ["Up", "A", "B", "A"], screenshotPath: optionalScreenshotPath("28c-s2-rooftop-qte.png") } },
    { disc: 4, worldId: "s2d4krh1", cutsceneId: "story-s2-guilin-langhuishan", flag: "story.s2.guilin-langhuishan.completed", notebook: "notebook.s2.guilin-langhuishan", prefix: "29-s2-guilin-langhuishan", expectActors: true, expectProps: true, expectVoices: false, expectSounds: true },
    { disc: 4, worldId: "s2d4kww1", cutsceneId: "story-s2-guilin-path-to-bailu", flag: "story.s2.guilin-path-to-bailu.completed", notebook: "notebook.s2.guilin-path-to-bailu", prefix: "30-s2-guilin-path-to-bailu", expectActors: true, expectProps: true, expectVoices: true, expectSounds: true },
    { disc: 4, worldId: "s2d4ksh1", cutsceneId: "story-s2-guilin-shenhuas-house", flag: "story.s2.guilin-shenhuas-house.completed", notebook: "notebook.s2.guilin-shenhuas-house", prefix: "31-s2-guilin-shenhuas-house", expectActors: true, expectProps: true, expectVoices: true, expectSounds: true, dialogueOption: /Ask about the poem/i, dialogueScreenshot: optionalScreenshotPath("31b-s2-shenhua-choice.png") },
  ];

  const stagesToRun = checkpoint === "guilin"
    ? kowloonAndGuilinStages.filter((s) => s.disc === 4)
    : kowloonAndGuilinStages;

  for (const stage of stagesToRun) {
    await waitForWorldReady(page, stage.worldId);
    await waitForCutsceneStart(page, stage.cutsceneId);
    await captureCutsceneFrames(page, stage.cutsceneId, stage.prefix, {
      expectActors: stage.expectActors,
      expectProps: stage.expectProps,
      expectVoices: stage.expectVoices,
      expectSounds: stage.expectSounds,
    });
    await skipOrCompleteCutscene(page, stage.cutsceneId);

    const hasInteractivePostBeat = Boolean(stage.dialogueOption || stage.combat || stage.qte);
    if (!hasInteractivePostBeat) {
      // Verify cutscene skip clears active subtitle overlay cleanly.
      const leftoverSubtitle = await page.evaluate(() => {
        const el = document.querySelector("#dialogue-overlay, .dialogue-overlay");
        return el?.textContent?.trim() || "";
      });
      expect(leftoverSubtitle, `${stage.cutsceneId} should clear subtitles on skip`).toBe("");
    }
    if (stage.dialogueOption) {
      await chooseStoryDialogueOption(page, stage.dialogueOption, {
        screenshotPath: stage.dialogueScreenshot || null,
      });
    }
    if (stage.combat) {
      await fightS2StoryEncounter(page, testInfo, stage.combat);
    }
    if (stage.qte) {
      await playStoryQte(page, stage.qte);
    }

    await expect.poll(
      async () => (await saved()).character.storyFlags?.[stage.flag],
      { timeout: 60_000 },
    ).toBe(true);

    const afterStage = await saved();
    expect(afterStage.character.storyFlags?.[stage.flag]).toBe(true);
    expect(afterStage.character.storyFlags?.[stage.notebook]).toBe(true);
    expect(afterStage.character.yen).toBe(initialYen);
    expect(afterStage.character.hkd).toBe(562);
    expect(afterStage.inventory).toEqual(initialInventory);
  }
  await waitForIdle(page);

  // Reload in Shenhua's House (Disc 4, s2d4ksh1), verify no replay, walking, and Notebook UI.
  await reloadIntoStoryWorld(page, character.name);
  await waitForWorldReady(page, "s2d4ksh1");
  await waitForIdle(page);
  await page.waitForTimeout(FAST_FORWARD ? 250 : 1200);
  expect(await page.evaluate(() => window.storyProbe.starts)).toEqual([]);
  await verifyS2InWorldExploration(page, {
    walkMs: FAST_FORWARD ? 300 : 450,
    checkNotebookText: /Shenhua/i,
    screenshotPath: optionalScreenshotPath("32b-s2-notebook-guilin.png"),
  });

  // Verify HKD currency appears in the HUD while in a Shenmue II world.
  await expect(page.locator("body")).toContainText(/HK\$\s*562/);

  // Free Roam <-> Story mode round trip via the real pause menu Play Mode toggle.
  const switchMode = async (mode, label) => {
    const findModeBtn = async () => {
      for (const frame of page.frames()) {
        const btn = frame.locator("button").filter({ hasText: new RegExp(`^${label}$`, "i") }).first();
        if (await btn.isVisible().catch(() => false)) return btn;
      }
      return null;
    };
    let btn = await findModeBtn();
    if (!btn) {
      await page.keyboard.press("Escape");
      await expect.poll(async () => Boolean(await findModeBtn()), { timeout: 15_000 }).toBe(true);
      btn = await findModeBtn();
    }
    await btn.click();
    await page.waitForFunction(
      (expectedMode) => window.storyProbe?.ready
        && window.storyProbe.regions?.getCharacter()?.playMode === expectedMode,
      mode,
      { timeout: 100_000 },
    );
    await waitForIdle(page);
  };

  await switchMode("free_roam", "Free Roam");
  const inFreeRoam = await saved();
  expect(inFreeRoam.character.playMode).toBe("free_roam");
  expect(inFreeRoam.character.yen).toBe(initialYen);
  expect(inFreeRoam.character.hkd).toBe(562);

  await switchMode("story", "Story Mode");
  await waitForWorldReady(page, "s2d4ksh1");
  const afterRoundTrip = await saved();
  expect(afterRoundTrip.character.playMode).toBe("story");
  expect(afterRoundTrip.character.worldId).toBe("s2d4ksh1");
  expect(afterRoundTrip.character.yen).toBe(initialYen);
  expect(afterRoundTrip.character.hkd).toBe(562);
  expect(afterRoundTrip.inventory).toEqual(initialInventory);
  expect(afterRoundTrip.character.storyFlags?.["story.s2.guilin-shenhuas-house.completed"]).toBe(true);
  expect(await page.evaluate(() => window.storyProbe.starts)).toEqual([]);
  expect(await page.evaluate(() => window.storyProbe.sceneErrors)).toEqual([]);
  expect(await page.evaluate(() => window.storyProbe.errors)).toEqual([]);
  expect(pageErrors).toEqual([]);
  await captureScreenshotIfEnabled(page, "32-s2d4ksh1-after-free-roam-round-trip.png");
});
