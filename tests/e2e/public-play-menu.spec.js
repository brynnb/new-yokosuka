import { expect, test } from "@playwright/test";

for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
  test(`public menu and sidebar layout at ${viewport.width}px`, async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    await page.setViewportSize(viewport);
    const fontRequests = [];
    const googleRequests = [];
    page.on("request", request => {
      if (request.resourceType() === "font") fontRequests.push(request.url());
      if (/fonts\.(googleapis|gstatic)\.com/.test(request.url())) googleRequests.push(request.url());
    });
    await page.route("**/api/status", route => route.fulfill({ json: {} }));
    await page.route('**/api/world-state', route => route.fulfill({ json: {
      gameTimeMs: Date.UTC(1986, 5, 18, 19, 5), weather: 'clear',
    } }));
    await page.goto("/play/", { waitUntil: "domcontentloaded" });
    await expect(page.getByLabel("Open the New Yokosuka menu")).toBeVisible();
    await page.keyboard.press("Enter");
    const menu = page.locator(".account-main-menu");
    const quickPlay = menu.locator("button").filter({ hasText: "Quick Play" });
    await expect(quickPlay).toBeVisible();
    await expect(page.locator('.account-menu-background')).toHaveCSS('opacity', '1');
    await expect(page.locator('.account-menu-background')).toHaveCSS('object-position', '0% 50%');
    expect(await page.locator('.account-menu-background').evaluate(el => el.naturalWidth)).toBeGreaterThan(0);
    await page.evaluate(() => document.fonts.ready);
    await expect(quickPlay).toHaveCSS("font-family", '"Shippori Mincho", Georgia, serif');
    await expect(quickPlay).toHaveCSS('font-weight', '700');
    expect(await menu.locator('.account-menu-logo').evaluate(el => getComputedStyle(el, '::before').backgroundColor)).toBe('rgb(206, 174, 134)');
    await expect(quickPlay.locator('.account-menu-highlight')).toHaveCSS('background-color', 'rgb(206, 174, 134)');
    await expect(menu.locator(".account-menu-card p").first()).toHaveCSS("font-family", '"Shippori Mincho", Georgia, serif');
    expect(await page.evaluate(() => document.fonts.check('500 24px "Shippori Mincho"'))).toBe(true);
    expect(fontRequests.some(url => url.includes("shippori-mincho"))).toBe(true);
    expect(fontRequests.every(url => new URL(url).origin === new URL(page.url()).origin)).toBe(true);
    expect(googleRequests).toEqual([]);
    await expect(menu.locator(".account-menu-server")).toContainText("Online");
    await expect(menu.locator('.account-menu-server')).toContainText('7:05 pm - Clear skies');
    await expect(menu.locator('.account-menu-server')).toContainText('Jun. 18, 1986 (Wed.)');
    await expect(menu.locator(".account-menu-server")).toHaveCSS("background-image", /menu-parchment-paper/);
    expect(await menu.locator('.account-menu-server').evaluate(el => getComputedStyle(el, '::after').borderImageSlice)).toBe('15%');
    expect(await menu.locator('.account-menu-server').evaluate(el => getComputedStyle(el, '::before').maskImage)).toContain('menu-parchment-foliage');
    await expect(menu.locator(".account-menu-server h2")).toHaveCSS("color", "rgb(48, 43, 33)");
    const welcome = menu.locator(".account-menu-card-welcome");
    await expect(welcome).toHaveCSS("background-image", /rgba\(36, 33, 26, 0\.88\).*menu-welcome-street/);
    await expect(welcome).toHaveCSS('background-position', '0% 0%, 0% 0%, 50% 0%, 0% 0%');
    await expect(welcome).toHaveCSS('background-image', /radial-gradient/);
    await expect(welcome).toHaveCSS('color', 'rgb(223, 197, 157)');
    await expect(welcome.locator('h1 br')).toHaveCount(1);
    await expect(welcome).not.toContainText('Explore together');
    await expect(welcome).toContainText('visit the arcade, and race some forklifts!');
    await expect(welcome).toHaveCSS("opacity", "1");
    expect(await welcome.evaluate(el => getComputedStyle(el, '::before').maskImage)).toContain('button-distress');
    expect(await welcome.evaluate(el => getComputedStyle(el, '::after').borderImageSource)).toContain('button-frame');
    await quickPlay.hover();
    await expect(menu.locator(".account-menu-navigation svg")).toHaveCount(0);
    const createAccount = menu.locator(".account-menu-action").filter({ hasText: /^Create Account$/ });
    await createAccount.hover();
    await expect(createAccount.locator(".account-menu-highlight")).toHaveCSS("opacity", "1");
    await expect.poll(() => createAccount.locator('.account-menu-label').evaluate(el => new DOMMatrix(getComputedStyle(el).transform).m41)).toBeGreaterThan(20);
    await expect(createAccount).toHaveCSS("color", "rgb(32, 27, 25)");
    await expect(createAccount).toHaveCSS('opacity', '1');
    await expect(quickPlay).toHaveCSS('color', 'rgb(231, 199, 151)');
    const fits = await createAccount.evaluate(button => {
      const paint = button.querySelector(".account-menu-highlight").getBoundingClientRect();
      const label = button.querySelector(".account-menu-label").getBoundingClientRect();
      return label.left >= paint.left && label.right <= paint.right;
    });
    expect(fits).toBe(true);
    await page.screenshot({ path: testInfo.outputPath("create-account-brush.png") });
    await page.mouse.move(0, 0);
    await quickPlay.focus();
    await page.keyboard.press("ArrowDown");
    const signIn = menu.locator("button").filter({ hasText: /^Sign In$/ });
    await expect(signIn).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator('input[type="password"]')).toBeVisible();
    await expect(page.locator('.account-menu-background')).toHaveCSS('opacity', '1');
    await page.locator(".account-gate button").filter({ hasText: /^Back$/ }).click();
    await expect(menu).toBeVisible();
    await menu.locator("button").filter({ hasText: /^More Info$/ }).click();
    await expect(page.getByRole("dialog")).toContainText("About New Yokosuka");
    await expect(page.getByRole("dialog")).toHaveCSS('background-image', /menu-parchment-paper/);
    await expect(page.locator('.account-menu-dialog-title')).toHaveCSS('text-transform', 'uppercase');
    await page.screenshot({ path: testInfo.outputPath('parchment-modal.png') });
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(menu).toBeVisible();
    const settings = menu.locator("button").filter({ hasText: /^Settings$/ });
    await settings.click();
    await expect(page.locator("#settings-done")).toBeVisible();
    const captions = page.getByRole('checkbox', { name: 'Dialogue Captions', exact: true });
    await captions.focus();
    await expect(page.locator('.settings-menu-description')).toContainText('Shows text captions for spoken dialogue.');
    const captionsBefore = await captions.isChecked();
    await captions.click();
    expect(await captions.isChecked()).toBe(!captionsBefore);
    await captions.click();
    await page.screenshot({ path: testInfo.outputPath('settings-general.png') });
    for (const section of ['controls', 'gamepad', 'graphics', 'audio']) {
      if (viewport.width < 640) {
        await page.locator('#settings-section-select').click();
        await page.getByRole('option', { name: section[0].toUpperCase() + section.slice(1), exact: true }).click();
      } else {
        await page.locator(`#settings-${section}-tab`).click();
      }
      await expect(page.locator('.settings-menu-options')).toHaveAttribute('aria-label', `${section[0].toUpperCase() + section.slice(1)} settings`);
      const helpRows = page.locator('.settings-menu-options .settings-menu-row:visible, .settings-menu-options .settings-menu-toggle:visible');
      const missingHelp = await helpRows.evaluateAll(rows => rows.filter(row => !row.querySelector(':scope > .settings-menu-accessible-help')?.textContent.trim()).map(row => row.textContent));
      expect(missingHelp).toEqual([]);
      if (section === 'graphics') {
        const aa = page.getByRole('group', { name: 'Anti-aliasing', exact: true });
        await aa.hover();
        await expect(page.locator('.settings-menu-description')).toContainText('Smooths object and transparent texture edges. FXAA is fastest. MSAA preserves more detail; 4× gives the cleanest edges at the highest GPU cost.');
        await page.getByRole('combobox', { name: 'Texture filtering', exact: true }).focus();
        await expect(page.locator('.settings-menu-description')).toContainText('Controls texture clarity at steep angles');
      }
      if (section === 'controls') {
        const binding = page.getByRole('button', { name: /^Rebind / }).first();
        await binding.focus();
        await expect(page.locator('.settings-menu-description')).toContainText('Select the current binding, then press a new key.');
        await binding.hover();
        await expect(binding).toHaveCSS('background-color', 'rgb(231, 199, 151)');
        await page.mouse.move(0, 0);
        await page.locator('#settings-done').focus();
        await expect(binding).toHaveCSS('background-color', 'rgb(48, 41, 31)');
      }
      expect(await page.locator('.settings-menu').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`settings-${section}.png`) });
    }
    await page.locator('#settings-reset').click();
    await expect(page.getByRole('alertdialog')).toContainText('Reset Audio settings?');
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.locator("#settings-done").click();
    await expect(settings).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.locator(".account-intro-prompt")).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(menu).toBeVisible();
    expect(await menu.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    const logo = await menu.locator(".account-menu-logo").boundingBox();
    expect(logo.x).toBeLessThan(viewport.width * .1);
    const info = menu.locator("button").filter({ hasText: /^More Info$/ });
    await expect(info).toHaveCSS("background-color", "rgb(98, 47, 39)");
    await expect(info).toHaveCSS("color", "rgb(245, 231, 206)");
    await expect(menu.locator('a', { hasText: 'Join Discord' })).toHaveCSS("background-color", "rgb(66, 73, 54)");
    expect(await info.evaluate(el => getComputedStyle(el, '::after').borderImageSlice)).toBe('15%');
    await info.hover();
    await expect(info).toHaveCSS("background-color", "rgb(121, 61, 50)");
    await page.mouse.move(0, 0);
    await quickPlay.focus();
    await page.screenshot({ path: testInfo.outputPath("account-main-menu.png") });
    await expect(menu.locator("button").filter({ hasText: "Cutscenes" })).toHaveCount(0);
    await expect(page.locator("#cutscene-button")).toHaveCount(0);

    // Isolate the real sidebar without creating an account or entering a world.
    // This checks production CSS as well as dev CSS when E2E_APP_URL is a preview.
    await page.evaluate(() => {
      document.getElementById("account-ui-root").hidden = true;
      document.body.classList.remove("account-pending", "account-menu-visible");
      document.documentElement.classList.remove("mobile-sidebar-pending");
      document.querySelector(".app").classList.remove("sidebar-collapsed");
    });
    const layout = await page.evaluate(() => {
      const tools = document.querySelector(".sidebar-game-tools");
      const header = document.querySelector(".sidebar-header").getBoundingClientRect();
      const outer = tools.getBoundingClientRect();
      const cards = [...tools.children].map(e => e.getBoundingClientRect());
      return {
        display: getComputedStyle(tools).display,
        gapAbove: cards[0].top - header.bottom,
        gutters: cards.map(r => ({ left: r.left - outer.left, right: outer.right - r.right })),
      };
    });
    expect(layout.display).toBe("flex");
    expect(layout.gapAbove).toBeGreaterThanOrEqual(12);
    for (const gutters of layout.gutters) {
      expect(gutters.left).toBeGreaterThanOrEqual(12);
      expect(Math.abs(gutters.left - gutters.right)).toBeLessThan(1);
    }
    await expect(page.locator("#travel-button")).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("sidebar.png") });
  });
}
