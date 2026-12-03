// Reuse the scene player's actors, audio and cleanup for a simple authored
// conversation before an original activity. A lead-in may combine recovered
// room-camera splines and motion clips with authored staging and timing.
import { AUTH_CAMERA_CHANNELS } from "../../src/AuthCamera.js";

export function prependAuthoredActivityLeadIn(prepared, leadIn, audioCatalog) {
  if (!leadIn) return prepared;
  if (!leadIn.evidence || !Array.isArray(leadIn.lines) || !leadIn.lines.length || !audioCatalog) {
    throw new Error("Authored scene lead-in needs provenance and voiced lines");
  }
  const visuals = prepared.frames.find(frame => frame.frame === 1)?.commands
    .filter(command => ["camera", "move", "motion"].includes(command.name));
  if (!visuals?.some(command => command.name === "camera")
    || !visuals.some(command => command.name === "move") || !visuals.some(command => command.name === "motion")) {
    throw new Error("Authored scene lead-in needs an established opening pose and camera");
  }
  const mapChannels = (track, transform) => ({ ...track, channels: Object.fromEntries(
    Object.entries(track.channels).map(([key, curve]) => [key, transform(curve)])),
  });
  const held = curve => curve.times.length ? { times: [0], values: [curve.values[0]], tangents: [0] } : curve;
  // Authored cameras use the same native-coordinate channels as AUTH. Keep
  // the replacement local to the lead-in; the extracted ending stays intact.
  const camera = leadIn.camera;
  const yawOffsets = leadIn.actorYawOffsets || {};
  const actorStaging = leadIn.actorStaging || {};
  const actorMotions = leadIn.actorMotions || {};
  if (Object.entries(yawOffsets).some(([tag, angle]) => !prepared.sequence.actors.includes(tag) || !Number.isFinite(angle))) {
    throw new Error("Invalid authored lead-in actor facing");
  }
  if (camera && (["positionX", "positionY", "positionZ", "targetX", "targetY", "targetZ", "roll", "perspective"]
    .some(key => !Number.isFinite(camera[key])) || camera.perspective <= 0 || camera.perspective >= 180)) {
    throw new Error("Invalid authored lead-in camera");
  }
  const frames = [{ frame: 1, commands: visuals.filter(command => command.name !== "camera" || !leadIn.cameraShots?.[0]).map(command => {
    if (command.name === "camera") return { ...command, camera: camera
      ? { ...command.camera, channels: Object.fromEntries(Object.entries(camera).map(([key, value]) =>
        [key, { times: [0], values: [value], tangents: [0] }])) }
      : mapChannels(command.camera, held) };
    if (command.name === "move") {
      const movement = mapChannels(command.movement, held);
      for (const [key, curve] of Object.entries(actorStaging[command.actorTag] || {})) {
        if (!Object.hasOwn(movement.channels, key) || !validCurve(curve)) {
          throw new Error(`Invalid authored lead-in movement channel ${key}`);
        }
        movement.channels[key] = curve;
      }
      if (yawOffsets[command.actorTag] !== undefined) {
        const curve = movement.channels.rotationY;
        if (!curve?.values.length) throw new Error("Authored facing needs an established actor rotation");
        movement.channels.rotationY = { ...curve, values: [curve.values[0] + yawOffsets[command.actorTag]] };
      }
      return { ...command, movement };
    }
    const selection = actorMotions[command.actorTag];
    if (!selection) return { ...command, hold: true };
    const sequence = prepared.motionPackages?.get(selection.motionBank)?.sequences
      .find(clip => clip.index === selection.sequenceIndex && clip.name === selection.motionName);
    if (!sequence?.valid || sequence.durationFrames < 2 || sequence.valueData?.complete !== true) {
      throw new Error(`Invalid authored lead-in motion for ${command.actorTag}`);
    }
    const frameCount = selection.frameCount ?? sequence.durationFrames;
    if (!Number.isSafeInteger(frameCount) || frameCount < 1 || frameCount > sequence.durationFrames) {
      throw new Error(`Invalid authored lead-in frame count for ${command.actorTag}`);
    }
    return { ...command, startFrame: 1, endFrame: frameCount + 1, motion: { sequence } };
  }) }];
  let offset = 1;
  for (const [index, line] of leadIn.lines.entries()) {
    if (!Number.isSafeInteger(line.durationFrames) || line.durationFrames < 1) throw new Error("Invalid authored voice duration");
    const audio = audioCatalog.resolve({ name: "voice" }, line.sourcePath);
    if (audio.silent || !audio.displayText || !prepared.sequence.actors.includes(audio.speakerId)) throw new Error("Authored voice is unavailable or its actor is not staged");
    const shot = leadIn.cameraShots?.[index];
    const commands = [];
    if (shot) {
      if (!AUTH_CAMERA_CHANNELS.every(key => validCurve(shot.channels?.[key]))
        || shot.channels.perspective.values.some(value => value <= 0 || value >= 180)) {
        throw new Error("Invalid authored lead-in camera shot");
      }
      commands.push({ name: "camera", camera: mapChannels(shot, curve => ({
        ...curve, times: curve.times.map(time => time + offset / 30),
      })) });
    }
    commands.push({ name: "voice", audio, stringValue: line.sourcePath });
    frames.push({ frame: offset, commands });
    offset += line.durationFrames;
  }
  const shifted = curve => ({ ...curve, times: curve.times.map(time => time + offset / 30) });
  for (const frame of prepared.frames) frames.push({ ...frame, frame: frame.frame + offset,
    commands: frame.commands.map(command => {
      if (command.name === "camera") return { ...command, camera: mapChannels(command.camera, shifted) };
      if (command.name === "move") return { ...command, movement: mapChannels(command.movement, shifted) };
      return command;
    }),
  });
  const merged = new Map();
  for (const frame of frames) merged.set(frame.frame, [...(merged.get(frame.frame) || []), ...frame.commands]);
  return { ...prepared, record: { ...prepared.record, durationFrames: prepared.record.durationFrames + offset },
    frames: [...merged].sort(([a], [b]) => a - b).map(([frame, commands]) => ({ frame, commands })) };
}

function validCurve(curve) {
  const { times, values, tangents } = curve || {};
  return Array.isArray(times) && times.length > 0
    && [times, values, tangents].every(list => Array.isArray(list)
      && list.length === times.length && list.every(Number.isFinite))
    && times.every((time, index) => index === 0 || time > times[index - 1]);
}
