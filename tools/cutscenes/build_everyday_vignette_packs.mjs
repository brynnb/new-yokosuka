#!/usr/bin/env node

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  buildNativeAseqActivityPack,
  parseIpacActivityArchive,
  sha256,
} from "../lib/NativeAseqActivityPack.mjs";
import { parseAuthSequence } from "../../src/AuthSequence.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const disc1Root = [
  process.env.SHENMUE_DISC1_EXTRACTED_ROOT,
  path.join(root, "extracted_files"),
].filter(Boolean).find(existsSync);
const disc3Root = [
  process.env.SHENMUE_DISC3_EXTRACTED_ROOT,
  path.join(root, "extracted_disc3_v2"),
].filter(Boolean).find(existsSync);

if (!disc1Root) throw new Error("Shenmue Disc 1 extraction not found");
if (!disc3Root) throw new Error("Shenmue Disc 3 extraction not found");

const motionBinPath = [
  path.join(root, ".disc-work/runtime-motion/MOTION.BIN"),
  path.join(root, "public/motion/MOTION.BIN"),
].find(existsSync);
const motionBinBytes = motionBinPath ? readFileSync(motionBinPath) : null;
const canonicalBank0 = motionBinBytes ? {
  bank: 0,
  sourcePath: motionBinPath,
  assetPath: "/motion/MOTION.BIN",
  byteLength: motionBinBytes.length,
  sha256: sha256(motionBinBytes),
  parseOptions: { sourceSequenceBase: 0 },
} : null;
const canonicalBank2 = motionBinBytes ? {
  bank: 2,
  sourcePath: motionBinPath,
  assetPath: "/motion/MOTION.BIN",
  byteLength: motionBinBytes.length,
  sha256: sha256(motionBinBytes),
  parseOptions: { sourceSequenceBase: 2 * 256 },
} : null;

const PACK_SPECS = [
  {
    id: "dobuita-vending-encounter",
    resourceName: "DJHN_01",
    disc: 1,
    sourcePath: path.join(disc1Root, "data/SCENE/01/D000/DJHN_01.PKS"),
    sourceManifestPath: "extracted_files/data/SCENE/01/D000/DJHN_01.PKS",
    outputDir: "play/assets/everyday/dobuita-vending-encounter",
    motionBankMember: "M_JUCE1.MOTN",
    includeBank2: false,
  },
  {
    id: "dobuita-nightfall",
    resourceName: "YORU",
    disc: 1,
    sourcePath: path.join(disc1Root, "data/SCENE/01/D000/YORU.PKS"),
    sourceManifestPath: "extracted_files/data/SCENE/01/D000/YORU.PKS",
    outputDir: "play/assets/everyday/dobuita-nightfall",
    motionBankMember: null,
    includeBank2: false,
  },
  {
    id: "sakuragaoka-nightfall",
    resourceName: "JDYA",
    disc: 1,
    sourcePath: path.join(disc1Root, "data/SCENE/01/JD00/JDYA.PKS"),
    sourceManifestPath: "extracted_files/data/SCENE/01/JD00/JDYA.PKS",
    outputDir: "play/assets/everyday/sakuragaoka-nightfall",
    motionBankMember: null,
    includeBank0: true,
    includeBank2: false,
  },
  {
    id: "harbor-bus-boarding",
    resourceName: "YBUS",
    disc: 3,
    sourcePath: path.join(disc3Root, "data/SCENE/03/MFSY/YBUS.PKS"),
    sourceManifestPath: "extracted_disc3_v2/data/SCENE/03/MFSY/YBUS.PKS",
    outputDir: "play/assets/everyday/harbor-bus-boarding",
    motionBankMember: "M_01BUS.MOTN",
    includeBank2: true,
  },
];

for (const spec of PACK_SPECS) {
  const bytes = readFileSync(spec.sourcePath);
  const archiveHash = sha256(bytes);
  const parsed = parseIpacActivityArchive(bytes, spec.sourceManifestPath);
  const expectedMembers = parsed.members.map(member => ({
    name: member.name,
    byteLength: member.bytes.length,
    sha256: sha256(member.bytes),
  }));
  const authMembers = parsed.members.filter(m => m.name.toUpperCase().endsWith(".AUTH"));
  const motionBanks = [];
  if (spec.motionBankMember) {
    motionBanks.push({ bank: 16, member: spec.motionBankMember });
  }
  if (spec.includeBank0 && canonicalBank0) {
    motionBanks.push(canonicalBank0);
  }
  if (spec.includeBank2 && canonicalBank2) {
    motionBanks.push(canonicalBank2);
  }
  const activities = authMembers.map((member, idx) => {
    const auth = parseAuthSequence(member.bytes);
    const actors = new Set();
    for (const f of auth.frames || []) {
      for (const c of f.commands || []) {
        if (c.actorTag) actors.add(c.actorTag);
      }
    }
    return {
      activityId: `${spec.resourceName}/${member.name}`,
      file: member.name,
      slot: idx,
      binding: { kind: "map-embedded-slot" },
      durationFrames: auth.durationFrames,
      actors: [...actors],
    };
  });
  const outputDirectory = path.join(root, spec.outputDir);
  buildNativeAseqActivityPack({
    generatedBy: "tools/cutscenes/build_everyday_vignette_packs.mjs",
    resourceName: spec.resourceName,
    disc: spec.disc,
    sourcePath: spec.sourcePath,
    sourceManifestPath: spec.sourceManifestPath,
    archiveSha256: archiveHash,
    expectedMembers,
    bindingEvidence: "tools/evidence/shenmue1-scripted-scene-inventory.json",
    selectionRule: `everyday AUTH vignette pack (${spec.id})`,
    outputDirectory,
    outputAssetPrefix: spec.outputDir,
    manifestPath: path.join(outputDirectory, "manifest.json"),
    motionBanks,
    activities,
  });
  console.log(`Built ${spec.id}: ${activities.length} activities -> ${spec.outputDir}/manifest.json`);
}
