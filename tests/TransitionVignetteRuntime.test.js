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
  assert.deepEqual(jomoExit.preDoorApproachPose, {
    position: [-14.84, 0, 2.86],
    yaw: 0,
  });
  assert.equal(jomoExit.preDoorMotionId, "genkanPutOnShoes");
  assert.equal(jomoExit.preDoorFootwearOutdoor, true);
  assert.equal(jomoExit.fadeOutMs, 500);

  const jomoEnter = transitionVignetteProfile({
    id: "jhd0-house-door-to-jomo-entry-0",
    source: { area: "JHD0" },
  });
  assert.equal(jomoEnter.arrivalMotionId, undefined);
  assert.equal(jomoEnter.arrivalFootwearOutdoor, true);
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

test("TravelTransitions approaches genkan shoes before shoe-putting-on vignette, swaps footwear on completion, opens door, and fades out", async () => {
  const events = [];
  const overlay = { style: { opacity: "0", transition: "" } };
  let completeEmote = null;
  const vignettes = new TransitionVignetteRuntime({
    onSequenceStart: ({ motionId }) => {
      events.push(`prepare:${motionId}`);
    },
    approach: async (pose) => {
      events.push(`approach:${pose.position.join(",")}:${pose.yaw}`);
    },
    playEmote: (emote, _option, context) => {
      events.push(`emote:${emote.id}:${emote.loop}`);
      completeEmote = context?.onComplete || null;
      return true;
    },
    setOutdoorFootwear: (enabled) => {
      events.push(`footwear:${enabled}`);
    },
    isOutdoorFootwear: () => false,
    onFootwearChanged: (enabled) => {
      events.push(`floorShoesVisible:${!enabled}`);
    },
    fadeOverlay: overlay,
    wait: async (ms, signal) => {
      events.push(`wait:${ms}`);
      if (ms > 1000 && signal) {
        await new Promise((resolve) => {
          signal.addEventListener("abort", resolve, { once: true });
        });
      }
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
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(door.state, "closed", "door waits until shoe emote finishes");
  assert.equal(typeof completeEmote, "function");

  completeEmote({ completed: true });
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(door.state, "open");
  assert.equal(travel.finishDoor(), true);
  await new Promise(resolve => setTimeout(resolve, 10));

  assert.deepEqual(events, [
    "lock:true",
    "prepare:genkanPutOnShoes",
    "approach:-14.84,0,2.86:0",
    "emote:genkanPutOnShoes:AKI_HAKU_KUTU_225D_F",
    "wait:6200",
    "footwear:true",
    "floorShoesVisible:false",
    "door:toggle",
    "wait:500",
    "selectWorld:exterior",
    "lock:false",
    "persist",
  ]);
  assert.equal(overlay.style.opacity, "0");
});

test("TravelTransitions cancels door cleanly if pre-door approach to genkan shoes is obstructed", async () => {
  const events = [];
  const vignettes = new TransitionVignetteRuntime({
    approach: async () => {
      events.push("approach:fail");
      throw new Error("Couldn't reach the interaction point. Move closer and try again.");
    },
    playEmote: () => {
      events.push("emote:unexpected");
      return true;
    },
    setOutdoorFootwear: (enabled) => events.push(`footwear:${enabled}`),
    isOutdoorFootwear: () => false,
    showHint: (message) => events.push(`hint:${message}`),
  });

  const door = { state: "closed", elapsed: 0, openedByPlayer: false };
  const controller = {
    captureTravelState: () => ({ yaw: 0 }),
    setMovementLocked: (locked) => events.push(`lock:${locked}`),
  };
  const travel = new TravelTransitions({
    worlds: { exterior: { id: "exterior" } },
    doorInteractions: {
      toggle: () => events.push("door:toggle"),
      setPose: () => {},
    },
    getController: () => controller,
    isSwitchingWorld: () => false,
    selectWorld: async () => events.push("selectWorld"),
    persistPlayerLocation: () => {},
    vignettes,
  });

  const transition = {
    id: "jomo-front-door-to-jhd0-entry-2",
    source: { worldId: "interior", area: "JOMO", objectTag: "dor0" },
    destination: { worldId: "exterior", area: "JHD0", entry: 2 },
  };
  assert.equal(travel.beginDoor(door, transition), true);
  await new Promise(resolve => setTimeout(resolve, 10));

  assert.equal(travel.pending, null);
  assert.equal(door.state, "closed");
  assert.deepEqual(events, [
    "lock:true",
    "approach:fail",
    "hint:Couldn't reach the interaction point. Move closer and try again.",
    "lock:false",
  ]);
});

test("pre-door shoe emote interruption restores indoor footwear and cancels door transition", async () => {
  const events = [];
  let completeEmote = null;
  const vignettes = new TransitionVignetteRuntime({
    approach: async () => {
      events.push("approach");
    },
    playEmote: (emote, _option, context) => {
      events.push(`emote:${emote.id}`);
      completeEmote = context?.onComplete || null;
      return true;
    },
    setOutdoorFootwear: (enabled) => events.push(`footwear:${enabled}`),
    isOutdoorFootwear: () => false,
    onFootwearChanged: (enabled) => events.push(`floorShoesVisible:${!enabled}`),
    wait: async (_ms, signal) => new Promise((resolve) => {
      signal?.addEventListener("abort", resolve, { once: true });
    }),
  });

  const door = { state: "closed", elapsed: 0, openedByPlayer: false };
  const controller = {
    captureTravelState: () => ({ yaw: 0 }),
    setMovementLocked: (locked) => events.push(`lock:${locked}`),
  };
  const travel = new TravelTransitions({
    worlds: { exterior: { id: "exterior" } },
    doorInteractions: {
      toggle: () => events.push("door:toggle"),
      setPose: () => {},
    },
    getController: () => controller,
    isSwitchingWorld: () => false,
    selectWorld: async () => events.push("selectWorld"),
    persistPlayerLocation: () => {},
    vignettes,
  });

  assert.equal(travel.beginDoor(door, {
    id: "jomo-front-door-to-jhd0-entry-2",
    source: { worldId: "interior", area: "JOMO", objectTag: "dor0" },
    destination: { worldId: "exterior", area: "JHD0", entry: 2 },
  }), true);
  await new Promise(resolve => setTimeout(resolve, 10));
  completeEmote({ completed: false });
  await new Promise(resolve => setTimeout(resolve, 10));

  assert.equal(travel.pending, null);
  assert.equal(door.state, "closed");
  assert.deepEqual(events, [
    "lock:true",
    "approach",
    "emote:genkanPutOnShoes",
    "footwear:false",
    "floorShoesVisible:true",
    "lock:false",
  ]);
});

test("JOMO genkan exit selects allowance shoe motion when daily allowance is ready and JHD0 entry arrives in outdoor shoes", async () => {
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
    "footwear:true",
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

test("transition fade overlay mounts inside .viewport below .map-loading z-index", async () => {
  const appended = [];
  const viewport = {
    appendChild: (el) => appended.push({ parent: "viewport", el }),
  };
  const created = [];
  const prevDocument = globalThis.document;
  globalThis.document = {
    body: { appendChild: (el) => appended.push({ parent: "body", el }) },
    querySelector: (selector) => (selector === ".viewport" ? viewport : null),
    getElementById: () => null,
    createElement: (tag) => {
      const el = { tag, id: "", style: {} };
      created.push(el);
      return el;
    },
  };
  try {
    const vignettes = new TransitionVignetteRuntime({ wait: async () => {} });
    await vignettes.runPreWarpFade({ id: "d000-bus-to-new-yokosuka-harbor" });
    assert.equal(created.length, 1);
    assert.equal(appended[0].parent, "viewport");
    assert.equal(created[0].style.position, "absolute");
    assert.equal(created[0].style.zIndex, "4");
    assert.equal(created[0].style.opacity, "1");
    await vignettes.runPostArrival({ id: "d000-bus-to-new-yokosuka-harbor" });
    assert.equal(created[0].style.opacity, "0");
  } finally {
    globalThis.document = prevDocument;
  }
});
