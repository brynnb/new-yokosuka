import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseIpacActivityArchive } from "../tools/lib/NativeAseqActivityPack.mjs";
import { parseNativeHandRig } from "../src/NativeHandRig.js";
import {
  parseNativeHandMotionArchive,
  sampleNativeHandMotionPose,
} from "../src/NativeHandMotion.js";

test("parses HMOT_SYG.BIN from Bunkado TUBA.PKS and samples HMN_SYG_TUBA_0116", () => {
  const pks = parseIpacActivityArchive(
    fs.readFileSync("extracted_disc2_v2/data/SCENE/02/DKTY/TUBA.PKS"),
  );
  const hmotBytes = pks.members.find((m) => m.name === "HMOT_SYG.BIN")?.bytes;
  assert.ok(hmotBytes);

  const archive = parseNativeHandMotionArchive(hmotBytes);
  assert.equal(archive.minId, 10001);
  assert.equal(archive.maxId, 10002);
  assert.equal(archive.clips.length, 2);

  const clip = archive.clipsById.get(10002);
  assert.equal(clip.name, "HMN_SYG_TUBA_0116");
  assert.equal(clip.durationFrames, 400);
  assert.equal(clip.nodeCount, 71);
  assert.equal(clip.channels.length, 91);

  const rig = parseNativeHandRig(
    fs.readFileSync("play/assets/dobuita/bunkado-handguard/KOT_HM.BIN"),
  );
  const pose0 = sampleNativeHandMotionPose(clip, rig, 0);
  const pose123 = sampleNativeHandMotionPose(clip, rig, 123);
  assert.equal(pose0.length, 71 * 3);

  // Node index 7 (boneId 45, finger joint rz) bends from -0.35 deg at f=0 to -75.98 deg at f=123.
  const bone45ZOffset = rig.records[7].boneId * 3 + 2;
  const deg0 = pose0[bone45ZOffset] * 360 / 0x10000;
  const deg123 = pose123[bone45ZOffset] * 360 / 0x10000;
  assert.ok(Math.abs(deg0 - (-0.35)) < 0.1, `expected ~-0.35 deg, got ${deg0}`);
  assert.ok(Math.abs(deg123 - (-75.98)) < 0.1, `expected ~-75.98 deg, got ${deg123}`);
});

test("parses HMOT_JBX.BIN and HMOT_YKA.BIN cleanly", () => {
  for (const file of [
    "extracted_disc2_v2/data/SCENE/02/DBHB/HMOT_JBX.BIN",
    "extracted_disc2_v2/data/SCENE/02/DJAZ/HMOT_YKA.BIN",
  ]) {
    const archive = parseNativeHandMotionArchive(fs.readFileSync(file));
    assert.ok(archive.clips.length >= 2);
    for (const clip of archive.clips) {
      assert.equal(clip.nodeCount, 71);
      assert.ok(clip.durationFrames > 0);
    }
  }
});
