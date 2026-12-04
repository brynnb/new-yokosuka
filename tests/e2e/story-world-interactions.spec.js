import { enterStoryWorld } from "./story-ui-helpers.js";
import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";

test.skip(
  process.env.NEW_YOKOSUKA_WORLD_INTERACTIONS_E2E !== "true",
  "requires the live Story prototype server and local world assets",
);

async function enterWorld(page, characterName) {
  await expect(page.getByLabel("Open the New Yokosuka menu")).toBeVisible({ timeout: 120_000 });
  await page.keyboard.press("Enter");
  await enterStoryWorld(page, characterName);
}

async function projectAndClick(page, getTargetPoint) {
  const point = await page.evaluate(getTargetPoint);
  expect(point, "Target interaction point should project into viewport").toBeTruthy();
  await page.mouse.click(point.x, point.y);
  return point;
}

test("everyday world interactions trigger, animate, and persist cleanly", async ({ page }, testInfo) => {
  test.setTimeout(420_000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));

  const guestToken = `interactions-${randomUUID()}`;
  const auth = await page.request.post("/api/auth/guest", { data: { guestToken } });
  expect(auth.ok(), await auth.text()).toBe(true);
  const name = `Interact${randomUUID().slice(0, 5).replace(/[0-9]/g, d => String.fromCharCode(97 + Number(d)))}`;
  const created = await page.request.post("/api/characters", { data: { name, avatarId: "ryo" } });
  expect(created.ok(), await created.text()).toBe(true);
  const character = await created.json();
  const opening = await page.request.post(`/api/characters/${character.id}/opening-complete`, { data: { revision: 0 } });
  expect(opening.ok(), await opening.text()).toBe(true);

  await page.addInitScript(token => {
    localStorage.setItem("new-yokosuka.guest-token.v1", token);
    localStorage.setItem("new-yokosuka.quick-play-confirmations.v1", "3");
    window.worldInteractionProbe = { ready: false, errors: [], emotes: [], footwear: [], notices: [] };
  }, guestToken);

  const instrument = (file, body) => page.route(`**/play/${file}.js*`, async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: `${await response.text()}\n${body}` });
  });
  await instrument("world/PlayWorldLifecycle", `
    const probeInit = PlayWorldLifecycle.prototype.initialize;
    PlayWorldLifecycle.prototype.initialize = function(...args) {
      window.worldInteractionProbe.lifecycle = this;
      return probeInit.apply(this, args);
    };
  `);
  await instrument("characters/PlayerRuntime", `
    const probePlayEmote = PlayerRuntime.prototype.playEmote;
    PlayerRuntime.prototype.playEmote = function(emote, option, context) {
      const ok = probePlayEmote.call(this, emote, option, context);
      window.worldInteractionProbe.emotes.push({ id: emote?.id, loop: emote?.loop, ok, at: performance.now(), world: window.worldInteractionProbe.lifecycle?.worldRuntime?.activeWorld?.id });
      return ok;
    };
    const probeFootwear = PlayerRuntime.prototype.setOutdoorFootwear;
    PlayerRuntime.prototype.setOutdoorFootwear = function(enabled) {
      window.worldInteractionProbe.footwear.push({ enabled, at: performance.now(), world: window.worldInteractionProbe.lifecycle?.worldRuntime?.activeWorld?.id });
      return probeFootwear.call(this, enabled);
    };
  `);
  await instrument("ui/TransientNotice", `
    const probeNotice = TransientNotice.prototype.show;
    TransientNotice.prototype.show = function(text, ...args) {
      window.worldInteractionProbe.notices.push(text);
      return probeNotice.call(this, text, ...args);
    };
  `);
  await page.route("**/play/play.js*", route => route.fulfill({
    contentType: "application/javascript",
    body: `
      import { PlayApplication } from '/play/PlayApplication.js';
      const application = new PlayApplication();
      application.start()
        .then(() => { window.worldInteractionProbe.ready = true; })
        .catch(error => { window.worldInteractionProbe.errors.push(error.message); application.showStartupError(error); });
    `,
  }));

  await page.goto("/play/");
  await enterWorld(page, character.name);
  await page.waitForFunction(() => window.worldInteractionProbe.ready || window.worldInteractionProbe.errors.length, null, { timeout: 120_000 });
  expect(await page.evaluate(() => window.worldInteractionProbe.errors)).toEqual([]);
  await expect(page.locator("#loading")).toHaveClass(/hidden/, { timeout: 60_000 });

  // 1. Hazuki Interior: light pull cord, Buddhist altar, Iwao's gi, drawer, alarm clock, bedroom door
  const jomoCounts = await page.evaluate(() => {
    const l = window.worldInteractionProbe.lifecycle;
    const im = l.interactionManager;
    const inspectables = im.inspectables.entries.map(e => ({ label: e.label, model: e.root?._filename, emote: e.interactionEmoteId, tag: e.objectTag }));
    return {
      doors: l.doorInteractions.entries.length,
      drawers: im.drawers.entries.length,
      clocks: im.clocks.entries.length,
      lightCords: inspectables.filter(e => e.emote === "jomoLightCord").length,
      altar: inspectables.filter(e => e.emote === "jomoAltarPray").length,
      gi: inspectables.filter(e => e.emote === "jomoLookDougi").length,
    };
  });
  console.info("JOMO interactive counts:", JSON.stringify(jomoCounts));
  expect(jomoCounts.doors).toBeGreaterThan(0);
  expect(jomoCounts.drawers).toBeGreaterThan(0);
  expect(jomoCounts.clocks).toBeGreaterThan(0);
  expect(jomoCounts.lightCords).toBeGreaterThan(0);
  expect(jomoCounts.altar).toBeGreaterThan(0);
  expect(jomoCounts.gi).toBeGreaterThan(0);

  // Trigger JOMO drawer open, alarm clock ring, light cord pull, altar prayer, and Iwao's gi
  await page.evaluate(() => {
    const l = window.worldInteractionProbe.lifecycle;
    const im = l.interactionManager;
    const drawer = im.drawers.entries[0];
    const pos = drawer.root.getAbsolutePosition().clone();
    l.resetPlayer(l.vectorFromArray([pos.x, 0, pos.z + 1.1]), Math.PI, { persist: false });
    im.drawers.toggle(drawer);
    im.clocks.ring(im.clocks.entries[0]);
  });
  await page.waitForTimeout(700);
  const drawerAndClock = await page.evaluate(() => {
    const im = window.worldInteractionProbe.lifecycle.interactionManager;
    return {
      drawerState: im.drawers.entries[0].state,
      clockState: im.clocks.entries[0].state,
    };
  });
  expect(["opening", "open"]).toContain(drawerAndClock.drawerState);
  await page.screenshot({ path: testInfo.outputPath("01-jomo-drawer-open.png") });

  for (const [emoteId, shotName] of [
    ["jomoLightCord", "02-jomo-light-cord.png"],
    ["jomoAltarPray", "03-jomo-altar-pray.png"],
    ["jomoLookDougi", "04-jomo-iwao-gi.png"],
  ]) {
    const started = await page.evaluate(emoteId => {
      const l = window.worldInteractionProbe.lifecycle;
      const im = l.interactionManager;
      const entry = im.inspectables.entries.find(e => e.interactionEmoteId === emoteId);
      if (!entry) return false;
      const pos = entry.root.getAbsolutePosition().clone();
      l.resetPlayer(l.vectorFromArray([pos.x, 0, pos.z + 1.2]), Math.PI, { persist: false });
      const c = l.getController();
      c.setFirstPerson(false);
      c.cameraYaw = 0.6;
      c.cameraPitch = 0.25;
      c.cameraDistance = 3.2;
      c.updateCamera(1);
      im.inspectables.inspect(entry);
      return true;
    }, emoteId);
    expect(started, `Inspectable with emote ${emoteId} should trigger`).toBe(true);
    await expect.poll(() => page.evaluate(emoteId => window.worldInteractionProbe.emotes.some(e => e.id === emoteId && e.ok), emoteId), { timeout: 10_000 }).toBe(true);
    await page.waitForTimeout(emoteId === "jomoAltarPray" ? 2200 : 1000);
    const animInfo = await page.evaluate(() => {
      const a = window.worldInteractionProbe.lifecycle.playerRuntime.animation;
      return { state: a.state, tick: a.tick, activeEmote: a.activeEmote?.emote?.id };
    });
    console.info(`JOMO emote ${emoteId} anim:`, JSON.stringify(animInfo));
    expect(animInfo.activeEmote).toBe(emoteId);
    expect(animInfo.tick).toBeGreaterThan(5);
    await page.screenshot({ path: testInfo.outputPath(shotName) });
    await page.evaluate(() => window.worldInteractionProbe.lifecycle.playerRuntime.clearEmote());
  }

  // 2. Hazuki Front Door genkan exit vignette in 3rd-person (AKI_HAKU_KUTU_225D_F + YKC->YKB + fade -> exterior)
  await page.evaluate(() => {
    const l = window.worldInteractionProbe.lifecycle;
    l.resetPlayer(l.vectorFromArray([-14.72, 0, 5.1]), 0, { persist: false });
    const c = l.getController();
    c.setFirstPerson(false);
    c.cameraYaw = 2.65;
    c.cameraPitch = 0.25;
    c.cameraDistance = 3.0;
    c.updateCamera(1);
  });
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    const l = window.worldInteractionProbe.lifecycle;
    const door = l.doorInteractions.entries.find(e => e.root._filename === "S1_JOMO_DR15_016.MT5");
    if (!door) throw new Error("Front door S1_JOMO_DR15_016.MT5 missing");
    const transition = door.root.metadata?.interactiveMapTransition?.transition
      || door.root.getDescendants(false).find(n => n.metadata?.interactiveMapTransition)?.metadata?.interactiveMapTransition?.transition;
    if (!transition) throw new Error("Front door transition missing");
    l.travelTransitions.beginDoor(door, transition);
  });
  await expect.poll(() => page.evaluate(() => window.worldInteractionProbe.emotes.some(e => (e.id === "genkanPutOnShoes" || e.id === "genkanPutOnShoesAllowance") && e.ok)), { timeout: 10_000 }).toBe(true);
  await page.waitForTimeout(1100);
  await page.screenshot({ path: testInfo.outputPath("05-genkan-put-on-shoes.png") });
  await page.waitForFunction(() => window.worldInteractionProbe.lifecycle.worldRuntime.activeWorld.id === "exterior" && window.worldInteractionProbe.lifecycle.worldRuntime.ready, null, { timeout: 30_000 });
  const outdoorFootwearSwap = await page.evaluate(() => window.worldInteractionProbe.footwear.some(f => f.enabled === true && f.world === "interior"));
  expect(outdoorFootwearSwap, "Genkan exit must switch to outdoor footwear before leaving").toBe(true);
  await page.waitForTimeout(500);
  await page.screenshot({ path: testInfo.outputPath("06-exterior-after-genkan-exit.png") });

  // 3. JHD0 Dojo threshold footwear swap (YKB <-> YKC + shoe animations)
  await page.evaluate(() => {
    const l = window.worldInteractionProbe.lifecycle;
    l.resetPlayer(l.vectorFromArray([0.1, 0.2, -22.5]), Math.PI / 2, { persist: false });
    const c = l.getController();
    c.setFirstPerson(false);
    c.cameraYaw = 1.2;
    c.cameraPitch = 0.25;
    c.cameraDistance = 3.2;
  });
  await page.waitForTimeout(300);
  // Step across threshold into dojo indoor bounds (x >= 0.8, y >= 0.45, z in [-27, -17.5])
  await page.evaluate(() => {
    const l = window.worldInteractionProbe.lifecycle;
    l.getController().collider.position.set(1.6, 0.97, -22.5);
    l.getController().actorRoot.position.set(1.6, 0.97, -22.5);
  });
  await expect.poll(() => page.evaluate(() => window.worldInteractionProbe.footwear.some(f => f.enabled === false && f.world === "exterior")), { timeout: 10_000 }).toBe(true);
  await page.waitForTimeout(600);
  await page.screenshot({ path: testInfo.outputPath("07-dojo-threshold-shoes-off.png") });

  // 4. Re-enter Hazuki House front door (fade + genkanTakeOffShoes + YKB->YKC)
  await page.evaluate(() => {
    const l = window.worldInteractionProbe.lifecycle;
    // Walking from the dojo back across the outdoor yard puts shoes back on before entering the house.
    l.playerRuntime.setOutdoorFootwearState({ left: true, right: true });
    const door = l.doorInteractions.entries.find(e => {
      const t = e.root.metadata?.interactiveMapTransition?.transition
        || e.root.getDescendants(false).find(n => n.metadata?.interactiveMapTransition)?.metadata?.interactiveMapTransition?.transition;
      return t?.id === "jhd0-house-door-to-jomo-entry-0";
    });
    if (!door) throw new Error("JHD0 house door missing");
    const t = door.root.metadata?.interactiveMapTransition?.transition
      || door.root.getDescendants(false).find(n => n.metadata?.interactiveMapTransition)?.metadata?.interactiveMapTransition?.transition;
    l.travelTransitions.beginDoor(door, t);
  });
  await page.waitForFunction(() => window.worldInteractionProbe.lifecycle.worldRuntime.activeWorld.id === "interior" && window.worldInteractionProbe.lifecycle.worldRuntime.ready, null, { timeout: 30_000 });
  await expect.poll(() => page.evaluate(() => window.worldInteractionProbe.emotes.some(e => e.id === "genkanTakeOffShoes" && e.ok && e.world === "interior")), { timeout: 10_000 }).toBe(true);
  await page.waitForTimeout(800);
  await page.screenshot({ path: testInfo.outputPath("08-genkan-reentry-take-off-shoes.png") });
  await expect.poll(() => page.evaluate(() => window.worldInteractionProbe.lifecycle.getController().movementLocked), { timeout: 10_000 }).toBe(false);

  // 5. Dobuita: Vending Machine (cold drink + hot coffee, real server yen deduction + 3D drink prop + bin drop)
  await page.evaluate(async () => {
    const l = window.worldInteractionProbe.lifecycle;
    await l.travelToWorld("dobuita");
  });
  await page.waitForFunction(() => window.worldInteractionProbe.lifecycle.worldRuntime.activeWorld.id === "dobuita" && window.worldInteractionProbe.lifecycle.worldRuntime.ready, null, { timeout: 60_000 });
  const beforeVending = await (await page.request.get(`/api/characters/${character.id}/state`)).json();
  const vendingOpen = await page.evaluate(() => {
    const l = window.worldInteractionProbe.lifecycle;
    const vending = l.interactionManager.vending;
    const entry = vending.entries[0];
    if (!entry) return false;
    const pos = entry.root.getAbsolutePosition().clone();
    l.resetPlayer(l.vectorFromArray([pos.x, 0, pos.z + 1.4]), Math.PI, { persist: false });
    const c = l.getController();
    c.setFirstPerson(false);
    c.cameraYaw = 0.8;
    c.cameraPitch = 0.22;
    c.cameraDistance = 3.2;
    c.updateCamera(1);
    return vending.open(entry);
  });
  expect(vendingOpen, "Dobuita vending machine should open chooser").toBe(true);
  await expect(page.locator("#vending-overlay")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("09-dobuita-vending-menu.png") });
  await page.locator("#vending-options button").first().click();
  await expect.poll(() => page.evaluate(() => window.worldInteractionProbe.emotes.some(e => (e.id === "vendingDrink" || e.id === "vendingCoffee") && e.ok)), { timeout: 25_000 }).toBe(true);
  await page.waitForTimeout(2500);
  await page.screenshot({ path: testInfo.outputPath("10-dobuita-vending-drinking.png") });
  await expect.poll(() => page.evaluate(() => window.worldInteractionProbe.lifecycle.interactionManager.vending.animating), { timeout: 75_000 }).toBe(false);
  await page.screenshot({ path: testInfo.outputPath("10b-dobuita-vending-finished.png") });
  const afterVending = await (await page.request.get(`/api/characters/${character.id}/state`)).json();
  expect(afterVending.character.yen).toBe(beforeVending.character.yen - 100);

  // 6. Dobuita: Capsule Machine GCH0 live server purchase + crank animation + 3D toy inspection + Collection
  const gachaTriggered = await page.evaluate(() => {
    const l = window.worldInteractionProbe.lifecycle;
    const machine = l.dobuitaInteractionProps.gachaMachines.find(m => m.definition.machineTag === "GCH0");
    if (!machine) return { error: "GCH0 missing" };
    const pos = machine.lowDetailRoot.getAbsolutePosition().clone();
    pos.z -= 1.8;
    l.resetPlayer(pos, 0, { persist: false });
    const c = l.getController();
    c.setFirstPerson(false);
    c.cameraYaw = 3.8;
    c.cameraPitch = 0.25;
    c.cameraDistance = 3.6;
    c.updateCamera(1);
    const inspectable = machine.lowDetailRoot.metadata?.interactiveInspectable
      || machine.highDetailRoot.metadata?.interactiveInspectable;
    if (!inspectable) return { error: "GCH0 inspectable metadata missing" };
    l.interactionManager.inspectables.inspect(inspectable);
    return { ok: true, tag: inspectable.objectTag };
  });
  expect(gachaTriggered.ok, JSON.stringify(gachaTriggered)).toBe(true);
  await expect.poll(() => page.evaluate(() => window.worldInteractionProbe.lifecycle.playerRuntime.animation.activeEmote?.emote?.id), { timeout: 25_000 }).toBe("dobuitaGacha");
  await page.waitForTimeout(2000);
  await page.screenshot({ path: testInfo.outputPath("11-dobuita-capsule-machine.png") });
  await page.waitForFunction(() => window.worldInteractionProbe.lifecycle.interactionManager.inspectables.inspection.session?.active, null, { timeout: 45_000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: testInfo.outputPath("12-dobuita-capsule-toy-inspection.png") });
  await page.keyboard.press("KeyX");
  await expect.poll(() => page.evaluate(() => window.worldInteractionProbe.lifecycle.interactionManager.inspectables.busy), { timeout: 15_000 }).toBe(false);
  const afterCapsule = await (await page.request.get(`/api/characters/${character.id}/state`)).json();
  expect(afterCapsule.character.yen).toBe(afterVending.character.yen - 100);
  expect(afterCapsule.inventory.some(item => item.category === "capsule_toy")).toBe(true);

  // 7. Dobuita: Tomato Convenience Store (DCBN) interior entry + exit fade
  await page.evaluate(() => {
    const l = window.worldInteractionProbe.lifecycle;
    const door = l.doorInteractions.entries.find(e => {
      const t = e.root.metadata?.interactiveMapTransition?.transition
        || e.root.getDescendants(false).find(n => n.metadata?.interactiveMapTransition)?.metadata?.interactiveMapTransition?.transition;
      return t?.destination?.worldId === "tomato-store" || t?.destination?.area === "DCBN";
    });
    if (!door) throw new Error("Tomato store door not found in Dobuita");
    const t = door.root.metadata?.interactiveMapTransition?.transition
      || door.root.getDescendants(false).find(n => n.metadata?.interactiveMapTransition)?.metadata?.interactiveMapTransition?.transition;
    l.travelTransitions.beginDoor(door, t);
  });
  await page.waitForFunction(() => window.worldInteractionProbe.lifecycle.worldRuntime.activeWorld.nativeArea === "DCBN" && window.worldInteractionProbe.lifecycle.worldRuntime.ready, null, { timeout: 45_000 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: testInfo.outputPath("13-tomato-convenience-store.png") });

  expect(errors).toEqual([]);
});
