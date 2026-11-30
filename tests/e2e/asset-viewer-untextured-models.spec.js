import { expect, test } from "@playwright/test";

test("untextured helpers do not appear in browsing or search", async ({ page }) => {
  await page.route("**/models.json", route => route.fulfill({ json: [
    "G_CHARA_SYD_S.MT5", "G_OBJ_SYD_S.MT5", "G_CHARA_KASM400G.MT5",
  ] }));
  await page.goto("/asset-viewer/");
  const search = page.locator("#asset-search");
  await expect(page.getByText("G_CHARA_KASM400G.MT5", { exact: true })).toHaveCount(1);
  await search.fill("SYD_S");
  await expect(page.locator("#asset-search-status")).toHaveText("No matching assets");
  await expect(page.getByText("G_CHARA_SYD_S.MT5", { exact: true })).toHaveCount(0);
  await expect(page.getByText("G_OBJ_SYD_S.MT5", { exact: true })).toHaveCount(0);
});

test("shared umbrella models browse and search under Objects", async ({ page }) => {
  const files = ["G_CHARA_KASM400G.MT5", "G_CHARA_KASM401G.MT5", "G_CHARA_KASM402G.MT5", "G_CHARA_UMBH500G.MT5"];
  await page.route("**/models.json", route => route.fulfill({ json: [...files, "G_CHARA_SYD_S.MT5"] }));
  await page.goto("/asset-viewer/");
  await page.locator("#asset-search").fill("objects umbrellas");
  await expect(page.locator("#asset-search-status")).toHaveText("4 matches");
  const objects = page.locator("details").filter({ has: page.locator("summary", { hasText: /^Objects$/ }) });
  await expect(objects.getByText("Umbrellas (4)", { exact: true })).toBeVisible();
  for (const file of files) await expect(objects.getByText(file, { exact: true })).toBeVisible();
  await expect(page.getByText(/^Character models/)).toHaveCount(0);
});
