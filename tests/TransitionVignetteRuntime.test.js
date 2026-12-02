import assert from "node:assert/strict";
import test from "node:test";

import {
  TransitionVignetteRuntime,
  transitionVignetteProfile,
} from "../play/world/TransitionVignetteRuntime.js";
import { TravelTransitions } from "../play/world/TravelTransitions.js";

test("transition vignette profiles match Dreamcast fade timings and genkan shoe-swap hooks", () => {
  const jomoExit = transitionVignetteProfile({
    id: "jomo-front-door-to-jhd0-entry-2",
    source: { area: "JOMO" },
  });
  assert.equal(jomoExit.preDoorMotionId, "genkanPutOnShoes");
  assert.equal(jomoExit.preDoorFootwearOutdoor, true);
  assert.equal(jomoExit.fadeOutMs, 500);

  const jomoEnter = transitionVignetteProfile({
    id: "jhd0-house-door-to-jomo-entry-0",
    source: { area: "JHD0" },
  });
  assert.equal(jomoEnter.arrivalMotionId, "genkanTakeOffShoes");
  assert.equal(jomoEnter.arrivalFootwearOutdoor, false);
  assert.equal(jomoEnter.fadeOutMs, 500);

  const dcbnExit = transitionVignetteProfile({
    id: "dcbn-exit",
    source: { area: "DCBN" },
  });
  assert.equal(dcbnExit.fadeOutMs, 167);

  const ordinary = transitionVignetteProfile({
    id: "d000-shop",
    source: { area: "D000" },
  });
  assert.equal(ordinary.fadeOutMs, 500);
  assert.equal(ordinary.preDoorMotionId, undefined);
});

test("TravelTransitions runs JOMO genkan shoe-putting-on vignette, swaps footwear, opens door, and fades out", async () => {
  const events = [];
  const overlay = { style: { opacity: "0", transition: "" } };
  const vignettes = new TransitionVignetteRuntime({
    playEmote: (emote) => {
      events.push(`emote:${emote.id}:${emote.loop}`);
      return true;
    },
    setOutdoorFootwear: (enabled) => {
      events.push(`footwear:${enabled}`);
    },
    fadeOverlay: overlay,
    wait: async (ms) => {
      events.push(`wait:${ms}`);
    },
  });

  const door = { state: "closed", elapsed: 0, openedByPlayer: false };
  const controller = {
    captureTravelState: () => ({ yaw: 0 }),
    setMovementLocked: (locked) => events.push(`lock:${locked}`),
  };
  const travel = new TravelTransitions({
    worlds: { exterior: { id: "exterior" } },
    doorInteractions: {
      toggle: (d) => {
        events.push("door:toggle");
        d.state = "open";
      },
      setPose: () => {},
    },
    getController: () => controller,
    isSwitchingWorld: () => false,
    selectWorld: async (world) => {
      events.push(`selectWorld:${world.id}`);
    },
    persistPlayerLocation: () => events.push("persist"),
    vignettes,
  });

  const transition = {
    id: "jomo-front-door-to-jhd0-entry-2",
    source: { worldId: "interior", area: "JOMO", objectTag: "dor0" },
    destination: { worldId: "exterior", area: "JHD0", entry: 2 },
  };
  assert.equal(travel.beginDoor(door, transition), true);
  // Let pre-door vignette microtasks settle.
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(door.state, "open");
  assert.equal(travel.finishDoor(), true);
  await new Promise(resolve => setTimeout(resolve, 10));

  assert.deepEqual(events, [
    "lock:true",
    "emote:genkanPutOnShoes:AKI_HAKU_KUTU_225D_F",
    "wait:2800",
    "footwear:true",
    "door:toggle",
    "wait:500",
    "selectWorld:exterior",
    "lock:false",
    "persist",
  ]);
  assert.equal(overlay.style.opacity, "0");
});

test("JOMO genkan exit selects allowance shoe motion when daily allowance is ready and JHD0 entry removes shoes", async () => {
  const events = [];
  const overlay = { style: { opacity: "0", transition: "" } };
  const vignettes = new TransitionVignetteRuntime({
    playEmote: (emote) => {
      events.push(`emote:${emote.id}:${emote.loop}`);
      return true;
    },
    setOutdoorFootwear: (enabled) => events.push(`footwear:${enabled}`),
    isDailyAllowanceAvailable: () => true,
    fadeOverlay: overlay,
    wait: async () => {},
  });

  await vignettes.runPreDoor({ id: "jomo-front-door-to-jhd0-entry-2" });
  await vignettes.runPostArrival({ id: "jhd0-house-door-to-jomo-entry-0" });

  assert.deepEqual(events, [
    "emote:genkanPutOnShoesAllowance:AKI_HAKU_L_HUUTOU_ETC_OKODUKAI_F",
    "footwear:true",
    "emote:genkanTakeOffShoes:AKI_NUGU_KUTU_225D_F",
    "footwear:false",
  ]);
});

test("JOMO front door skips duplicate pre-door shoe emote when outdoor shoes are already on", () => {
  const vignettes = new TransitionVignetteRuntime({
    isOutdoorFootwear: () => true,
  });
  assert.equal(
    vignettes.hasPreDoor({ id: "jomo-front-door-to-jhd0-entry-2" }),
    false,
  );
});
