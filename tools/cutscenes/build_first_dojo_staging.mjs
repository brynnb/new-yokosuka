// Compile original JHD0 room camera requests against the existing SA1116
// voice order. This regenerates presentation data without re-encoding audio.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { sha256 } from "../lib/NativeAseqActivityPack.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const read = filename => JSON.parse(fs.readFileSync(path.join(root, filename), "utf8"));
const { programs } = read("play/data/events/nativeEventPrograms.generated.json");
const program = programs.find(record => record.id === "disc1-jhd0-fukusan-iwao-death-0x3aec8");
const source = process.env.SHENMUE_DISC1_EXTRACTED_ROOT || path.join(root, "extracted_files");
const mapPath = path.join(source, "data/SCENE/01/JHD0/MAPINFO.BIN");
const bytes = fs.readFileSync(mapPath);
if (sha256(bytes) !== program?.mapinfoSha256) throw new Error("First dojo MAPINFO source changed");
const owner = program.functions.find(fn => fn.id === program.entryFunction);
const actions = owner.blocks.flatMap(block => block.actions)
  .filter(action => parseInt(action.callFileOffset, 16) < 0x3b616)
  .sort((a, b) => parseInt(a.callFileOffset, 16) - parseInt(b.callFileOffset, 16));
const voiceOrder = read("public/audio/world/first-dojo/manifest.json").authoredLeadIn.lines;
let pendingCamera, line = 0;
const cues = [];
for (const action of actions) {
  if (action.semanticId === "event-camera-request") {
    if (pendingCamera || action.arguments[0].kind !== "constant") throw new Error("Ambiguous first dojo camera request");
    pendingCamera = { cameraNumber: action.arguments[0].value, callFileOffset: action.callFileOffset };
  }
  if (action.semanticId === "dialogue-start") {
    const start = action.arguments[0].value;
    const voiceId = bytes.subarray(start, bytes.indexOf(0, start)).toString("ascii");
    if (voiceOrder[line]?.sourcePath !== `SA1116/${voiceId}.str`) throw new Error("First dojo voice order changed");
    if (pendingCamera) cues.push({ line, ...pendingCamera });
    pendingCamera = undefined;
    line++;
  }
}
if (line !== voiceOrder.length || pendingCamera || cues.length !== 6) throw new Error("Incomplete first dojo lead-in evidence");

const temporary = fs.mkdtempSync("/var/tmp/ny-first-dojo-staging-");
try {
  const out = path.join(temporary, "camera.json");
  execFileSync("python3", ["-m", "tools.scripting.extract_event_camera_catalog", mapPath,
    "--out", out, ...cues.flatMap(cue => ["--camera", String(cue.cameraNumber)])], { cwd: root, stdio: "pipe" });
  const { records } = JSON.parse(fs.readFileSync(out, "utf8"));
  const cameraShots = Object.fromEntries(cues.map(({ line, ...cue }) => {
    const record = records.find(record => record.cameraNumber === cue.cameraNumber);
    const channels = Object.fromEntries(Object.entries(record.curves).map(([name, curve]) => ([name,
      { times: curve.times, values: curve.values, tangents: curve.slopes }])));
    return [line, { ...cue, channels }];
  }));
  const setupWord = (call, offset) => {
    const action = actions.find(action => action.callFileOffset === call);
    if (action?.kind !== "frameFieldWrite" || action.offset !== offset) throw new Error("Changed first dojo entry pose");
    return action.value;
  };
  const f32 = word => { const buffer = Buffer.alloc(4); buffer.writeUInt32LE(word); return buffer.readFloatLE(); };
  const curve = value => ({ times: [0], values: [value], tangents: [0] });
  // Start at the dialogue marks from the recovered close-up targets. The
  // player already crossed the threshold in gameplay. There is no separate
  // slide from the original doorway mark into this shot.
  const actorStaging = {
    AKIR: {
      x: curve(-4.65),
      y: curve(f32(setupWord("0x3b064", 24))),
      z: curve(-21.80),
      rotationY: curve(setupWord("0x3b08a", 12) * 360 / 65536),
    },
    FUKU: { x: curve(-6.65), y: curve(0.98), z: curve(-20.35), rotationY: curve(-55) },
  };
  const actorMotions = {
    // Samples 0–119 are stationary; the same clip turns and walks away
    // starting at sample 120. This lead-in must hold the dialogue pose.
    AKIR: { motionBank: 20, sequenceIndex: 0, motionName: "AKI_ORENOMITI_ARUKU_0126", frameCount: 120 },
    FUKU: { motionBank: 20, sequenceIndex: 2, motionName: "FUK_KAIWA_0126" },
  };
  fs.writeFileSync(path.join(root, "play/data/first-dojo-staging.generated.json"), JSON.stringify({
    evidence: "Disc 1 JHD0 owner 0x3aec8: original ECAM requests and SA1116 order; dialogue marks from camera targets and stationary MSKA samples",
    mapinfoSha256: program.mapinfoSha256, cameraShots, actorStaging, actorMotions,
  }, null, 2) + "\n");
} finally {
  fs.rmSync(temporary, { recursive: true, force: true });
}
