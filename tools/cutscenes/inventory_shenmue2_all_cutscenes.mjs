#!/usr/bin/env node
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { parseAuthCamera } from "../../src/AuthCamera.js";
import { parseAuthSequence } from "../../src/AuthSequence.js";
import { parseAuthStrings } from "../../src/AuthStrings.js";
import { parseAuthTrack, readAuthTag } from "../../src/AuthTrack.js";
import {
  parseShenmue2AuthContainer,
  parseShenmue2Pks,
} from "../../src/Shenmue2AuthContainer.js";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
const DEFAULT_DISC_DATA_ROOT =
  "/mnt/data6tb/Projects/New Yokosuka/shenmue2-disc-data";
const DEFAULT_JSON_OUTPUT = path.join(
  REPO_ROOT,
  "tools/evidence/shenmue2-cutscene-inventory.json",
);
const DEFAULT_MD_OUTPUT = path.join(
  REPO_ROOT,
  "docs/reference/shenmue2-story-cutscene-catalog.generated.md",
);
const TICK_RATE = 30;
const DISCS = [1, 2, 3, 4];

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function roundSeconds(value) {
  return Math.round(value * 1000) / 1000;
}

function isPrintableTag(tag) {
  return /^[\x20-\x7e]{4}$/.test(tag);
}

function parseCliArgs(argv) {
  let discDataRoot =
    process.env.SHENMUE2_DISC_DATA_ROOT || DEFAULT_DISC_DATA_ROOT;
  let jsonOutput = DEFAULT_JSON_OUTPUT;
  let mdOutput = DEFAULT_MD_OUTPUT;
  let checkOnly = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--disc-data-root" && argv[i + 1]) {
      discDataRoot = argv[++i];
    } else if (arg === "--json-output" && argv[i + 1]) {
      jsonOutput = path.resolve(argv[++i]);
    } else if (arg === "--md-output" && argv[i + 1]) {
      mdOutput = path.resolve(argv[++i]);
    } else if (arg === "--check") {
      checkOnly = true;
    } else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: node tools/cutscenes/inventory_shenmue2_all_cutscenes.mjs [--disc-data-root <dir>] [--json-output <path>] [--md-output <path>] [--check]",
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return { discDataRoot, jsonOutput, mdOutput, checkOnly };
}

function walkFilesSorted(dirPath) {
  const results = [];
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFilesSorted(fullPath));
    } else if (entry.isFile()) {
      results.push(fullPath);
    }
  }
  return results;
}

function deriveAreaFromSceneRelPath(relToScene) {
  // relToScene looks like "01/OP02/MPK00.PKS" or "01/MAP0/..."
  const parts = relToScene.split("/").filter(Boolean);
  if (parts.length >= 2) return parts[1];
  return parts[0] || "UNKNOWN";
}

function collectActorTags(sequence) {
  const tags = [];
  const seen = new Set();
  const add = (tag) => {
    if (typeof tag === "string" && tag.length > 0 && !seen.has(tag)) {
      seen.add(tag);
      tags.push(tag);
    }
  };
  for (const tag of sequence.actors || []) add(tag);
  for (const frame of sequence.frames || []) {
    for (const cmd of frame.commands || []) {
      if (cmd.actorTag) add(cmd.actorTag);
    }
  }
  return tags;
}

function decodeTrckRecord({
  disc,
  area,
  archive,
  sourceKind,
  sourcePath,
  archiveMember,
  sceneTag,
  trckBytes,
  trckOffset,
  hasAuvw,
}) {
  const anomalies = [];
  let track = null;
  let chunks = [];
  try {
    track = parseAuthTrack(trckBytes);
    chunks = track.chunks.map((c) => c.tag);
  } catch (err) {
    anomalies.push(`TRCK: ${err.message}`);
  }

  let aseqVersion = null;
  let qstName = null;
  let durationFrames = null;
  let durationSeconds = null;
  let frameCount = 0;
  let actorTags = [];
  let voiceCueCount = 0;
  let soundCueCount = 0;
  let motionCueCount = 0;
  let cameraCutCount = 0;

  if (track) {
    try {
      const seq = parseAuthSequence(trckBytes);
      aseqVersion = seq.version;
      qstName = seq.qstFilename ?? null;
      durationFrames = seq.durationFrames;
      durationSeconds = roundSeconds(seq.durationFrames / TICK_RATE);
      frameCount = seq.frames.length;
      actorTags = collectActorTags(seq);
      motionCueCount = seq.motions.length;
      soundCueCount = seq.sounds.length;
      for (const frame of seq.frames) {
        for (const cmd of frame.commands) {
          if (cmd.type === 1) cameraCutCount += 1;
          else if (cmd.type === 5) voiceCueCount += 1;
        }
      }
    } catch (err) {
      anomalies.push(`ASEQ: ${err.message}`);
    }
  }

  let cameraCount = 0;
  if (track) {
    const hasAcam = Boolean(track.chunk("ACAM", { required: false }));
    if (hasAcam) {
      try {
        const acam = parseAuthCamera(trckBytes);
        cameraCount = acam.cameras.length;
      } catch (err) {
        anomalies.push(`ACAM: ${err.message}`);
      }
    }
  }

  let stringCount = 0;
  if (track) {
    const hasAstr = Boolean(track.chunk("ASTR", { required: false }));
    if (hasAstr) {
      try {
        const astr = parseAuthStrings(trckBytes);
        stringCount = astr.strings.length;
      } catch (err) {
        anomalies.push(`ASTR: ${err.message}`);
      }
    }
  }

  return {
    disc,
    area,
    archive,
    sourceKind,
    sourcePath,
    ...(archiveMember ? { archiveMember } : {}),
    sceneTag: sceneTag ?? null,
    qstName,
    aseqVersion,
    durationFrames,
    durationSeconds,
    frameCount,
    cameraCount,
    cameraCutCount,
    actorTags,
    voiceCueCount,
    soundCueCount,
    motionCueCount,
    stringCount,
    hasAuvw: Boolean(hasAuvw),
    chunks,
    trckOffsetHex: `0x${trckOffset.toString(16)}`,
    trckBytes: trckBytes.byteLength,
    trckSha256: sha256(trckBytes),
    anomalies,
  };
}

function scanMapinfoBuffer(buffer, { disc, area, archive, sourcePath }) {
  const records = [];
  const marker = Buffer.from("TRCK", "ascii");
  let offset = 0;

  while ((offset = buffer.indexOf(marker, offset)) !== -1) {
    if (offset + 8 > buffer.length) break;
    const trckSize = buffer.readUInt32LE(offset + 4);
    if (trckSize < 16 || trckSize % 4 !== 0 || offset + trckSize > buffer.length) {
      offset += 4;
      continue;
    }
    const trckSlice = buffer.subarray(offset, offset + trckSize);
    try {
      parseAuthTrack(trckSlice);
    } catch {
      offset += 4;
      continue;
    }

    let sceneTag = null;
    if (offset >= 8) {
      const candidate = buffer.subarray(offset - 8, offset - 4).toString("ascii");
      if (isPrintableTag(candidate)) {
        sceneTag = candidate;
      }
    }

    records.push(
      decodeTrckRecord({
        disc,
        area,
        archive,
        sourceKind: "mapinfo",
        sourcePath,
        archiveMember: null,
        sceneTag,
        trckBytes: trckSlice,
        trckOffset: offset,
        hasAuvw: false,
      }),
    );

    offset += trckSize;
  }

  return records;
}

function scanPksFile(bytes, { disc, area, archive, sourcePath }) {
  const records = [];
  const archiveAnomalies = [];
  let hasAuthorAuth = false;

  let pks;
  try {
    pks = parseShenmue2Pks(bytes);
  } catch (err) {
    archiveAnomalies.push({
      disc,
      area,
      archive,
      sourcePath,
      stage: "PKS",
      message: err.message,
    });
    return { records, archiveAnomalies, hasAuthorAuth };
  }

  const authEntries = pks.entries.filter(
    (entry) =>
      entry.filename.toUpperCase() === "AUTHOR.AUTH"
      || entry.extension.toUpperCase() === "AUTH",
  );

  for (const authEntry of authEntries) {
    if (authEntry.filename.toUpperCase() === "AUTHOR.AUTH") {
      hasAuthorAuth = true;
    }

    try {
      const container = parseShenmue2AuthContainer(authEntry.data);
      for (const scene of container.scenes) {
        records.push(
          decodeTrckRecord({
            disc,
            area,
            archive,
            sourceKind: "pks-author-auth",
            sourcePath,
            archiveMember: authEntry.filename,
            sceneTag: scene.tag,
            trckBytes: scene.trck,
            trckOffset: scene.offset,
            hasAuvw: Boolean(scene.auvw),
          }),
        );
      }
    } catch (err) {
      // Fallback check: see if it is a standalone TRCK or contains embedded TRCKs
      const view = new DataView(
        authEntry.data.buffer,
        authEntry.data.byteOffset,
        authEntry.data.byteLength,
      );
      const magic =
        authEntry.data.byteLength >= 4 ? readAuthTag(view, 0) : "";
      if (magic === "TRCK") {
        const rec = decodeTrckRecord({
          disc,
          area,
          archive,
          sourceKind: "pks-raw-trck",
          sourcePath,
          archiveMember: authEntry.filename,
          sceneTag: null,
          trckBytes: authEntry.data,
          trckOffset: 0,
          hasAuvw: false,
        });
        rec.anomalies.unshift(`AUTH container fallback (raw TRCK): ${err.message}`);
        records.push(rec);
      } else {
        archiveAnomalies.push({
          disc,
          area,
          archive,
          sourcePath,
          archiveMember: authEntry.filename,
          stage: "AUTH",
          message: err.message,
        });
      }
    }
  }

  return { records, archiveAnomalies, hasAuthorAuth };
}

function buildInventory(discDataRoot) {
  const cutscenes = [];
  const archiveAnomalies = [];
  const discStats = [];

  for (const disc of DISCS) {
    const sceneDir = path.join(
      discDataRoot,
      `shenmue2-disc${disc}-extracted`,
      "data",
      "SCENE",
    );
    if (!fs.existsSync(sceneDir)) {
      throw new Error(`Missing Shenmue II Disc ${disc} SCENE directory.`);
    }

    const files = walkFilesSorted(sceneDir);
    let mapinfoFilesScanned = 0;
    let mapinfoWithCutscenes = 0;
    let pksFilesScanned = 0;
    let pksWithAuthorAuth = 0;
    const discCutscenesStart = cutscenes.length;
    const allAreasSeen = new Set();

    for (const absPath of files) {
      const relToScene = path.relative(sceneDir, absPath).split(path.sep).join("/");
      const baseName = path.basename(absPath);
      const upperName = baseName.toUpperCase();
      const area = deriveAreaFromSceneRelPath(relToScene);
      const sourcePath = `disc${disc}/data/SCENE/${relToScene}`;

      if (upperName === "MAPINFO.BIN") {
        allAreasSeen.add(area);
        mapinfoFilesScanned += 1;
        const bytes = fs.readFileSync(absPath);
        const found = scanMapinfoBuffer(bytes, {
          disc,
          area,
          archive: baseName,
          sourcePath,
        });
        if (found.length > 0) mapinfoWithCutscenes += 1;
        cutscenes.push(...found);
      } else if (upperName.endsWith(".PKS")) {
        allAreasSeen.add(area);
        pksFilesScanned += 1;
        const bytes = fs.readFileSync(absPath);
        const { records, archiveAnomalies: anomalies, hasAuthorAuth } =
          scanPksFile(bytes, {
            disc,
            area,
            archive: baseName,
            sourcePath,
          });
        if (hasAuthorAuth) pksWithAuthorAuth += 1;
        cutscenes.push(...records);
        archiveAnomalies.push(...anomalies);
      }
    }

    const discCutscenes = cutscenes.slice(discCutscenesStart);
    const areasWithCutscenes = [...new Set(discCutscenes.map((c) => c.area))].sort();
    const discRecordAnomalies = discCutscenes.filter((c) => c.anomalies.length > 0).length;
    const discArchiveAnomalies = archiveAnomalies.filter((a) => a.disc === disc).length;

    discStats.push({
      disc,
      areasScanned: allAreasSeen.size,
      areasWithCutscenes: areasWithCutscenes.length,
      mapinfoFilesScanned,
      mapinfoWithCutscenes,
      pksFilesScanned,
      pksWithAuthorAuth,
      cutsceneCount: discCutscenes.length,
      mapinfoCutsceneCount: discCutscenes.filter((c) => c.sourceKind === "mapinfo").length,
      pksCutsceneCount: discCutscenes.filter((c) => c.sourceKind !== "mapinfo").length,
      totalDurationSeconds: roundSeconds(
        discCutscenes.reduce((sum, c) => sum + (c.durationSeconds || 0), 0),
      ),
      totalVoiceCues: discCutscenes.reduce((sum, c) => sum + c.voiceCueCount, 0),
      totalSoundCues: discCutscenes.reduce((sum, c) => sum + c.soundCueCount, 0),
      cutsceneAnomalyCount: discRecordAnomalies,
      archiveAnomalyCount: discArchiveAnomalies,
    });
  }

  // Group summary by disc + area
  const byDiscAreaMap = new Map();
  for (const c of cutscenes) {
    const key = `${c.disc}:${c.area}`;
    if (!byDiscAreaMap.has(key)) {
      byDiscAreaMap.set(key, {
        disc: c.disc,
        area: c.area,
        cutsceneCount: 0,
        mapinfoCount: 0,
        pksCount: 0,
        cameraTotal: 0,
        voiceCueCount: 0,
        soundCueCount: 0,
        totalDurationSeconds: 0,
        anomalyCount: 0,
        sceneTags: [],
        qstNames: [],
        archives: [],
      });
    }
    const row = byDiscAreaMap.get(key);
    row.cutsceneCount += 1;
    if (c.sourceKind === "mapinfo") row.mapinfoCount += 1;
    else row.pksCount += 1;
    row.cameraTotal += c.cameraCount;
    row.voiceCueCount += c.voiceCueCount;
    row.soundCueCount += c.soundCueCount;
    row.totalDurationSeconds = roundSeconds(
      row.totalDurationSeconds + (c.durationSeconds || 0),
    );
    if (c.anomalies.length > 0) row.anomalyCount += 1;
    if (c.sceneTag && !row.sceneTags.includes(c.sceneTag)) {
      row.sceneTags.push(c.sceneTag);
    }
    if (c.qstName && !row.qstNames.includes(c.qstName)) {
      row.qstNames.push(c.qstName);
    }
    if (!row.archives.includes(c.archive)) {
      row.archives.push(c.archive);
    }
  }

  const byDiscArea = [...byDiscAreaMap.values()].sort(
    (a, b) => a.disc - b.disc || a.area.localeCompare(b.area),
  );

  const uniqueAreasAcrossGame = [...new Set(cutscenes.map((c) => c.area))].sort();
  const uniqueTrckPayloads = new Set(cutscenes.map((c) => c.trckSha256)).size;
  const aseqVersions = [
    ...new Set(cutscenes.map((c) => c.aseqVersion).filter((v) => v !== null)),
  ].sort((a, b) => a - b);

  const totalCutsceneAnomalies = cutscenes.filter(
    (c) => c.anomalies.length > 0,
  ).length;

  return {
    schema: "new-yokosuka-shenmue2-cutscene-inventory-v1",
    sourceConvention: "disc{1..4}/data/SCENE/{01..04}/<AREA>/{MAPINFO.BIN,*.PKS}",
    tickRate: TICK_RATE,
    summary: {
      discCount: DISCS.length,
      discAreaPairsWithCutscenes: byDiscArea.length,
      uniqueAreasWithCutscenes: uniqueAreasAcrossGame.length,
      mapinfoFilesScanned: discStats.reduce((s, d) => s + d.mapinfoFilesScanned, 0),
      mapinfoWithCutscenes: discStats.reduce((s, d) => s + d.mapinfoWithCutscenes, 0),
      pksFilesScanned: discStats.reduce((s, d) => s + d.pksFilesScanned, 0),
      pksWithAuthorAuth: discStats.reduce((s, d) => s + d.pksWithAuthorAuth, 0),
      totalCutscenes: cutscenes.length,
      mapinfoCutscenes: cutscenes.filter((c) => c.sourceKind === "mapinfo").length,
      pksCutscenes: cutscenes.filter((c) => c.sourceKind !== "mapinfo").length,
      uniqueTrckPayloads,
      aseqVersions,
      totalDurationSeconds: roundSeconds(
        cutscenes.reduce((s, c) => s + (c.durationSeconds || 0), 0),
      ),
      totalCameras: cutscenes.reduce((s, c) => s + c.cameraCount, 0),
      totalVoiceCues: cutscenes.reduce((s, c) => s + c.voiceCueCount, 0),
      totalSoundCues: cutscenes.reduce((s, c) => s + c.soundCueCount, 0),
      totalMotionCues: cutscenes.reduce((s, c) => s + c.motionCueCount, 0),
      cutsceneAnomalyCount: totalCutsceneAnomalies,
      archiveAnomalyCount: archiveAnomalies.length,
    },
    discs: discStats,
    byDiscArea,
    archiveAnomalies,
    cutscenes,
  };
}

function formatDurationMinutes(seconds) {
  const mins = Math.floor(seconds / 60);
  const rem = (seconds - mins * 60).toFixed(1).padStart(4, "0");
  return `${mins}m ${rem}s`;
}

function escapeMd(value) {
  return String(value ?? "").replace(/\|/g, "\\|");
}

function renderMarkdown(inventory) {
  const { summary, discs, byDiscArea, archiveAnomalies, cutscenes } = inventory;
  const lines = [];

  lines.push("# Shenmue II story cutscene catalog");
  lines.push("");
  lines.push("Status: generated evidence; do not edit by hand");
  lines.push("");
  lines.push("Generated by `tools/cutscenes/inventory_shenmue2_all_cutscenes.mjs`.");
  lines.push("Full per-cutscene JSON evidence: `tools/evidence/shenmue2-cutscene-inventory.json`.");
  lines.push("");
  lines.push(
    "This catalog scans all four Shenmue II discs (`MAPINFO.BIN` embedded `TRCK` blocks and every `.PKS` `AUTHOR.AUTH` named scene record) using the verified `Shenmue2AuthContainer` and `AuthSequence` v7 parsers.",
  );
  lines.push("");

  lines.push("## Summary");
  lines.push("");
  lines.push("| Measurement | Value |");
  lines.push("| --- | ---: |");
  lines.push(`| Discs scanned | ${summary.discCount} |`);
  lines.push(`| Unique areas with cutscenes | ${summary.uniqueAreasWithCutscenes} |`);
  lines.push(`| Disc-area pairs with cutscenes | ${summary.discAreaPairsWithCutscenes} |`);
  lines.push(`| MAPINFO.BIN files scanned | ${summary.mapinfoFilesScanned} |`);
  lines.push(`| MAPINFO.BIN files with embedded TRCK | ${summary.mapinfoWithCutscenes} |`);
  lines.push(`| PKS archives scanned | ${summary.pksFilesScanned} |`);
  lines.push(`| PKS archives containing AUTHOR.AUTH | ${summary.pksWithAuthorAuth} |`);
  lines.push(`| Total cutscenes decoded | ${summary.totalCutscenes} |`);
  lines.push(`| MAPINFO-embedded cutscenes | ${summary.mapinfoCutscenes} |`);
  lines.push(`| PKS AUTHOR.AUTH cutscenes | ${summary.pksCutscenes} |`);
  lines.push(`| Unique TRCK payloads (SHA-256) | ${summary.uniqueTrckPayloads} |`);
  lines.push(`| ASEQ versions observed | ${summary.aseqVersions.join(", ") || "none"} |`);
  lines.push(`| Total duration | ${summary.totalDurationSeconds.toFixed(1)}s (${formatDurationMinutes(summary.totalDurationSeconds)}) |`);
  lines.push(`| Total cameras (ACAM) | ${summary.totalCameras} |`);
  lines.push(`| Total voice cues | ${summary.totalVoiceCues} |`);
  lines.push(`| Total sound cues | ${summary.totalSoundCues} |`);
  lines.push(`| Total motion cues | ${summary.totalMotionCues} |`);
  lines.push(`| Cutscenes with parse anomalies | ${summary.cutsceneAnomalyCount} |`);
  lines.push(`| Archive-level parse anomalies | ${summary.archiveAnomalyCount} |`);
  lines.push("");

  lines.push("## By disc");
  lines.push("");
  lines.push("| Disc | Areas w/ cutscenes | Total cutscenes | MAPINFO | PKS | Voice cues | Sound cues | Duration (s) | Anomalies |");
  lines.push("| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
  for (const d of discs) {
    const anomalies = d.cutsceneAnomalyCount + d.archiveAnomalyCount;
    lines.push(
      `| ${d.disc} | ${d.areasWithCutscenes} | ${d.cutsceneCount} | ${d.mapinfoCutsceneCount} | ${d.pksCutsceneCount} | ${d.totalVoiceCues} | ${d.totalSoundCues} | ${d.totalDurationSeconds.toFixed(1)} | ${anomalies} |`,
    );
  }
  lines.push("");

  lines.push("## Cutscenes by disc and area");
  lines.push("");
  lines.push("| Disc | Area | Cutscenes | MAPINFO | PKS | Cameras | Voice cues | Sound cues | Duration (s) | Anomalies | Archives |");
  lines.push("| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |");
  for (const row of byDiscArea) {
    const archiveSummary =
      row.archives.length <= 4
        ? row.archives.join(", ")
        : `${row.archives.slice(0, 3).join(", ")} (+${row.archives.length - 3} more)`;
    lines.push(
      `| ${row.disc} | ${escapeMd(row.area)} | ${row.cutsceneCount} | ${row.mapinfoCount} | ${row.pksCount} | ${row.cameraTotal} | ${row.voiceCueCount} | ${row.soundCueCount} | ${row.totalDurationSeconds.toFixed(1)} | ${row.anomalyCount} | ${escapeMd(archiveSummary)} |`,
    );
  }
  lines.push("");

  lines.push("## Parse anomalies");
  lines.push("");
  const cutsceneAnomalyRows = cutscenes.filter((c) => c.anomalies.length > 0);
  if (archiveAnomalies.length === 0 && cutsceneAnomalyRows.length === 0) {
    lines.push("No parse anomalies were recorded across all four discs.");
  } else {
    if (archiveAnomalies.length > 0) {
      lines.push("### Archive-level anomalies");
      lines.push("");
      lines.push("| Disc | Area | Source | Stage | Message |");
      lines.push("| ---: | --- | --- | --- | --- |");
      for (const a of archiveAnomalies) {
        lines.push(
          `| ${a.disc} | ${escapeMd(a.area)} | \`${escapeMd(a.sourcePath)}\` | ${escapeMd(a.stage)} | ${escapeMd(a.message)} |`,
        );
      }
      lines.push("");
    }
    if (cutsceneAnomalyRows.length > 0) {
      lines.push("### Cutscene-level anomalies");
      lines.push("");
      lines.push("| Disc | Area | Source | Scene tag | Anomalies |");
      lines.push("| ---: | --- | --- | --- | --- |");
      for (const c of cutsceneAnomalyRows) {
        lines.push(
          `| ${c.disc} | ${escapeMd(c.area)} | \`${escapeMd(c.sourcePath)}\` | ${escapeMd(c.sceneTag || "(none)")} | ${escapeMd(c.anomalies.join("; "))} |`,
        );
      }
      lines.push("");
    }
  }
  lines.push("");

  return `${lines.join("\n").replace(/\n+$/, "")}\n`;
}

const { discDataRoot, jsonOutput, mdOutput, checkOnly } = parseCliArgs(
  process.argv.slice(2),
);
const inventory = buildInventory(discDataRoot);
const jsonText = `${JSON.stringify(inventory, null, 2)}\n`;
const mdText = renderMarkdown(inventory);

for (const [label, text] of [
  ["inventory JSON", jsonText],
  ["catalog Markdown", mdText],
]) {
  if (
    text.includes("/home/")
    || text.includes("/mnt/")
    || text.includes("/run/user/")
  ) {
    throw new Error(`Refusing to write personal filesystem paths into ${label}.`);
  }
}

if (checkOnly) {
  const existingJson = fs.readFileSync(jsonOutput, "utf8");
  const existingMd = fs.readFileSync(mdOutput, "utf8");
  if (existingJson !== jsonText) {
    throw new Error(`${path.relative(REPO_ROOT, jsonOutput)} is out of date.`);
  }
  if (existingMd !== mdText) {
    throw new Error(`${path.relative(REPO_ROOT, mdOutput)} is out of date.`);
  }
  console.log(
    `Verified ${path.relative(REPO_ROOT, jsonOutput)} and ${path.relative(REPO_ROOT, mdOutput)} (${inventory.summary.totalCutscenes} cutscenes across ${inventory.summary.discCount} discs).`,
  );
} else {
  fs.mkdirSync(path.dirname(jsonOutput), { recursive: true });
  fs.mkdirSync(path.dirname(mdOutput), { recursive: true });
  fs.writeFileSync(jsonOutput, jsonText);
  fs.writeFileSync(mdOutput, mdText);
  console.log(
    `Wrote ${path.relative(REPO_ROOT, jsonOutput)} and ${path.relative(REPO_ROOT, mdOutput)} (${inventory.summary.totalCutscenes} cutscenes across ${inventory.summary.discCount} discs, ${inventory.summary.uniqueAreasWithCutscenes} unique areas, ${inventory.summary.cutsceneAnomalyCount} cutscene anomalies, ${inventory.summary.archiveAnomalyCount} archive anomalies).`,
  );
}
