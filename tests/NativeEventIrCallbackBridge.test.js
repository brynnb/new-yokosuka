import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  extractUnifiedNativeAseqCallbackCues,
  loadNativeEventIrCallback,
} from "../tools/lib/NativeEventIrCallbackBridge.mjs";

const mirrorMap = path.resolve(
  process.env.SHENMUE_DISC2_EXTRACTED_ROOT || "extracted_disc2_v2",
  "data/SCENE/02/MS8A/MAPINFO.BIN",
);
const eventIrPath = path.resolve(".disc-work/dialogue/native-event-ir.json");

test("NativeEventIrCallbackBridge loads callback functions directly from native-event-ir.json", {
  skip: (!fs.existsSync(eventIrPath) || !fs.existsSync(mirrorMap)) && "requires local native-event-ir.json and Disc 2 MS8A",
}, () => {
  const mapBytes = fs.readFileSync(mirrorMap);
  const loaded = loadNativeEventIrCallback({
    disc: 2,
    area: "MS8A",
    functionId: 0xaf0,
    mapinfoBytes: mapBytes,
  });
  assert.equal(loaded.nativeFunction.id, "0xaf0");
  assert.ok(loaded.functions.length > 1);
  const cues = extractUnifiedNativeAseqCallbackCues({
    bytes: mapBytes,
    callbackFunction: 0xaf0,
    nativeFunction: loaded.nativeFunction,
    functions: loaded.functions,
    activitySlot: 0,
    durationFrames: 1200,
    objectTags: ["KAGA"],
  });
  assert.ok(cues.nativeFaceClipCues.length > 0, "extracts 0x0113 facial expression cues");
  assert.ok(Array.isArray(cues.nativeHandPoseCues));
  assert.ok(Array.isArray(cues.attachedObjectCues));
});
