import { expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";

const SHENMUE2_BOUNDARY_TRANSITIONS = (() => {
  const raw = JSON.parse(
    readFileSync(new URL("../../play/data/shenmue2-boundary-transitions.json", import.meta.url), "utf8"),
  );
  return Array.isArray(raw) ? raw : (raw.transitions || []);
})();

// Matches ScriptEventDialoguePresenter.js CHALLENGE_KEYS:
// A -> Enter, B -> Shift, X -> J (physical KeyX is cancel), Arrows -> Arrow*.
export const QTE_KEY_MAP = Object.freeze({
  A: "Enter",
  B: "Shift",
  X: "KeyJ",
  Left: "ArrowLeft",
  Right: "ArrowRight",
  Up: "ArrowUp",
  Down: "ArrowDown",
});

function matchesPattern(text, pattern) {
  if (pattern instanceof RegExp) return pattern.test(text);
  return text.includes(String(pattern));
}

async function waitForQtePromptVisible(page, timeout) {
  const overlay = page.locator(
    '#dialogue-overlay[data-presentation="qte"], #dialogue-overlay[data-presentation="challenge"]',
  );
  const qteButton = page.locator("#dialogue-options button[data-challenge-button]:visible");
  const fallbackButton = page.locator("#dialogue-options button:visible");

  await expect.poll(
    async () => {
      const overlayVisible = await overlay.first().isVisible().catch(() => false);
      const qteCount = await qteButton.count().catch(() => 0);
      if (qteCount > 0) return true;
      if (overlayVisible) {
        return (await fallbackButton.count().catch(() => 0)) > 0;
      }
      return false;
    },
    { timeout, message: "Expected QTE prompt overlay and visible QTE button" },
  ).toBe(true);
}

/**
 * Plays a Story QTE using 100% real keyboard inputs.
 * Optionally tests the failure + "Try again" retry flow before succeeding.
 */
export async function playStoryQte(
  page,
  { buttons, testRetryFirst = false, screenshotPath = null, timeout = 30_000 },
) {
  if (!Array.isArray(buttons) || buttons.length === 0) {
    throw new Error("playStoryQte requires a non-empty buttons array");
  }
  for (const code of buttons) {
    if (!QTE_KEY_MAP[code]) {
      throw new Error(`Unsupported QTE button code: ${code}`);
    }
  }

  await waitForQtePromptVisible(page, timeout);

  if (testRetryFirst) {
    const wrongCode = buttons[0] === "Up" ? "Down" : "Up";
    await page.keyboard.press(QTE_KEY_MAP[wrongCode]);

    const tryAgainButton = page
      .locator("#dialogue-options button:visible")
      .filter({ hasText: /^Try again$/i })
      .first();
    await expect(tryAgainButton).toBeVisible({ timeout });
    await tryAgainButton.click();

    await waitForQtePromptVisible(page, timeout);
  }

  if (screenshotPath) {
    await page.screenshot({ path: screenshotPath });
  }

  const sourceText = page.locator("#dialogue-source");
  for (let i = 0; i < buttons.length; i++) {
    const code = buttons[i];
    const key = QTE_KEY_MAP[code];
    const stepButton = page.locator(
      `#dialogue-options button[data-challenge-button="${code}"]:visible`,
    );

    if (buttons.length > 1) {
      const expectedDots = Array.from(
        { length: buttons.length },
        (_, idx) => (idx < i ? "●" : idx === i ? "◉" : "○"),
      ).join(" ");
      await expect(sourceText).toHaveText(
        new RegExp(`(${i + 1} / ${buttons.length}|${expectedDots})`),
        { timeout },
      );
    }
    await expect(stepButton.first()).toBeVisible({ timeout });
    await page.keyboard.press(key);
  }

  await expect(
    page.locator("#dialogue-options button[data-challenge-button]:visible"),
  ).toHaveCount(0, { timeout });
}

/**
 * Advances preceding Yarn dialogue lines with Space until a visible option in
 * `#dialogue-options` matches `optionPattern`, then clicks it.
 */
export async function chooseStoryDialogueOption(
  page,
  optionPattern,
  { screenshotPath = null, timeout = 30_000 } = {},
) {
  const deadline = Date.now() + timeout;
  const matchingOption = page
    .locator("#dialogue-options button:visible")
    .filter({ hasText: optionPattern })
    .first();
  const dialogueLineOverlay = page.locator(
    '#dialogue-overlay[data-presentation="dialogue"]:visible',
  );
  const visibleOptions = page.locator("#dialogue-options button:visible");

  while (Date.now() < deadline) {
    if (await matchingOption.isVisible().catch(() => false)) {
      const label = (await matchingOption.textContent())?.trim() || "";
      if (screenshotPath) {
        await page.screenshot({ path: screenshotPath });
      }
      await matchingOption.click();
      // Advance any single-speaker reply line emitted by the chosen branch before settlement.
      for (let i = 0; i < 6; i += 1) {
        await page.waitForTimeout(250);
        const onReply = await dialogueLineOverlay.isVisible().catch(() => false);
        const opts = await visibleOptions.count().catch(() => 0);
        if (onReply && opts === 0) {
          await page.keyboard.press("Space");
        } else {
          break;
        }
      }
      return label;
    }

    const onDialogueLine = await dialogueLineOverlay.isVisible().catch(() => false);
    const optionCount = await visibleOptions.count().catch(() => 0);
    if (onDialogueLine && optionCount === 0) {
      await page.keyboard.press("Space");
    }

    await page.waitForTimeout(250);
  }

  throw new Error(
    `Timed out after ${timeout}ms waiting for dialogue option matching ${String(optionPattern)}`,
  );
}

/**
 * Plays a Shenmue II Story combat encounter using 100% real keyboard inputs
 * (never overriding health, AI, or outcomes).
 */
export async function fightS2StoryEncounter(
  page,
  testInfo = null,
  { artifactPrefix = "s2-fight", screenshotPath = null, timeout = 60_000, maxAttempts = 3 } = {},
) {
  let lastResult = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    lastResult = await runSingleS2CombatAttempt(page, testInfo, {
      artifactPrefix,
      screenshotPath: attempt === 1 ? screenshotPath : null,
      timeout,
    });
    if (lastResult.outcome === "success") {
      return lastResult;
    }
    if (attempt < maxAttempts) {
      const retryBtn = page.locator("#dialogue-options button:visible").first();
      if (await retryBtn.isVisible({ timeout: 5_000 }).catch(() => false)) {
        await retryBtn.click();
      }
    }
  }
  expect(lastResult?.outcome, `${artifactPrefix} combat outcome should be success`).toBe("success");
  return lastResult;
}

async function runSingleS2CombatAttempt(
  page,
  testInfo = null,
  { artifactPrefix = "s2-fight", screenshotPath = null, timeout = 60_000 } = {},
) {
  await page.waitForFunction(
    () => {
      const p = window.storyProbe;
      if ((p?.sceneErrors?.length ?? 0) > 0 || (p?.errors?.length ?? 0) > 0) return true;
      const active = p?.combatRuntime?.active;
      return Boolean(
        active?.encounter
        && active.prepared
        && (active.serverView?.ready === true || active.view?.ready === true)
        && active.intro === 0,
      );
    },
    null,
    { timeout },
  );
  expect(await page.evaluate(() => window.storyProbe?.sceneErrors ?? [])).toEqual([]);
  expect(await page.evaluate(() => window.storyProbe?.errors ?? [])).toEqual([]);

  await page.locator("#renderCanvas").focus();

  if (screenshotPath) {
    await page.screenshot({ path: screenshotPath });
  }

  // Passive read-only observer for fight events and final outcome before finish() clears active.
  await page.evaluate(() => {
    const r = window.storyProbe.combatRuntime;
    window.storyProbe.fightEvents = [];
    window.storyProbe.lastS2CombatOutcome = null;

    const e = r?.encounter;
    if (e && !e.__s2Observed) {
      const origUpdate = e.update.bind(e);
      e.__s2Observed = true;
      e.update = (dt) => {
        const events = origUpdate(dt);
        window.storyProbe.fightEvents.push(
          ...events.map((event) => ({ at: performance.now(), ...event })),
        );
        return events;
      };
    }

    if (r && !r.__s2FinishObserved) {
      const origFinish = r.finish.bind(r);
      r.__s2FinishObserved = true;
      r.finish = (transaction) => {
        if (r.active?.outcome) {
          window.storyProbe.lastS2CombatOutcome = r.active.outcome;
        }
        return origFinish(transaction);
      };
    }
  });

  const held = new Set();
  const keys = async (next) => {
    for (const key of held) {
      if (!next.includes(key)) {
        await page.keyboard.up(key);
        held.delete(key);
      }
    }
    for (const key of next) {
      if (!held.has(key)) {
        await page.keyboard.down(key);
        held.add(key);
      }
    }
  };

  let escape = null;
  let observedOutcome = null;
  const samples = [];

  try {
    for (let step = 0; step < 1600; step++) {
      const state = await page.evaluate(() => {
        const r = window.storyProbe.combatRuntime;
        const active = r?.active;
        const e = r?.encounter;
        if (!active || !e) {
          return { done: true, outcome: window.storyProbe.lastS2CombatOutcome ?? null };
        }
        if (active.outcome) {
          window.storyProbe.lastS2CombatOutcome = active.outcome;
          return { done: true, outcome: active.outcome };
        }
        if (active.intro > 0 || active.waveDelay !== null) {
          return { waiting: true, b: active.input.getBindings() };
        }
        if (e.enemiesDefeated) {
          return { waiting: true, b: active.input.getBindings() };
        }
        const position = (actor) => {
          const p = actor.position();
          return { x: p.x, z: p.z };
        };
        return {
          done: false,
          waiting: false,
          p: position(e.playerActor),
          target: position(e.enemyActor),
          yaw: e.playerTargetYaw(),
          locked: e.playerMovementLocked,
          bounds: active.definition.bounds,
          b: active.input.getBindings(),
          health: e.player.health,
          opponents: e.opponents.map((o) => ({ id: o.id, hp: o.combatant.health })),
          enemies: e.opponents
            .filter((o) => !o.combatant.defeated)
            .map((o) => position(o.actor)),
        };
      });

      if (state.done) {
        observedOutcome = state.outcome;
        break;
      }
      if (state.waiting) {
        await keys([state.b.guard]);
        await page.waitForTimeout(80);
        continue;
      }

      const { p, target, yaw, locked, bounds: b, b: key, enemies } = state;
      expect(
        [p.x, p.z, target.x, target.z, yaw].every(Number.isFinite),
        "combat probe coordinates",
      ).toBe(true);

      if (step % 12 === 0) samples.push({ step, ...state, escape });
      if (locked) {
        await keys([key.guard]);
        await page.waitForTimeout(80);
        continue;
      }

      const distance = Math.hypot(p.x - target.x, p.z - target.z);
      const nearest = enemies.length
        ? Math.min(...enemies.map((en) => Math.hypot(p.x - en.x, p.z - en.z)))
        : Infinity;

      if (escape && Math.hypot(p.x - escape.x, p.z - escape.z) < 0.8) escape = null;
      if (!escape && (step === 0 || (state.health < 30 && nearest < 1))) {
        const candidates = [b.minX + 1, b.maxX - 1].flatMap((x) =>
          [b.minZ + 1, b.maxZ - 1].map((z) => ({ x, z })),
        );
        escape = candidates.sort((a, c) => {
          const score = (q) =>
            Math.min(...enemies.map((en) => Math.hypot(q.x - en.x, q.z - en.z)))
            - 0.1 * Math.hypot(q.x - p.x, q.z - p.z);
          return score(c) - score(a);
        })[0];
      }

      if (!escape && distance <= 1.6) {
        await keys([]);
        if (distance < 1) {
          await page.keyboard.press(key.down);
          await page.keyboard.press(key.leg);
        } else {
          await page.keyboard.press(key.up);
          await page.keyboard.press(key.up);
          await page.keyboard.press(key.hand);
        }
        await keys([key.guard]);
        await page.waitForTimeout(120);
        continue;
      }

      const aim = escape || target;
      const dx = aim.x - p.x;
      const dz = aim.z - p.z;
      const length = Math.max(0.01, Math.hypot(dx, dz));
      const x = dx / length;
      const z = dz / length;
      const forward = Math.sin(yaw) * x + Math.cos(yaw) * z;
      const right = Math.cos(yaw) * x - Math.sin(yaw) * z;

      await keys([
        key.guard,
        ...(escape ? [key.run] : []),
        Math.abs(forward) > 0.25 ? (forward > 0 ? key.up : key.down) : null,
        Math.abs(right) > 0.25 ? (right > 0 ? key.right : key.left) : null,
      ].filter(Boolean));
      await page.waitForTimeout(80);
    }
  } finally {
    await keys([]);
    if (testInfo) {
      await writeFile(
        testInfo.outputPath(`${artifactPrefix}-keyboard-samples.json`),
        JSON.stringify(samples),
      );
      const events = await page.evaluate(() => window.storyProbe?.fightEvents ?? []).catch(() => []);
      await writeFile(
        testInfo.outputPath(`${artifactPrefix}-keyboard-events.json`),
        JSON.stringify(events),
      );
    }
  }

  await page.waitForFunction(
    () => !window.storyProbe?.combatRuntime?.active,
    null,
    { timeout: 30_000 },
  );

  const finalOutcome = observedOutcome
    ?? (await page.evaluate(() => window.storyProbe?.lastS2CombatOutcome ?? null));
  return { outcome: finalOutcome, samples: samples.length };
}

/**
 * Verifies real keyboard movement in an active Shenmue II world and optionally
 * opens the real Notebook UI to assert an entry matching `checkNotebookText`.
 */
export async function verifyS2InWorldExploration(
  page,
  { walkMs = 700, checkNotebookText = null, checkFootsteps = true, screenshotPath = null } = {},
) {
  await page.locator("#renderCanvas").focus();

  const readPlayerPos = () => page.evaluate(() => {
    const c = window.storyProbe?.lifecycle?.getController?.();
    const pos = c?.collider?.position || c?.actorRoot?.position;
    if (!pos) return null;
    return { x: pos.x, y: pos.y, z: pos.z };
  });

  const start = await readPlayerPos();
  expect(start, "Player controller position should be readable before walking").toBeTruthy();

  await page.keyboard.down("KeyW");
  try {
    await page.waitForTimeout(walkMs);
  } finally {
    await page.keyboard.up("KeyW");
  }

  const end = await readPlayerPos();
  expect(end, "Player controller position should be readable after walking").toBeTruthy();

  const distance = Math.hypot(end.x - start.x, end.z - start.z);
  expect(distance, `Expected real KeyW walk for ${walkMs}ms to move > 0.3m`).toBeGreaterThan(0.3);

  expect(await page.evaluate(() => window.storyProbe?.sceneErrors ?? [])).toEqual([]);
  expect(await page.evaluate(() => window.storyProbe?.errors ?? [])).toEqual([]);

  if (checkFootsteps) {
    // Verify movement completed without throwing footstep/audio runtime errors.
    const footstepErrors = await page.evaluate(() =>
      (window.storyProbe?.errors ?? []).filter((msg) => /footstep/i.test(String(msg))),
    );
    expect(footstepErrors).toEqual([]);
  }

  let matchedNotebookPage = null;

  if (checkNotebookText) {
    await page.locator("#journal-button").click();
    const journalOverlay = page.locator("#journal-overlay");
    await expect(journalOverlay).toBeVisible({ timeout: 10_000 });

    const pageCopy = page.locator("#journal-page-copy");
    const pageNumber = page.locator("#journal-page-number");
    const nextButton = page.locator("#journal-next");
    const prevButton = page.locator("#journal-previous");

    const readCurrentPage = async () => ({
      text: (await pageCopy.textContent())?.trim() || "",
      number: (await pageNumber.textContent())?.trim() || "",
    });

    const seenPages = new Set();
    let current = await readCurrentPage();
    seenPages.add(current.number);
    if (matchesPattern(current.text, checkNotebookText)) {
      matchedNotebookPage = current;
    }

    // Scan forward through remaining pages (Shenmue II entries append at the end).
    while (!matchedNotebookPage && (await nextButton.isEnabled().catch(() => false))) {
      await nextButton.click();
      await page.waitForTimeout(60);
      current = await readCurrentPage();
      if (seenPages.has(current.number)) break;
      seenPages.add(current.number);
      if (matchesPattern(current.text, checkNotebookText)) {
        matchedNotebookPage = current;
      }
    }

    // If the notebook remembered a later page, scan backward as well.
    while (!matchedNotebookPage && (await prevButton.isEnabled().catch(() => false))) {
      await prevButton.click();
      await page.waitForTimeout(60);
      current = await readCurrentPage();
      if (matchesPattern(current.text, checkNotebookText)) {
        matchedNotebookPage = current;
      }
    }

    expect(
      matchedNotebookPage,
      `Expected Notebook to contain text matching ${String(checkNotebookText)}`,
    ).toBeTruthy();

    if (screenshotPath) {
      await page.screenshot({ path: screenshotPath });
    }

    await page.locator("#journal-close").click();
    await expect(journalOverlay).toBeHidden({ timeout: 10_000 });
  } else if (screenshotPath) {
    await page.screenshot({ path: screenshotPath });
  }

  return { distance, start, end, matchedNotebookPage };
}

/**
 * Verifies that at least one native door is registered and bound in
 * `window.storyProbe.lifecycle.doorInteractions.entries` for the active world.
 */
export async function verifyS2NativeDoorInteraction(page) {
  const result = await page.evaluate(() => {
    const lifecycle = window.storyProbe?.lifecycle;
    const worldId = lifecycle?.worldRuntime?.activeWorld?.id ?? null;
    const rawEntries = lifecycle?.doorInteractions?.entries ?? [];
    const doors = rawEntries.map((entry) => {
      const root = entry?.root ?? null;
      const hasTransitionMetadata = Boolean(
        root?.metadata?.interactiveMapTransition
        || root?.getDescendants?.(false)?.some(
          (node) => node?.metadata?.interactiveMapTransition || node?.metadata?.interactiveDoor === entry,
        ),
      );
      return {
        type: entry?.type ?? null,
        filename: root?._filename ?? null,
        hasRoot: Boolean(root),
        bound: Boolean(root && (entry?.type?.startsWith("shenmue2-") || hasTransitionMetadata)),
      };
    });
    return {
      worldId,
      count: doors.length,
      boundCount: doors.filter((d) => d.bound).length,
      doors,
    };
  });

  expect(
    result.count,
    `Expected at least one native door registered in ${result.worldId || "active world"}`,
  ).toBeGreaterThan(0);
  expect(
    result.boundCount,
    `Expected at least one native door bound in ${result.worldId || "active world"}`,
  ).toBeGreaterThan(0);

  return result;
}

/**
 * Walks Ryo on foot across one or more Shenmue II districts using real
 * keyboard movement (`KeyW` + optional `ShiftLeft` sprint), real boundary
 * crossings, and real mouse clicks on doorway/native-door interactions.
 */
export async function walkThroughShenmue2Route(page, { legs, sprint = true, timeoutPerLeg = 90_000 }) {
  const summaries = [];

  for (const leg of legs) {
    const {
      fromWorld,
      targetWorld,
      transitionId,
      activation,
      approach,
      portalMid,
      label = `${fromWorld} -> ${targetWorld}`,
    } = leg;

    await page.waitForFunction(
      (expectedWorld) => {
        const wr = window.storyProbe?.lifecycle?.worldRuntime;
        return Boolean(wr?.ready && wr.activeWorld?.id === expectedWorld);
      },
      fromWorld,
      { timeout: timeoutPerLeg },
    );

    // Wait for movement to be unlocked before starting the walk.
    await expect.poll(
      () => page.evaluate(() => {
        const l = window.storyProbe?.lifecycle;
        return Boolean(l?.worldRuntime?.ready && l?.getController?.()?.movementLocked === false);
      }),
      { timeout: 30_000 },
    ).toBe(true);

    // Collect other crossing portals in `fromWorld` so A* never accidentally
    // brushes a sibling district exit (like the return portal behind spawn).
    const avoidPortals = [];
    for (const t of SHENMUE2_BOUNDARY_TRANSITIONS) {
      if (t?.source?.worldId !== fromWorld) continue;
      if (t.activation !== "crossing" || t.id === transitionId) continue;
      const shape = t.source?.shape;
      if (shape?.kind !== "directional-portal" || !Array.isArray(shape.left) || !Array.isArray(shape.right)) continue;
      const padEdge = Number(shape.edgePadding) || 1.5;
      const dx = shape.right[0] - shape.left[0];
      const dz = shape.right[2] - shape.left[2];
      const len = Math.hypot(dx, dz) || 1;
      const ux = (dx / len) * padEdge;
      const uz = (dz / len) * padEdge;
      const approachPt = Array.isArray(shape.approach) ? shape.approach : null;
      avoidPortals.push([
        shape.left[0] - ux,
        shape.left[2] - uz,
        shape.right[0] + ux,
        shape.right[2] + uz,
        approachPt ? approachPt[0] : NaN,
        approachPt ? approachPt[2] : NaN,
      ]);
    }

    // Plan a collision-free street path using the world's exact 2D FLDD
    // blocking wall segments (`nativeCollisionSegments`) plus sibling crossing
    // portals to avoid, and 3D ground elevation checks for stairs/ledges.
    const plan = await page.evaluate(({ goalApproach, gridStep, extraBlockers }) => {
      const l = window.storyProbe.lifecycle;
      const scene = l.scene;
      const c = l.getController();
      const pos = c.collider.position;
      const start = [pos.x, pos.y, pos.z];
      const distDirect = Math.hypot(goalApproach[0] - start[0], goalApproach[2] - start[2]);
      if (distDirect <= 4) {
        return { start, waypoints: [[goalApproach[0], goalApproach[2]]], method: "direct-close", segCount: 0 };
      }

      const rawSegments = [];
      for (const mesh of scene.meshes) {
        if (mesh?.metadata?.nativeCollisionBehavior !== "blocking") continue;
        const segs = mesh.metadata.nativeCollisionSegments;
        if (!Array.isArray(segs)) continue;
        for (const seg of segs) {
          if (Array.isArray(seg) && seg.length === 2) {
            rawSegments.push([seg[0][0], seg[0][1], seg[1][0], seg[1][1]]);
          }
        }
      }

      if (rawSegments.length === 0) {
        return { start, waypoints: [[goalApproach[0], goalApproach[2]]], method: "no-segments", segCount: 0 };
      }

      const pad = 48;
      const minX = Math.floor((Math.min(start[0], goalApproach[0]) - pad) / gridStep) * gridStep;
      const maxX = Math.ceil((Math.max(start[0], goalApproach[0]) + pad) / gridStep) * gridStep;
      const minZ = Math.floor((Math.min(start[2], goalApproach[2]) - pad) / gridStep) * gridStep;
      const maxZ = Math.ceil((Math.max(start[2], goalApproach[2]) + pad) / gridStep) * gridStep;
      const nx = Math.max(1, Math.round((maxX - minX) / gridStep) + 1);
      const nz = Math.max(1, Math.round((maxZ - minZ) / gridStep) + 1);

      // Filter segments to the search bounding box for fast intersection checks.
      const segments = rawSegments.filter(([ax, az, bx, bz]) => (
        Math.max(ax, bx) >= minX - 2 && Math.min(ax, bx) <= maxX + 2
        && Math.max(az, bz) >= minZ - 2 && Math.min(az, bz) <= maxZ + 2
      ));
      const portalSegments = (extraBlockers || []).filter(([ax, az, bx, bz]) => (
        Math.max(ax, bx) >= minX - 2 && Math.min(ax, bx) <= maxX + 2
        && Math.max(az, bz) >= minZ - 2 && Math.min(az, bz) <= maxZ + 2
      ));

      const ccw = (ax, az, bx, bz, cx, cz) => (cz - az) * (bx - ax) > (bz - az) * (cx - ax);
      const segsIntersect = (ax, az, bx, bz, cx, cz, dx, dz) => (
        ccw(ax, az, cx, cz, dx, dz) !== ccw(bx, bz, cx, cz, dx, dz)
        && ccw(ax, az, bx, bz, cx, cz) !== ccw(ax, az, bx, bz, dx, dz)
      );
      const pointToSegDistSq = (px, pz, ax, az, bx, bz) => {
        const vx = bx - ax;
        const vz = bz - az;
        const l2 = vx * vx + vz * vz;
        if (l2 < 1e-8) return (px - ax) ** 2 + (pz - az) ** 2;
        const t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / l2));
        const projX = ax + t * vx;
        const projZ = az + t * vz;
        return (px - projX) ** 2 + (pz - projZ) ** 2;
      };

      const cellBlocked = new Uint8Array(nx * nz);
      const cellPenalty = new Float32Array(nx * nz);
      const idx = (ix, iz) => iz * nx + ix;
      const runAstar = (clearanceRadius) => {
        cellBlocked.fill(0);
        cellPenalty.fill(0);
        const clearanceSq = clearanceRadius * clearanceRadius;
        const softSq = (clearanceRadius + 1.5) * (clearanceRadius + 1.5);
        const searchPad = clearanceRadius + 1.6;

        // Mark cells too close to a wall segment as blocked, and add a soft
        // penalty near walls so A* strongly prefers the center of streets & stairs.
        for (const [ax, az, bx, bz] of segments) {
          const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - searchPad - minX) / gridStep));
          const i1 = Math.min(nx - 1, Math.ceil((Math.max(ax, bx) + searchPad - minX) / gridStep));
          const j0 = Math.max(0, Math.floor((Math.min(az, bz) - searchPad - minZ) / gridStep));
          const j1 = Math.min(nz - 1, Math.ceil((Math.max(az, bz) + searchPad - minZ) / gridStep));
          for (let iz = j0; iz <= j1; iz++) {
            const pz = minZ + iz * gridStep;
            for (let ix = i0; ix <= i1; ix++) {
              const px = minX + ix * gridStep;
              const dSq = pointToSegDistSq(px, pz, ax, az, bx, bz);
              const id = idx(ix, iz);
              if (dSq < clearanceSq) {
                cellBlocked[id] = 1;
              } else if (dSq < softSq) {
                const p = 1.5 * (1 - Math.sqrt(dSq) / (clearanceRadius + 1.5));
                if (p > cellPenalty[id]) cellPenalty[id] = p;
              }
            }
          }
        }

        // Add a soft avoidance penalty near sibling crossing portals (without
        // hard-blocking cells near spawn) so A* steers cleanly away from them.
        const portalSoftRadius = 2.2;
        const portalSoftSq = portalSoftRadius * portalSoftRadius;
        for (const [ax, az, bx, bz] of portalSegments) {
          const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - portalSoftRadius - minX) / gridStep));
          const i1 = Math.min(nx - 1, Math.ceil((Math.max(ax, bx) + portalSoftRadius - minX) / gridStep));
          const j0 = Math.max(0, Math.floor((Math.min(az, bz) - portalSoftRadius - minZ) / gridStep));
          const j1 = Math.min(nz - 1, Math.ceil((Math.max(az, bz) + portalSoftRadius - minZ) / gridStep));
          for (let iz = j0; iz <= j1; iz++) {
            const pz = minZ + iz * gridStep;
            for (let ix = i0; ix <= i1; ix++) {
              const px = minX + ix * gridStep;
              const dSq = pointToSegDistSq(px, pz, ax, az, bx, bz);
              if (dSq < portalSoftSq) {
                const p = 6.0 * (1 - Math.sqrt(dSq) / portalSoftRadius);
                const id = idx(ix, iz);
                if (p > cellPenalty[id]) cellPenalty[id] = p;
              }
            }
          }
        }

        const toCell = (wx, wz) => [
          Math.max(0, Math.min(nx - 1, Math.round((wx - minX) / gridStep))),
          Math.max(0, Math.min(nz - 1, Math.round((wz - minZ) / gridStep))),
        ];
        const [sx, sz] = toCell(start[0], start[2]);
        const [gx, gz] = toCell(goalApproach[0], goalApproach[2]);
        const startId = idx(sx, sz);
        const goalId = idx(gx, gz);
        cellBlocked[startId] = 0;
        cellBlocked[goalId] = 0;

        const edgeCrossesWall = (x1, z1, x2, z2) => {
          const loX = Math.min(x1, x2);
          const hiX = Math.max(x1, x2);
          const loZ = Math.min(z1, z2);
          const hiZ = Math.max(z1, z2);
          for (const [ax, az, bx, bz] of segments) {
            if (Math.max(ax, bx) < loX || Math.min(ax, bx) > hiX) continue;
            if (Math.max(az, bz) < loZ || Math.min(az, bz) > hiZ) continue;
            if (segsIntersect(x1, z1, x2, z2, ax, az, bx, bz)) return true;
          }
          for (const [ax, az, bx, bz, apx, apz] of portalSegments) {
            if (Math.max(ax, bx) < loX || Math.min(ax, bx) > hiX) continue;
            if (Math.max(az, bz) < loZ || Math.min(az, bz) > hiZ) continue;
            if (!segsIntersect(x1, z1, x2, z2, ax, az, bx, bz)) continue;
            if (Number.isFinite(apx) && Number.isFinite(apz)) {
              const apSide = (bx - ax) * (apz - az) - (bz - az) * (apx - ax);
              const startSide = (bx - ax) * (z1 - az) - (bz - az) * (x1 - ax);
              // Directional portals only trigger when crossing FROM the approach side.
              if (Math.sign(startSide) !== Math.sign(apSide)) continue;
            }
            return true;
          }
          return false;
        };

        const gScore = new Float32Array(nx * nz);
        gScore.fill(Infinity);
        const cellY = new Float32Array(nx * nz);
        cellY.fill(NaN);
        const parent = new Int32Array(nx * nz);
        parent.fill(-1);
        const closed = new Uint8Array(nx * nz);
        gScore[startId] = 0;
        const canSampleTerrain = typeof c?.sampleTerrain === "function";
        const startGround = canSampleTerrain ? c.sampleTerrain(start[0], start[2], start[1]) : null;
        cellY[startId] = Number.isFinite(startGround?.height) ? startGround.height : start[1];

        const sampleStepEndY = (x1, z1, y1, x2, z2, stepDist, isGoal) => {
          if (!canSampleTerrain) return y1;
          const subSteps = 4;
          const ds = stepDist / subSteps;
          const maxSubDelta = ds * 0.95 + 0.16;
          let cy = y1;
          for (let s = 1; s <= subSteps; s++) {
            const t = s / subSteps;
            const px = x1 + (x2 - x1) * t;
            const pz = z1 + (z2 - z1) * t;
            const hit = c.sampleTerrain(px, pz, cy + 0.18);
            if (!hit || !Number.isFinite(hit.height)) {
              return (isGoal && s === subSteps) ? cy : NaN;
            }
            if (Math.abs(hit.height - cy) > maxSubDelta) return NaN;
            cy = hit.height;
          }
          return cy;
        };

        const heap = [[startId, Math.hypot(gx - sx, gz - sz)]];
        const pushHeap = (item) => {
          heap.push(item);
          let i = heap.length - 1;
          while (i > 0) {
            const p = (i - 1) >> 1;
            if (heap[p][1] <= heap[i][1]) break;
            const tmp = heap[p]; heap[p] = heap[i]; heap[i] = tmp;
            i = p;
          }
        };
        const popHeap = () => {
          const top = heap[0];
          const last = heap.pop();
          if (heap.length > 0) {
            heap[0] = last;
            let i = 0;
            while (true) {
              const l = i * 2 + 1;
              const r = l + 1;
              let smallest = i;
              if (l < heap.length && heap[l][1] < heap[smallest][1]) smallest = l;
              if (r < heap.length && heap[r][1] < heap[smallest][1]) smallest = r;
              if (smallest === i) break;
              const tmp = heap[i]; heap[i] = heap[smallest]; heap[smallest] = tmp;
              i = smallest;
            }
          }
          return top;
        };

        const dirs = [
          [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
          [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414],
        ];

        let found = false;
        while (heap.length > 0) {
          const [cur] = popHeap();
          if (closed[cur]) continue;
          closed[cur] = 1;
          if (cur === goalId) {
            found = true;
            break;
          }
          const cx = cur % nx;
          const cz = (cur - cx) / nx;
          const cwx = minX + cx * gridStep;
          const cwz = minZ + cz * gridStep;
          const cwy = cellY[cur];

          for (const [dx, dz, stepCost] of dirs) {
            const nx2 = cx + dx;
            const nz2 = cz + dz;
            if (nx2 < 0 || nx2 >= nx || nz2 < 0 || nz2 >= nz) continue;
            const nid = idx(nx2, nz2);
            if (closed[nid] || cellBlocked[nid]) continue;
            // Prevent diagonal corner-cutting past building corners.
            if (dx !== 0 && dz !== 0 && (cellBlocked[idx(cx + dx, cz)] || cellBlocked[idx(cx, cz + dz)])) continue;

            const nwx = minX + nx2 * gridStep;
            const nwz = minZ + nz2 * gridStep;
            if (edgeCrossesWall(cwx, cwz, nwx, nwz)) continue;

            const endY = sampleStepEndY(cwx, cwz, cwy, nwx, nwz, stepCost * gridStep, nid === goalId);
            if (!Number.isFinite(endY)) continue;

            const tentative = gScore[cur] + stepCost + cellPenalty[nid];
            if (tentative < gScore[nid]) {
              gScore[nid] = tentative;
              cellY[nid] = endY;
              parent[nid] = cur;
              pushHeap([nid, tentative + Math.hypot(gx - nx2, gz - nz2)]);
            }
          }
        }
        return found ? { parent, goalId } : null;
      };

      const solved = runAstar(0.95) || runAstar(0.55);
      if (!solved) {
        return { start, waypoints: [[goalApproach[0], goalApproach[2]]], method: "direct-fallback", segCount: segments.length };
      }

      const raw = [];
      for (let cur = solved.goalId; cur !== -1; cur = solved.parent[cur]) {
        const cx = cur % nx;
        const cz = (cur - cx) / nx;
        raw.push([minX + cx * gridStep, minZ + cz * gridStep]);
      }
      raw.reverse();
      const waypoints = [];
      for (let i = 1; i < raw.length - 1; i++) {
        const prev = raw[i - 1];
        const cur = raw[i];
        const next = raw[i + 1];
        const d1x = Math.sign(cur[0] - prev[0]);
        const d1z = Math.sign(cur[1] - prev[1]);
        const d2x = Math.sign(next[0] - cur[0]);
        const d2z = Math.sign(next[1] - cur[1]);
        if (d1x !== d2x || d1z !== d2z || i % 4 === 0) {
          waypoints.push(cur);
        }
      }
      waypoints.push([goalApproach[0], goalApproach[2]]);
      return { start, waypoints, method: "fldd-astar", segCount: segments.length };
    }, { goalApproach: approach, gridStep: 1.5, extraBlockers: avoidPortals });

    // Build final waypoint list (crossing legs push 4m past the portal line).
    const waypoints = [...plan.waypoints];
    if (activation === "crossing" && Array.isArray(portalMid)) {
      const dx = portalMid[0] - approach[0];
      const dz = portalMid[2] - approach[2];
      const len = Math.hypot(dx, dz) || 1;
      waypoints.push([portalMid[0] + (dx / len) * 4.0, portalMid[2] + (dz / len) * 4.0]);
    }
    console.log(`[S2-WALK-PLAN ${label}]`, JSON.stringify({
      method: plan.method,
      start: plan.start.map(n => Number(n.toFixed(2))),
      waypointCount: waypoints.length,
      firstWaypoints: waypoints.slice(0, 5).map(([x, z]) => [Number(x.toFixed(2)), Number(z.toFixed(2))]),
    }));

    await page.evaluate(() => window.storyProbe.lifecycle.getController().setFirstPerson(true));
    await page.locator("#renderCanvas").focus();
    await page.keyboard.down("KeyW");
    if (sprint) await page.keyboard.down("ShiftLeft");

    let wpIndex = 0;
    let transitioned = false;
    let stallCount = 0;
    let lastPos = plan.start;
    let lastProgressAt = Date.now();
    const legDeadline = Date.now() + timeoutPerLeg;

    try {
      while (Date.now() < legDeadline) {
        const target = waypoints[Math.min(wpIndex, waypoints.length - 1)];
        const state = await page.evaluate(([tx, tz]) => {
          const l = window.storyProbe.lifecycle;
          const wr = l.worldRuntime;
          const activeId = wr?.activeWorld?.id ?? null;
          const c = l.getController();
          const pos = c?.collider?.position;
          if (c && pos && !wr?.switching && !c.movementLocked) {
            c.cameraYaw = Math.atan2(-(tx - pos.x), -(tz - pos.z));
            c.cameraPitch = 0;
            c.updateCamera(1);
          }
          return {
            world: activeId,
            ready: Boolean(wr?.ready),
            switching: Boolean(wr?.switching),
            position: pos ? [pos.x, pos.y, pos.z] : null,
          };
        }, target);

        if (state.world === targetWorld) {
          transitioned = true;
          break;
        }
        if (state.switching) {
          await page.waitForTimeout(120);
          continue;
        }
        if (state.world !== fromWorld) {
          throw new Error(
            `Unexpected world ${state.world} while walking ${label} (expected ${fromWorld} -> ${targetWorld}) `
            + `after lastPos=${JSON.stringify(lastPos)} wp=${wpIndex}/${waypoints.length} target=${JSON.stringify(target)} stalls=${stallCount}`,
          );
        }

        if (state.position) {
          const distToTarget = Math.hypot(state.position[0] - target[0], state.position[2] - target[1]);
          const arrivalRadius = wpIndex === waypoints.length - 1 ? 1.4 : 1.15;
          if (distToTarget <= arrivalRadius) {
            if (wpIndex < waypoints.length - 1) {
              wpIndex++;
              lastProgressAt = Date.now();
            } else if (activation === "interaction") {
              break;
            }
          }

          const moved = Math.hypot(state.position[0] - lastPos[0], state.position[2] - lastPos[2]);
          if (moved >= 0.25) {
            lastPos = state.position;
            lastProgressAt = Date.now();
          } else if (Date.now() - lastProgressAt > 1200) {
            stallCount++;
            console.log(`[S2-WALK-STALL ${label}]`, JSON.stringify({
              stallCount,
              pos: state.position.map(n => Number(n.toFixed(2))),
              wpIndex,
              target: target.map(n => Number(n.toFixed(2))),
            }));
            if (stallCount > 6) {
              throw new Error(
                `Stalled while walking ${label} at ${JSON.stringify(state.position)} toward ${JSON.stringify(target)} (method=${plan.method})`,
              );
            }
            // Release sprint so steep stairs stay within maxStepUp per frame,
            // and nudge laterally away from any sibling crossing portal.
            if (sprint) await page.keyboard.up("ShiftLeft");
            if (stallCount >= 2) {
              let strafeKey = stallCount % 2 === 0 ? "KeyD" : "KeyA";
              // Avoid strafing toward a nearby sibling crossing portal.
              const px = state.position[0];
              const pz = state.position[2];
              const fwdX = target[0] - px;
              const fwdZ = target[1] - pz;
              const fwdLen = Math.hypot(fwdX, fwdZ) || 1;
              const rightX = fwdZ / fwdLen;
              const rightZ = -fwdX / fwdLen;
              for (const [ax, az, bx, bz] of avoidPortals) {
                const mx = (ax + bx) * 0.5;
                const mz = (az + bz) * 0.5;
                if (Math.hypot(mx - px, mz - pz) < 12) {
                  const dotRight = (mx - px) * rightX + (mz - pz) * rightZ;
                  // Portal is to our right -> strafe left (KeyA); portal is to our left -> strafe right (KeyD).
                  strafeKey = dotRight > 0 ? "KeyA" : "KeyD";
                  break;
                }
              }
              await page.keyboard.down(strafeKey);
              await page.waitForTimeout(350);
              await page.keyboard.up(strafeKey);
            } else {
              await page.waitForTimeout(450);
            }
            lastProgressAt = Date.now();
          }
        }
        await page.waitForTimeout(100);
      }
    } finally {
      await page.keyboard.up("KeyW");
      if (sprint) await page.keyboard.up("ShiftLeft");
    }

    if (!transitioned && activation === "interaction") {
      // Aim directly at the interactive door/entrance anchor and click the canvas center.
      const canvasBox = await page.locator("#renderCanvas").boundingBox();
      expect(canvasBox, "Expected #renderCanvas bounding box for doorway click").toBeTruthy();

      const aimed = await page.evaluate(({ tid, fallbackMid }) => {
        const l = window.storyProbe.lifecycle;
        const scene = l.scene;
        const c = l.getController();
        const pos = c.collider.position;

        const matchingMeshes = scene.meshes.filter(
          (m) => m?.metadata?.interactiveMapTransition?.transition?.id === tid && m.isEnabled(),
        );
        let aimPos = null;
        if (matchingMeshes.length > 0) {
          const targetMesh = matchingMeshes[0];
          targetMesh.computeWorldMatrix(true);
          const bb = targetMesh.getBoundingInfo?.()?.boundingBox;
          const center = bb?.centerWorld || targetMesh.getAbsolutePosition?.();
          if (center) aimPos = [center.x, center.y, center.z];
        }
        if (!aimPos && Array.isArray(fallbackMid)) {
          aimPos = [fallbackMid[0], fallbackMid[1] + 1.2, fallbackMid[2]];
        }
        if (aimPos) {
          const dx = aimPos[0] - pos.x;
          const dz = aimPos[2] - pos.z;
          const eyeY = pos.y + 1.5;
          const dy = aimPos[1] - eyeY;
          const horiz = Math.hypot(dx, dz) || 1;
          c.cameraYaw = Math.atan2(-dx, -dz);
          c.cameraPitch = Math.max(-0.5, Math.min(0.5, Math.atan2(dy, horiz)));
          c.updateCamera(1);
        }
        return { matchCount: matchingMeshes.length, aimPos, player: [pos.x, pos.y, pos.z] };
      }, { tid: transitionId, fallbackMid: portalMid });

      expect(aimed.matchCount, `Expected clickable transition mesh for ${transitionId} in ${fromWorld}`).toBeGreaterThan(0);
      await page.waitForTimeout(100);

      const cx = canvasBox.x + canvasBox.width / 2;
      const cy = canvasBox.y + canvasBox.height / 2;
      await page.mouse.click(cx, cy);
    }

    await page.waitForFunction(
      (expectedWorld) => {
        const wr = window.storyProbe?.lifecycle?.worldRuntime;
        return Boolean(wr?.ready && wr.activeWorld?.id === expectedWorld);
      },
      targetWorld,
      { timeout: timeoutPerLeg },
    );

    summaries.push({
      label,
      fromWorld,
      targetWorld,
      transitionId,
      activation,
      method: plan.method,
      waypointCount: waypoints.length,
    });
    console.info(`[S2-WALK ${label}]`, JSON.stringify(summaries[summaries.length - 1]));
  }

  return summaries;
}
