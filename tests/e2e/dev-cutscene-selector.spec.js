import { expect, test } from "@playwright/test";
import { createStoryCutsceneReviewCatalog } from "../../play/cutscenes/StoryCutsceneReviewCatalog.js";

test("the local review URL opens the packaged catalog and plays without signing in", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  const gameRequests = [];
  page.on("pageerror", error => console.info("Cutscene review browser error:", error.message));
  page.on("console", message => {
    if (message.type() === "error" && message.text().startsWith("[Cutscene preview]")) console.info(message.text());
  });
  page.on("request", request => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith("/api/") && path !== "/api/status") gameRequests.push(path);
  });
  page.on("websocket", socket => {
    if (new URL(socket.url()).pathname === "/ws") gameRequests.push("/ws");
  });
  await page.goto("/play/?cutscenes=1");
  const menu = page.locator(".account-shell-cutscenes");
  await expect(menu).toBeVisible({ timeout: 120_000 });
  const ids = createStoryCutsceneReviewCatalog().map(scene => scene.id);
  expect(ids.slice(0, 6)).toEqual([
    "S1-OP02-00", "S1-000", "S1-OP00-MAIL", "S1-OP00-DREAM",
    "story-s1-first-allowance", "story-s1-first-dojo",
  ]);
  await expect(menu.locator("[data-cutscene-id]")).toHaveCount(ids.length);
  const search = menu.getByPlaceholder("Name, number, location, or scene ID");
  for (const [id, line, label] of [
    ["story-s1-first-allowance", "Ryo-san! You should still be resting.", "allowance"],
    ["review:s1.heartbeats.bar.staging", "Welcome.", "heartbeats"],
    ["story-s1-xia-letter-translation", "May I help you?", "xia"],
  ]) {
    console.info("Testing local cutscene:", id);
    await search.fill(id);
    const option = menu.locator(`[data-cutscene-id="${id}"]`);
    await option.click();
    await menu.getByText("Enter Cutscene", { exact: true }).click();
    await expect(page.locator("body.cutscene-active")).toBeAttached({ timeout: 35_000 });
    await expect(page.getByText(line, { exact: true })).toBeVisible({ timeout: 30_000 });
    await page.screenshot({ path: testInfo.outputPath(`${label}-preview.png`) });
    await page.keyboard.press("KeyX");
    await expect(menu).toBeVisible({ timeout: 30_000 });
    await expect(search).toHaveValue(id);
    await expect(option).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("body.cutscene-active")).toHaveCount(0);
  }
  await search.fill("Gao rescue kick");
  await expect(menu.locator("[data-cutscene-id]")).toHaveCount(1);
  await menu.getByText("Enter Cutscene", { exact: true }).click();
  await expect(page.locator("body.cutscene-active")).toBeAttached({ timeout: 35_000 });
  await expect(menu).toBeVisible({ timeout: 35_000 });
  await expect(menu.getByText("Gao Wen — the rescue kick", { exact: true }).first()).toBeVisible();
  expect(gameRequests).toEqual([]);
});

test("first dojo scene holds Ryo at the dialogue mark past the former walk", async ({ page }, testInfo) => {
  await page.goto("/play/?cutscenes=1");
  const menu = page.locator(".account-shell-cutscenes");
  await expect(menu).toBeVisible({ timeout: 120_000 });
  await menu.locator('[data-cutscene-id="story-s1-first-dojo"]').click();
  await menu.getByText("Enter Cutscene", { exact: true }).click();
  await expect(page.getByText("Ryo-san, is everything OK?", { exact: true })).toBeVisible({ timeout: 40_000 });
  await page.screenshot({ path: testInfo.outputPath("dojo-opening.png") });
  // The mistaken departure occupied about seconds 4 through 7 of this shot.
  await page.waitForTimeout(6500);
  await expect(page.locator("body.cutscene-active")).toBeAttached();
  await expect(page.getByText("An automatic story event could not start.", { exact: true })).toBeHidden();
  await page.screenshot({ path: testInfo.outputPath("dojo-past-former-walk.png") });
  await page.keyboard.press("KeyX");
  await expect(menu).toBeVisible({ timeout: 30_000 });
});
