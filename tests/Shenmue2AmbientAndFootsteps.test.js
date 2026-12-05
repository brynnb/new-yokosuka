import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  AMBIENT_MANIFEST,
  SHENMUE2_AREA_AMBIENT,
  shenmue2AmbientForWorld,
} from "../play/config/ambient.js";
import { WORLDS } from "../play/config/worlds.js";
import { AmbientDirector } from "../play/audio/AmbientDirector.js";
import {
  FOOTSTEP_SURFACE_INDICES,
  packagedNativeFootstepCommand,
} from "../play/audio/NativeFootstepCommands.js";
import {
  nativeFootstepSurfaceIndexAt,
  normalizeShenmue2AreaCode,
  shenmue2FootstepSurfaceIndex,
} from "../play/audio/NativeFootstepSurfaceResolver.js";
import { WorldSounds } from "../play/audio/WorldSounds.js";

const S2_WORLDS = Object.values(WORLDS).filter((world) => (
  world.id.startsWith("s2")
));

function createAmbientHarness() {
  const audio = [];
  const frames = [];
  let clock = 0;
  const director = new AmbientDirector({
    manifest: AMBIENT_MANIFEST,
    volume: 0.5,
    audioFactory() {
      const element = {
        src: "",
        volume: 0,
        play() { return Promise.resolve(); },
        pause() {},
        removeAttribute() {},
      };
      audio.push(element);
      return element;
    },
    requestFrame(callback) {
      frames.push(callback);
      return frames.length;
    },
    cancelFrame() {},
    now: () => clock,
    crossfadeMs: 100,
  });
  return {
    audio,
    director,
    advance(milliseconds) {
      clock += milliseconds;
      frames.splice(0).forEach((callback) => callback());
    },
  };
}

function createWorldSoundsHarness(randomValue = 0.999) {
  const played = [];
  const state = {
    overallVolume: 1,
    effectsVolume: 1,
    effectsMuted: false,
    footstepsMuted: false,
    masterMuted: false,
  };
  const sounds = new WorldSounds({
    preferences: { getState: () => state },
    random: () => randomValue,
    audioFactory(source) {
      return {
        source,
        volume: 0,
        addEventListener() {},
        play() {
          played.push({ source: this.source, volume: this.volume });
          return Promise.resolve();
        },
        pause() {},
      };
    },
  });
  return { sounds, played };
}

test("every Shenmue II world in WORLDS has a valid ambient manifest entry", () => {
  assert.ok(S2_WORLDS.length > 0, "expected Shenmue II worlds in WORLDS");
  for (const world of S2_WORLDS) {
    const entry = AMBIENT_MANIFEST.worlds[world.id];
    assert.ok(entry, `missing ambient manifest entry for ${world.id} (${world.label})`);
    assert.ok(
      AMBIENT_MANIFEST.tracks[entry.track],
      `world ${world.id} references unknown track ${entry.track}`,
    );
    assert.ok(
      entry.gain > 0 && entry.gain <= 1,
      `world ${world.id} has invalid gain ${entry.gain}`,
    );
  }
});

test("Shenmue II ambient profiles match waterfront, urban, tranquil, and interior worlds", () => {
  // Waterfronts: Aberdeen Harbor & piers
  assert.equal(AMBIENT_MANIFEST.worlds.s2ak00.track, "amb013");
  assert.equal(AMBIENT_MANIFEST.worlds.s2ar02.track, "amb013");
  assert.equal(AMBIENT_MANIFEST.worlds.s2d2ab00.track, "amb013");

  // Bustling urban districts: Wan Chai & Kowloon
  assert.equal(AMBIENT_MANIFEST.worlds.s2ar03.track, "amb022");
  assert.equal(AMBIENT_MANIFEST.worlds.s2we00.track, "amb022");
  assert.equal(AMBIENT_MANIFEST.worlds.s2ws00.track, "amb022");
  assert.equal(AMBIENT_MANIFEST.worlds.s2d3q100.track, "amb022");
  assert.equal(AMBIENT_MANIFEST.worlds.s2d3qr00.track, "amb022");

  // Tranquil areas: Scarlet Hills, Man Mo Temple, Kowloon gardens & Guilin
  assert.equal(AMBIENT_MANIFEST.worlds.s2wb00.track, "amb018");
  assert.equal(AMBIENT_MANIFEST.worlds.s2wb01.track, "amb023");
  assert.equal(AMBIENT_MANIFEST.worlds.s2d3qgbt.track, "amb019");
  assert.equal(AMBIENT_MANIFEST.worlds.s2d4krh1.track, "amb018");
  assert.equal(AMBIENT_MANIFEST.worlds.s2d4kww1.track, "amb018");

  // Interiors: bars, arcades, eateries, stores, residences
  assert.equal(AMBIENT_MANIFEST.worlds.s2wrs2.track, "amb043");
  assert.equal(AMBIENT_MANIFEST.worlds.s2weg0.track, "amb042");
  assert.equal(AMBIENT_MANIFEST.worlds.s2aks0.track, "amb032");
  assert.equal(AMBIENT_MANIFEST.worlds.s2wet0.track, "amb028");
  assert.equal(AMBIENT_MANIFEST.worlds.s2d4ksh1.track, "amb037");
});

test("AmbientDirector plays and crossfades Shenmue II worlds cleanly", () => {
  const { audio, director, advance } = createAmbientHarness();
  director.unlock();

  director.setWorld("s2ak00");
  advance(100);
  assert.match(audio[0].src, /amb013\.ogg$/);

  director.setWorld("s2we00");
  advance(100);
  assert.match(audio[1].src, /amb022\.ogg$/);

  director.setWorld("s2d4kww1");
  advance(100);
  assert.match(audio[2].src, /amb018\.ogg$/);

  director.setWorld("s2d4ksh1");
  advance(100);
  assert.match(audio[3].src, /amb037\.ogg$/);
});

test("shenmue2AmbientForWorld resolves listed and fallback s2* world IDs", () => {
  assert.equal(shenmue2AmbientForWorld("s2ak00"), SHENMUE2_AREA_AMBIENT.AK00);
  assert.equal(shenmue2AmbientForWorld("s2d3q300"), SHENMUE2_AREA_AMBIENT.Q300);
  assert.equal(shenmue2AmbientForWorld("s2d4kzz9").track, "amb018");
  assert.equal(shenmue2AmbientForWorld("s2d2wb99").track, "amb018");
  assert.equal(shenmue2AmbientForWorld("s2d2ak99").track, "amb013");
  assert.equal(shenmue2AmbientForWorld("s2d3q999").track, "amb022");
  assert.equal(shenmue2AmbientForWorld("dobuita"), null);
});

test("Shenmue II footstep surface resolver handles concrete, stone, wood, dirt, and s2* IDs", () => {
  assert.equal(normalizeShenmue2AreaCode("s2ak00"), "AK00");
  assert.equal(normalizeShenmue2AreaCode("s2d4kww1"), "KWW1");
  assert.equal(normalizeShenmue2AreaCode("D000"), "D000");

  // Concrete: piers, Wan Chai streets, Kowloon quarters
  assert.equal(nativeFootstepSurfaceIndexAt({ area: "AK00", browserX: 10, browserZ: 20 }), FOOTSTEP_SURFACE_INDICES.concrete);
  assert.equal(nativeFootstepSurfaceIndexAt({ area: "s2we00" }), FOOTSTEP_SURFACE_INDICES.concrete);
  assert.equal(nativeFootstepSurfaceIndexAt({ area: "s2d3q100", browserX: 0, browserZ: 0 }), FOOTSTEP_SURFACE_INDICES.concrete);

  // Stone: Scarlet Hills, Kowloon gardens, tiled shops/bars
  assert.equal(nativeFootstepSurfaceIndexAt({ area: "WB00", browserX: 0, browserZ: 0 }), FOOTSTEP_SURFACE_INDICES.stone);
  assert.equal(nativeFootstepSurfaceIndexAt({ area: "s2d3qgbt" }), FOOTSTEP_SURFACE_INDICES.stone);
  assert.equal(nativeFootstepSurfaceIndexAt({ area: "s2wrs2" }), FOOTSTEP_SURFACE_INDICES.stone);

  // Wood: Man Mo Temple, Shenhua's House, guest houses, warehouses
  assert.equal(nativeFootstepSurfaceIndexAt({ area: "WB01", browserX: 0, browserZ: 0 }), FOOTSTEP_SURFACE_INDICES.wood);
  assert.equal(nativeFootstepSurfaceIndexAt({ area: "s2d4ksh1" }), FOOTSTEP_SURFACE_INDICES.wood);
  assert.equal(nativeFootstepSurfaceIndexAt({ area: "s2wsy0" }), FOOTSTEP_SURFACE_INDICES.wood);

  // Dirt: Guilin mountain trails, fields, woodland paths
  assert.equal(nativeFootstepSurfaceIndexAt({ area: "KRH1", browserX: 0, browserZ: 0 }), FOOTSTEP_SURFACE_INDICES.dirt);
  assert.equal(nativeFootstepSurfaceIndexAt({ area: "s2d4kww1" }), FOOTSTEP_SURFACE_INDICES.dirt);
  assert.equal(nativeFootstepSurfaceIndexAt({ area: "s2d4kwm1" }), FOOTSTEP_SURFACE_INDICES.dirt);

  // Unlisted s2* IDs fall back gracefully without throwing or returning null
  assert.equal(shenmue2FootstepSurfaceIndex("s2d4knew"), FOOTSTEP_SURFACE_INDICES.dirt);
  assert.equal(shenmue2FootstepSurfaceIndex("s2d2wb99"), FOOTSTEP_SURFACE_INDICES.stone);
  assert.equal(shenmue2FootstepSurfaceIndex("s2d3q999"), FOOTSTEP_SURFACE_INDICES.concrete);
  assert.equal(shenmue2FootstepSurfaceIndex("D000"), null);
});

test("every Shenmue II world resolves to a fully packaged footstep surface across all 4 variants", () => {
  const manifest = JSON.parse(readFileSync(
    new URL("../public/audio/world/manifest.json", import.meta.url),
  ));
  const packagedCommands = new Set(manifest.tracks.map(({ commandHex }) => commandHex));

  for (const world of S2_WORLDS) {
    const surfaceByArea = nativeFootstepSurfaceIndexAt({
      area: world.nativeArea,
      actorTag: "AKIR",
      browserX: world.spawn.x,
      browserZ: world.spawn.z,
    });
    const surfaceById = nativeFootstepSurfaceIndexAt({
      area: world.id,
      actorTag: "AKIR",
    });
    assert.equal(surfaceByArea, surfaceById, `mismatch for ${world.id}`);
    assert.ok(
      Number.isInteger(surfaceByArea),
      `missing footstep surface for ${world.id} (${world.nativeArea})`,
    );
    for (let variant = 0; variant < 4; variant += 1) {
      const commandHex = packagedNativeFootstepCommand({
        surfaceIndex: surfaceByArea,
        variant,
      });
      assert.ok(
        commandHex,
        `unpackaged footstep command for ${world.id} surface ${surfaceByArea} variant ${variant}`,
      );
      assert.ok(
        packagedCommands.has(commandHex),
        `command ${commandHex} for ${world.id} missing from world audio manifest`,
      );
    }
  }
});

test("WorldSounds plays concrete, stone, wood, and dirt footsteps in Shenmue II worlds", () => {
  const cases = [
    { nativeArea: "AK00", expected: "/audio/world/ab034380.webm" },
    { nativeArea: "WB00", expected: "/audio/world/ab032b80.webm" },
    { nativeArea: "WB01", expected: "/audio/world/ab030300.webm" },
    { nativeArea: "KWW1", expected: "/audio/world/ab032380.webm" },
  ];

  for (const { nativeArea, expected } of cases) {
    const { sounds, played } = createWorldSoundsHarness(0.999);
    sounds.setMovement({
      moving: true,
      movementLocked: false,
      noClip: false,
      terrain: { mesh: { metadata: {} } },
      nativeArea,
      nativeActorTag: "AKIR",
      position: { x: 0, z: 0 },
    });
    assert.equal(sounds.handleActionCue({
      type: "surfaceSound",
      cue: { contactKind: 0 },
    }), true);
    assert.equal(played[0]?.source, expected);
  }
});
