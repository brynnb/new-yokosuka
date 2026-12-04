import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  CASSETTE_PLAYERS,
  CASSETTE_SOURCES,
  CASSETTE_TAPES,
  getCassettePlayer,
  getCassetteTape,
  getCassetteTapesBySource,
  getOwnedCassetteTapes,
  isCassettePlayerKey,
  isCassetteTapeKey,
} from "../src/CassetteCatalog.js";
import { RAFFLE_STORES } from "../src/RaffleCatalog.js";
import { PlayMusicDirector } from "../play/audio/MusicDirector.js";
import {
  CASSETTE_SEEK_SPEED_MULTIPLIER,
  CASSETTE_STATE,
  CassettePlayerRuntime,
} from "../play/audio/CassettePlayerRuntime.js";

function createFakeAudio() {
  return {
    src: "",
    preload: "",
    loop: false,
    muted: false,
    volume: 1,
    currentTime: 0,
    duration: 180,
    paused: true,
    playCalls: 0,
    pauseCalls: 0,
    onended: null,
    ontimeupdate: null,
    onloadedmetadata: null,
    play() {
      this.paused = false;
      this.playCalls += 1;
      return Promise.resolve();
    },
    pause() {
      this.paused = true;
      this.pauseCalls += 1;
    },
    removeAttribute(name) {
      if (name === "src") this.src = "";
    },
  };
}

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
  };
}

function createTestMusicDirector() {
  const createdAudios = [];
  const director = new PlayMusicDirector({
    audioFactory: () => {
      const a = createFakeAudio();
      createdAudios.push(a);
      return a;
    },
    storage: createMemoryStorage(),
    requestFrame: () => 1,
    cancelFrame: () => {},
    now: () => 0,
    crossfadeMs: 0,
    persistPreferences: false,
  });
  director.setManifest({
    tracks: {
      "hazuki-residence": { url: "/music/hazuki-residence.ogg", label: "Hazuki Residence", loop: true },
      "dobuita": { url: "/music/dobuita.ogg", label: "Dobuita", loop: true },
      "cutscene-op": { url: "/music/op00-open1.ogg", label: "Opening", loop: false },
    },
    worlds: {
      jomo: { track: "hazuki-residence", gain: 0.7 },
      dobuita: { track: "dobuita", gain: 0.7 },
    },
  });
  director.unlock();
  return { director, createdAudios };
}

test("Dreamcast cassette catalog contains all 28 authentic 1ST_READ.BIN tapes with valid audio assets", () => {
  assert.equal(CASSETTE_TAPES.length, 28);
  const seenKeys = new Set();
  const seenModels = new Set();

  for (let i = 0; i < CASSETTE_TAPES.length; i++) {
    const tape = CASSETTE_TAPES[i];
    assert.equal(tape.index, i);
    assert.ok(!seenKeys.has(tape.key), `duplicate tape key ${tape.key}`);
    assert.ok(!seenModels.has(tape.modelId), `duplicate model ID ${tape.modelId}`);
    seenKeys.add(tape.key);
    seenModels.add(tape.modelId);

    const diskPath = path.join(process.cwd(), "public", tape.audioUrl.replace(/^\//, ""));
    assert.ok(fs.existsSync(diskPath), `missing rendered audio asset for ${tape.key}: ${diskPath}`);
  }

  assert.equal(getCassetteTape(0x02)?.walkmanLabel, "HIP.DE.HOP");
  assert.equal(getCassetteTape("ykm002")?.key, "tape_hip_de_hop");
  assert.equal(getCassetteTape("MT2K6MT")?.key, "tape_shenmue");
  assert.equal(getCassetteTape("tape_sha_hua")?.soundBank, "bgm136");
  assert.equal(getCassetteTapesBySource(CASSETTE_SOURCES.HAZUKI_RESIDENCE).length, 2);
  assert.equal(getCassetteTapesBySource(CASSETTE_SOURCES.RAFFLE_3RD_PRIZE).length, 4);
  assert.equal(getCassetteTapesBySource(CASSETTE_SOURCES.HARBOR_LOUNGE).length, 2);
  assert.equal(getCassetteTapesBySource(CASSETTE_SOURCES.TOMATO_STORE).length, 20);
});

test("cassette catalog aligns 1:1 with raffle 1st-prize players and 3rd-prize tapes", () => {
  assert.equal(CASSETTE_PLAYERS.length, 4);
  assert.ok(isCassettePlayerKey("cassette_player"));
  assert.equal(getCassettePlayer("cassette_player")?.modelId, "PTBS501");

  const tomato = RAFFLE_STORES.find((store) => store.id === "tomato_dobuita");
  assert.ok(tomato);
  const playerTier = tomato.tiers.find((t) => t.category === "cassette_player");
  const tapeTier = tomato.tiers.find((t) => t.category === "cassette_tape");

  for (const prize of playerTier.prizes) {
    assert.ok(isCassettePlayerKey(prize.key), `missing cassette player ${prize.key}`);
  }
  for (const prize of tapeTier.prizes) {
    assert.ok(isCassetteTapeKey(prize.key), `missing raffle cassette tape ${prize.key}`);
    assert.equal(getCassetteTape(prize.key)?.source, CASSETTE_SOURCES.RAFFLE_3RD_PRIZE);
  }
});

test("playback state machine handles play, pause, stop, next/previous track, fast-forward, and rewind", () => {
  const audio = createFakeAudio();
  const runtime = new CassettePlayerRuntime({
    audioFactory: () => audio,
    storage: createMemoryStorage(),
  });

  assert.equal(runtime.getState().state, CASSETTE_STATE.STOPPED);
  assert.equal(runtime.getState().activeTapeKey, "tape_shenmue");

  assert.equal(runtime.play("tape_hip_de_hop"), true);
  assert.equal(runtime.getState().state, CASSETTE_STATE.PLAYING);
  assert.equal(runtime.getState().activeTapeKey, "tape_hip_de_hop");
  assert.equal(audio.paused, false);
  assert.ok(audio.src.endsWith("/music/ykm002.ogg"));

  // Next and previous track preserve playing state and wrap around
  runtime.nextTrack();
  assert.equal(runtime.getState().activeTapeKey, "tape_like_a_feeling");
  assert.equal(runtime.getState().state, CASSETTE_STATE.PLAYING);

  runtime.previousTrack();
  assert.equal(runtime.getState().activeTapeKey, "tape_hip_de_hop");
  assert.equal(runtime.getState().state, CASSETTE_STATE.PLAYING);

  // Fast-forward advances at 6x and auto-advances on reaching end of tape
  runtime.seekTo(170);
  assert.equal(runtime.fastForward(), true);
  assert.equal(runtime.getState().state, CASSETTE_STATE.FAST_FORWARDING);
  runtime.update(1);
  assert.equal(runtime.getState().currentTime, 170 + CASSETTE_SEEK_SPEED_MULTIPLIER);
  runtime.update(2);
  assert.equal(runtime.getState().activeTapeKey, "tape_like_a_feeling");
  assert.equal(runtime.getState().state, CASSETTE_STATE.PLAYING);

  // Rewind moves backwards and stops cleanly at 00:00
  runtime.seekTo(10);
  assert.equal(runtime.rewind(), true);
  assert.equal(runtime.getState().state, CASSETTE_STATE.REWINDING);
  runtime.update(1);
  assert.equal(runtime.getState().currentTime, 10 - CASSETTE_SEEK_SPEED_MULTIPLIER);
  runtime.update(2);
  assert.equal(runtime.getState().currentTime, 0);
  assert.equal(runtime.getState().state, CASSETTE_STATE.PAUSED);

  // Pause & Stop reset cleanly
  runtime.play();
  runtime.seekTo(42);
  assert.equal(runtime.pause(), true);
  assert.equal(runtime.getState().state, CASSETTE_STATE.PAUSED);
  assert.equal(runtime.getState().currentTime, 42);

  assert.equal(runtime.stop(), true);
  assert.equal(runtime.getState().state, CASSETTE_STATE.STOPPED);
  assert.equal(runtime.getState().currentTime, 0);
  runtime.dispose();
});

test("cassette playback overrides area BGM across world transitions and restores current area BGM on stop/pause", () => {
  const { director } = createTestMusicDirector();
  const cassetteAudio = createFakeAudio();
  const runtime = new CassettePlayerRuntime({
    musicControls: director,
    audioFactory: () => cassetteAudio,
    storage: createMemoryStorage(),
  });

  // Start area BGM in Hazuki Residence
  director.setWorld("jomo");
  assert.equal(director.getState().playing, true);
  assert.equal(director.getState().trackId, "hazuki-residence");
  assert.equal(director.getState().bgmOverridden, false);

  // Playing a cassette tape overrides area BGM
  runtime.play("tape_magical_sound_shower");
  assert.equal(runtime.getState().bgmOverridden, true);
  assert.equal(director.getState().bgmOverridden, true);
  assert.equal(director.getState().playing, false);

  // Walking to Dobuita while Walkman plays updates world silently without blasting Dobuita BGM
  director.setWorld("dobuita");
  assert.equal(director.getState().worldId, "dobuita");
  assert.equal(director.getState().playing, false);
  assert.equal(runtime.getState().state, CASSETTE_STATE.PLAYING);

  // Pausing restores Dobuita BGM cleanly
  runtime.pause();
  assert.equal(director.getState().bgmOverridden, false);
  assert.equal(director.getState().playing, true);
  assert.equal(director.getState().trackId, "dobuita");

  // Resuming overrides Dobuita BGM again; stopping restores it
  runtime.play();
  assert.equal(director.getState().playing, false);
  runtime.stop();
  assert.equal(director.getState().playing, true);
  assert.equal(director.getState().trackId, "dobuita");
  runtime.dispose();
  director.dispose();
});

test("cutscene interruption pauses cassette, yields audio to cutscene music, and restores cleanly after cutscene", () => {
  const { director } = createTestMusicDirector();
  const cassetteAudio = createFakeAudio();
  const runtime = new CassettePlayerRuntime({
    musicControls: director,
    audioFactory: () => cassetteAudio,
    storage: createMemoryStorage(),
    autoResumeAfterCutscene: true,
  });

  director.setWorld("jomo");
  runtime.play("tape_shenmue");
  cassetteAudio.currentTime = 55;
  assert.equal(director.getState().playing, false);

  // Cutscene starts -> cassette pauses, releases override, cutscene temporary track plays
  runtime.setCutsceneActive(true);
  assert.equal(runtime.getState().state, CASSETTE_STATE.PAUSED);
  assert.equal(runtime.getState().cutsceneInterrupted, true);
  assert.equal(runtime.getState().bgmOverridden, false);
  assert.equal(cassetteAudio.paused, true);

  assert.equal(director.playTemporaryTrack("cutscene-op", { loop: false }, "cutscene"), true);
  assert.equal(director.getState().playing, true);
  assert.equal(director.getState().trackId, "cutscene-op");
  assert.equal(director.getState().temporary, true);

  // Cutscene finishes -> temporary track stops, cassette resumes from 55s and re-engages override
  director.stopTemporaryTrack("cutscene-op", "cutscene");
  runtime.setCutsceneActive(false);
  assert.equal(runtime.getState().state, CASSETTE_STATE.PLAYING);
  assert.equal(runtime.getState().cutsceneInterrupted, false);
  assert.equal(runtime.getState().currentTime, 55);
  assert.equal(runtime.getState().bgmOverridden, true);
  assert.equal(director.getState().playing, false);

  // If user explicitly stops during a cutscene, ending the cutscene restores area BGM instead
  runtime.setCutsceneActive(true);
  runtime.stop();
  runtime.setCutsceneActive(false);
  assert.equal(runtime.getState().state, CASSETTE_STATE.STOPPED);
  assert.equal(director.getState().playing, true);
  assert.equal(director.getState().trackId, "hazuki-residence");

  runtime.dispose();
  director.dispose();
});

test("inventory ownership filtering restricts playback when allowUnownedCatalog is false", () => {
  const owned = getOwnedCassetteTapes([{ key: "tape_hip_de_hop", quantity: 1 }]);
  assert.deepEqual(
    owned.map((t) => t.key),
    ["tape_hip_de_hop", "tape_shenmue", "tape_sha_hua"],
  );

  const runtime = new CassettePlayerRuntime({
    audioFactory: createFakeAudio,
    storage: createMemoryStorage(),
    allowUnownedCatalog: false,
  });

  // Unowned tape cannot be selected
  assert.equal(runtime.play("tape_space_harrier"), false);
  // Default Hazuki Residence starter tape can be played
  assert.equal(runtime.play("tape_shenmue"), true);

  // Receiving raffle tape in inventory unlocks it
  runtime.setInventory([{ key: "tape_space_harrier", quantity: 1 }]);
  assert.equal(runtime.play("tape_space_harrier"), true);
  assert.equal(runtime.getState().activeTapeKey, "tape_space_harrier");
  runtime.dispose();
});
