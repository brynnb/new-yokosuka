import assert from "node:assert/strict";
import test from "node:test";

import worldActionVignettesData from "../play/data/world-action-vignettes.json" with { type: "json" };
import { INTERACTION_EMOTES } from "../play/config/animations.js";
import {
  createWorldActionVignetteRuntime,
  resolveWorldActionVignette,
} from "../play/world/WorldActionVignetteRuntime.js";

test("every world-action vignette references a real INTERACTION_EMOTES entry", () => {
  const emoteIds = new Set(INTERACTION_EMOTES.map(e => e.id));
  assert.ok(worldActionVignettesData.vignettes.length >= 16);
  for (const vignette of worldActionVignettesData.vignettes) {
    assert.ok(
      emoteIds.has(vignette.emoteId),
      `Vignette ${vignette.id} references unknown emote ${vignette.emoteId}`,
    );
  }
});

test("WorldActionVignetteRuntime resolves real Dreamcast tags and prevents KAGI/GI false match", () => {
  assert.equal(
    resolveWorldActionVignette("JOMO", { objectTag: "FUT2", model: "S1_JOMO_FUTS302G.MT5" })?.emoteId,
    "jomoBedSleep",
  );
  assert.equal(
    resolveWorldActionVignette("JOMO", { objectTag: "TLBK", model: "S1_JOMO_DENS501G.MT5" })?.emoteId,
    "jomoPhoneBook",
  );
  assert.equal(
    resolveWorldActionVignette("JOMO", { objectTag: "fbut", model: "S1_JOMO_BTAS500G.MT5" })?.emoteId,
    "jomoAltarPray",
  );
  assert.equal(
    resolveWorldActionVignette("JOMO", { objectTag: "BMBO", model: "S1_JOMO_BUTK300G.MT5" })?.emoteId,
    "jomoAltarPray",
  );
  assert.equal(
    resolveWorldActionVignette("JOMO", { objectTag: "HIM1", model: "S1_JOMO_HIMT203G.MT5" })?.emoteId,
    "jomoLightCord",
  );
  assert.equal(
    resolveWorldActionVignette("JOMO", { objectTag: "rstn", model: "S1_JOMO_LGWS267G.MT5" })?.emoteId,
    "jomoDeskLamp",
  );
  assert.equal(
    resolveWorldActionVignette("JOMO", { objectTag: "rden", model: "S1_JOMO_LGWS203G.MT5" })?.emoteId,
    "jomoWallSwitch",
  );
  assert.equal(
    resolveWorldActionVignette("JOMO", { objectTag: "AKDG", model: "S1_JOMO_DOUK300G.MT5" })?.emoteId,
    "jomoLookDougi",
  );
  assert.equal(
    resolveWorldActionVignette("JOMO", { objectTag: "KAGI", model: "S1_JOMO_KGTS500G.MT5" })?.emoteId,
    "jomoPickupLow",
  );
  assert.equal(
    resolveWorldActionVignette("JHD0", { objectTag: "KAGI", model: "S1_JHD0_KGIS500G.MT5" }),
    null,
  );
  assert.equal(
    resolveWorldActionVignette("JHD0", { objectTag: "KAK3", model: "S1_JHD0_KAKS5ORG.MT5" })?.emoteId,
    "jomoDojoBow",
  );
  assert.equal(
    resolveWorldActionVignette("JD00", { objectTag: "TBOX", model: "S3_JD00_TELM404G.MT5" })?.emoteId,
    "streetPhoneBooth",
  );
  assert.equal(
    resolveWorldActionVignette("MFSY", { objectTag: "BTEL", model: "S2_MFSY_TELM405G.MT5" })?.emoteId,
    "streetPhoneBooth",
  );
  assert.equal(
    resolveWorldActionVignette("MKSG", { objectTag: "ISU_", model: "S2_MFSY_B05K201G.MT5" })?.emoteId,
    "jomoChairSit",
  );
  // Generic "Examine" label should not falsely trigger pickup-low on ordinary props.
  assert.equal(
    resolveWorldActionVignette("JOMO", { objectTag: "IGAK", label: "Examine" }),
    null,
  );
});

test("WorldActionVignetteRuntime resolves and triggers everyday JOMO/Dobuita vignettes", () => {
  const played = [];
  const hints = [];
  const runtime = createWorldActionVignetteRuntime({
    playEmote: (emote, _target, meta) => {
      played.push({ id: emote.id, meta });
      return true;
    },
    showHint: text => hints.push(text),
  });

  const altar = runtime.triggerForTarget("JOMO", { objectTag: "BMBO" });
  assert.equal(altar.played, true);
  assert.equal(altar.emoteId, "jomoAltarPray");
  assert.equal(hints.length, 1);

  const gong = runtime.triggerForTarget("DKOT", { label: "Antique Gong" });
  assert.equal(gong.played, true);
  assert.equal(gong.emoteId, "bunkadoGong");

  const knock = runtime.triggerForTarget("D000", {
    objectTag: "DOR1",
    isLockedDoor: true,
    lockedMessage: "It's locked.",
  });
  assert.equal(knock.played, true);
  assert.equal(knock.emoteId, "dobuitaDoorKnock");

  const watch = runtime.triggerById("check-watch", { hint: "Watch · 7:00 PM" });
  assert.equal(watch.played, true);
  assert.equal(watch.emoteId, "checkWatch");
  assert.equal(hints.at(-1), "Watch · 7:00 PM");

  assert.equal(resolveWorldActionVignette("MFSY", { objectTag: "UNRELATED_CRATE" }), null);
  assert.equal(played.length, 4);
});

test("WorldActionVignetteRuntime acquires and releases third-person view around vignette emotes", () => {
  const events = [];
  let pendingComplete = null;
  let shouldPlay = true;
  const runtime = createWorldActionVignetteRuntime({
    acquireThirdPersonView: () => {
      events.push("view:acquire");
      return () => events.push("view:release");
    },
    playEmote: (_emote, _target, meta) => {
      pendingComplete = meta.onComplete;
      return shouldPlay;
    },
  });

  const result = runtime.triggerById("check-watch");
  assert.equal(result.played, true);
  assert.deepEqual(events, ["view:acquire"]);
  pendingComplete?.({ completed: true });
  assert.deepEqual(events, ["view:acquire", "view:release"]);

  // If playEmote fails to start, release immediately.
  shouldPlay = false;
  const failed = runtime.triggerById("check-watch");
  assert.equal(failed.played, false);
  assert.deepEqual(events, ["view:acquire", "view:release", "view:acquire", "view:release"]);
});
