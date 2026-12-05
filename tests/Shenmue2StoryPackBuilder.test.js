import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { parseAuthCamera } from "../src/AuthCamera.js";
import { parseAuthMovement } from "../src/AuthMovement.js";
import { parseAuthSequence } from "../src/AuthSequence.js";
import { parseAuthStrings } from "../src/AuthStrings.js";
import { Shenmue2MotLoader } from "../src/Shenmue2MotLoader.js";
import {
  PROFILE_NAMES,
  buildShenmue2StoryPack,
} from "../tools/cutscenes/build_shenmue2_story_pack.mjs";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const PACKS_ROOT = path.join(REPO_ROOT, "play/assets/shenmue2");
const SHA256_RE = /^[0-9a-f]{64}$/;
const PERSONAL_PATH_PATTERNS = [
  /\/home\/[a-z0-9._-]+/i,
  /\/mnt\/[a-z0-9._-]+/i,
  /\/run\/user\//i,
  /\/Users\/[a-z0-9._-]+/i,
  /[A-Za-z]:\\Users\\/i,
];

const EXPECTED_PROFILES = Object.freeze({
  "opening-arrival": { disc: 1, areas: ["OP02", "0004", "AR01"], minScenes: 15, minMotionBanks: 4 },
  "bag-theft": { disc: 1, areas: ["AR02"], minScenes: 4, minMotionBanks: 2 },
  "wong-chase": { disc: 1, areas: ["AR02", "CWON"], minScenes: 16, minMotionBanks: 4 },
  "guest-house": { disc: 1, areas: ["WS00", "WSY0"], minScenes: 3, minMotionBanks: 2 },
  "yan-tin": { disc: 1, areas: ["WKA0"], minScenes: 1, minMotionBanks: 1 },
  "man-mo-temple": { disc: 1, areas: ["WB01"], minScenes: 1, minMotionBanks: 1 },
  "da-yuan": { disc: 1, areas: ["WTA0"], minScenes: 3, minMotionBanks: 2 },
  "wude-jianmin": { disc: 1, areas: ["WK00"], minScenes: 7, minMotionBanks: 2 },
  "wude-zhangyu": { disc: 1, areas: ["WN00"], minScenes: 6, minMotionBanks: 2 },
  "wude-zhoushan": { disc: 1, areas: ["WESM"], minScenes: 6, minMotionBanks: 2 },
  "wude-guixiang": { disc: 1, areas: ["WK00"], minScenes: 2, minMotionBanks: 2 },
  "man-mo-chores": { disc: 1, areas: ["WB01"], minScenes: 7, minMotionBanks: 2 },
  "da-yuan-ending": { disc: 1, areas: ["WTA0"], minScenes: 1, minMotionBanks: 1 },
  "chawan-sign": { disc: 1, areas: ["WT00"], minScenes: 9, minMotionBanks: 1 },
  "airing-books": { disc: 2, areas: ["WBBK"], minScenes: 5, minMotionBanks: 1 },
  "man-mo-bistro": { disc: 2, areas: ["TOFB"], minScenes: 7, minMotionBanks: 2 },
  "beverly-hills-wharf": { disc: 2, areas: ["AB00"], minScenes: 3, minMotionBanks: 1 },
  "ren-of-the-heavens": { disc: 2, areas: ["AK00"], minScenes: 1, minMotionBanks: 1 },
  "kowloon-arrival": { disc: 3, areas: ["Q100"], minScenes: 1, minMotionBanks: 0 },
  "kowloon-rens-hideout": { disc: 3, areas: ["QRR0"], minScenes: 3, minMotionBanks: 2 },
  "kowloon-yuans-room": { disc: 3, areas: ["QEDJ"], minScenes: 2, minMotionBanks: 2 },
  "kowloon-yuanda-zhu": { disc: 3, areas: ["QDKJ"], minScenes: 3, minMotionBanks: 2 },
  "kowloon-yellow-head-rooftop": { disc: 3, areas: ["QFRR"], minScenes: 9, minMotionBanks: 5 },
  "guilin-langhuishan": { disc: 4, areas: ["KRH1"], minScenes: 2, minMotionBanks: 2 },
  "guilin-path-to-bailu": { disc: 4, areas: ["KWW1"], minScenes: 2, minMotionBanks: 2 },
  "guilin-shenhuas-house": { disc: 4, areas: ["KSH1"], minScenes: 25, minMotionBanks: 10 },
});

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function loadStagedManifest(profileName) {
  const manifestPath = path.join(PACKS_ROOT, profileName, "manifest.json");
  assert.equal(
    fs.existsSync(manifestPath),
    true,
    `Expected staged manifest at play/assets/shenmue2/${profileName}/manifest.json`,
  );
  const raw = fs.readFileSync(manifestPath, "utf8");
  const parsed = JSON.parse(raw);
  return { manifestPath, raw, parsed };
}

test("all 26 Disc 1–4 Shenmue II story profiles are defined", () => {
  assert.deepEqual([...PROFILE_NAMES], Object.keys(EXPECTED_PROFILES));
});

for (const profileName of Object.keys(EXPECTED_PROFILES)) {
  const expected = EXPECTED_PROFILES[profileName];

  test(`profile ${profileName}: manifest schema, non-empty scenes/cameras/actors, zero personal paths`, () => {
    const { raw, parsed } = loadStagedManifest(profileName);

    for (const pattern of PERSONAL_PATH_PATTERNS) {
      assert.equal(
        pattern.test(raw),
        false,
        `Manifest for ${profileName} must not contain personal path matching ${pattern}`,
      );
    }

    assert.equal(parsed.schema, "new-yokosuka-shenmue2-story-pack-v1");
    assert.equal(parsed.game, "s2");
    assert.equal(parsed.disc, `shenmue2-disc${expected.disc}`);
    assert.equal(parsed.profile, profileName);
    assert.equal(parsed.generatedBy, "tools/cutscenes/build_shenmue2_story_pack.mjs");
    assert.deepEqual(parsed.areas, expected.areas);

    assert.ok(Array.isArray(parsed.source?.files) && parsed.source.files.length > 0);
    for (const file of parsed.source.files) {
      assert.match(file.sha256, SHA256_RE, `Invalid source SHA-256 for ${file.path}`);
      assert.ok(file.path.startsWith(`disc${expected.disc}/data/SCENE/0${expected.disc}/`));
      assert.ok(Number.isSafeInteger(file.bytes) && file.bytes > 0);
    }

    assert.ok(Array.isArray(parsed.actorTags) && parsed.actorTags.length > 0);
    assert.equal(new Set(parsed.actorTags).size, parsed.actorTags.length);

    assert.ok(
      Array.isArray(parsed.motionBanks)
        && parsed.motionBanks.length >= expected.minMotionBanks,
    );
    const bankIds = new Set();
    for (const bank of parsed.motionBanks) {
      assert.ok(bank.id && !bankIds.has(bank.id));
      bankIds.add(bank.id);
      assert.equal(bank.format, "Shenmue2MOT");
      assert.match(bank.sha256, SHA256_RE);
      assert.ok(bank.path.startsWith(`play/assets/shenmue2/${profileName}/`));
      assert.ok(bank.sequenceCount > 0);
      assert.equal(bank.validSequenceCount, bank.sequenceCount);
    }

    assert.ok(Array.isArray(parsed.scenes) && parsed.scenes.length >= expected.minScenes);
    const seenActivityIds = new Set();
    for (const scene of parsed.scenes) {
      assert.ok(scene.activityId && !seenActivityIds.has(scene.activityId));
      seenActivityIds.add(scene.activityId);
      assert.equal(scene.aseq.version, 7);
      assert.equal(scene.aseq.timelineComplete, true);
      assert.ok(scene.durationFrames > 0);
      assert.ok(Array.isArray(scene.cameras) && scene.cameras.length > 0);
      assert.ok(Array.isArray(scene.actors) && scene.actors.length > 0);
      assert.equal(scene.movement.actorCount, scene.actors.length);
      assert.match(scene.sha256, SHA256_RE);
      assert.equal(scene.sha256, scene.trckSha256);
      for (const actorTag of scene.actors) {
        assert.ok(parsed.actorTags.includes(actorTag));
      }
      for (const motion of scene.motions) {
        assert.equal(motion.resolved, true, `Unresolved motion in ${scene.activityId}`);
        assert.ok(bankIds.has(motion.motionBankId));
      }
      assert.ok(Array.isArray(scene.voices));
      assert.ok(Array.isArray(scene.sounds));
    }

    assert.equal(parsed.summary.sceneCount, parsed.scenes.length);
    assert.equal(parsed.summary.motionBankCount, parsed.motionBanks.length);
    assert.equal(parsed.summary.actorTagCount, parsed.actorTags.length);
    assert.equal(parsed.summary.allTimelinesComplete, true);
    assert.equal(parsed.summary.allAmovActorsValid, true);
    assert.equal(parsed.summary.allMotionsResolved, true);
    assert.deepEqual(parsed.summary.aseqVersions, [7]);
  });

  test(`profile ${profileName}: staged outputs match deterministic SHA-256 hashes and re-parse cleanly`, () => {
    const { parsed } = loadStagedManifest(profileName);
    const outputMap = new Map();

    assert.ok(Array.isArray(parsed.outputs) && parsed.outputs.length > 0);
    for (const output of parsed.outputs) {
      assert.match(output.sha256, SHA256_RE);
      assert.ok(output.path.startsWith(`play/assets/shenmue2/${profileName}/`));
      const absPath = path.join(REPO_ROOT, output.path);
      assert.equal(fs.existsSync(absPath), true, `Missing staged file ${output.path}`);
      const bytes = fs.readFileSync(absPath);
      assert.equal(bytes.length, output.byteLength, `Byte length mismatch for ${output.path}`);
      assert.equal(sha256(bytes), output.sha256, `SHA-256 mismatch for ${output.path}`);
      outputMap.set(output.path, { output, bytes });
    }

    for (const bank of parsed.motionBanks) {
      const staged = outputMap.get(bank.path);
      assert.ok(staged, `Motion bank ${bank.path} not listed in outputs`);
      assert.equal(staged.output.sha256, bank.sha256);
      const reparsed = Shenmue2MotLoader.parse(staged.bytes);
      assert.equal(reparsed.sequences.length, bank.sequenceCount);
      assert.equal(reparsed.header.motionIdLowerBound, bank.motionIdLowerBound);
      assert.equal(reparsed.header.motionIdUpperBound, bank.motionIdUpperBound);
    }

    for (const scene of parsed.scenes) {
      const staged = outputMap.get(scene.assetPath);
      assert.ok(staged, `Scene track ${scene.assetPath} not listed in outputs`);
      assert.equal(staged.output.sha256, scene.sha256);
      const seq = parseAuthSequence(staged.bytes);
      const cam = parseAuthCamera(staged.bytes);
      const mov = parseAuthMovement(staged.bytes);
      const str = parseAuthStrings(staged.bytes);
      assert.equal(seq.version, 7);
      assert.equal(seq.durationFrames, scene.durationFrames);
      assert.deepEqual([...seq.actors], scene.actors);
      assert.equal(cam.cameras.length, scene.cameras.length);
      assert.equal(mov.actors.length, scene.movement.actorCount);
      assert.equal(str.strings.length, scene.strings.count);
      assert.equal(seq.sounds.length, scene.sounds.length);
    }
  });
}

const discRoot = process.env.SHENMUE2_DISC1_EXTRACTED_ROOT || null;
const discAvailable = Boolean(
  discRoot
    && (fs.existsSync(path.join(discRoot, "SCENE/01"))
      || fs.existsSync(path.join(discRoot, "data/SCENE/01"))),
);

test(
  "deterministic rebuild from Discs 1–4 matches all 26 staged manifests byte-for-byte",
  { skip: !discAvailable && "set SHENMUE2_DISC1_EXTRACTED_ROOT to verify live Disc 1–4 rebuild" },
  () => {
    for (const profileName of PROFILE_NAMES) {
      const { raw } = loadStagedManifest(profileName);
      const rebuilt = buildShenmue2StoryPack(profileName, discRoot);
      assert.equal(rebuilt.serializedManifest, raw);
    }
  },
);
