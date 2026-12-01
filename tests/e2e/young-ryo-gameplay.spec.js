import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { WORLDS } from "../../play/config/worlds.js";

test("Young Ryo enters the world and animates both feet during gameplay", async ({ page }, testInfo) => {
  test.skip(Boolean(process.env.E2E_PREVIEW_ORIGIN), "Uses source modules to observe the active player.");
  test.setTimeout(150_000);
  const assetRoot = process.env.NEW_YOKOSUKA_TEST_ASSET_ROOT || process.cwd();
  for (const [routePath, relativePath] of [
    ["MOTION.BIN", ".disc-work/runtime-motion/MOTION.BIN"],
    ["M_FGT1.BIN", "extracted_disc3_v2/data/SCENE/03/MFBT/M_FGT1.BIN"],
  ]) {
    const path = resolve(assetRoot, relativePath);
    if (existsSync(path)) await page.route(`**/motion/${routePath}`, route => route.fulfill({ path }));
  }

  const world = WORLDS.exterior;
  const character = {
    id: 42, name: "Young Ryo Tester", avatarId: "youngRyo", playMode: "free_roam",
    worldId: world.id, x: world.spawn.x, y: world.spawn.y, z: world.spawn.z,
    yaw: world.yaw, lastLoginAt: "1986-12-03T08:55:00Z",
  };
  await page.addInitScript(() => localStorage.setItem("new-yokosuka.quick-play-confirmations.v1", "3"));
  await page.route("**/api/status", route => route.fulfill({ json: {} }));
  await page.route("**/api/auth/guest", route => route.fulfill({ json: { account: { id: 1, accountType: "guest" } } }));
  await page.route("**/api/world-state", route => route.fulfill({ json: {
    serverTimeMs: Date.now(), gameTimeMs: Date.UTC(1986, 11, 3, 12),
  } }));
  await page.route("**/api/characters", route => route.fulfill({ json: { characters: [character] } }));
  await page.route("**/api/characters/42/state", route => route.fulfill({ json: { character, inventory: [] } }));
  // Only account/network I/O is stubbed; world, animation, and input run in /play.
  await page.route("**/play/play.js*", route => route.fulfill({
    contentType: "application/javascript",
    body: `
      import { PlayApplication } from '/play/PlayApplication.js';
      import { PlayCharacterAssembly } from '/play/characters/PlayCharacterAssembly.js';
      import { MultiplayerSession } from '/play/multiplayer/MultiplayerSession.js';
      const createPlayer = PlayCharacterAssembly.prototype.createPlayer;
      PlayCharacterAssembly.prototype.createPlayer = function(...args) {
        return window.youngRyoPlayer = createPlayer.apply(this, args);
      };
      MultiplayerSession.prototype.connect = function() {};
      const application = new PlayApplication();
      application.start().catch(error => application.showStartupError(error));
    `,
  }));

  await page.goto("/play/");
  await page.locator(".account-intro-prompt").waitFor();
  await page.keyboard.press("Enter");
  await page.locator(".account-entry-actions button").filter({ hasText: "Quick Play" }).click();
  await page.locator(".character-slot-button").filter({ hasText: character.name }).click();
  await page.locator(".account-footer-actions button").filter({ hasText: "Enter World" }).click();
  await page.waitForFunction(() => {
    const player = window.youngRyoPlayer;
    return player?.activeCharacterId === "youngRyo" && player.modelRoot?._mt5CharacterGpuRig
      && player.modelRoot._mt5CharacterWorldMatrices?.size > 0 && player.controller;
  }, null, { timeout: 90_000 });
  await expect(page.locator("#loading")).toHaveAttribute("aria-hidden", "true", { timeout: 20_000 });
  if (await page.evaluate(() => window.youngRyoPlayer.controller.firstPerson)) {
    await page.keyboard.press("KeyR");
  }
  await page.waitForFunction(() => !window.youngRyoPlayer.controller.firstPerson
    && window.youngRyoPlayer.controller.cameraResolvedDistance > 2);
  await page.evaluate(() => window.youngRyoPlayer.modelRoot.getScene().whenReadyAsync());
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const idle = await page.evaluate(() => {
    const player = window.youngRyoPlayer;
    window.youngRyoFeet = () => [18, 23].map(key => {
      const node = player.characterRuntime.nodeForRenderKey(player.modelRoot, key);
      return Array.from(player.modelRoot._mt5CharacterWorldMatrices.get(node.addr).slice(12, 15));
    });
    return window.youngRyoFeet();
  });
  expect(Math.abs(idle[0][0] - idle[1][0])).toBeGreaterThan(0.1);
  await page.screenshot({ path: testInfo.outputPath("young-ryo-in-game.png") });
  await page.keyboard.down("KeyW");
  try {
    await page.waitForFunction(idleFeet => {
      const feet = window.youngRyoFeet();
      return window.youngRyoPlayer.animation.state === "walk" && feet.every((foot, i) =>
        Math.hypot(...foot.map((value, axis) => value - idleFeet[i][axis])) > 0.03);
    }, idle);
  } finally {
    await page.keyboard.up("KeyW");
  }
});
