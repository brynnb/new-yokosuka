import assert from "node:assert/strict";
import test from "node:test";
import { CHARACTERS, SELECTABLE_CHARACTERS } from "../play/config/characters.js";
import { playableCharacterGroups } from "../src/ViewerPlayableCharacters.js";

test("viewer character groups contain the exact playable roster with unique names", () => {
  const groups = playableCharacterGroups();
  const avatars = groups.flatMap(group => group.characters);
  const ids = new Set(avatars.map(avatar => avatar.id));
  assert.equal(ids.size, avatars.length);
  assert.deepEqual(ids, new Set(SELECTABLE_CHARACTERS.map(avatar => avatar.id)));
  for (const character of CHARACTERS.filter(avatar => avatar.selectable === false)) {
    assert.ok(!ids.has(character.id), character.id);
  }
  assert.equal(new Set(avatars.map(avatar => avatar.label)).size, avatars.length);
  assert.ok(groups.some(group => group.key === "animals"));
});
