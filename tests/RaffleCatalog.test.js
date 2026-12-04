import test from "node:test";
import assert from "node:assert/strict";
import {
  RAFFLE_ROLL_BOUND,
  getRaffleStore,
  getRaffleTierOdds,
  formatRaffleOutcome,
} from "../src/RaffleCatalog.js";
import { RaffleSlotInteractions } from "../play/interactions/RaffleSlotInteractions.js";

test("exact Dreamcast raffle probability weights sum to 1000 across all stores", () => {
  const expected = [
    ["tomato_dobuita", false, [10, 19, 32, 61, 124, 754]],
    ["tomato_dobuita", true, [20, 39, 65, 123, 249, 504]],
    ["abe_store", false, [1, 9, 19, 32, 61, 124, 754]],
    ["harbor_lounge", false, [10, 19, 32, 61, 124, 754]],
  ];

  for (const [storeId, holiday, wantWeights] of expected) {
    const odds = getRaffleTierOdds(storeId, { holiday });
    assert.deepEqual(
      odds.map((o) => o.weight),
      wantWeights,
      `${storeId} (holiday=${holiday}) weights`,
    );
    const total = odds.reduce((sum, o) => sum + o.weight, 0);
    assert.equal(total, RAFFLE_ROLL_BOUND);
  }
});

test("store lookup resolves both store IDs and Shenmue scene world IDs", () => {
  assert.equal(getRaffleStore("dcbn")?.id, "tomato_dobuita");
  assert.equal(getRaffleStore("jabe")?.id, "abe_store");
  assert.equal(getRaffleStore("mkyu")?.id, "harbor_lounge");
});

test("RaffleSlotInteractions triggers shopRaffleDraw vignette and formats server outcomes", () => {
  const sent = [];
  const vignettes = [];
  const hints = [];
  const controller = new RaffleSlotInteractions({
    sendMessage: (msg) => sent.push(msg),
    vignetteRuntime: {
      triggerById: (id, ctx) => vignettes.push({ id, ctx }),
    },
    showHint: (text) => hints.push(text),
  });

  const req = controller.requestRaffleDraw({
    storeId: "dcbn",
    preferredKey: "saturn_hang_on",
    useWinningCan: true,
    requestId: "raffle_test_0001",
  });

  assert.equal(req.type, "raffle_draw");
  assert.equal(req.storeId, "tomato_dobuita");
  assert.equal(sent.length, 1);
  assert.deepEqual(vignettes[0], {
    id: "shopRaffleDraw",
    ctx: { area: "DCBN", storeId: "tomato_dobuita" },
  });

  const view = controller.handleRaffleResult({
    type: "raffle_result",
    requestId: "raffle_test_0001",
    won: true,
    rank: 2,
    label: "2nd Prize",
    prize: { key: "saturn_hang_on", name: "Hang-On (Sega Saturn)" },
  });
  assert.equal(view.won, true);
  assert.equal(view.subtitle, "Hang-On (Sega Saturn)");
  assert.equal(hints[0], "2nd Prize: Hang-On (Sega Saturn)");
  assert.equal(formatRaffleOutcome({ won: false, rank: 6 }).won, false);
});
