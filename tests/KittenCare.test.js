import test from "node:test";
import assert from "node:assert/strict";

import {
  KITTEN_FOOD_ITEMS,
  KITTEN_NAME_CHOICES,
  buildKittenCareRequest,
  computeKittenHungerState,
  formatKittenCareOutcome,
  listOwnedKittenFoods,
  lookupKittenFood,
  lookupKittenNameChoice,
  selectBestOwnedKittenFood,
} from "../src/KittenCareCatalog.js";
import { KittenCareInteractions } from "../play/interactions/KittenCareInteractions.js";

test("Dreamcast kitten naming choices include Mimi, Chibi, Tama (accepted) and Sasuke (rejected)", () => {
  assert.equal(KITTEN_NAME_CHOICES.length, 4);
  assert.equal(lookupKittenNameChoice("Mimi")?.accepted, true);
  assert.equal(lookupKittenNameChoice("Mimiko")?.key, "mimi");
  assert.equal(lookupKittenNameChoice("Chibi")?.accepted, true);
  assert.equal(lookupKittenNameChoice("Tama")?.accepted, true);
  assert.equal(lookupKittenNameChoice("Sasuke")?.accepted, false);
  assert.equal(lookupKittenNameChoice("Pochi"), null);
});

test("kitten food catalog prioritizes highest care points and filters owned inventory", () => {
  assert.equal(KITTEN_FOOD_ITEMS.length, 6);
  assert.equal(lookupKittenFood("kitten_sliced_fish")?.carePoints, 120);
  assert.equal(lookupKittenFood("kitten_squid_legs")?.carePoints, 35);
  assert.equal(lookupKittenFood("kitten_milk")?.carePoints, 25);

  const inventory = [
    { key: "kitten_dried_fish", quantity: 2 },
    { key: "kitten_milk", quantity: 1 },
    { key: "kitten_squid_legs", quantity: 1 },
    { key: "canned_coffee", quantity: 3 },
  ];
  const owned = listOwnedKittenFoods(inventory);
  assert.deepEqual(
    owned.map((item) => item.key),
    ["kitten_squid_legs", "kitten_milk", "kitten_dried_fish"],
  );
  assert.equal(selectBestOwnedKittenFood(inventory)?.key, "kitten_squid_legs");
});

test("day rollover resets kitten hunger state based on personal storyTimeMs", () => {
  const day1Ms = Date.UTC(1986, 11, 3, 12, 0, 0);
  const day2Ms = Date.UTC(1986, 11, 4, 9, 0, 0);
  const day1Index = Math.floor(day1Ms / 86_400_000);

  const fedDay1 = computeKittenHungerState(
    { name: "Tama", careCount: 1, carePoints: 25, lastFedDay: day1Index },
    day1Ms,
  );
  assert.equal(fedDay1.fedToday, true);
  assert.equal(fedDay1.hungry, false);

  const nextDay = computeKittenHungerState(
    { name: "Tama", careCount: 1, carePoints: 25, lastFedDay: day1Index },
    day2Ms,
  );
  assert.equal(nextDay.fedToday, false);
  assert.equal(nextDay.hungry, true);
});

test("KittenCareInteractions handles shrine feeding, inventory consumption, day rollover, and naming", () => {
  const day1Ms = Date.UTC(1986, 11, 3, 12, 0, 0);
  const day2Ms = Date.UTC(1986, 11, 4, 10, 0, 0);
  const day1Index = Math.floor(day1Ms / 86_400_000);

  let character = {
    storyTimeMs: day1Ms,
    kitten: {
      name: "",
      careCount: 0,
      carePoints: 0,
      lastFedDay: 0,
      currentDay: day1Index,
      fedToday: false,
      hungry: true,
      affectionTier: "shy",
    },
  };
  let inventory = [
    { key: "kitten_milk", quantity: 2 },
    { key: "kitten_dried_fish", quantity: 1 },
  ];
  const sent = [];
  const hints = [];

  const controller = new KittenCareInteractions({
    sendMessage: (payload) => {
      sent.push(payload);
      return true;
    },
    getCharacter: () => character,
    getInventory: () => inventory,
    showHint: (text) => hints.push(text),
    onStateUpdated: (result) => {
      if (result.kitten) character = { ...character, kitten: result.kitten };
      if (Array.isArray(result.inventory)) inventory = result.inventory;
    },
  });

  // Only handles CATM in Yamanose/JU00 when not adopted.
  assert.equal(controller.canHandle({ objectTag: "CATM" }, { id: "yamanose", nativeArea: "JU00" }), true);
  assert.equal(controller.canHandle({ objectTag: "CATM" }, { id: "dobuita", nativeArea: "D000" }), false);
  assert.equal(controller.canHandle({ objectTag: "DOOR" }, { id: "yamanose", nativeArea: "JU00" }), false);

  // Naming request builds proper server payload.
  const nameReq = controller.requestName("Tama", { requestId: "kitten_name_01" });
  assert.deepEqual(nameReq, buildKittenCareRequest({
    requestId: "kitten_name_01",
    action: "name",
    nameChoice: "tama",
  }));
  controller.handleResult({
    type: "kitten_care_result",
    requestId: "kitten_name_01",
    action: "name",
    outcome: "named",
    message: "Tama! My sister used to have a cat named Tama here too.",
    kitten: { ...character.kitten, name: "Tama" },
  });
  assert.equal(character.kitten.name, "Tama");

  // Interacting while hungry picks highest-value owned food (milk over dried fish).
  const feedReq = controller.interact();
  assert.equal(feedReq.action, "feed");
  assert.equal(feedReq.foodKey, "kitten_milk");

  const presentation = controller.handleResult({
    type: "kitten_care_result",
    requestId: feedReq.requestId,
    action: "feed",
    outcome: "fed",
    message: "Fed Tama Milk (+25 care).",
    kitten: {
      name: "Tama",
      careCount: 1,
      carePoints: 25,
      lastFedDay: day1Index,
      currentDay: day1Index,
      fedToday: true,
      hungry: false,
      affectionTier: "shy",
    },
    inventory: [
      { key: "kitten_milk", quantity: 1 },
      { key: "kitten_dried_fish", quantity: 1 },
    ],
  });
  assert.equal(presentation.statusTag, "Fed today");
  assert.equal(inventory.find((i) => i.key === "kitten_milk")?.quantity, 1);

  // Same-day interaction falls back to petting rather than double-feeding.
  const petReq = controller.interact();
  assert.equal(petReq.action, "pet");

  // Rolling over to day 2 resets hunger so interact() feeds again.
  character = { ...character, storyTimeMs: day2Ms };
  const day2FeedReq = controller.interact();
  assert.equal(day2FeedReq.action, "feed");
  assert.equal(day2FeedReq.foodKey, "kitten_milk");
  assert.ok(hints.some((text) => text.includes("Fed Tama Milk")));

  const formatted = formatKittenCareOutcome({
    message: "Tama purrs happily.",
    kitten: { name: "Tama", careCount: 2, fedToday: true, affectionTier: "warming_up" },
  });
  assert.equal(formatted.affectionLabel, "Warming Up");
  assert.match(formatted.bannerText, /Tama purrs happily/);
});
