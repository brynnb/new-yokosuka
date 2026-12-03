import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { createNativeAseqActivityRuntime } from "../play/events/NativeAseqActivityRuntime.js";
import { notebookPagesForCharacter } from "../play/config/notebook.js";
import { prependAuthoredActivityLeadIn } from "../play/events/AuthoredActivityLeadIn.js";
import { runtimeAssets } from "../src/RuntimeAssets.js";
import { createScriptEventPresentationCatalog } from "../play/scripts/ScriptEventPresentationCatalog.js";
import { evaluateRyoMotnFrame } from "../src/RyoMotnRuntime.js";

const read = file => JSON.parse(fs.readFileSync(file));
const manifest = read("play/assets/hazuki/mska/manifest.json");
const audio = read("public/audio/world/mska/manifest.json");
const lead = read("public/audio/world/first-dojo/manifest.json");
const staging = read("play/data/first-dojo-staging.generated.json");

test("dojo speech is recoverable in clean builds and its borrowed player pose is returned", () => {
  for (const voice of lead.voices) {
    assert.equal(runtimeAssets[voice.asset]?.sha256, voice.sha256, voice.asset);
    assert.equal(runtimeAssets[voice.asset]?.size, voice.byteLength, voice.asset);
  }
  assert.equal(createScriptEventPresentationCatalog().activity("s1.jhd0.first-dojo.scene").returnPlayerState, true);
});

test("authored dojo lead-in preserves original ending, voices and runtime duration", async () => {
  let began;
  const runtime = createNativeAseqActivityRuntime({
    manifest: { ...manifest, activities: manifest.activities.map(activity => ({ ...activity, authoredLeadIn: { lines: lead.authoredLeadIn.lines, ...staging } })) },
    audioManifest: { ...audio, voices: [...lead.voices, ...audio.voices] },
    loadAsset: file => fs.readFileSync(file),
    presentation: { beginActivity: detail => { began = detail; return {}; }, advanceActivity: () => true, endActivity: () => true },
  });
  const binding = { primaryPointer: 0x5ee04, secondaryPointer: 0x5ee09 };
  const started = await runtime.startActivity({ slot: 0, binding });
  const duration = 1 + lead.authoredLeadIn.lines.reduce((n, line) => n + line.durationFrames, 0);
  assert.equal(started.durationFrames, manifest.activities[0].durationFrames + duration);
  assert.equal(began.prepared.frames.flatMap(f => f.commands).filter(c => c.name === "voice").length, 16);
  const first = began.prepared.frames.find(f => f.frame === 1);
  assert.equal(first.commands.find(c => c.name === "voice").audio.voiceId, "SA1116B001");
  assert.deepEqual(first.commands.filter(c => c.name === "motion").map(c => c.motion.sequence.name),
    ["AKI_ORENOMITI_ARUKU_0126", "FUK_KAIWA_0126"]);
  assert.ok(first.commands.filter(c => c.name === "motion").every(c => !c.hold));
  const ryoMove = first.commands.find(c => c.name === "move" && c.actorTag === "AKIR");
  const ryoMotion = first.commands.find(c => c.name === "motion" && c.actorTag === "AKIR");
  for (const axis of ["x", "y", "z", "rotationY"]) {
    assert.equal(ryoMove.movement.channels[axis].values.length, 1, axis);
  }
  // There is a traveling turn later in the clip. The selected samples must
  // animate the stance without shifting the root across the dojo floor.
  assert.equal(ryoMotion.endFrame - ryoMotion.startFrame, 120);
  for (let frame = ryoMotion.startFrame - 1; frame < ryoMotion.endFrame - 1; frame++) {
    const { matrices } = evaluateRyoMotnFrame(ryoMotion.motion.sequence, frame);
    assert.ok(Math.hypot(matrices[0][12], matrices[0][14]) < 0.01, `frame ${frame} drifts`);
  }
  const shots = began.prepared.frames.filter(f => f.frame <= duration).flatMap(f =>
    f.commands.filter(c => c.name === "camera" && c.camera.cameraNumber).map(c => [c.camera.cameraNumber,
      f.commands.find(line => line.name === "voice").audio.voiceId]));
  assert.deepEqual(shots, [[1102, "SA1116B001"], [1104, "SA1116A002"], [1105, "SA1116B003"],
    [1106, "SA1116B004"], [1107, "SA1116A004"], [1108, "SA1116B005"]]);
  const firstCamera = first.commands.find(c => c.name === "camera" && c.camera.cameraNumber === 1102).camera;
  assert.ok(new Set(firstCamera.channels.positionX.values).size > 1);
  const ending = began.prepared.frames.find(f => f.frame === duration + 1);
  assert.ok(ending.commands.filter(c => c.name === "motion").every(c => !c.hold));
  assert.equal(ending.commands.find(c => c.name === "camera").camera.channels.positionX.times[0], duration / 30);
  assert.notEqual(ending.commands.find(c => c.name === "camera").camera.channels.positionX.values[0], firstCamera.channels.positionX.values[0]);
  for (let frame = 1; frame <= started.durationFrames; frame++) assert.equal(runtime.updateActivity({ ...started, previousFrame: frame - 1, currentFrame: frame }), true);
  assert.equal(runtime.stopActivity({ activity: started, reason: "complete" }), true);
});

test("authored camera rejects incomplete or non-finite framing rather than silently falling back", () => {
  const prepared = { sequence: { actors: ["AKIR", "FUKU"] }, frames: [{ frame: 1, commands: ["camera", "move", "motion"].map(name => ({ name })) }] };
  for (const camera of [{ positionX: 1 }, { ...lead.authoredLeadIn.camera, perspective: 0 },
    { ...lead.authoredLeadIn.camera, positionY: NaN }]) {
    assert.throws(() => prependAuthoredActivityLeadIn(prepared,
      { ...lead.authoredLeadIn, camera }, {}), /Invalid authored lead-in camera/);
  }
});

test("investigation notebook is ordered, personal, and derived from committed flags", () => {
  const character = { id: 1, playMode: "story", openingCompleted: true, storyFlags: {} };
  assert.equal(notebookPagesForCharacter(character).length, 5);
  character.storyFlags["notebook.s1.allowance"] = true;
  assert.equal(notebookPagesForCharacter(character).length, 6);
  character.storyFlags["notebook.s1.men-in-black"] = true;
  assert.equal(notebookPagesForCharacter(character)[6].id, "story-men-in-black");
  character.storyFlags["notebook.s1.black-car"] = true;
  assert.equal(notebookPagesForCharacter(character).length, 8);
  assert.ok(!notebookPagesForCharacter(character).some(page => page.id === "story-yamagishi-witness"));
  character.storyFlags["notebook.s1.yamagishi-witness"] = true;
  assert.equal(notebookPagesForCharacter(character)[8].id, "story-yamagishi-witness");
  for (const clue of ["dobuita-black-car", "tom-witness", "chinese-community"]) {
    character.storyFlags[`notebook.s1.${clue}`] = true;
  }
  assert.deepEqual(notebookPagesForCharacter(character).slice(9).map(page => page.id),
    ["story-dobuita-black-car", "story-tom-witness", "story-chinese-community"]);
  assert.equal(notebookPagesForCharacter({ ...character, storyFlags: {} }).length, 5);
  assert.equal(notebookPagesForCharacter({ ...character, playMode: "free_roam" }).length, 0);
});
