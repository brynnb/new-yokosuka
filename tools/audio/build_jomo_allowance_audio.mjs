#!/usr/bin/env node
import {createHash} from "node:crypto";
import {execFileSync} from "node:child_process";
import {copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import path from "node:path";
import {parseDTPK} from "../lib/dtpk.mjs";
import {decodedDTPKSample, encodeDeterministicWebMOpus, normalizeDTPKDumpWav, setPcmSampleRate} from "../lib/DTPKAudioPack.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const extracted = process.env.SHENMUE_DISC1_EXTRACTED_ROOT || path.join(root, "extracted_files");
const scene = path.join(extracted, "data/SCENE/01");
const bank = path.join(scene, "SOUND/F1OMOYAA.SND");
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const map = readFileSync(path.join(scene, "JOMO/MAPINFO.BIN"));
const bytes = readFileSync(bank);
const command = "a9056900";
if (hash(map) !== "4af865fbb62a06e917d6625149f4bcf77fa6a6bba19b08b8433440f96712a2b9"
  || hash(bytes) !== "41cdccd04ef8f4835a946f3f1ada404d4f1607adbae6c4bf8da5b825d23c9abb") {
  throw Error("Original JOMO allowance source changed");
}
// JOMO helper 0x573dc calls sound operation 0x006c with [0x006905a9,0,0]
// at 0x57ace, immediately before releasing and hiding the KFUT envelope.
const track = parseDTPK(bytes).groups.find(group => group.descriptorHex === "a905")?.tracks[0x69];
const cue = track?.entries[0];
if (track?.commandHex !== command || track.entries.length !== 1
  || cue.playbackId !== 59 || cue.sampleId !== 56 || cue.sampleRate !== 11025) {
  throw Error("Original JOMO allowance bank route changed");
}
const asset = `public/audio/world/f1omoyaa/${command}.webm`;
const temporary = mkdtempSync(path.join(tmpdir(), "ny-jomo-allowance-"));
try {
  const staged = path.join(temporary, "F1OMOYAA.SND");
  copyFileSync(bank, staged);
  const decoder = path.resolve(process.env.DTPK_DUMP || path.join(root, ".disc-work/pool-audio/dtpkdump/DTPKDump.py"));
  execFileSync(process.env.DTPK_PYTHON || "python3", [decoder, "-wavconv", staged], {cwd: temporary});
  const filename = decodedDTPKSample(temporary, cue.sampleId, "F1OMOYAA");
  const wav = setPcmSampleRate(normalizeDTPKDumpWav(readFileSync(path.join(temporary, filename)), filename), cue.sampleRate);
  writeFileSync(path.join(root, asset), encodeDeterministicWebMOpus(wav, `F1OMOYAA:${command}`));
  execFileSync(process.execPath, ["tools/runtime-assets.mjs", "update", asset], {cwd: root, stdio: "inherit"});
} finally {
  rmSync(temporary, {recursive:true});
}
