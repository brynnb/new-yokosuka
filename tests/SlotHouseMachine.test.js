import test from "node:test";
import assert from "node:assert/strict";
import {
  SLOT_REEL_STRIPS,
  SLOT_PAYLINES,
  evaluateSlotLine,
  evaluateSlotWindow,
  formatSlotOutcome,
} from "../src/SlotHouseMachine.js";
import { RaffleSlotInteractions } from "../play/interactions/RaffleSlotInteractions.js";

test("exact DSLT reel strips and 5 paylines match Dreamcast tables", () => {
  assert.equal(SLOT_REEL_STRIPS.length, 3);
  for (const strip of SLOT_REEL_STRIPS) {
    assert.equal(strip.length, 28);
  }
  assert.equal(SLOT_PAYLINES.length, 5);
  assert.deepEqual(SLOT_PAYLINES[0].rows, [1, 1, 1]);
  assert.deepEqual(SLOT_PAYLINES[4].rows, [0, 1, 2]);
});

test("evaluateSlotLine matches all exact Dreamcast Slot House multipliers", () => {
  assert.equal(evaluateSlotLine(1, 0, 0, 1).multiplier, 2);
  assert.equal(evaluateSlotLine(1, 1, 0, 1).multiplier, 5);
  assert.equal(evaluateSlotLine(1, 1, 1, 1).multiplier, 10);
  assert.equal(evaluateSlotLine(2, 2, 2, 1).multiplier, 50);
  assert.equal(evaluateSlotLine(2, 3, 2, 1).multiplier, 20);
  assert.equal(evaluateSlotLine(3, 3, 3, 1).multiplier, 100);
  assert.equal(evaluateSlotLine(4, 4, 4, 1).multiplier, 200);
  assert.equal(evaluateSlotLine(4, 5, 5, 1).multiplier, 50);
  assert.equal(evaluateSlotLine(5, 5, 5, 1).multiplier, 300);
  assert.equal(evaluateSlotLine(5, 5, 5, 2).multiplier, 500);
  assert.equal(evaluateSlotLine(5, 5, 5, 3).multiplier, 1000);
  assert.equal(evaluateSlotLine(5, 5, 5, 4).multiplier, 1500);
  assert.equal(evaluateSlotLine(5, 5, 5, 5).multiplier, 3000);
  assert.equal(evaluateSlotLine(0, 1, 1, 1).multiplier, 0);
});

test("evaluateSlotWindow and RaffleSlotInteractions handle jackpot spins cleanly", () => {
  const evalRes = evaluateSlotWindow([0, 0, 0], 5, 10);
  assert.equal(evalRes.totalBet, 50);
  assert.equal(evalRes.jackpot, true);
  assert.equal(evalRes.totalMultiplier, 300);
  assert.equal(evalRes.totalPayout, 3000);

  const sent = [];
  const hints = [];
  const controller = new RaffleSlotInteractions({
    sendMessage: (msg) => sent.push(msg),
    showHint: (text) => hints.push(text),
  });
  controller.requestSlotSpin({
    machineId: "dslt-slot-0",
    level: 4,
    linesPlayed: 5,
    stakePerLine: 10,
    requestId: "slot_test_0001",
  });
  assert.equal(sent[0].type, "slot_spin");

  const view = controller.handleSlotResult({
    type: "slot_result",
    requestId: "slot_test_0001",
    jackpot: true,
    totalPayout: 3000,
    jackpotPrize: { key: "capsule_gach5tr", name: "Hot Dog Truck" },
  });
  assert.equal(view.jackpot, true);
  assert.match(hints[0], /JACKPOT!.*3000.*Hot Dog Truck/);
  assert.equal(formatSlotOutcome({ totalPayout: 0 }).won, false);
});
