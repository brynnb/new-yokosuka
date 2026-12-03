import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

const CAPTURE_DIR = process.env.NY_CAPTURE_DIR || "";

async function saveCapture(page, testInfo, filename) {
  const buffer = await page.screenshot();
  if (CAPTURE_DIR) {
    fs.mkdirSync(CAPTURE_DIR, { recursive: true });
    fs.writeFileSync(path.join(CAPTURE_DIR, filename), buffer);
  }
  await testInfo.attach(filename, { body: buffer, contentType: "image/png" });
  return buffer;
}

async function openReviewScene(page, query, cutsceneId) {
  const menu = page.locator(".account-shell-cutscenes");
  await expect(menu).toBeVisible({ timeout: 65_000 });
  const filter = menu.getByPlaceholder("Name, number, location, or scene ID");
  await filter.fill(query);
  const item = menu.locator(`[data-cutscene-id="${cutsceneId}"]`);
  await expect(item).toBeVisible({ timeout: 20_000 });
  await item.click();
  await menu.getByText("Enter Cutscene", { exact: true }).click();
}

async function waitForSpeaker(page, expectedSpeaker) {
  const speaker = page.locator("#dialogue-speaker");
  await expect(page.locator("#dialogue-overlay")).toBeVisible({ timeout: 60_000 });
  await expect(speaker).toHaveText(expectedSpeaker, { timeout: 20_000 });
  // Allow a couple render frames for Talk Camera pose and GPU rig to settle.
  await page.waitForTimeout(350);
}

async function readActiveShot(page) {
  return page.evaluate(() => window.__newYokosukaTalkCamera?.activeShot || null);
}

function cameraDistance(a, b) {
  return Math.hypot(
    a.position[0] - b.position[0],
    a.position[1] - b.position[1],
    a.position[2] - b.position[2],
  );
}

test("Yong and Wu sit in Bar Yokosuka booth and Talk Camera cuts cleanly across speakers", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  const pageErrors = [];
  page.on("pageerror", err => pageErrors.push(String(err)));

  await page.goto("/story-review/index.html");
  await openReviewScene(page, "#33", "review:s1.dbyo.yong-wu");

  const toolbar = page.locator(".cutscene-review-controls");
  await expect(toolbar.getByText("#33", { exact: true })).toBeVisible({ timeout: 60_000 });

  // Line 0: Ryo Hazuki (hidden camera-side speaker) -> establishing two-shot of Yong & Wu seated.
  await waitForSpeaker(page, "Ryo Hazuki");
  await toolbar.getByText("Pause", { exact: true }).click();
  await expect(toolbar.getByText("Resume", { exact: true })).toBeVisible();
  const shot0Meta = await readActiveShot(page);
  await saveCapture(page, testInfo, "yong-wu-line0-ryo-twoshot.png");
  expect(shot0Meta?.kind).toBe("establishing-two-shot");
  expect(shot0Meta?.target[1]).toBeLessThan(1.3);

  // Line 1: Yong Zhu Yan -> MCU cut to Yong seated.
  await toolbar.getByText("Next line", { exact: true }).click();
  await waitForSpeaker(page, "Yong Zhu Yan");
  const shot1Meta = await readActiveShot(page);
  await saveCapture(page, testInfo, "yong-wu-line1-yong-mcu.png");
  expect(shot1Meta?.kind).toMatch(/^mcu-/);
  expect(cameraDistance(shot0Meta, shot1Meta)).toBeGreaterThan(0.5);

  // Line 2: Wu Li Xian -> MCU cut to Wu seated.
  await toolbar.getByText("Next line", { exact: true }).click();
  await waitForSpeaker(page, "Wu Li Xian");
  const shot2Meta = await readActiveShot(page);
  await saveCapture(page, testInfo, "yong-wu-line2-wu-mcu.png");
  expect(shot2Meta?.kind).toMatch(/^mcu-/);
  expect(cameraDistance(shot1Meta, shot2Meta)).toBeGreaterThan(0.5);

  // Line 3: Ryo Hazuki -> two-shot reaction.
  await toolbar.getByText("Next line", { exact: true }).click();
  await waitForSpeaker(page, "Ryo Hazuki");
  const shot3Meta = await readActiveShot(page);
  await saveCapture(page, testInfo, "yong-wu-line3-ryo-reaction.png");
  expect(shot3Meta?.kind).toBe("establishing-two-shot");

  // Return to catalog and verify a face-to-face tight-interior conversation (#66 Fuku-san).
  await toolbar.getByText("Back to list", { exact: true }).click();
  await openReviewScene(page, "#66", "review:s1.jomo.fuku-handguard-home");
  await expect(toolbar.getByText("#66", { exact: true })).toBeVisible({ timeout: 60_000 });

  // Line 0: Ryo Hazuki.
  await waitForSpeaker(page, "Ryo Hazuki");
  await toolbar.getByText("Pause", { exact: true }).click();
  await expect(toolbar.getByText("Resume", { exact: true })).toBeVisible();
  const fuku0Meta = await readActiveShot(page);
  await saveCapture(page, testInfo, "fuku-line0-ryo-establishing.png");
  expect(fuku0Meta).toBeTruthy();

  // Line 1: Masayuki Fukuhara.
  await toolbar.getByText("Next line", { exact: true }).click();
  await waitForSpeaker(page, "Masayuki Fukuhara");
  const fuku1Meta = await readActiveShot(page);
  await saveCapture(page, testInfo, "fuku-line1-fuku-ots.png");
  expect(fuku1Meta).toBeTruthy();
  expect(cameraDistance(fuku0Meta, fuku1Meta)).toBeGreaterThan(0.5);

  // Line 2: Masayuki Fukuhara (consecutive line framing variation).
  await toolbar.getByText("Next line", { exact: true }).click();
  await waitForSpeaker(page, "Masayuki Fukuhara");
  await saveCapture(page, testInfo, "fuku-line2-fuku-mcu.png");

  // Line 3: Ryo Hazuki (reverse cut back to Ryo).
  await toolbar.getByText("Next line", { exact: true }).click();
  await waitForSpeaker(page, "Ryo Hazuki");
  const fuku3Meta = await readActiveShot(page);
  await saveCapture(page, testInfo, "fuku-line3-ryo-ots.png");
  expect(cameraDistance(fuku1Meta, fuku3Meta)).toBeGreaterThan(0.5);
  expect(cameraDistance(fuku0Meta, fuku3Meta)).toBeLessThan(0.05);

  expect(pageErrors).toEqual([]);
});
