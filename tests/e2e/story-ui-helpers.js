import { expect } from "@playwright/test";

export async function openMainMenu(page, { timeout = 120_000 } = {}) {
  const intro = page.getByLabel("Open the New Yokosuka menu");
  const quickPlay = page.locator("button").filter({ hasText: /^Quick Play$/i }).first();
  await expect(intro.or(quickPlay).first()).toBeVisible({ timeout });
  if (await intro.isVisible().catch(() => false)) {
    await page.keyboard.press("Enter");
  }
  await expect(quickPlay).toBeVisible({ timeout: 30_000 });
}

export async function openGuestCharacterSelect(page, options = {}) {
  await openMainMenu(page, options);
  await page.locator("button").filter({ hasText: /^Quick Play$/i }).first().click();
  const continueGuest = page.locator("button").filter({ hasText: /^Continue as Guest$/i }).first();
  const charScreen = page.locator(".ny-character-screen");
  await expect(continueGuest.or(charScreen).first()).toBeVisible({ timeout: 30_000 });
  if (await continueGuest.isVisible().catch(() => false)) {
    await continueGuest.click();
    await expect(charScreen).toBeVisible({ timeout: 30_000 });
  }
}

export async function confirmGraphicsModeIfPrompted(
  page,
  { graphicsMode = "enhanced", timeout = 1_200 } = {},
) {
  const graphicsScreen = page.locator(".ny-graphics-mode-screen");
  const appeared = await graphicsScreen
    .waitFor({ state: "visible", timeout })
    .then(() => true)
    .catch(() => false);
  if (!appeared) return false;
  const selector = graphicsMode === "classic"
    ? ".ny-mode-panel-classic"
    : ".ny-mode-panel-enhanced";
  await page.locator(selector).click();
  return true;
}

export async function selectAndEnterCharacter(
  page,
  { characterName = null, destination = null, graphicsMode = "enhanced" } = {},
) {
  const cards = page.locator(".ny-character-card:not(.ny-character-card-empty)");
  const targetCard = characterName
    ? cards.filter({ hasText: characterName }).first()
    : cards.first();
  await expect(targetCard).toBeVisible({ timeout: 30_000 });
  await targetCard.click();

  const launchButton = destination
    ? page.locator(".ny-location-card").filter({ hasText: destination }).first()
    : page.locator(".ny-character-journey-card");
  await expect(launchButton).toBeEnabled({ timeout: 15_000 });
  await launchButton.click();

  await confirmGraphicsModeIfPrompted(page, { graphicsMode });
}

export async function enterStoryWorld(page, characterName = null, options = {}) {
  await openGuestCharacterSelect(page, options);
  await selectAndEnterCharacter(page, { ...options, characterName });
}

export async function reloadAndReenterStory(page, characterName = null, options = {}) {
  await page.reload();
  await enterStoryWorld(page, characterName, options);
}

export async function createStoryCharacter(
  page,
  { name, mode = "story", avatarName = null, graphicsMode = "enhanced" } = {},
) {
  const createCard = page.locator(".ny-character-card-empty");
  const newCharBtn = page.locator("button").filter({ hasText: /^New Character$/i }).first();
  if (await createCard.isVisible().catch(() => false)) {
    await createCard.click();
  } else {
    await newCharBtn.click();
  }

  const modeSelector = mode === "story"
    ? ".ny-mode-panel-story"
    : ".ny-mode-panel-freeroam";
  await expect(page.locator(modeSelector)).toBeVisible({ timeout: 15_000 });
  await page.locator(modeSelector).click();

  const nameInput = page.locator("#ny-creator-name");
  await expect(nameInput).toBeVisible({ timeout: 15_000 });

  if (mode !== "story" && avatarName) {
    const search = page.locator("#ny-avatar-search");
    if (await search.isVisible().catch(() => false)) {
      await search.fill(avatarName);
      await page.locator(".ny-avatar-grid button").first().click();
    }
  }

  await nameInput.fill(name);
  await page.locator("button").filter({ hasText: /^Create Character$/i }).first().click();

  await selectAndEnterCharacter(page, { characterName: name, graphicsMode });
}
