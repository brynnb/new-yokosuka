import assert from "node:assert/strict";
import test from "node:test";
import { NativeRoomScriptRuntime } from "../play/events/NativeRoomScriptRuntime.js";
import { ScriptedInteractionRuntime } from "../play/interactions/ScriptedInteractionRuntime.js";

function createHarness({ result, error, presentationOwned = false, playMode = "free_roam",area="D000" } = {}) {
  const notices = [];
  let fallbackCount = 0;
  const runtime = new ScriptedInteractionRuntime({
    accountSession: { character: { playMode } },
    getActorRoot: () => ({ position: { x: 0, y: 0, z: 0 }, rotation: { y: 0 } }),
    getCurrentGameDate: () => ({}),
    getMultiplayerClient: () => null,
    getPresentationOwned: () => presentationOwned,
    getWorld: () => ({ nativeArea: area, cutsceneOnly: false }),
    nativeDialogueOverlay: {},
    nativeDialoguePersistence: { gameplayState: () => null },
    nativeRoomScriptRuntime: { eventContext: () => ({}) },
    nativeScriptedEventRuntime: {},
    readNativeDialogueActorRuntimeValue() {},
    scheduledActorNetworkState: {},
    scriptEventController: {
      status: "idle",
      async start() {
        if (error) throw error;
        return result;
      },
    },
    transientNotice: { show: message => notices.push(message) },
  });
  return {
    notices,
    runtime,
    fallback: () => { fallbackCount += 1; },
    fallbackCount: () => fallbackCount,
  };
}

test("database-declined object scripts fall back to native interaction", async () => {
  const harness = createHarness({ result: { outcome: "declined" } });
  await harness.runtime.startObject({
    objectSelector: "DOOR",
    objectTag: "DOOR",
    root: {},
    fallback: harness.fallback,
  });
  assert.equal(harness.fallbackCount(), 1);
});

test("contained objects require their drawer to be open before any script or fallback",async()=>{
  const h=createHarness({result:{outcome:"declined"}});
  const drawer={state:"closed"},root={parent:{metadata:{interactiveDrawer:drawer}}};
  await h.runtime.startObject({objectSelector:"ihko",root,fallback:h.fallback});
  assert.equal(h.fallbackCount(),0);assert.deepEqual(h.notices,["Open the drawer first."]);
  drawer.state="opening";await h.runtime.startObject({objectSelector:"ihko",root,fallback:h.fallback});
  assert.equal(h.fallbackCount(),0);
  drawer.state="open";await h.runtime.startObject({objectSelector:"ihko",root,fallback:h.fallback});
  assert.equal(h.fallbackCount(),1);
});

test("translated Story bus clicks are claimed; Free roam retains ordinary travel",async()=>{
  const target={root:{},transition:{source:{objectTag:'BUS_'}}};
  const story=createHarness({playMode:'story',result:{outcome:'declined'}});
  assert.equal(story.runtime.startMapTransition(target),true);
  await new Promise(resolve=>setImmediate(resolve));assert.equal(story.notices.length,1);
  const free=createHarness({playMode:'free_roam'});
  assert.equal(free.runtime.startMapTransition(target),false);
});

test("translated Story objects never fall back on declined, missing or offline authority", async()=>{
  for(const setup of [{result:{outcome:"declined"}},
    {result:{outcome:"rejected",error:{code:"no_script"}}},
    {error:Object.assign(Error("offline"),{code:"connection_unavailable"})}]){
    for(const [area,objectSelector] of [["D000","TEL0"],["JOMO","TEL_"]]){
      const h=createHarness({...setup,area,playMode:"story"});
      await h.runtime.startObject({objectSelector,objectTag:objectSelector,root:{},fallback:h.fallback});
      assert.equal(h.fallbackCount(),0);assert.equal(h.notices.length,1);
    }
  }
  const h=createHarness({result:{outcome:"declined"},playMode:"free_roam"});
  await h.runtime.startObject({objectSelector:"TEL0",objectTag:"TEL0",root:{},fallback:h.fallback});
  assert.equal(h.fallbackCount(),1);
});

test("an unavailable connection falls back without showing an error", async () => {
  const error = Object.assign(new Error("offline"), {
    code: "connection_unavailable",
  });
  const harness = createHarness({ error });
  await harness.runtime.startObject({
    objectSelector: "DOOR",
    objectTag: "DOOR",
    root: {},
    fallback: harness.fallback,
  });
  assert.equal(harness.fallbackCount(), 1);
  assert.deepEqual(harness.notices, []);
});

test("owned presentation blocks ordinary world interactions", async () => {
  const harness = createHarness({
    presentationOwned: true,
    result: { outcome: "declined" },
  });
  await harness.runtime.startObject({
    objectSelector: "DOOR",
    objectTag: "DOOR",
    root: {},
    fallback: harness.fallback,
  });
  assert.equal(harness.fallbackCount(), 0);
});

for (const response of [
  { result: { outcome: "declined" } },
  { result: { outcome: "rejected", error: { code: "no_script" } } },
  { error: Object.assign(new Error("offline"), { code: "connection_unavailable" }) },
]) test(`translated Story talk stays server-owned on ${response.error ? "disconnect" : response.result.outcome}`, async () => {
  const h = createHarness({ ...response, playMode: "story" });
  h.runtime.startNativeNpc = h.fallback;
  await h.runtime.startNpc({ actorCode: "HRSK", id: "nozomi" });
  assert.equal(h.fallbackCount(), 0);
  assert.equal(h.notices.length, 1);
});

test("an authored room-entry conversation cannot fall back to native talk afterward",async()=>{
  const h=createHarness({result:{outcome:"rejected",error:{code:"no_script"}},playMode:"story",area:"TATQ"});
  h.runtime.startNativeNpc=h.fallback;
  await h.runtime.startNpc({actorCode:"HORS",id:"tattoo-artist"});
  assert.equal(h.fallbackCount(),0);assert.equal(h.notices.length,1);
});

for (const [playMode, actorCode] of [["free_roam", "HRSK"], ["story", "HATO"]]) test(`native talk remains available for ${playMode} ${actorCode}`, async () => {
  const h = createHarness({ result: { outcome: "declined" }, playMode });
  h.runtime.startNativeNpc = h.fallback;
  await h.runtime.startNpc({ actorCode, id: "actor" });
  assert.equal(h.fallbackCount(), 1);
});


test("the two warehouse envelopes share the original inspection byte only for this room visit", async () => {
  const h = createHarness({ playMode: "story", area: "MS8S" });
  const room = new NativeRoomScriptRuntime();
  room.activateArea("MS8S");
  h.runtime.nativeRoomScriptRuntime = room;
  let request;
  h.runtime.scriptEventController.start = async (selector, context) => {
    request = { selector, context };
    return { outcome: "started" };
  };
  async function use(tag) {
    await h.runtime.startObject({ objectSelector: tag, objectTag: tag, root: {}, fallback: h.fallback });
    return request;
  }
  assert.equal((await use("FUT1")).selector.object, "FUT1");
  let address = await use("FUT0");
  address.context.onStoryComplete({ scriptSlug: "unrelated" });
  assert.equal((await use("FUT1")).selector.object, "FUT1");
  address = await use("FUT0");
  assert.equal(address.selector.object, "FUT0");
  address.context.onStoryComplete({ scriptSlug: "story-s1-warehouse-invoice-address" });
  assert.equal(room.eventContext().readSceneField({ offset: 0x20c, width: 1 }), 0xff);
  assert.equal((await use("FUT1")).selector.object, "FUT1.read");
  assert.equal((await use("FUT0")).selector.object, "FUT0");
  room.deactivateArea("MS8S");
  room.activateArea("MS8S");
  assert.equal((await use("FUT1")).selector.object, "FUT1");
  assert.equal(h.fallbackCount(), 0);
});

test("warehouse documents share one room-local nonrepeating reply with the envelopes", async t => {
  const h = createHarness({playMode:"story", area:"MS8S"});
  const room = new NativeRoomScriptRuntime();
  room.activateArea("MS8S");
  h.runtime.nativeRoomScriptRuntime = room;
  let roll = 0, selected, outcome = "started";
  t.mock.method(Math, "random", () => roll);
  h.runtime.scriptEventController.start = async selector => {
    selected = selector.object;
    return {outcome};
  };
  const replyField = {offset:0x4a0, width:1};
  const current = () => room.eventContext().readSceneField(replyField);
  async function pick(tag, root = {}) {
    await h.runtime.startObject({objectSelector:tag, objectTag:tag, root, fallback:h.fallback});
    return selected;
  }
  assert.equal(await pick("SHO0"), "SHO0.1");
  assert.equal(current(), 1);
  assert.equal(await pick("SHO1"), "SHO1");  // Accepting a line consumes its roll even without completion.
  assert.equal(current(), 0);
  roll = 0.999;
  assert.equal(await pick("SHO1"), "SHO1.2");
  assert.equal(current(), 2);
  outcome = "declined";
  assert.equal(await pick("SHO0"), "SHO0.1");
  assert.equal(current(), 2);
  outcome = "started";
  assert.equal(await pick("SHO0", {isDisposed: () => true}), "SHO0.1");
  assert.equal(current(), 2);
  assert.equal(await pick("FUT1"), "FUT1");
  assert.equal(current(), 1);
  assert.equal(await pick("FUT0"), "FUT0");
  assert.equal(current(), 2);
  assert.equal(await pick("FUT1"), "FUT1");
  assert.equal(current(), 1);
  room.deactivateArea("MS8S");
  room.activateArea("MS8S");
  roll = 0;
  assert.equal(await pick("SHO1"), "SHO1.1");
  assert.equal(h.fallbackCount(), 0);
});

test("startNativeObject skips ordinary objects that have no native scripted route without warning", (t) => {
  const h = createHarness({ area: "JOMO" });
  const warnings = [];
  t.mock.method(console, "warn", (...args) => warnings.push(args));
  let evaluated = 0;
  h.runtime.nativeScriptedEventRuntime = {
    hasObjectInteraction: () => false,
    evaluateObjectInteraction: () => {
      evaluated += 1;
      return { status: "stopped", reason: { kind: "scripted-object-interaction-route-missing" } };
    },
  };
  assert.equal(h.runtime.startNativeObject({ root: {} }, "TEL_"), false);
  assert.equal(evaluated, 0);
  assert.deepEqual(warnings, []);
  assert.deepEqual(h.notices, []);
});
