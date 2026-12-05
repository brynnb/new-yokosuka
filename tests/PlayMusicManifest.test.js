import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { registerNativeAseqMusic } from "../tools/lib/NativeAseqAudioPack.mjs";
import { resolveRuntimeAssetUrl } from "../src/RuntimeAssets.js";
import test from "node:test";

const manifest = JSON.parse(
  readFileSync("public/music/manifest.json", "utf8"),
);
const s2ViewerManifest = JSON.parse(
  readFileSync("public/music/shenmue2-asset-viewer-manifest.json", "utf8"),
);
const runtimeAssets = JSON.parse(
  readFileSync("src/runtime-assets.generated.json", "utf8"),
).assets;

const sidebarWorlds = [
  "interior",
  "exterior",
  "yamanose",
  "sakuragaoka",
  "dobuita",
  "mfsy",
  "mksg",
  "mfbt",
  "ma00",
  "ma00race",
];

test("assigns a rendered track to each music-enabled /play sidebar world", () => {
  for (const worldId of sidebarWorlds) {
    const assignment = manifest.worlds[worldId];
    assert.ok(assignment, `${worldId} has no music assignment`);
    assert.ok(
      manifest.tracks[assignment.track],
      `${worldId} references ${assignment.track}`,
    );
    assert.match(
      assignment.mappingKind,
      /^(native|representative|user-selected)-/,
    );
    assert.ok(assignment.evidence.length > 20);
  }
});

test("uses the native Shenmue main-menu sequence for the account flow", () => {
  assert.equal(
    manifest.worlds["account-menu"].track,
    "shenmue-main-menu",
  );
  assert.equal(
    manifest.tracks["shenmue-main-menu"].source.file,
    "SPP004.SND",
  );
});

test("Hazuki Grounds shares the Hazuki Residence Interior music", () => {
  assert.equal(
    manifest.worlds.exterior.track,
    manifest.worlds.interior.track,
  );
  assert.equal(
    manifest.worlds.exterior.gain,
    manifest.worlds.interior.gain,
  );
});

test("uses the supplied racing track only for Forklift Races", () => {
  assert.equal(manifest.worlds.ma00.track, "forklift");
  assert.equal(manifest.worlds.ma00race.track, "forklift-racing");
  assert.equal(
    manifest.tracks["forklift-racing"].url,
    "/music/forklift-racing.mp3",
  );
});

test("exploration defaults use verified FREE banks without story-specific cues", () => {
  for (const world of ["yamanose", "sakuragaoka", "dobuita"]) {
    assert.equal(manifest.worlds[world].track, "free-1");
  }
  assert.equal(manifest.worlds.mfsy.track, "free-5");
  assert.equal(manifest.worlds.mfbt.track, "free-5");
  assert.equal(manifest.worlds.mksg.track, "free-10");
  for (const [id, disc, file] of [
    ["free-1", 1, "FRE0100.SND"],
    ["free-5", 2, "FRE1400.SND"],
    ["free-10", 2, "FRE1300.SND"],
  ]) {
    assert.equal(manifest.tracks[id].source.disc, disc);
    assert.equal(manifest.tracks[id].source.file, file);
    assert.equal(manifest.tracks[id].source.track, 0);
  }
});

test("You Arcade has no background music assignment; Nightfall stays available separately", () => {
  assert.equal(manifest.worlds.arcade, undefined);
  assert.equal(manifest.tracks["old-warehouse-district"].source.file, "BGM109.SND");
});

test("music assets match their provenance manifest", () => {
  const oneShotTracks = new Set([
    "dobuita-selector-18",
    "op00-open1",
    "op00-open2",
    "bgm120",
    "op00-dream-tsm006",
    "nozomi-home",
    "closing-credits-rim004",
  ]);
  for (const [trackId, track] of Object.entries(manifest.tracks)) {
    if (track.url.startsWith("/")) {
      const assetPath = `public${track.url}`;
      const record = runtimeAssets[assetPath];
      assert.ok(record, `${assetPath} is missing from runtime-assets.generated.json`);
      assert.ok(record.size > 100_000, `${assetPath} is unexpectedly small`);
      assert.equal(record.sha256, track.sha256, `${trackId} sha256 disagrees with runtime asset registry`);
      if (existsSync(assetPath)) {
        assert.ok(statSync(assetPath).size > 100_000, `${assetPath} is unexpectedly small`);
        const digest = createHash("sha256")
          .update(readFileSync(assetPath))
          .digest("hex");
        assert.equal(digest, track.sha256);
      }
    } else {
      assert.doesNotThrow(() => new URL(track.url));
      assert.match(track.sha256, /^[a-f0-9]{64}$/);
    }
    assert.equal(track.loop, !oneShotTracks.has(trackId));
    assert.ok(track.durationSeconds > 0);
    assert.match(track.url, /\.(?:mp3|ogg)$/);
    if (track.source.kind === "provided-audio-file") {
      assert.match(track.source.file, /\.(?:mp3|ogg|webm)$/);
      assert.match(track.source.sha256, /^[a-f0-9]{64}$/);
    } else if (track.source.format === "CDDA") {
      assert.equal(track.source.disc, 3);
      assert.equal(track.source.track, 5);
      assert.equal(track.durationSeconds, track.source.byteLength / (track.source.sampleRate * track.source.channels * 2));
      assert.match(track.source.sha256, /^[a-f0-9]{64}$/);
    } else if (track.source.file.endsWith(".SND")) {
      assert.equal(track.durationSeconds, trackId === "closing-credits-rim004" ? 560 : 180);
      assert.match(track.source.file, /\.SND$/);
    } else {
      assert.match(track.source.file, /\.AFS#.+\.str$/i);
    }
  }
});

test("registering another cinematic preserves the shared track's one-shot default and content hash", t => {
  const root = mkdtempSync(path.join(os.tmpdir(), "ny-aseq-music-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const musicDir = path.join(root, "public/music");
  mkdirSync(musicDir, { recursive: true });
  const bytes = Buffer.from("rendered test music");
  const source = { id: "test-source", bankSha256: "test-bank", file: "BGM120.SND", group: 0, track: 0 };
  const definition = { id: "bgm120", sourceId: source.id, bankHash: source.bankSha256, label: "Opening" };
  const manifestPath = path.join(musicDir, "manifest.json");
  writeFileSync(path.join(musicDir, "test.ogg"), bytes);
  writeFileSync(path.join(musicDir, "asset-viewer-manifest.json"), JSON.stringify({
    tracks: { [source.id]: { source, ogg_url: "/music/test.ogg", durationSeconds: 180 } },
  }));
  writeFileSync(manifestPath, JSON.stringify({ tracks: {} }));
  registerNativeAseqMusic(root, { ...definition, loop: false });
  registerNativeAseqMusic(root, { ...definition, label: "Battle" });
  const registered = JSON.parse(readFileSync(manifestPath)).tracks.bgm120;
  assert.equal(registered.loop, false);
  assert.equal(registered.label, "Opening");
  assert.equal(registered.sha256, createHash("sha256").update(bytes).digest("hex"));
});

test("selector 18 ships its exact one-shot BGM013 render", () => {
  const track = manifest.tracks["dobuita-selector-18"];
  assert.equal(track.source.file, "BGM013.SND");
  assert.equal(track.source.groupCommand, "A8250000");
  assert.equal(track.loop, false);
});

test("OP02 exposes its exact BGM019 owner-command sequence", () => {
  const track = manifest.tracks.bgm019;
  assert.equal(track.source.file, "BGM019.SND");
  assert.equal(track.source.groupCommand, "A82B0000");
  assert.equal(
    track.sha256,
    "8391040bbbf0f68382665410173091b36188936510500fd45e646294a3441f9d",
  );
});

test("assigns authentic Shenmue II exploration tracks to all Hong Kong, Kowloon, and Guilin worlds", () => {
  const bundles = JSON.parse(
    readFileSync("play/data/scenery-bundles.generated.json", "utf8"),
  ).bundles;
  const allS2Worlds = Object.keys(bundles).filter((id) => id.startsWith("s2"));
  assert.ok(allS2Worlds.length >= 134, `expected all Shenmue II worlds, found ${allS2Worlds.length}`);

  const viewerByOgg = new Map(
    Object.values(s2ViewerManifest.tracks).map((entry) => [entry.ogg_url, entry]),
  );

  for (const worldId of allS2Worlds) {
    const assignment = manifest.worlds[worldId];
    assert.ok(assignment, `Shenmue II world ${worldId} has no music assignment`);
    const track = manifest.tracks[assignment.track];
    assert.ok(track, `${worldId} references missing track ${assignment.track}`);
    assert.match(assignment.mappingKind, /^(native|representative|user-selected)-/);
    assert.ok(assignment.evidence.length > 20, `${worldId} evidence too short`);
    assert.ok(track.url.startsWith("/music/shenmue2/"), `${worldId} should use a Shenmue II track`);
    const viewerTrack = viewerByOgg.get(track.url);
    assert.ok(viewerTrack, `${track.url} not found in shenmue2-asset-viewer-manifest.json`);
    assert.equal(track.source.id, viewerTrack.source.id);
    assert.equal(track.source.file, viewerTrack.source.file);
    assert.ok(resolveRuntimeAssetUrl(track.url).includes(track.url.replace(/^\//, "")));
  }

  // Spot-check key Disc 1-4 districts, interiors, Kowloon, and Guilin
  const expected = {
    s2ar01: "s2-workers-pier-day",
    s2ar02: "s2-workers-pier-day",
    s2ar03: "s2-queens-street-day",
    s2ak00: "s2-fortunes-pier-day",
    s2ws00: "s2-green-market-quarter-day",
    s2wk00: "s2-south-carmain-quarter-day",
    s2wn00: "s2-lucky-charm-quarter-day",
    s2we00: "s2-golden-quarter-day",
    s2wr00: "s2-white-dynasty-quarter-day",
    s2wt00: "s2-wise-mens-quarter-day",
    s2wb00: "s2-scarlet-hills-day",
    s2wsy0: "s2-come-over-guest-house",
    s2wb01: "s2-man-mo-temple",
    s2wka0: "s2-yan-tin-apartments",
    s2wta0: "s2-da-yuan-apartments",
    s2wesm: "s2-wan-chai-electrical-goods",
    s2d2wbbk: "s2-airing-out-books",
    s2d2tofb: "s2-man-mo-temple",
    s2d2ab00: "s2-beverly-hills-wharf-day",
    s2d3q100: "s2-thousand-white-quarter-day",
    s2d3q200: "s2-stand-quarter-day",
    s2d3q300: "s2-dimsum-quarter-day",
    s2d3qr00: "s2-dragon-street-day",
    s2d3qb00: "s2-great-view-building",
    s2d3qd00: "s2-ghost-hall-building",
    s2d3qe00: "s2-moon-child-orphanage",
    s2d3qf39: "s2-yellow-head-top-floors",
    s2d3qf40: "s2-yellow-head-3-4f",
    s2d3qfrr: "s2-up-the-roof",
    s2d4krh1: "s2-langhuishan",
    s2d4ksh1: "s2-shenhuas-house-day",
    s2d4kwm1: "s2-green-field",
    s2d4kww1: "s2-path-through-a-wood",
    s2d4krc1: "s2-crag-day",
    s2d4krm3: "s2-guilin",
  };
  for (const [worldId, trackId] of Object.entries(expected)) {
    assert.equal(manifest.worlds[worldId].track, trackId, worldId);
  }
});
