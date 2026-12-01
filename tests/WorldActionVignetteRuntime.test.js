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

  const altar = runtime.triggerForTarget("JOMO", { objectTag: "BUTU_ALTAR" });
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

  const watch = runtime.triggerById("check-watch");
  assert.equal(watch.played, true);
  assert.equal(watch.emoteId, "checkWatch");

  assert.equal(resolveWorldActionVignette("MFSY", { objectTag: "UNRELATED_CRATE" }), null);
  assert.equal(played.length, 4);
});
