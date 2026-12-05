import assert from "node:assert/strict";
import test from "node:test";

import { AccountSession } from "../play/account/AccountSession.js";
import { notebookPagesForCharacter, OPENING_NOTEBOOK_PAGES } from "../play/config/notebook.js";
import { WorldHud } from "../play/ui/WorldHud.js";
import {
  formatPlayerMoney,
  isShenmue2World,
  selectHudMoney,
  updateGameUi,
  useGameUiStore,
} from "../play/ui/react/gameUiStore.js";

const SHENMUE2_NOTEBOOK_FLAGS = Object.freeze([
  "notebook.s2.hong-kong-arrival",
  "notebook.s2.bag-theft",
  "notebook.s2.bag-recovered",
  "notebook.s2.come-over-guest-house",
  "notebook.s2.yan-tin",
  "notebook.s2.man-mo-temple",
  "notebook.s2.da-yuan",
  "notebook.s2.wude-jianmin",
  "notebook.s2.wude-zhangyu",
  "notebook.s2.wude-zhoushan",
  "notebook.s2.wude-guixiang",
  "notebook.s2.man-mo-chores",
  "notebook.s2.da-yuan-ending",
  "notebook.s2.chawan-sign",
  "notebook.s2.airing-books",
  "notebook.s2.man-mo-bistro",
  "notebook.s2.beverly-hills-wharf",
  "notebook.s2.ren-of-the-heavens",
  "notebook.s2.kowloon-arrival",
  "notebook.s2.kowloon-rens-hideout",
  "notebook.s2.kowloon-yuans-room",
  "notebook.s2.kowloon-yuanda-zhu",
  "notebook.s2.kowloon-yellow-head-rooftop",
  "notebook.s2.guilin-langhuishan",
  "notebook.s2.guilin-path-to-bailu",
  "notebook.s2.guilin-shenhuas-house",
]);

test("isShenmue2World matches only s2-prefixed world IDs", () => {
  assert.equal(isShenmue2World("s2ak00"), true);
  assert.equal(isShenmue2World("s2-wan-chai"), true);
  assert.equal(isShenmue2World("s2"), true);
  assert.equal(isShenmue2World("exterior"), false);
  assert.equal(isShenmue2World("dobuita"), false);
  assert.equal(isShenmue2World("s1-voyage"), false);
  assert.equal(isShenmue2World(null), false);
  assert.equal(isShenmue2World(undefined), false);
});

test("formatPlayerMoney formats HKD and Yen cleanly from numbers or prefixed strings", () => {
  assert.equal(formatPlayerMoney(0, "hkd"), "HK$0");
  assert.equal(formatPlayerMoney(1250, "hkd"), "HK$1,250");
  assert.equal(formatPlayerMoney("HK$3,450", "hkd"), "HK$3,450");
  assert.equal(formatPlayerMoney(500, "yen"), "$500");
  assert.equal(formatPlayerMoney("¥36,502", "yen"), "$36,502");
  assert.equal(formatPlayerMoney("$1,000"), "$1,000");
});

test("AccountSession stores character.hkd alongside yen and switches HUD currency by active world", () => {
  updateGameUi({ worldId: null, yen: "$0", hkd: "HK$0" });
  const account = new AccountSession();
  const hudDom = {
    loadingTime: { textContent: "", dateTime: "" },
    loadingDate: { textContent: "", dateTime: "" },
  };
  const worldHud = new WorldHud(hudDom);

  account.applyWelcome({
    id: 99,
    name: "Ryo",
    level: 5,
    currentHp: 100,
    maxHp: 100,
    yen: 12000,
    hkd: 1450,
  });

  assert.equal(account.character.yen, 12000);
  assert.equal(account.character.hkd, 1450);
  assert.equal(useGameUiStore.getState().yen, "$12,000");
  assert.equal(useGameUiStore.getState().hkd, "HK$1,450");

  // Shenmue I world and Free Roam preserve Yen display
  worldHud.setWorld({ id: "dobuita", label: "Dobuita Street" });
  assert.equal(selectHudMoney(useGameUiStore.getState()), "$12,000");

  worldHud.setWorld({ id: "exterior", label: "Hazuki Residence Grounds" });
  assert.equal(selectHudMoney(useGameUiStore.getState()), "$12,000");

  // Shenmue II world switches to HK$ display
  worldHud.setWorld({ id: "s2ak00", label: "Fortune's Pier" });
  assert.equal(useGameUiStore.getState().worldId, "s2ak00");
  assert.equal(selectHudMoney(useGameUiStore.getState()), "HK$1,450");

  // Yen-only purchase preserves HKD; HKD update reflects immediately in s2 worlds
  account.applyPurchase({ outcome: "purchased", yen: 11900, inventory: [] });
  assert.equal(account.character.hkd, 1450);
  assert.equal(selectHudMoney(useGameUiStore.getState()), "HK$1,450");

  account.applyWelcome({ hkd: 980 }, account.inventory);
  assert.equal(selectHudMoney(useGameUiStore.getState()), "HK$980");

  // Returning to Shenmue I restores Yen display
  worldHud.setWorld({ id: "harbor", label: "New Yokosuka Harbor" });
  assert.equal(selectHudMoney(useGameUiStore.getState()), "$11,900");
});

test("all 26 Shenmue II notebook flags unlock unique immutable pages in story mode", () => {
  assert.equal(SHENMUE2_NOTEBOOK_FLAGS.length, 26);
  const allFlags = Object.fromEntries(SHENMUE2_NOTEBOOK_FLAGS.map((flag) => [flag, true]));
  const character = {
    id: 7,
    playMode: "story",
    openingCompleted: true,
    storyFlags: allFlags,
  };

  const pages = notebookPagesForCharacter(character);
  assert.equal(pages.length, OPENING_NOTEBOOK_PAGES.length + SHENMUE2_NOTEBOOK_FLAGS.length);

  const s2Pages = pages.slice(OPENING_NOTEBOOK_PAGES.length);
  const seenIds = new Set(OPENING_NOTEBOOK_PAGES.map((page) => page.id));
  for (const page of s2Pages) {
    assert.equal(Object.isFrozen(page), true);
    assert.equal(typeof page.id, "string");
    assert.ok(page.id.startsWith("story-s2-"), `expected story-s2- prefix on ${page.id}`);
    assert.equal(seenIds.has(page.id), false, `duplicate page id ${page.id}`);
    seenIds.add(page.id);
    assert.equal(typeof page.text, "string");
    assert.ok(page.text.trim().length > 20, `expected substantive text for ${page.id}`);
  }

  for (const flag of SHENMUE2_NOTEBOOK_FLAGS) {
    const single = notebookPagesForCharacter({
      id: 7,
      playMode: "story",
      openingCompleted: true,
      storyFlags: { [flag]: true },
    });
    assert.equal(
      single.length,
      OPENING_NOTEBOOK_PAGES.length + 1,
      `expected exactly one page for ${flag}`,
    );
  }

  // Free Roam and incomplete opening do not expose story notebook pages
  assert.equal(
    notebookPagesForCharacter({ id: 7, playMode: "free", openingCompleted: true, storyFlags: allFlags }).length,
    0,
  );
  assert.equal(
    notebookPagesForCharacter({ id: 7, playMode: "story", openingCompleted: false, storyFlags: allFlags }).length,
    0,
  );
});
