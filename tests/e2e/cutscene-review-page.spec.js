import { expect, test } from "@playwright/test";

test("the production build opens its catalog only on the review URL", async ({ page }) => {
  test.skip(process.env.NEW_YOKOSUKA_COMPILED_REVIEW !== "1", "requires vite preview with a production build");
  test.setTimeout(90_000);
  await page.goto("/story-review/index.html");
  await expect(page).toHaveTitle("Cutscene Review — New Yokosuka");
  await expect(page.locator('.account-shell-cutscenes [data-cutscene-id="story-s1-first-dojo"]'))
    .toBeVisible({ timeout: 60_000 });
  await page.goto("/play/?cutscenes=1");
  await expect(page.getByLabel("Open the New Yokosuka menu")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".account-shell-cutscenes")).toHaveCount(0);
});

test("the standalone reviewer pauses, rewinds, and submits a pinned comment", async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  const feedback = [];
  const deletions = [];
  const fakeDeleteToken = "ab".repeat(32);
  const accountCalls = [];
  page.on("request", request => {
    if (/^\/api\/(auth|characters)(?:\/|$)/.test(new URL(request.url()).pathname)) accountCalls.push(request.url());
  });
  await page.route("**/api/cutscene-review/feedback", async route => {
    if (route.request().method() === "DELETE") {
      deletions.push(route.request().postDataJSON());
      if (deletions.length > 1 && process.env.NEW_YOKOSUKA_REAL_REVIEW_FEEDBACK === "1") {
        await route.continue();
        return;
      }
      await route.fulfill({ status: deletions.length === 1 ? 503 : 204 });
      return;
    }
    feedback.push(route.request().postDataJSON());
    if (feedback.length > 1 && process.env.NEW_YOKOSUKA_REAL_REVIEW_FEEDBACK === "1") {
      await route.continue();
      return;
    }
    await route.fulfill(feedback.length === 1
      ? { status: 503, json: { error: "Test temporary failure" } }
      : { status: 201, json: { id: 7, deleteToken: fakeDeleteToken } });
  });
  await page.goto("/story-review/index.html");
  await expect(page).toHaveTitle("Cutscene Review — New Yokosuka");
  const menu = page.locator(".account-shell-cutscenes");
  const toolbar = page.locator(".cutscene-review-controls");
  await expect(menu).toBeVisible({ timeout: 65_000 });
  await menu.getByPlaceholder("Name, number, location, or scene ID").fill("#6");
  await expect(menu.locator("[data-cutscene-id]")).toHaveCount(1);
  const dojo = menu.locator('[data-cutscene-id="story-s1-first-dojo"]');
  await expect(dojo.getByText("#6", { exact: true })).toBeVisible();
  await expect(dojo.locator("small")).toHaveText("0 comments");
  await dojo.click();
  await menu.getByText("Enter Cutscene", { exact: true }).click();
  await expect(toolbar.getByText("#6", { exact: true })).toBeVisible();
  const clock = page.locator("[data-review-time-ms]");
  const now = async () => Number(await clock.getAttribute("data-review-time-ms", { timeout: 30_000 }));
  await expect.poll(now, { timeout: 40_000 }).toBeGreaterThan(5500);
  await toolbar.getByText("Pause", { exact: true }).click();
  await expect(toolbar.getByText("Resume", { exact: true })).toBeVisible();
  const pausedAt = await now();
  await page.waitForTimeout(500);
  expect(Math.abs(await now() - pausedAt)).toBeLessThan(150);
  await page.getByText("−5 seconds", { exact: true }).click();
  await expect.poll(now, { timeout: 25_000 }).toBeLessThan(pausedAt - 4000);
  await expect(toolbar.getByText("Resume", { exact: true })).toBeVisible();

  await page.getByText("Add comment", { exact: true }).click();
  const comment = page.getByPlaceholder("What should we fix at this point?");
  await comment.fill("[local QA] Fuku-san's hand clips through his sleeve.");
  await page.getByText("Send comment", { exact: true }).click();
  await expect(page.getByText(/Your draft is still here/)).toBeVisible();
  await expect(comment).toHaveValue("[local QA] Fuku-san's hand clips through his sleeve.");
  await page.getByText("Send comment", { exact: true }).click();
  await expect(page.getByText(/Comment sent at/)).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("review-comment-sent.png") });
  expect(feedback).toHaveLength(2);
  expect(feedback[1]).toEqual(feedback[0]);
  expect(feedback[0].reviewerId).toMatch(/^[a-f0-9-]{36}$/);
  expect(feedback[0].sceneId).toBe("story-s1-first-dojo");
  expect(Math.abs(feedback[0].positionMs - await now())).toBeLessThan(150);
  expect(accountCalls).toEqual([]);
  await page.getByText("Back to list", { exact: true }).click();
  await expect(menu).toBeVisible({ timeout: 30_000 });
  await expect(dojo.locator("small")).toHaveText("1 comment");
  await page.reload();
  await expect(dojo.locator("small")).toHaveText("1 comment", { timeout: 40_000 });
  await menu.locator('[data-cutscene-id="story-s1-first-dojo"]').click({ timeout: 40_000 });
  await menu.getByText("Enter Cutscene", { exact: true }).click();
  await expect.poll(now, { timeout: 40_000 }).toBeGreaterThan(4000);
  const panel = page.locator(".cutscene-review-comments");
  await panel.getByText("My comments (1)", { exact: true }).click();
  await panel.getByText("[local QA] Fuku-san's hand clips through his sleeve.", { exact: true }).click();
  await expect.poll(async () => Math.abs(await now() - feedback[0].positionMs), { timeout: 25_000 }).toBeLessThan(100);
  await expect(toolbar.getByText("Resume", { exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("local-comment-jump.png") });
  await panel.getByText("My comments (1)", { exact: true }).click();
  await expect(panel.getByText("[local QA] Fuku-san's hand clips through his sleeve.", { exact: true })).toBeHidden();
  await panel.getByText("My comments (1)", { exact: true }).click();
  const remove = panel.locator("button").filter({ hasText: /^Delete$/ });
  const confirm = page.locator('[role="alertdialog"]').filter({ hasText: "Delete this comment?" });
  await remove.click();
  await confirm.getByText("Cancel", { exact: true }).click();
  await expect(confirm).toBeHidden();
  await expect(remove).toBeFocused();
  expect(deletions).toHaveLength(0);
  await remove.click();
  await confirm.getByText("Delete comment", { exact: true }).click();
  await expect(confirm.locator('[role="alert"]')).toBeVisible();
  await expect(panel.getByText("My comments (1)", { exact: true })).toBeVisible();
  await confirm.getByText("Delete comment", { exact: true }).click();
  await expect(confirm).toBeHidden();
  await expect(panel.getByText("My comments (0)", { exact: true })).toBeVisible();
  expect(deletions).toHaveLength(2);
  expect(deletions[1]).toEqual(deletions[0]);
  expect(deletions[0].deleteToken).toMatch(/^[a-f0-9]{64}$/);
  await toolbar.getByText("Back to list", { exact: true }).click();
  await expect(dojo.locator("small")).toHaveText("0 comments", { timeout: 40_000 });
  await page.reload();
  await expect(dojo.locator("small")).toHaveText("0 comments", { timeout: 40_000 });
});

for (const [id, label] of [
  ["S1-OP02-00", "program-driven opening"],
  ["review:s1.heartbeats.bar.staging", "Heartbeats authored scene"],
]) {
  test(`rewinds a ${label} without leaving the reviewer`, async ({ page }, testInfo) => {
    test.setTimeout(125_000);
    await page.goto("/story-review/index.html");
    const menu = page.locator(".account-shell-cutscenes");
    const toolbar = page.locator(".cutscene-review-controls");
    await expect(menu).toBeVisible({ timeout: 65_000 });
    await menu.locator(`[data-cutscene-id="${id}"]`).click();
    await menu.getByText("Enter Cutscene", { exact: true }).click();
    const clock = page.locator("[data-review-time-ms]");
    const now = async () => Number(await clock.getAttribute("data-review-time-ms", { timeout: 30_000 }));
    await expect.poll(now, { timeout: 40_000 }).toBeGreaterThan(6000);
    await toolbar.getByText("Pause", { exact: true }).click();
    await expect(toolbar.getByText("Resume", { exact: true })).toBeVisible();
    const paused = await now();
    await page.getByText("−5 seconds", { exact: true }).click();
    await expect.poll(now, { timeout: 25_000 }).toBeLessThan(paused - 3750);
    await expect(toolbar.getByText("Resume", { exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("after-rewind.png") });
    await page.getByText("Back to list", { exact: true }).click();
    await expect(menu).toBeVisible({ timeout: 30_000 });
  });
}
