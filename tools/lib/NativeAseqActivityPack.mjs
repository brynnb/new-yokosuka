import { createHash } from "node:crypto";
import {
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";

import { parseAuthCamera } from "../../src/AuthCamera.js";
import { parseAuthMovement } from "../../src/AuthMovement.js";
import {
  parseAuthSequence,
  resolveAuthMotions,
} from "../../src/AuthSequence.js";
import { MotnLoader } from "../../src/MotnLoader.js";
import { parseNativeHandRig } from "../../src/NativeHandRig.js";

const MANIFEST_SCHEMA = "new-yokosuka-aseq-activity-pack-v1";

// Collapse same-frame detach/reattach or hand-to-hand switch sequences in
// source order to their final effective state for that frame while preserving
// the prior transition's provenance.
export function resolveSameFrameAttachmentSwitches(attachments) {
  if (!Array.isArray(attachments)) return [];
  const byScopeAndFrame = new Map();
  const order = [];
  for (const cue of attachments) {
    const key = `${cue.activityId ?? cue.activitySlot}:${cue.frame}`;
    if (!byScopeAndFrame.has(key)) {
      byScopeAndFrame.set(key, [cue]);
      order.push(key);
    } else {
      byScopeAndFrame.get(key).push(cue);
    }
  }
  return order.map(key => {
    const group = byScopeAndFrame.get(key);
    if (group.length === 1) return group[0];
    const finalCue = group[group.length - 1];
    const prior = group.slice(0, -1).map(item => ({
      action: item.action === "detach" ? "detach" : "attach",
      ...(item.parentActorTag ? { parentActorTag: item.parentActorTag } : {}),
      ...(Number.isInteger(item.controlId) ? { controlId: item.controlId } : {}),
      ...(item.callFileOffset ? { callFileOffset: item.callFileOffset } : {}),
    }));
    return { ...finalCue, switchedFrom: prior };
  });
}

// Native slots are mutable resource handles, not shot identities. Resolve
// them during generation; the browser only consumes exact activity IDs.
export function compileNativeAseqAttachedObjects(definitions, activities) {
  return Object.fromEntries(Object.entries(definitions).map(([tag, definition]) => [tag, {
    ...definition,
    ...Object.fromEntries(["attachments", "presentation", "nodeTransforms", "worldTransforms"]
      .filter(key => definition[key])
      .map(key => {
        const resolved = definition[key].map(cue => {
          const matches = activities.filter(activity => cue.activityId
            ? activity.activityId === cue.activityId
            : activity.slot === cue.activitySlot);
          if (matches.length !== 1) {
            throw new Error(`${tag} ${key} requires one exact activity; found ${matches.length}`);
          }
          return { ...cue, activityId: matches[0].activityId };
        });
        return [key, key === "attachments" ? resolveSameFrameAttachmentSwitches(resolved) : resolved];
      })),
  }]));
}

export function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

// Both packed CHRM hands and global MT5 hands carry the original root render
// key and vertex count. Derive those rather than copying another actor's rig
// layout: e.g. Nozomi has 299 vertices, while the common male rig has 306.
export function describeNativeAseqHandAssets({ actorTag, bodyModelCode, handCode,
  left, right, rig, texturePack,
}) {
  if (texturePack && (!texturePack.path || !Number.isSafeInteger(texturePack.byteLength)
    || texturePack.byteLength <= 0 || !/^[a-f0-9]{64}$/.test(texturePack.sha256 || ""))) {
    throw Error(`${actorTag} HAND textures require a path, byte length and SHA-256`);
  }
  const model = asset => {
    const { bytes, ...metadata } = asset;
    const root = bytes.readUInt32LE(8), mesh = bytes.readUInt32LE(root + 4);
    return { rootRenderKey: bytes.readInt16LE(root), vertexCount: bytes.readUInt32LE(mesh + 8),
      model: { ...metadata, byteLength: bytes.length, sha256: sha256(bytes) } };
  };
  const l = model(left), r = model(right);
  if (l.vertexCount !== r.vertexCount) throw Error(`${actorTag} HAND vertex counts differ`);
  const layout = parseNativeHandRig(rig.bytes, { vertexCount: l.vertexCount });
  const { bytes, ...rigMetadata } = rig;
  return { actorTag, bodyModelCode, handCode, bodyHandRenderKeys: { left: -66, right: -65 },
    left: { rootRenderKey: l.rootRenderKey, model: l.model },
    right: { rootRenderKey: r.rootRenderKey, model: r.model },
    rig: { ...rigMetadata, byteLength: bytes.length, sha256: sha256(bytes),
      vertexCount: layout.vertexCount, transformNodeCount: layout.transformNodeCount, pointerOffsets: layout.pointerOffsets },
    ...(texturePack ? { texturePack } : {}),
  };
}

function sourceBytes(input) {
  const bytes = Buffer.from(input);
  return bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b
    ? gunzipSync(bytes)
    : bytes;
}

function ascii(bytes, offset, length) {
  return bytes.subarray(offset, offset + length).toString("ascii");
}

function cleanAscii(bytes, offset, length) {
  return ascii(bytes, offset, length).replace(/[\0 ]+$/g, "");
}

export function parseIpacActivityArchive(input, label = "activity archive") {
  const bytes = sourceBytes(input);
  const magic = ascii(bytes, 0, 4);
  const ipacOffset = magic === "IPAC"
    ? 0
    : ["PAKS", "PAKF"].includes(magic)
      ? bytes.readUInt32LE(4)
      : -1;
  if (
    ipacOffset < 0
    || ipacOffset + 16 > bytes.length
    || ascii(bytes, ipacOffset, 4) !== "IPAC"
  ) {
    throw new Error(`${label} has no valid PAKS/PAKF/IPAC dictionary`);
  }
  const dictionaryOffset = ipacOffset + bytes.readUInt32LE(ipacOffset + 4);
  const count = bytes.readUInt32LE(ipacOffset + 8);
  if (count > 100_000 || dictionaryOffset + count * 20 > bytes.length) {
    throw new Error(`${label} has an invalid IPAC dictionary`);
  }
  const members = Array.from({ length: count }, (_, index) => {
    const entry = dictionaryOffset + index * 20;
    const name = cleanAscii(bytes, entry, 8);
    const extension = cleanAscii(bytes, entry + 8, 4).toUpperCase();
    const memberOffset = ipacOffset + bytes.readUInt32LE(entry + 12);
    const byteLength = bytes.readUInt32LE(entry + 16);
    if (memberOffset > bytes.length || byteLength > bytes.length - memberOffset) {
      throw new Error(`${label} member ${index} exceeds its archive`);
    }
    return Object.freeze({
      index,
      name: `${name}.${extension}`,
      extension,
      bytes: bytes.subarray(memberOffset, memberOffset + byteLength),
    });
  });
  return Object.freeze({
    containerMagic: magic,
    compressed: bytes.length !== input.length,
    members: Object.freeze(members),
  });
}

function assertExactMember(member, expected, family) {
  if (
    !member
    || member.name !== expected.name
    || member.bytes.length !== expected.byteLength
    || sha256(member.bytes) !== expected.sha256
  ) {
    throw new Error(`${family} member ${expected.name} changed`);
  }
}

function commandCounts(sequence) {
  const counts = {};
  for (const frame of sequence.frames) {
    for (const command of frame.commands) {
      counts[command.name] = (counts[command.name] || 0) + 1;
    }
  }
  return counts;
}

function same(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function motionSource(config, definition, memberByName) {
  if (definition.member) {
    const member = memberByName.get(definition.member);
    if (!member) {
      throw new Error(`${config.resourceName} motion ${definition.member} is unavailable`);
    }
    return Object.freeze({
      bytes: member.bytes,
      path: `${config.outputAssetPrefix}/${definition.member}`,
      outputFilename: definition.member,
    });
  }
  if (!definition.sourcePath || !definition.assetPath) {
    throw new Error(
      `${config.resourceName} motion bank ${definition.bank} has no exact source`,
    );
  }
  const bytes = readFileSync(definition.sourcePath);
  if (
    bytes.length !== definition.byteLength
    || sha256(bytes) !== definition.sha256
  ) {
    throw new Error(
      `${config.resourceName} shared motion bank ${definition.bank} changed`,
    );
  }
  return Object.freeze({ bytes, path: definition.assetPath, outputFilename: null });
}

const GLOBAL_MOTION_BIN_SHA256 = "aca6a41b967b9f9f92ad847c9495e780058b8194e359bca9a9c2763b0d337b23";

function effectiveMotionParseOptions(definition, source) {
  const options = { ...(definition.parseOptions || {}) };
  // Retail global MOTION.BIN partitions banks 0..15 in 256-sequence strides
  // (bank * 256). Derive sourceSequenceBase automatically so callers cannot
  // silently resolve bank 2+ indices against bank 0.
  const isGlobalMotionBin = sha256(source.bytes) === GLOBAL_MOTION_BIN_SHA256
    || path.basename(definition.sourcePath || "") === "MOTION.BIN";
  if (
    isGlobalMotionBin
    && Number.isInteger(definition.bank)
    && definition.bank > 0
    && definition.bank < 16
    && options.sourceSequenceBase === undefined
  ) {
    options.sourceSequenceBase = definition.bank * 256;
  }
  return options;
}

function motionPackages(config, memberByName) {
  const packages = new Map();
  const sources = new Map();
  const parseOptionsByBank = new Map();
  for (const definition of config.motionBanks) {
    const source = motionSource(config, definition, memberByName);
    const parseOptions = effectiveMotionParseOptions(definition, source);
    const parsed = MotnLoader.parse(source.bytes, parseOptions);
    for (const expectation of definition.expectedSequences || []) {
      const sequence = parsed.sequences.find(item => item.index === expectation.index);
      if (
        sequence?.name !== expectation.name
        || sequence.valid !== true
        || sequence.valueData?.complete !== true
      ) {
        throw new Error(
          `${config.resourceName} motion bank ${definition.bank} sequence ${expectation.index} changed`,
        );
      }
    }
    if (packages.has(definition.bank)) {
      throw new Error(`${config.resourceName} duplicates motion bank ${definition.bank}`);
    }
    packages.set(definition.bank, parsed);
    sources.set(definition.bank, source);
    parseOptionsByBank.set(definition.bank, parseOptions);
  }
  return Object.freeze({ packages, sources, parseOptionsByBank });
}

function compileActivity(config, expectation, memberByName, packages) {
  const member = memberByName.get(expectation.file);
  if (!member) {
    throw new Error(`${config.resourceName} ${expectation.file} is unavailable`);
  }
  const sequence = parseAuthSequence(member.bytes);
  const movement = parseAuthMovement(member.bytes);
  const camera = parseAuthCamera(member.bytes);
  const counts = commandCounts(sequence);
  const motions = resolveAuthMotions(sequence, packages);
  const unresolved = motions.filter(event => event.motionValid !== true);
  if (
    (expectation.actors && !same(sequence.actors, expectation.actors))
    || (expectation.durationFrames !== undefined
      && sequence.durationFrames !== expectation.durationFrames)
    || (expectation.frameCount !== undefined
      && sequence.frames.length !== expectation.frameCount)
    || (expectation.commandCounts && !same(counts, expectation.commandCounts))
    || movement.actors.length !== sequence.actors.length
    || camera.cameras.length !== 1
    || unresolved.length > 0
  ) {
    const suffix = unresolved.length > 0
      ? `; ${unresolved.length} motions are unresolved`
      : "";
    throw new Error(`${config.resourceName} ${expectation.file} structure changed${suffix}`);
  }
  return Object.freeze({
    slot: expectation.slot,
    ...(expectation.binding ? { binding: expectation.binding } : {}),
    ...(expectation.hiddenActors ? { hiddenActors: expectation.hiddenActors } : {}),
    ...(expectation.authoredMotionSubstitutions ? { authoredMotionSubstitutions: expectation.authoredMotionSubstitutions } : {}),
    primaryPointer: expectation.primaryPointer,
    secondaryPointer: expectation.secondaryPointer,
    activityId: `${config.resourceName}/${expectation.file}`,
    archiveMember: expectation.file,
    byteLength: member.bytes.length,
    sha256: sha256(member.bytes),
    durationFrames: sequence.durationFrames,
    durationSeconds: Math.max(movement.duration, camera.duration),
    frameCount: sequence.frames.length,
    commandCounts: counts,
    actors: sequence.actors,
    ...(expectation.browserMapVisibility ? {
      browserMapVisibility: expectation.browserMapVisibility,
    } : {}),
    ...(expectation.browserBackgroundColor ? {
      browserBackgroundColor: expectation.browserBackgroundColor,
    } : {}),
    ...(expectation.browserIsolatedStage ? { browserIsolatedStage: true } : {}),
    ...(expectation.browserIsolatedEnvironment !== undefined
      ? { browserIsolatedEnvironment: expectation.browserIsolatedEnvironment } : {}),
    ...(expectation.browserLightingPresetIndex !== undefined
      ? { browserLightingPresetIndex: expectation.browserLightingPresetIndex } : {}),
    ...(expectation.browserLightingOverride
      ? { browserLightingOverride: expectation.browserLightingOverride } : {}),
    ...(expectation.browserStagePrecipitation !== undefined
      ? { browserStagePrecipitation: expectation.browserStagePrecipitation } : {}),
    ...(expectation.programPresentationCues ? {programPresentationCues:expectation.programPresentationCues} : {}),
    ...(expectation.nativeStageSetup ? { nativeStageSetup: expectation.nativeStageSetup } : {}),
    ...(expectation.nativeSoundCommandCues
      ? { nativeSoundCommandCues: expectation.nativeSoundCommandCues }
      : {}),
    ...(expectation.nativeScriptSoundCues?.length
      ? { nativeScriptSoundCues: expectation.nativeScriptSoundCues }
      : {}),
    ...(expectation.nativeInitialHiddenObjects?.length
      ? { nativeInitialHiddenObjects: expectation.nativeInitialHiddenObjects }
      : {}),
    ...(expectation.nativeHandPoseCues
      ? { nativeHandPoseCues: expectation.nativeHandPoseCues }
      : {}),
    ...(expectation.nativeHandMotionCues
      ? { nativeHandMotionCues: expectation.nativeHandMotionCues }
      : {}),
    ...(expectation.nativeTelephoneCues?.length
      ? { nativeTelephoneCues: expectation.nativeTelephoneCues } : {}),
    ...(expectation.nativeBodyHandPoseCues
      ? { nativeBodyHandPoseCues: expectation.nativeBodyHandPoseCues }
      : {}),
    ...(expectation.nativeHandComponentCues
      ? { nativeHandComponentCues: expectation.nativeHandComponentCues }
      : {}),
    ...(expectation.nativeHandComponentLimitations?.length
      ? { nativeHandComponentLimitations: expectation.nativeHandComponentLimitations }
      : {}),
    ...(expectation.nativeHandCleanupHelpers?.length
      ? { nativeHandCleanupHelpers: expectation.nativeHandCleanupHelpers }
      : {}),
    ...(expectation.nativeFaceClipCues
      ? { nativeFaceClipCues: expectation.nativeFaceClipCues }
      : {}),
    ...(expectation.nativeFaceRecordParamCues?.length
      ? { nativeFaceRecordParamCues: expectation.nativeFaceRecordParamCues }
      : {}),
    ...(expectation.nativeFaceControllerCues
      ? { nativeFaceControllerCues: expectation.nativeFaceControllerCues }
      : {}),
    ...(expectation.nativeFaceGazeCues
      ? { nativeFaceGazeCues: expectation.nativeFaceGazeCues }
      : {}),
    ...(expectation.nativeActorLookPointCues
      ? { nativeActorLookPointCues: expectation.nativeActorLookPointCues }
      : {}),
    ...(expectation.nativeScreenFadeCues?.length
      ? { nativeScreenFadeCues: expectation.nativeScreenFadeCues }
      : {}),
    ...(expectation.nativeMapLayerCues?.length
      ? { nativeMapLayerCues: expectation.nativeMapLayerCues }
      : {}),
    ...(expectation.nativeSceneObjectStates
      ? { nativeSceneObjectStates: expectation.nativeSceneObjectStates }
      : {}),
    ...(expectation.authoredSceneObjectOpacityTracks
      ? { authoredSceneObjectOpacityTracks: expectation.authoredSceneObjectOpacityTracks }
      : {}),
    ...(expectation.nativeDetailedHandDefaults
      ? { nativeDetailedHandDefaults: expectation.nativeDetailedHandDefaults }
      : {}),
    motions: motions.map(event => Object.freeze({
      actorTag: event.actorTag,
      frame: event.frame,
      motionBank: event.motionBank,
      sequenceIndex: event.sequenceIndex,
      motionName: event.motionName,
      startFrame: event.startFrame,
      endFrame: event.endFrame,
      ...(event.sampleFrameOffset ? {
        sampleFrameOffset: event.sampleFrameOffset,
        frameBasis: "rebased-whole-clip-window",
        sourceDurationFrames: event.motionDurationFrames,
      } : {}),
    })),
  });
}

export function buildNativeAseqActivityPack(config) {
  const looseSources = config.sourceMembers || null;
  let archive = null;
  let memberByName;
  if (looseSources) {
    const members = looseSources.map((definition, index) => {
      const source = readFileSync(definition.sourcePath);
      if (definition.sourceSha256 && sha256(source) !== definition.sourceSha256) {
        throw new Error(`${config.resourceName} source ${definition.sourcePath} changed`);
      }
      const bytes = definition.archiveMember
        ? parseIpacActivityArchive(source, definition.name).members.find(member => member.name === definition.archiveMember)?.bytes
        : definition.sourceOffset === undefined ? source : source.subarray(
            definition.sourceOffset, definition.sourceOffset + definition.byteLength,
          );
      if (
        !bytes || bytes.length !== definition.byteLength
        || sha256(bytes) !== definition.sha256
      ) throw new Error(`${config.resourceName} loose member ${definition.name} changed`);
      return Object.freeze({ index, name: definition.name, extension: path.extname(definition.name).slice(1), bytes });
    });
    memberByName = new Map(members.map(member => [member.name, member]));
  } else {
    const archiveBytes = readFileSync(config.sourcePath);
    if (sha256(archiveBytes) !== config.archiveSha256) {
      throw new Error(`${config.resourceName} archive SHA-256 changed`);
    }
    archive = parseIpacActivityArchive(archiveBytes, config.resourceName);
    memberByName = new Map(archive.members.map(member => [member.name, member]));
  }
  for (const expected of config.expectedMembers) {
    assertExactMember(memberByName.get(expected.name), expected, config.resourceName);
  }
  if (memberByName.size !== config.expectedMembers.length) {
    throw new Error(`${config.resourceName} archive member count changed`);
  }

  const motion = motionPackages(config, memberByName);
  const activities = config.activities.map(expectation => (
    compileActivity(config, expectation, memberByName, motion.packages)
  ));
  const outputNames = [...new Set([
    ...config.activities.map(value => value.file),
    ...(config.outputMembers || []),
  ])];
  for (const filename of outputNames) {
    if (!memberByName.has(filename)) {
      throw new Error(`${config.resourceName} output member ${filename} is unavailable`);
    }
  }

  mkdirSync(config.outputDirectory, { recursive: true });
  for (const filename of outputNames) {
    writeFileSync(path.join(config.outputDirectory, filename), memberByName.get(filename).bytes);
  }
  for (const source of motion.sources.values()) {
    if (source.outputFilename) {
      writeFileSync(path.join(config.outputDirectory, source.outputFilename), source.bytes);
    }
  }
  const externalOutputs = (config.externalAssets || []).map((definition) => {
    const source = readFileSync(definition.sourcePath);
    if (definition.sourceSha256 && sha256(source) !== definition.sourceSha256) {
      throw new Error(`${config.resourceName} external archive changed`);
    }
    const bytes = definition.archiveMember
      ? parseIpacActivityArchive(source, definition.sourcePath).members.find(
        member => member.name === definition.archiveMember,
      )?.bytes
      : source;
    if (
      !bytes
      || bytes.length !== definition.byteLength
      || sha256(bytes) !== definition.sha256
    ) throw new Error(`${config.resourceName} external asset ${definition.assetPath} changed`);
    const filename = path.basename(definition.assetPath);
    writeFileSync(path.join(config.outputDirectory, filename), bytes);
    return {
      path: definition.assetPath,
      byteLength: bytes.length,
      sha256: sha256(bytes),
    };
  });
  const generatedOutputs = (config.generatedAssets || []).map((definition) => {
    const bytes = Buffer.from(definition.bytes);
    if (
      !definition.assetPath
      || (definition.byteLength !== undefined && bytes.length !== definition.byteLength)
      || (definition.sha256 && sha256(bytes) !== definition.sha256)
    ) throw new Error(`${config.resourceName} generated asset ${definition.assetPath} changed`);
    writeFileSync(path.join(config.outputDirectory, path.basename(definition.assetPath)), bytes);
    return {
      path: definition.assetPath,
      byteLength: bytes.length,
      sha256: sha256(bytes),
      ...(definition.source ? { source: definition.source } : {}),
    };
  });
  const outputPath = filename => `${config.outputAssetPrefix}/${filename}`;
  const motionOutputs = [...motion.sources.values()].map(source => ({
    path: source.path,
    byteLength: source.bytes.length,
    sha256: sha256(source.bytes),
  }));
  const activityOutputs = outputNames.map(filename => {
    const member = memberByName.get(filename);
    return {
      path: outputPath(filename),
      byteLength: member.bytes.length,
      sha256: sha256(member.bytes),
    };
  });
  const manifest = {
    schema: MANIFEST_SCHEMA,
    generatedBy: config.generatedBy,
    source: looseSources ? {
      disc: config.disc,
      format: "loose-files",
      members: looseSources.map(({ name, sourceManifestPath: sourcePath, sourceOffset, sourceSha256, archiveMember, byteLength, sha256: digest }) => ({
        name,
        path: sourcePath,
        ...(sourceOffset === undefined ? {} : { sourceOffset }),
        ...(sourceSha256 ? { sourceSha256 } : {}),
        ...(archiveMember ? { archiveMember } : {}),
        byteLength,
        sha256: digest,
      })),
    } : {
      disc: config.disc,
      path: config.sourceManifestPath,
      sha256: config.archiveSha256,
      archiveFormat: `${archive.containerMagic}/IPAC`,
      members: config.expectedMembers,
    },
    nativeBinding: {
      evidence: config.bindingEvidence,
      resourceName: config.resourceName,
      variant: config.variant || "",
      selectionRule: config.selectionRule,
    },
    ...(config.audioManifest ? { audioManifest: config.audioManifest } : {}),
    ...(config.playerActorAliases
      ? { playerActorAliases: config.playerActorAliases }
      : {}),
    ...(config.sceneObjects ? { sceneObjects: config.sceneObjects } : {}),
    ...(config.mapLayers ? { mapLayers: config.mapLayers } : {}),
    ...(config.mapGeometryMasks ? { mapGeometryMasks: config.mapGeometryMasks } : {}),
    ...(config.clothTracks ? { clothTracks: config.clothTracks } : {}),
    ...(config.nodeMotion ? { nodeMotion: config.nodeMotion } : {}),
    ...(config.packageActors ? { packageActors: config.packageActors } : {}),
    ...(config.attachedObjects ? {
      attachedObjects: compileNativeAseqAttachedObjects(config.attachedObjects, activities),
    } : {}),
    ...(config.handAssets ? { handAssets: config.handAssets } : {}),
    ...(config.handMotionArchives ? { handMotionArchives: config.handMotionArchives } : {}),
    ...(config.facialAssets ? { facialAssets: config.facialAssets } : {}),
    ...(config.nativeHandPoseTables
      ? { nativeHandPoseTables: config.nativeHandPoseTables }
      : {}),
    ...(config.ownerAudioCommands
      ? { ownerAudioCommands: config.ownerAudioCommands }
      : {}),
    ...(config.scrollSprites ? { scrollSprites: config.scrollSprites } : {}),
    actorTags: [...new Set(activities.flatMap(activity => activity.actors))],
    motionBanks: config.motionBanks.map(definition => {
      const source = motion.sources.get(definition.bank);
      const parseOptions = motion.parseOptionsByBank.get(definition.bank) || {};
      return {
        bank: definition.bank,
        path: source.path,
        byteLength: source.bytes.length,
        sha256: sha256(source.bytes),
        ...(parseOptions.sequenceIndexBase !== undefined
          ? { sequenceIndexBase: parseOptions.sequenceIndexBase } : {}),
        ...(parseOptions.sourceSequenceBase ? { sourceSequenceBase: parseOptions.sourceSequenceBase } : {}),
        ...(definition.source ? { source: definition.source } : {}),
      };
    }),
    outputs: [...new Map(
      [...motionOutputs, ...activityOutputs, ...externalOutputs, ...generatedOutputs]
        .map(output => [output.path, output]),
    ).values()],
    activities,
  };
  writeFileSync(config.manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  return Object.freeze(manifest);
}
