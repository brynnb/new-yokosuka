import assert from "node:assert/strict";
import test from "node:test";

import { ReactAccountFlow } from "../play/account/ReactAccountFlow.js";
import {
  resetAccountStore,
  useAccountStore,
} from "../play/account/react/accountStore.js";

function createFlow(overrides = {}) {
  resetAccountStore();
  return new ReactAccountFlow({
    request: async () => ({}),
    register: async () => ({}),
    useGuest: async () => ({}),
    logout: async () => {},
    playableCharacters: [
      { id: "ryo", label: "Ryo Hazuki" },
      { id: "fuku", label: "Fuku-san" },
    ],
    storage: {
      getItem: () => "3",
      setItem: () => {},
    },
    ...overrides,
  });
}

test("Story Mode character ignores destination zone overrides when entering world", async () => {
  const storyChar = {
    id: 11,
    name: "StoryRyo",
    avatarId: "ryo",
    playMode: "story",
    openingCompleted: false,
    worldId: "interior",
  };
  const flow = createFlow();
  const selection = flow.chooseCharacter({ characters: [storyChar] });

  flow.selectDestinationWorld("dobuita");
  assert.equal(useAccountStore.getState().selectedDestinationWorldId, null);

  flow.enterWorldAt("mfsy");
  assert.equal(useAccountStore.getState().selectedDestinationWorldId, null);

  flow.enterWorld({ skipGraphicsPrompt: true });
  const launched = await selection;
  assert.equal(launched.id, 11);
  assert.equal(launched.worldId, "interior");
});

test("Free Roam character preserves chosen destination zone when entering world", async () => {
  const freeChar = {
    id: 12,
    name: "FreeFuku",
    avatarId: "fuku",
    playMode: "free_roam",
    openingCompleted: true,
    worldId: "dobuita",
  };
  const flow = createFlow();
  const selection = flow.chooseCharacter({ characters: [freeChar] });

  flow.selectDestinationWorld("mfsy");
  assert.equal(useAccountStore.getState().selectedDestinationWorldId, "mfsy");

  flow.enterWorld({ skipGraphicsPrompt: true });
  const launched = await selection;
  assert.equal(launched.id, 12);
  assert.equal(launched.worldId, "mfsy");
});
